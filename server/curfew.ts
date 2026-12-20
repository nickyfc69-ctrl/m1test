import crypto from 'node:crypto';
import type { Request, RequestHandler, Router } from 'express';
import { DatabaseSync } from 'node:sqlite';
import { bangkokDateKey } from './economyRoutes.ts';

/**
 * Weekday curfew: Mon–Fri Asia/Bangkok from 20:00 to 23:59, STUDENT
 * accounts cannot start games/exams/practice (same start endpoints as
 * the Daily Pretest gate; in-progress rounds may finish). Sat–Sun no
 * curfew. Admin/parent exempt. Daily Pretest itself stays available
 * during curfew.
 *
 * Unlock for the evening (until 23:59 Bangkok) with a code from either:
 *  - the admin global code (set in Admin Center), or
 *  - a linked parent's own code for that child (parent dashboard),
 * or a linked parent pressing "unlock for tonight" for their child.
 * Codes are stored salted+hashed, never returned. Wrong-code attempts
 * are rate-limited (5 -> 10 minute cooldown). Unlocks are audit-logged
 * with their source (admin code / parent code / parent button).
 */

export const CURFEW_DEFAULTS = { enabled: true, hour: 20, minute: 0 } as const;
export const CURFEW_WARN_MINUTES_BEFORE = 30;
const MAX_CODE_ATTEMPTS = 5;
const CODE_COOLDOWN_MS = 10 * 60 * 1000;

export interface CurfewSettings {
  enabled: boolean;
  hour: number;
  minute: number;
  adminCodeSet: boolean;
}

export interface CurfewStatus {
  dateKey: string;
  /** Mon–Fri in Bangkok today. */
  weekday: boolean;
  settings: CurfewSettings;
  /** Curfew window is in effect right now (weekday + past curfew time). */
  active: boolean;
  /** 19:30–20:00 Mon–Fri warning window. */
  warning: boolean;
  unlockedTonight: boolean;
  /** Locked for this student right now. */
  blocked: boolean;
  /** Any unlock code exists for this student (admin or linked parent). */
  codeAvailable: boolean;
}

export function ensureCurfewSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS curfew_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL DEFAULT 1,
      hour INTEGER NOT NULL DEFAULT 20,
      minute INTEGER NOT NULL DEFAULT 0,
      code_hash TEXT,
      code_salt TEXT,
      updated_at INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT
    );
    CREATE TABLE IF NOT EXISTS curfew_parent_codes (
      parent_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      code_salt TEXT NOT NULL,
      updated_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (parent_id, student_id)
    );
    CREATE TABLE IF NOT EXISTS curfew_unlocks (
      uid TEXT NOT NULL,
      date_key TEXT NOT NULL,
      unlocked_at INTEGER NOT NULL,
      source TEXT NOT NULL,
      unlocked_by TEXT,
      PRIMARY KEY (uid, date_key)
    );
    CREATE TABLE IF NOT EXISTS curfew_code_attempts (
      uid TEXT NOT NULL PRIMARY KEY,
      attempts INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    );
  `);
}

function hashCode(code: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${code}`).digest('hex');
}

function newSalt(): string {
  return crypto.randomBytes(16).toString('hex');
}

function codeMatches(code: string, salt: string | null, hash: string | null): boolean {
  if (!salt || !hash) return false;
  const candidate = Buffer.from(hashCode(code, salt), 'hex');
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

interface SettingsRow {
  enabled: number;
  hour: number;
  minute: number;
  code_hash: string | null;
  code_salt: string | null;
}

function settingsRow(db: DatabaseSync): SettingsRow | undefined {
  ensureCurfewSchema(db);
  return db.prepare('SELECT * FROM curfew_settings WHERE id = 1').get() as
    | SettingsRow
    | undefined;
}

export function getCurfewSettings(db: DatabaseSync): CurfewSettings {
  const row = settingsRow(db);
  if (!row) return { ...CURFEW_DEFAULTS, adminCodeSet: false };
  return {
    enabled: Boolean(row.enabled),
    hour: row.hour,
    minute: row.minute,
    adminCodeSet: Boolean(row.code_hash),
  };
}

export function saveCurfewSettings(
  db: DatabaseSync,
  input: { enabled?: unknown; hour?: unknown; minute?: unknown; code?: unknown },
  updatedBy: string,
  now: number = Date.now()
): CurfewSettings {
  ensureCurfewSchema(db);
  const current = settingsRow(db);
  const clamp = (v: unknown, min: number, max: number, fb: number) => {
    const n = typeof v === 'number' ? Math.floor(v) : NaN;
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb;
  };
  const enabled = typeof input.enabled === 'boolean' ? input.enabled : Boolean(current?.enabled ?? 1);
  const hour = clamp(input.hour, 0, 23, current?.hour ?? CURFEW_DEFAULTS.hour);
  const minute = clamp(input.minute, 0, 59, current?.minute ?? CURFEW_DEFAULTS.minute);
  let codeHash = current?.code_hash ?? null;
  let codeSalt = current?.code_salt ?? null;
  if (typeof input.code === 'string') {
    if (input.code === '') {
      codeHash = null;
      codeSalt = null;
    } else if (input.code.trim().length >= 4) {
      codeSalt = newSalt();
      codeHash = hashCode(input.code.trim(), codeSalt);
    }
  }
  db.prepare(
    `INSERT INTO curfew_settings (id, enabled, hour, minute, code_hash, code_salt, updated_at, updated_by)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       enabled = excluded.enabled, hour = excluded.hour, minute = excluded.minute,
       code_hash = excluded.code_hash, code_salt = excluded.code_salt,
       updated_at = excluded.updated_at, updated_by = excluded.updated_by`
  ).run(enabled ? 1 : 0, hour, minute, codeHash, codeSalt, now, updatedBy);
  return getCurfewSettings(db);
}

/** Bangkok weekday: 0=Sun .. 6=Sat. */
export function bangkokWeekday(nowMs: number): number {
  return new Date(nowMs + 7 * 60 * 60 * 1000).getUTCDay();
}

export function bangkokMinutes(nowMs: number): number {
  const shifted = new Date(nowMs + 7 * 60 * 60 * 1000);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

function isUnlockedTonight(db: DatabaseSync, uid: string, dateKey: string): boolean {
  ensureCurfewSchema(db);
  const row = db
    .prepare('SELECT uid FROM curfew_unlocks WHERE uid = ? AND date_key = ?')
    .get(uid, dateKey);
  return Boolean(row);
}

function parentCodeExists(db: DatabaseSync, studentId: string): boolean {
  ensureCurfewSchema(db);
  try {
    const row = db
      .prepare(
        `SELECT c.parent_id FROM curfew_parent_codes c
         JOIN parent_student_links l
           ON l.parent_id = c.parent_id AND l.student_id = c.student_id AND l.status = 'ACTIVE'
         WHERE c.student_id = ? LIMIT 1`
      )
      .get(studentId);
    return Boolean(row);
  } catch {
    return false;
  }
}

export function getCurfewStatus(
  db: DatabaseSync,
  uid: string,
  now: number = Date.now()
): CurfewStatus {
  const settings = getCurfewSettings(db);
  const dateKey = bangkokDateKey(now);
  const weekday = bangkokWeekday(now) >= 1 && bangkokWeekday(now) <= 5;
  const minutes = bangkokMinutes(now);
  const curfewStart = settings.hour * 60 + settings.minute;
  const active = settings.enabled && weekday && minutes >= curfewStart;
  const warning =
    settings.enabled &&
    weekday &&
    minutes >= curfewStart - CURFEW_WARN_MINUTES_BEFORE &&
    minutes < curfewStart;
  const unlockedTonight = isUnlockedTonight(db, uid, dateKey);
  return {
    dateKey,
    weekday,
    settings,
    active,
    warning,
    unlockedTonight,
    blocked: active && !unlockedTonight,
    codeAvailable: settings.adminCodeSet || parentCodeExists(db, uid),
  };
}

export interface CurfewGateResult {
  blocked: boolean;
  /** Unlocked tonight: lifts curfew AND the Daily Pretest gate. */
  unlockedTonight: boolean;
  status: CurfewStatus | null;
}

export function checkCurfewGate(
  db: DatabaseSync,
  principal: { id: string; role?: string } | null | undefined,
  now: number = Date.now()
): CurfewGateResult {
  if (!principal?.id || principal.role !== 'STUDENT') {
    return { blocked: false, unlockedTonight: false, status: null };
  }
  const status = getCurfewStatus(db, principal.id, now);
  return { blocked: status.blocked, unlockedTonight: status.unlockedTonight, status };
}

export function curfewBlockedBody(status: CurfewStatus | null) {
  const time = status
    ? `${String(status.settings.hour).padStart(2, '0')}:${String(status.settings.minute).padStart(2, '0')}`
    : '20:00';
  return {
    ok: false,
    error: `วันจันทร์–ศุกร์หลัง ${time} น. ห้ามเล่นเกมหรือทำข้อสอบ ถ้าจะใช้ต่อต้องขอรหัสปลดล็อกจากผู้ปกครองหรือแอดมิน`,
    code: 'CURFEW_LOCKED',
    curfew: status,
  };
}

export function recordCurfewUnlock(
  db: DatabaseSync,
  uid: string,
  source: 'admin_code' | 'parent_code' | 'parent_button' | 'admin_button',
  unlockedBy: string | null,
  now: number = Date.now()
): void {
  ensureCurfewSchema(db);
  db.prepare(
    `INSERT INTO curfew_unlocks (uid, date_key, unlocked_at, source, unlocked_by)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(uid, date_key) DO UPDATE SET
       unlocked_at = excluded.unlocked_at, source = excluded.source,
       unlocked_by = excluded.unlocked_by`
  ).run(uid, bangkokDateKey(now), now, source, unlockedBy);
}

/* ============================ routes ============================ */

export interface CurfewDeps {
  db: DatabaseSync;
  requireVerifiedUser: (opts?: { bypassCache?: boolean }) => RequestHandler;
  logAudit: (params: {
    actorUserId?: string | null;
    actorRole?: string | null;
    eventType: string;
    targetId?: string | null;
    status: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
    ipAddress?: string;
    detail: string;
  }) => void;
  getClientIp: (req: Request) => string;
  nowFn?: () => number;
}

interface CurfewRequest extends Request {
  verifiedPrincipal?: { id: string; role?: string; status?: string; displayName?: string };
}

export function registerCurfewRoutes(router: Router, deps: CurfewDeps): void {
  const { db, requireVerifiedUser, logAudit, getClientIp } = deps;
  const nowFn = deps.nowFn ?? (() => Date.now());
  ensureCurfewSchema(db);

  const principalOf = (req: CurfewRequest, res: Parameters<RequestHandler>[1]) => {
    const principal = req.verifiedPrincipal;
    if (!principal?.id) {
      res.status(401).json({ ok: false, error: 'กรุณาเข้าสู่ระบบก่อน' });
      return null;
    }
    return principal;
  };

  router.get('/curfew/status', requireVerifiedUser(), (req: CurfewRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const status = getCurfewStatus(db, principal.id, nowFn());
    return res.json({
      ok: true,
      ...status,
      exempt: principal.role !== 'STUDENT',
      blocked: principal.role === 'STUDENT' ? status.blocked : false,
    });
  });

  router.post('/curfew/unlock', requireVerifiedUser(), (req: CurfewRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!code) return res.status(400).json({ ok: false, error: 'กรุณากรอกรหัสปลดล็อก' });

    const attemptsRow = db
      .prepare('SELECT * FROM curfew_code_attempts WHERE uid = ?')
      .get(principal.id) as
      | { attempts: number; locked_until: number }
      | undefined;
    if (attemptsRow && attemptsRow.locked_until > now) {
      const waitMin = Math.ceil((attemptsRow.locked_until - now) / 60000);
      return res.status(429).json({
        ok: false,
        error: `กรอกรหัสผิดหลายครั้ง กรุณารออีก ${waitMin} นาทีแล้วลองใหม่`,
        code: 'CURFEW_CODE_COOLDOWN',
      });
    }

    // Accept admin global code or a linked parent's code for this child.
    let source: 'admin_code' | 'parent_code' | null = null;
    let sourceParentId: string | null = null;
    const settings = settingsRow(db);
    if (settings && codeMatches(code, settings.code_salt, settings.code_hash)) {
      source = 'admin_code';
    } else {
      try {
        const parentCodes = db
          .prepare(
            `SELECT c.parent_id, c.code_hash, c.code_salt FROM curfew_parent_codes c
             JOIN parent_student_links l
               ON l.parent_id = c.parent_id AND l.student_id = c.student_id AND l.status = 'ACTIVE'
             WHERE c.student_id = ?`
          )
          .all(principal.id) as unknown as {
          parent_id: string;
          code_hash: string;
          code_salt: string;
        }[];
        for (const row of parentCodes) {
          if (codeMatches(code, row.code_salt, row.code_hash)) {
            source = 'parent_code';
            sourceParentId = row.parent_id;
            break;
          }
        }
      } catch {
        /* parent link table may not exist in minimal test DBs */
      }
    }

    if (!source) {
      const attempts = (attemptsRow?.attempts ?? 0) + 1;
      const lockedUntil = attempts >= MAX_CODE_ATTEMPTS ? now + CODE_COOLDOWN_MS : 0;
      db.prepare(
        `INSERT INTO curfew_code_attempts (uid, attempts, locked_until, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(uid) DO UPDATE SET
           attempts = excluded.attempts, locked_until = excluded.locked_until,
           updated_at = excluded.updated_at`
      ).run(principal.id, lockedUntil ? 0 : attempts, lockedUntil, now);
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role ?? null,
        eventType: 'CURFEW_UNLOCK_FAILED',
        status: 'BLOCKED',
        ipAddress: getClientIp(req),
        detail: `Wrong curfew unlock code (attempt ${attempts})`,
      });
      return res.status(403).json({
        ok: false,
        error: lockedUntil
          ? 'รหัสไม่ถูกต้อง กรอกรหัสผิดครบ 5 ครั้ง กรุณารอ 10 นาทีแล้วลองใหม่'
          : 'รหัสปลดล็อกไม่ถูกต้อง กรุณาขอรหัสจากผู้ปกครองหรือแอดมิน',
        code: 'CURFEW_CODE_INVALID',
      });
    }

    db.prepare('DELETE FROM curfew_code_attempts WHERE uid = ?').run(principal.id);
    recordCurfewUnlock(db, principal.id, source, sourceParentId, now);
    logAudit({
      actorUserId: principal.id,
      actorRole: principal.role ?? null,
      eventType: 'CURFEW_UNLOCKED',
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: `Curfew unlocked for ${bangkokDateKey(now)} via ${source}${
        sourceParentId ? ` (parent ${sourceParentId})` : ''
      }`,
    });
    return res.json({ ok: true, source, status: getCurfewStatus(db, principal.id, now) });
  });

  /* ---------- parent: own code + unlock-for-tonight for linked child ---------- */

  const linkedChild = (parentId: string, studentId: string): boolean => {
    try {
      const row = db
        .prepare(
          `SELECT id FROM parent_student_links
           WHERE parent_id = ? AND student_id = ? AND status = 'ACTIVE'`
        )
        .get(parentId, studentId);
      return Boolean(row);
    } catch {
      return false;
    }
  };

  router.get('/curfew/children', requireVerifiedUser(), (req: CurfewRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    let children: { studentId: string; codeSet: boolean; unlockedTonight: boolean }[] = [];
    try {
      const rows = db
        .prepare(
          `SELECT student_id FROM parent_student_links
           WHERE parent_id = ? AND status = 'ACTIVE'`
        )
        .all(principal.id) as unknown as { student_id: string }[];
      children = rows.map((r) => ({
        studentId: r.student_id,
        codeSet: Boolean(
          db
            .prepare(
              'SELECT parent_id FROM curfew_parent_codes WHERE parent_id = ? AND student_id = ?'
            )
            .get(principal.id, r.student_id)
        ),
        unlockedTonight: isUnlockedTonight(db, r.student_id, bangkokDateKey(now)),
      }));
    } catch {
      children = [];
    }
    return res.json({ ok: true, children, settings: getCurfewSettings(db) });
  });

  router.put(
    '/curfew/children/:studentId/code',
    requireVerifiedUser(),
    (req: CurfewRequest, res) => {
      const principal = principalOf(req, res);
      if (!principal) return;
      const studentId = String(req.params.studentId ?? '');
      if (!linkedChild(principal.id, studentId)) {
        return res.status(403).json({ ok: false, error: 'ไม่พบบัญชีนักเรียนที่ผูกกับผู้ปกครองนี้' });
      }
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
      if (code === '') {
        db.prepare(
          'DELETE FROM curfew_parent_codes WHERE parent_id = ? AND student_id = ?'
        ).run(principal.id, studentId);
        return res.json({ ok: true, codeSet: false });
      }
      if (code.length < 4) {
        return res.status(400).json({ ok: false, error: 'รหัสปลดล็อกต้องยาวอย่างน้อย 4 ตัวอักษร' });
      }
      const salt = newSalt();
      db.prepare(
        `INSERT INTO curfew_parent_codes (parent_id, student_id, code_hash, code_salt, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(parent_id, student_id) DO UPDATE SET
           code_hash = excluded.code_hash, code_salt = excluded.code_salt,
           updated_at = excluded.updated_at`
      ).run(principal.id, studentId, hashCode(code, salt), salt, nowFn());
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role ?? null,
        eventType: 'CURFEW_PARENT_CODE_SET',
        targetId: studentId,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: 'Parent set curfew unlock code for child',
      });
      return res.json({ ok: true, codeSet: true });
    }
  );

  router.post(
    '/curfew/children/:studentId/unlock-tonight',
    requireVerifiedUser(),
    (req: CurfewRequest, res) => {
      const principal = principalOf(req, res);
      if (!principal) return;
      const studentId = String(req.params.studentId ?? '');
      if (!linkedChild(principal.id, studentId)) {
        return res.status(403).json({ ok: false, error: 'ไม่พบบัญชีนักเรียนที่ผูกกับผู้ปกครองนี้' });
      }
      const now = nowFn();
      recordCurfewUnlock(db, studentId, 'parent_button', principal.id, now);
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role ?? null,
        eventType: 'CURFEW_UNLOCKED',
        targetId: studentId,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Parent unlocked curfew for child for ${bangkokDateKey(now)} via parent_button`,
      });
      return res.json({ ok: true, unlockedTonight: true });
    }
  );

  /* ---------- admin settings ---------- */

  const requireAdmin = (req: CurfewRequest, res: Parameters<RequestHandler>[1]): boolean => {
    const role = req.verifiedPrincipal?.role;
    if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
      res.status(403).json({ ok: false, error: 'เฉพาะแอดมินเท่านั้น' });
      return false;
    }
    return true;
  };

  router.get(
    '/admin/curfew/settings',
    requireVerifiedUser({ bypassCache: true }),
    (req: CurfewRequest, res) => {
      if (!requireAdmin(req, res)) return;
      return res.json({ ok: true, settings: getCurfewSettings(db) });
    }
  );

  router.put(
    '/admin/curfew/settings',
    requireVerifiedUser({ bypassCache: true }),
    (req: CurfewRequest, res) => {
      if (!requireAdmin(req, res)) return;
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (typeof body.code === 'string' && body.code !== '' && body.code.trim().length < 4) {
        return res.status(400).json({ ok: false, error: 'รหัสปลดล็อกต้องยาวอย่างน้อย 4 ตัวอักษร' });
      }
      const settings = saveCurfewSettings(db, body, req.verifiedPrincipal!.id, nowFn());
      logAudit({
        actorUserId: req.verifiedPrincipal!.id,
        actorRole: req.verifiedPrincipal!.role ?? null,
        eventType: 'CURFEW_SETTINGS_UPDATED',
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Curfew settings enabled=${settings.enabled} time=${settings.hour}:${settings.minute} adminCodeSet=${settings.adminCodeSet}`,
      });
      return res.json({ ok: true, settings });
    }
  );
}
