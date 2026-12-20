/**
 * Admin Overview + admin tools (server-authoritative).
 *
 * One read model for Admin Center (GET /admin/overview) plus the small
 * write tools the panel needs: curfew unlock-for-tonight, Daily Pretest
 * reset, wallet inspection / bounded economy adjustment, question-bank
 * search + QC review, and the student announcement banner.
 *
 * Auth follows the existing admin settings pattern: every admin route is
 * behind requireVerifiedUser({ bypassCache: true }) and then an explicit
 * ADMIN / SUPER_ADMIN role check. GET /announcement only needs a verified
 * (ACTIVE) account. All writes are audit-logged via the injected logAudit.
 *
 * Definitions used by the overview (documented for the UI):
 * - "Known students" = union of uids from users(role=STUDENT),
 *   user_presence(role=STUDENT), student_grades and today's
 *   daily_pretest_status. Firebase students may not exist in the SQLite
 *   users table, so presence/grade rows keep them counted.
 * - pretestToday.passed/failed count distinct students (passed_at set /
 *   attempted but not passed); attempts sums every attempt;
 *   notDone = known students - passed - failed (clamped at 0).
 * - grades counts the EFFECTIVE grade (auto-promotion applied);
 *   unset = known students with no student_grades row.
 * - questions breakdowns count ALL protected_questions rows (active and
 *   inactive) so bySubject/byStatus/byGrade each sum to total.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, RequestHandler, Router } from 'express';
import { DatabaseSync } from 'node:sqlite';
import {
  bangkokDateKey,
  ensureEconomySchema,
  ensureEconomyWallet,
  getEconomyLevelInfo,
  walletDto,
} from './economyRoutes.ts';
import {
  ensureDailyPretestSchema,
  getDailyPretestSettings,
} from './dailyPretest.ts';
import {
  ensureCurfewSchema,
  getCurfewSettings,
  recordCurfewUnlock,
} from './curfew.ts';
import {
  effectiveGrade,
  ensureGradePlanSchema,
  getP6ExamDate,
  isGradeLevel,
} from './gradePlan.ts';

export interface AdminOverviewDeps {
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

interface AdminRequest extends Request {
  verifiedPrincipal?: { id: string; role?: string; status?: string; displayName?: string };
}

/** Hard bounds for a single admin economy adjustment. */
export const ADMIN_ADJUST_MAX_COINS = 1000;
export const ADMIN_ADJUST_MAX_XP = 1500;
export const ANNOUNCEMENT_MAX_CHARS = 500;

const SUBJECTS = ['math', 'science', 'english', 'thai', 'social', 'aptitude'];
const QC_STATUSES = [
  'DRAFT',
  'AUTO_VALIDATED',
  'REVIEW_REQUIRED',
  'APPROVED',
  'REJECTED',
  'PUBLISHED',
];

/* ============================ schema / helpers ============================ */

export function ensureAnnouncementSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS admin_announcement (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      text TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT
    );
  `);
}

export interface Announcement {
  text: string;
  enabled: boolean;
  updatedAt: number | null;
  updatedBy: string | null;
}

export function getAnnouncement(db: DatabaseSync): Announcement {
  ensureAnnouncementSchema(db);
  const row = db
    .prepare('SELECT text, enabled, updated_at, updated_by FROM admin_announcement WHERE id = 1')
    .get() as
    | { text: string; enabled: number; updated_at: number; updated_by: string | null }
    | undefined;
  if (!row) return { text: '', enabled: false, updatedAt: null, updatedBy: null };
  return {
    text: row.text,
    enabled: Boolean(row.enabled),
    updatedAt: row.updated_at || null,
    updatedBy: row.updated_by,
  };
}

function tableExists(db: DatabaseSync, name: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name) as { name: string } | undefined;
  return Boolean(row);
}

function withTxn<T>(db: DatabaseSync, fn: () => T): T {
  const nested = (db as unknown as { isTransaction?: boolean }).isTransaction === true;
  if (nested) return fn();
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw err;
  }
}

/** Best-effort uid list from an optional table; [] when table/columns absent. */
function optionalUids(db: DatabaseSync, sql: string, binds: Array<string | number> = []): string[] {
  try {
    const rows = db.prepare(sql).all(...binds) as unknown as Array<{ uid: string }>;
    return rows.map((r) => String(r.uid)).filter(Boolean);
  } catch {
    return [];
  }
}

function displayNameMap(db: DatabaseSync): Map<string, string> {
  const map = new Map<string, string>();
  const sources: Array<[string, string]> = [
    ['pvp_player_stats', 'SELECT uid, display_name AS name FROM pvp_player_stats'],
    ['user_presence', 'SELECT user_id AS uid, display_name AS name FROM user_presence'],
    ['users', 'SELECT id AS uid, display_name AS name FROM users'],
  ];
  // Later sources win: users (canonical) overrides presence/stats.
  for (const [table, sql] of sources) {
    if (!tableExists(db, table)) continue;
    try {
      const rows = db.prepare(sql).all() as unknown as Array<{ uid: string; name: string }>;
      for (const r of rows) if (r.name) map.set(String(r.uid), String(r.name));
    } catch {
      /* optional table with unexpected shape */
    }
  }
  return map;
}

let cachedVersion: { version: string; revision: string } | null = null;
function appVersion(): { version: string; revision: string } {
  if (cachedVersion) return cachedVersion;
  let version = '3.3.0';
  let revision = 'rev.08';
  try {
    const pkgRaw = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')
    ) as { version?: string; revision?: string };
    if (pkgRaw.version?.trim()) version = pkgRaw.version.trim();
    if (pkgRaw.revision?.trim()) revision = pkgRaw.revision.trim();
  } catch {
    /* fallback preserved, same as /api/health */
  }
  cachedVersion = { version, revision };
  return cachedVersion;
}

const isoOrNull = (ms: number | null | undefined): string | null =>
  typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null;

/* ============================ question DTO ============================ */

interface QuestionRow {
  id: string;
  code: string;
  subject: string;
  topic: string;
  subtopic: string;
  difficulty: string;
  grade_level: string | null;
  pool: string;
  question_type: string;
  question_text: string;
  choices_json: string;
  correct_index: number;
  explanation: string;
  hint: string;
  active: number;
  qc_status: string;
  source_tag: string | null;
  updated_at: string;
}

const QUESTION_COLUMNS =
  'id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type, ' +
  'question_text, choices_json, correct_index, explanation, hint, active, qc_status, ' +
  'source_tag, updated_at';

function questionDto(row: QuestionRow) {
  let choices: string[] = [];
  try {
    const parsed = JSON.parse(row.choices_json) as unknown;
    if (Array.isArray(parsed)) choices = parsed.map(String);
  } catch {
    choices = [];
  }
  const grade = row.grade_level || 'P6';
  return {
    id: row.id,
    code: row.code,
    subject: row.subject,
    topic: row.topic,
    subtopic: row.subtopic,
    difficulty: row.difficulty,
    grade,
    gradeLevel: grade,
    pool: row.pool,
    questionType: row.question_type,
    stem: row.question_text,
    question: row.question_text,
    choices,
    correctIndex: row.correct_index,
    explanation: row.explanation,
    hint: row.hint,
    active: Boolean(row.active),
    qcStatus: row.qc_status,
    status: row.qc_status,
    sourceTag: row.source_tag,
    updatedAt: row.updated_at,
  };
}

/* ============================ routes ============================ */

export function registerAdminOverviewRoutes(router: Router, deps: AdminOverviewDeps): void {
  const { db, requireVerifiedUser, logAudit, getClientIp } = deps;
  const nowFn = deps.nowFn ?? (() => Date.now());
  ensureDailyPretestSchema(db);
  ensureCurfewSchema(db);
  ensureGradePlanSchema(db);
  ensureEconomySchema(db);
  ensureAnnouncementSchema(db);

  const fail = (
    res: Parameters<RequestHandler>[1],
    status: number,
    error: string,
    code: string
  ) => res.status(status).json({ ok: false, error, code });

  const requireAdmin = (req: AdminRequest, res: Parameters<RequestHandler>[1]): boolean => {
    const principal = req.verifiedPrincipal;
    if (!principal?.id) {
      fail(res, 401, 'กรุณาเข้าสู่ระบบก่อน', 'UNAUTHORIZED');
      return false;
    }
    if (principal.role !== 'ADMIN' && principal.role !== 'SUPER_ADMIN') {
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role ?? null,
        eventType: 'ADMIN_API_DENIED',
        status: 'BLOCKED',
        ipAddress: getClientIp(req),
        detail: `Non-admin role ${principal.role ?? '-'} attempted ${req.method} ${req.path}`,
      });
      fail(res, 403, 'เฉพาะแอดมินเท่านั้น', 'FORBIDDEN');
      return false;
    }
    return true;
  };

  const audit = (
    req: AdminRequest,
    eventType: string,
    targetId: string | null,
    detail: string
  ) =>
    logAudit({
      actorUserId: req.verifiedPrincipal!.id,
      actorRole: req.verifiedPrincipal!.role ?? null,
      eventType,
      targetId,
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail,
    });

  const targetUid = (req: AdminRequest): string => {
    const uid = String(req.params.uid ?? '').trim();
    return uid.length > 0 && uid.length <= 128 && !/[\u0000-\u001f\u007f]/.test(uid) ? uid : '';
  };

  /* ---------------- GET /admin/overview ---------------- */

  router.get(
    '/admin/overview',
    requireVerifiedUser({ bypassCache: true }),
    (req: AdminRequest, res) => {
      if (!requireAdmin(req, res)) return;
      const now = nowFn();
      const dateKey = bangkokDateKey(now);
      const names = displayNameMap(db);

      /* --- known students / grades / pretest --- */
      const gradeRows = db
        .prepare('SELECT uid, grade, base_academic_year FROM student_grades')
        .all() as unknown as Array<{ uid: string; grade: string; base_academic_year: number }>;
      const pretestRows = db
        .prepare(
          'SELECT uid, attempts, passed_at FROM daily_pretest_status WHERE date_key = ?'
        )
        .all(dateKey) as unknown as Array<{
        uid: string;
        attempts: number;
        passed_at: number | null;
      }>;

      const knownStudents = new Set<string>([
        ...optionalUids(db, "SELECT id AS uid FROM users WHERE role = 'STUDENT'"),
        ...optionalUids(db, "SELECT user_id AS uid FROM user_presence WHERE role = 'STUDENT'"),
        ...gradeRows.map((r) => r.uid),
        ...pretestRows.map((r) => r.uid),
      ]);

      const grades = { P4: 0, P5: 0, P6: 0, graduated: 0, unset: 0 };
      for (const r of gradeRows) {
        const g = isGradeLevel(r.grade)
          ? effectiveGrade(r.grade, r.base_academic_year, now)
          : null;
        if (g) grades[g] += 1;
        else grades.graduated += 1;
      }
      grades.unset = Math.max(0, knownStudents.size - gradeRows.length);

      let passed = 0;
      let failed = 0;
      let attempts = 0;
      for (const r of pretestRows) {
        attempts += r.attempts ?? 0;
        if (r.passed_at) passed += 1;
        else if ((r.attempts ?? 0) > 0) failed += 1;
      }
      const pretestToday = {
        passed,
        failed,
        notDone: Math.max(0, knownStudents.size - passed - failed),
        attempts,
      };

      const curfewRow = db
        .prepare('SELECT COUNT(*) AS n FROM curfew_unlocks WHERE date_key = ?')
        .get(dateKey) as { n: number };

      /* --- questions --- */
      const bySubject: Record<string, number> = Object.fromEntries(SUBJECTS.map((s) => [s, 0]));
      const byStatus: Record<string, number> = Object.fromEntries(QC_STATUSES.map((s) => [s, 0]));
      const byGrade: Record<string, number> = { P4: 0, P5: 0, P6: 0 };
      let questionsTotal = 0;
      if (tableExists(db, 'protected_questions')) {
        const totalRow = db.prepare('SELECT COUNT(*) AS n FROM protected_questions').get() as {
          n: number;
        };
        questionsTotal = totalRow.n;
        const group = (sql: string, into: Record<string, number>) => {
          const rows = db.prepare(sql).all() as unknown as Array<{ k: string; n: number }>;
          for (const r of rows) into[r.k || 'P6'] = (into[r.k || 'P6'] ?? 0) + r.n;
        };
        group('SELECT subject AS k, COUNT(*) AS n FROM protected_questions GROUP BY subject', bySubject);
        group('SELECT qc_status AS k, COUNT(*) AS n FROM protected_questions GROUP BY qc_status', byStatus);
        group(
          "SELECT COALESCE(NULLIF(grade_level, ''), 'P6') AS k, COUNT(*) AS n FROM protected_questions GROUP BY k",
          byGrade
        );
      }

      /* --- economy --- */
      const ecoRow = db
        .prepare(
          'SELECT COUNT(*) AS wallets, COALESCE(SUM(coins), 0) AS totalCoins, COALESCE(SUM(xp), 0) AS totalXp FROM economy_wallets'
        )
        .get() as { wallets: number; totalCoins: number; totalXp: number };
      const topRows = db
        .prepare(
          'SELECT uid, coins, xp FROM economy_wallets ORDER BY xp DESC, coins DESC, uid ASC LIMIT 10'
        )
        .all() as unknown as Array<{ uid: string; coins: number; xp: number }>;
      const topLeaderboard = topRows.map((r) => ({
        uid: r.uid,
        userId: r.uid,
        displayName: names.get(r.uid) ?? r.uid,
        coins: r.coins,
        xp: r.xp,
        level: getEconomyLevelInfo(r.xp).level,
      }));

      /* --- recent matches (pvp / arena / bomb, whichever tables exist) --- */
      type RecentMatch = {
        id: string;
        source: 'pvp' | 'arena' | 'bomb';
        mode: string;
        status: string;
        uid: string;
        displayName: string;
        subject: string | null;
        createdAt: string | null;
        createdAtMs: number;
        finishedAt: string | null;
      };
      const recentMatches: RecentMatch[] = [];
      if (tableExists(db, 'pvp_matches')) {
        try {
          const rows = db
            .prepare(
              `SELECT id, mode, status, host_uid, subject, created_at, finished_at
               FROM pvp_matches ORDER BY created_at DESC LIMIT 20`
            )
            .all() as unknown as Array<{
            id: string; mode: string; status: string; host_uid: string;
            subject: string; created_at: number; finished_at: number | null;
          }>;
          for (const r of rows) {
            recentMatches.push({
              id: r.id, source: 'pvp', mode: r.mode, status: r.status,
              uid: r.host_uid, displayName: names.get(r.host_uid) ?? r.host_uid,
              subject: r.subject ?? null,
              createdAt: isoOrNull(r.created_at), createdAtMs: r.created_at ?? 0,
              finishedAt: isoOrNull(r.finished_at),
            });
          }
        } catch { /* optional table shape */ }
      }
      if (tableExists(db, 'arena_runs')) {
        try {
          const rows = db
            .prepare(
              `SELECT id, uid, mode, status, subject_key, created_at, finished_at
               FROM arena_runs ORDER BY created_at DESC LIMIT 20`
            )
            .all() as unknown as Array<{
            id: string; uid: string; mode: string; status: string;
            subject_key: string; created_at: number; finished_at: number | null;
          }>;
          for (const r of rows) {
            recentMatches.push({
              id: r.id, source: 'arena', mode: r.mode, status: r.status,
              uid: r.uid, displayName: names.get(r.uid) ?? r.uid,
              subject: r.subject_key ?? null,
              createdAt: isoOrNull(r.created_at), createdAtMs: r.created_at ?? 0,
              finishedAt: isoOrNull(r.finished_at),
            });
          }
        } catch { /* optional table shape */ }
      }
      if (tableExists(db, 'bomb_runs')) {
        try {
          const rows = db
            .prepare(
              `SELECT id, uid, deck, status, started_at, finished_at
               FROM bomb_runs ORDER BY started_at DESC LIMIT 20`
            )
            .all() as unknown as Array<{
            id: string; uid: string; deck: string; status: string;
            started_at: number; finished_at: number | null;
          }>;
          for (const r of rows) {
            recentMatches.push({
              id: r.id, source: 'bomb', mode: 'bomb', status: r.status,
              uid: r.uid, displayName: names.get(r.uid) ?? r.uid,
              subject: r.deck ?? null,
              createdAt: isoOrNull(r.started_at), createdAtMs: r.started_at ?? 0,
              finishedAt: isoOrNull(r.finished_at),
            });
          }
        } catch { /* optional table shape */ }
      }
      recentMatches.sort((a, b) => b.createdAtMs - a.createdAtMs);

      /* --- flagged answers (PvP too-fast answers + bomb flag audits) --- */
      type Flagged = {
        source: 'pvp' | 'bomb';
        uid: string;
        userId: string;
        displayName: string;
        matchId: string | null;
        mode: string | null;
        questionIndex: number | null;
        responseMs: number | null;
        reason: string;
        detail: string;
        createdAt: string | null;
        createdAtMs: number;
      };
      const flaggedAnswers: Flagged[] = [];
      if (tableExists(db, 'pvp_match_answers')) {
        try {
          const rows = db
            .prepare(
              `SELECT a.match_id, a.uid, a.question_index, a.response_ms, a.answered_at,
                      m.mode AS mode, p.display_name AS display_name
               FROM pvp_match_answers a
               LEFT JOIN pvp_matches m ON m.id = a.match_id
               LEFT JOIN pvp_match_players p ON p.match_id = a.match_id AND p.uid = a.uid
               WHERE a.flagged = 1
               ORDER BY a.answered_at DESC LIMIT 20`
            )
            .all() as unknown as Array<{
            match_id: string; uid: string; question_index: number;
            response_ms: number; answered_at: number;
            mode: string | null; display_name: string | null;
          }>;
          for (const r of rows) {
            flaggedAnswers.push({
              source: 'pvp', uid: r.uid, userId: r.uid,
              displayName: r.display_name ?? names.get(r.uid) ?? r.uid,
              matchId: r.match_id, mode: r.mode ?? null,
              questionIndex: r.question_index, responseMs: r.response_ms,
              reason: 'ตอบเร็วผิดปกติ (<300ms)',
              detail: `PvP answer flagged too-fast responseMs=${r.response_ms} questionIndex=${r.question_index}`,
              createdAt: isoOrNull(r.answered_at), createdAtMs: r.answered_at ?? 0,
            });
          }
        } catch { /* optional table shape */ }
      }
      if (tableExists(db, 'audit_logs')) {
        try {
          const rows = db
            .prepare(
              `SELECT timestamp, actor_user_id, target_id, detail FROM audit_logs
               WHERE event_type = 'BOMB_RUN_ANSWER_FLAGGED'
               ORDER BY timestamp DESC LIMIT 20`
            )
            .all() as unknown as Array<{
            timestamp: string; actor_user_id: string | null;
            target_id: string | null; detail: string;
          }>;
          for (const r of rows) {
            const uid = r.actor_user_id ?? '';
            flaggedAnswers.push({
              source: 'bomb', uid, userId: uid,
              displayName: names.get(uid) ?? uid,
              matchId: r.target_id, mode: 'bomb',
              questionIndex: null, responseMs: null,
              reason: 'ตอบเร็วผิดปกติ (<300ms)',
              detail: r.detail,
              createdAt: r.timestamp,
              createdAtMs: Date.parse(r.timestamp) || 0,
            });
          }
        } catch { /* optional table shape */ }
      }
      flaggedAnswers.sort((a, b) => b.createdAtMs - a.createdAtMs);

      /* --- settings / health --- */
      const announcement = getAnnouncement(db);
      const examDate = getP6ExamDate(db);
      let dbOk = false;
      try {
        db.prepare('SELECT 1 AS one').get();
        dbOk = true;
      } catch {
        dbOk = false;
      }
      const { version, revision } = appVersion();

      return res.json({
        ok: true,
        dateKey,
        generatedAt: new Date(now).toISOString(),
        pretestToday,
        curfewUnlocksToday: curfewRow.n,
        grades,
        questions: { total: questionsTotal, bySubject, byStatus, byGrade },
        economy: {
          wallets: ecoRow.wallets,
          totalCoins: ecoRow.totalCoins,
          totalXp: ecoRow.totalXp,
          topLeaderboard,
        },
        recentMatches: recentMatches.slice(0, 20),
        flaggedAnswers: flaggedAnswers.slice(0, 20),
        settings: {
          pretest: getDailyPretestSettings(db),
          curfew: getCurfewSettings(db),
          examDate,
          p6ExamDate: examDate,
          announcement,
        },
        health: {
          version,
          revision,
          commit:
            process.env.RENDER_GIT_COMMIT ||
            process.env.GITHUB_SHA ||
            process.env.COMMIT_SHA ||
            '',
          geminiConfigured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
          dbOk,
        },
      });
    }
  );

  /* ---------------- per-user tools ---------------- */

  router.post(
    '/admin/users/:uid/curfew-unlock',
    requireVerifiedUser({ bypassCache: true }),
    (req: AdminRequest, res) => {
      if (!requireAdmin(req, res)) return;
      const uid = targetUid(req);
      if (!uid) return fail(res, 400, 'ไม่พบนักเรียน', 'INVALID_UID');
      const now = nowFn();
      recordCurfewUnlock(db, uid, 'admin_button', req.verifiedPrincipal!.id, now);
      audit(
        req,
        'CURFEW_UNLOCKED',
        uid,
        `Admin unlocked curfew for student for ${bangkokDateKey(now)} via admin_button`
      );
      return res.json({
        ok: true,
        uid,
        unlockedTonight: true,
        dateKey: bangkokDateKey(now),
        source: 'admin_button',
      });
    }
  );

  router.post(
    '/admin/users/:uid/pretest-reset',
    requireVerifiedUser({ bypassCache: true }),
    (req: AdminRequest, res) => {
      if (!requireAdmin(req, res)) return;
      const uid = targetUid(req);
      if (!uid) return fail(res, 400, 'ไม่พบนักเรียน', 'INVALID_UID');
      const dateKey = bangkokDateKey(nowFn());
      // Note: the pass-reward ledger row (idempotency daily_pretest:uid:date)
      // is intentionally kept, so re-passing after a reset cannot double-pay.
      const deleted = withTxn(db, () => {
        const status = db
          .prepare('DELETE FROM daily_pretest_status WHERE uid = ? AND date_key = ?')
          .run(uid, dateKey);
        const sessions = db
          .prepare('DELETE FROM daily_pretest_sessions WHERE uid = ? AND date_key = ?')
          .run(uid, dateKey);
        return {
          statusRows: Number(status.changes),
          sessionRows: Number(sessions.changes),
        };
      });
      audit(
        req,
        'DAILY_PRETEST_RESET_BY_ADMIN',
        uid,
        `Admin reset Daily Pretest ${dateKey} statusRows=${deleted.statusRows} sessionRows=${deleted.sessionRows}`
      );
      return res.json({ ok: true, uid, dateKey, deleted });
    }
  );

  router.get(
    '/admin/users/:uid/wallet',
    requireVerifiedUser({ bypassCache: true }),
    (req: AdminRequest, res) => {
      if (!requireAdmin(req, res)) return;
      const uid = targetUid(req);
      if (!uid) return fail(res, 400, 'ไม่พบนักเรียน', 'INVALID_UID');
      // Read-only: viewing an unknown uid must not mint a welcome wallet.
      const row = db.prepare('SELECT * FROM economy_wallets WHERE uid = ?').get(uid) as
        | { uid: string; coins: number; xp: number; legacy_imported_at: number | null; created_at: number; updated_at: number }
        | undefined;
      const wallet = row
        ? walletDto(row)
        : { coins: 0, xp: 0, ...getEconomyLevelInfo(0) };
      const ledgerRows = db
        .prepare(
          'SELECT * FROM economy_ledger WHERE uid = ? ORDER BY created_at DESC, id DESC LIMIT 50'
        )
        .all(uid) as unknown as Array<{
        id: string; source: string; coins_delta: number; xp_delta: number;
        balance_after: number; xp_after: number; meta_json: string | null;
        date_key: string; created_at: number;
      }>;
      return res.json({
        ok: true,
        uid,
        exists: Boolean(row),
        wallet,
        ledger: ledgerRows.map((r) => {
          let meta: unknown = null;
          try {
            meta = r.meta_json ? JSON.parse(r.meta_json) : null;
          } catch {
            meta = null;
          }
          const reason =
            meta && typeof meta === 'object' && typeof (meta as { reason?: unknown }).reason === 'string'
              ? ((meta as { reason: string }).reason)
              : null;
          return {
            id: r.id,
            source: r.source,
            type: r.source,
            reason,
            coinsDelta: r.coins_delta,
            xpDelta: r.xp_delta,
            balanceAfter: r.balance_after,
            xpAfter: r.xp_after,
            meta,
            dateKey: r.date_key,
            createdAt: r.created_at,
          };
        }),
      });
    }
  );

  router.post(
    '/admin/users/:uid/economy-adjust',
    requireVerifiedUser({ bypassCache: true }),
    (req: AdminRequest, res) => {
      if (!requireAdmin(req, res)) return;
      const uid = targetUid(req);
      if (!uid) return fail(res, 400, 'ไม่พบนักเรียน', 'INVALID_UID');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const coins = body.coins === undefined ? 0 : body.coins;
      const xp = body.xp === undefined ? 0 : body.xp;
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      if (!reason) return fail(res, 400, 'กรุณาระบุเหตุผลการปรับยอด', 'REASON_REQUIRED');
      if (reason.length > 300) return fail(res, 400, 'เหตุผลยาวเกิน 300 ตัวอักษร', 'REASON_TOO_LONG');
      if (
        typeof coins !== 'number' || !Number.isInteger(coins) ||
        typeof xp !== 'number' || !Number.isInteger(xp)
      ) {
        return fail(res, 400, 'เหรียญและ XP ต้องเป็นจำนวนเต็ม', 'INVALID_ADJUSTMENT');
      }
      if (Math.abs(coins) > ADMIN_ADJUST_MAX_COINS || Math.abs(xp) > ADMIN_ADJUST_MAX_XP) {
        return fail(
          res,
          400,
          `ปรับได้ครั้งละไม่เกิน ${ADMIN_ADJUST_MAX_COINS} เหรียญ และ ${ADMIN_ADJUST_MAX_XP} XP`,
          'ADJUSTMENT_TOO_LARGE'
        );
      }
      if (coins === 0 && xp === 0) {
        return fail(res, 400, 'กรุณาระบุจำนวนเหรียญหรือ XP ที่จะปรับ', 'INVALID_ADJUSTMENT');
      }

      const now = nowFn();
      const adminUid = req.verifiedPrincipal!.id;
      // Admin corrections bypass the daily earn caps (they are not earnings)
      // and never drive a balance below zero: an over-large deduction is
      // clamped to the current balance and reported via applied*/clamped.
      const outcome = withTxn(db, () => {
        const wallet = ensureEconomyWallet(db, uid, now);
        const appliedCoins = Math.max(coins, -wallet.coins);
        const appliedXp = Math.max(xp, -wallet.xp);
        const nextCoins = wallet.coins + appliedCoins;
        const nextXp = wallet.xp + appliedXp;
        db.prepare('UPDATE economy_wallets SET coins = ?, xp = ?, updated_at = ? WHERE uid = ?')
          .run(nextCoins, nextXp, now, uid);
        const ledgerId = `eco_${crypto.randomUUID()}`;
        db.prepare(
          `INSERT INTO economy_ledger
             (id, uid, idempotency_key, source, coins_delta, xp_delta, balance_after, xp_after, meta_json, date_key, created_at)
           VALUES (?, ?, ?, 'admin_adjust', ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          ledgerId,
          uid,
          `admin_adjust:${crypto.randomUUID()}`,
          appliedCoins,
          appliedXp,
          nextCoins,
          nextXp,
          JSON.stringify({
            reason,
            adminUid,
            requestedCoins: coins,
            requestedXp: xp,
            clamped: appliedCoins !== coins || appliedXp !== xp,
          }),
          bangkokDateKey(now),
          now
        );
        return { appliedCoins, appliedXp, nextCoins, nextXp, ledgerId };
      });

      audit(
        req,
        'ADMIN_ECONOMY_ADJUST',
        uid,
        `Admin adjust coins=${outcome.appliedCoins} (requested ${coins}) xp=${outcome.appliedXp} (requested ${xp}) balance=${outcome.nextCoins}/${outcome.nextXp} reason=${reason}`
      );
      return res.json({
        ok: true,
        uid,
        requestedCoins: coins,
        requestedXp: xp,
        appliedCoins: outcome.appliedCoins,
        appliedXp: outcome.appliedXp,
        clamped: outcome.appliedCoins !== coins || outcome.appliedXp !== xp,
        ledgerId: outcome.ledgerId,
        wallet: walletDto(ensureEconomyWallet(db, uid, now)),
      });
    }
  );

  /* ---------------- question search + review ---------------- */

  router.get(
    '/admin/questions',
    requireVerifiedUser({ bypassCache: true }),
    (req: AdminRequest, res) => {
      if (!requireAdmin(req, res)) return;
      const q = req.query as Record<string, unknown>;
      const search = typeof q.search === 'string' ? q.search.trim().slice(0, 120) : '';
      const subject = typeof q.subject === 'string' ? q.subject.trim() : '';
      const status = typeof q.status === 'string' ? q.status.trim() : '';
      const gradeRaw =
        typeof q.grade === 'string' ? q.grade.trim()
        : typeof q.gradeLevel === 'string' ? q.gradeLevel.trim()
        : '';
      if (subject && !SUBJECTS.includes(subject)) {
        return fail(res, 400, 'วิชาไม่ถูกต้อง', 'INVALID_SUBJECT');
      }
      if (status && !QC_STATUSES.includes(status)) {
        return fail(res, 400, 'สถานะ QC ไม่ถูกต้อง', 'INVALID_STATUS');
      }
      if (gradeRaw && !isGradeLevel(gradeRaw)) {
        return fail(res, 400, 'ระดับชั้นไม่ถูกต้อง (P4/P5/P6)', 'INVALID_GRADE');
      }
      const rawLimit = Number(q.limit ?? 30);
      const limit = Number.isFinite(rawLimit)
        ? Math.max(1, Math.min(100, Math.floor(rawLimit)))
        : 30;
      const rawOffset = Number(q.offset ?? 0);
      const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;

      if (!tableExists(db, 'protected_questions')) {
        return res.json({ ok: true, questions: [], items: [], total: 0, limit, offset });
      }
      const where: string[] = [];
      const binds: Array<string | number> = [];
      if (subject) { where.push('subject = ?'); binds.push(subject); }
      if (status) { where.push('qc_status = ?'); binds.push(status); }
      if (gradeRaw) { where.push('grade_level = ?'); binds.push(gradeRaw); }
      if (search) {
        const kw = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        where.push(
          "(question_text LIKE ? ESCAPE '\\' OR code LIKE ? ESCAPE '\\' OR topic LIKE ? ESCAPE '\\' OR subtopic LIKE ? ESCAPE '\\' OR explanation LIKE ? ESCAPE '\\')"
        );
        binds.push(kw, kw, kw, kw, kw);
      }
      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const totalRow = db
        .prepare(`SELECT COUNT(*) AS n FROM protected_questions ${whereSql}`)
        .get(...binds) as { n: number };
      const rows = db
        .prepare(
          `SELECT ${QUESTION_COLUMNS} FROM protected_questions ${whereSql}
           ORDER BY updated_at DESC, code ASC LIMIT ? OFFSET ?`
        )
        .all(...binds, limit, offset) as unknown as QuestionRow[];
      const questions = rows.map(questionDto);
      return res.json({ ok: true, questions, items: questions, total: totalRow.n, limit, offset });
    }
  );

  router.post(
    '/admin/questions/:id/review',
    requireVerifiedUser({ bypassCache: true }),
    (req: AdminRequest, res) => {
      if (!requireAdmin(req, res)) return;
      const id = String(req.params.id ?? '').trim();
      if (!id || id.length > 128) return fail(res, 400, 'ไม่พบข้อสอบ', 'INVALID_QUESTION_ID');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const action = body.action;
      if (action !== 'approve' && action !== 'reject') {
        return fail(res, 400, 'action ต้องเป็น approve หรือ reject', 'INVALID_ACTION');
      }
      if (!tableExists(db, 'protected_questions')) {
        return fail(res, 404, 'ไม่พบข้อสอบข้อนี้', 'QUESTION_NOT_FOUND');
      }
      const existing = db
        .prepare(`SELECT ${QUESTION_COLUMNS}, qc_notes_json FROM protected_questions WHERE id = ?`)
        .get(id) as unknown as (QuestionRow & { qc_notes_json: string }) | undefined;
      if (!existing) return fail(res, 404, 'ไม่พบข้อสอบข้อนี้', 'QUESTION_NOT_FOUND');

      // Optional edits, validated before anything is written. This is a
      // human QC decision, so it deliberately does not re-run the automated
      // QC validator (admin approve/reject is the final word); only shape
      // and bounds are enforced here.
      const edits =
        body.edits && typeof body.edits === 'object' && !Array.isArray(body.edits)
          ? (body.edits as Record<string, unknown>)
          : {};
      let stem = existing.question_text;
      let choices: string[] | null = null;
      let correctIndex = existing.correct_index;
      let explanation = existing.explanation;
      if (edits.stem !== undefined || edits.question !== undefined) {
        const raw = edits.stem ?? edits.question;
        if (typeof raw !== 'string' || !raw.trim() || raw.trim().length > 4000) {
          return fail(res, 400, 'โจทย์ต้องเป็นข้อความ 1–4000 ตัวอักษร', 'INVALID_EDITS');
        }
        stem = raw.trim();
      }
      if (edits.choices !== undefined) {
        if (
          !Array.isArray(edits.choices) ||
          edits.choices.length !== 4 ||
          edits.choices.some(
            (c) => typeof c !== 'string' || !c.trim() || c.trim().length > 1000
          )
        ) {
          return fail(res, 400, 'ตัวเลือกต้องมี 4 ข้อ ข้อความไม่ว่าง', 'INVALID_EDITS');
        }
        choices = (edits.choices as string[]).map((c) => c.trim());
      }
      if (edits.correctIndex !== undefined) {
        if (
          typeof edits.correctIndex !== 'number' ||
          !Number.isInteger(edits.correctIndex) ||
          edits.correctIndex < 0 ||
          edits.correctIndex > 3
        ) {
          return fail(res, 400, 'correctIndex ต้องเป็น 0–3', 'INVALID_EDITS');
        }
        correctIndex = edits.correctIndex;
      }
      if (edits.explanation !== undefined) {
        if (typeof edits.explanation !== 'string' || edits.explanation.trim().length > 4000) {
          return fail(res, 400, 'คำอธิบายต้องเป็นข้อความไม่เกิน 4000 ตัวอักษร', 'INVALID_EDITS');
        }
        explanation = edits.explanation.trim();
      }

      const qcStatus = action === 'approve' ? 'APPROVED' : 'REJECTED';
      const active = action === 'approve' ? 1 : 0;
      const nowIso = new Date(nowFn()).toISOString();
      let notes: string[] = [];
      try {
        const parsed = JSON.parse(existing.qc_notes_json || '[]') as unknown;
        if (Array.isArray(parsed)) notes = parsed.map(String);
      } catch {
        notes = [];
      }
      notes.unshift(
        `[${nowIso.slice(0, 10)}] Admin ${action} by ${req.verifiedPrincipal!.id}` +
          (Object.keys(edits).length ? ' (with edits)' : '')
      );
      const choicesJson = choices ? JSON.stringify(choices) : existing.choices_json;

      withTxn(db, () => {
        db.prepare(
          `UPDATE protected_questions
           SET question_text = ?, choices_json = ?, correct_index = ?, explanation = ?,
               qc_status = ?, qc_notes_json = ?, active = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          stem, choicesJson, correctIndex, explanation,
          qcStatus, JSON.stringify(notes.slice(0, 20)), active, nowIso, id
        );
      });
      audit(
        req,
        'ADMIN_QUESTION_REVIEWED',
        id,
        `Admin ${action} question ${existing.code} -> ${qcStatus}` +
          (Object.keys(edits).length ? ` edits=${Object.keys(edits).join(',')}` : '')
      );
      const updated = db
        .prepare(`SELECT ${QUESTION_COLUMNS} FROM protected_questions WHERE id = ?`)
        .get(id) as unknown as QuestionRow;
      return res.json({ ok: true, action, question: questionDto(updated) });
    }
  );

  /* ---------------- announcement ---------------- */

  router.get('/announcement', requireVerifiedUser(), (req: AdminRequest, res) => {
    if (!req.verifiedPrincipal?.id) {
      return fail(res, 401, 'กรุณาเข้าสู่ระบบก่อน', 'UNAUTHORIZED');
    }
    const announcement = getAnnouncement(db);
    return res.json({ ok: true, ...announcement });
  });

  router.put(
    '/admin/announcement',
    requireVerifiedUser({ bypassCache: true }),
    (req: AdminRequest, res) => {
      if (!requireAdmin(req, res)) return;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const current = getAnnouncement(db);
      if (body.text !== undefined && typeof body.text !== 'string') {
        return fail(res, 400, 'ข้อความประกาศต้องเป็นข้อความ', 'INVALID_ANNOUNCEMENT');
      }
      if (body.enabled !== undefined && typeof body.enabled !== 'boolean') {
        return fail(res, 400, 'enabled ต้องเป็น true หรือ false', 'INVALID_ANNOUNCEMENT');
      }
      const text = (typeof body.text === 'string' ? body.text : current.text).trim();
      const enabled = typeof body.enabled === 'boolean' ? body.enabled : current.enabled;
      if (text.length > ANNOUNCEMENT_MAX_CHARS) {
        return fail(
          res, 400,
          `ประกาศยาวเกิน ${ANNOUNCEMENT_MAX_CHARS} ตัวอักษร`,
          'ANNOUNCEMENT_TOO_LONG'
        );
      }
      if (enabled && !text) {
        return fail(res, 400, 'กรุณากรอกข้อความประกาศก่อนเปิดแสดง', 'ANNOUNCEMENT_EMPTY');
      }
      const now = nowFn();
      db.prepare(
        `INSERT INTO admin_announcement (id, text, enabled, updated_at, updated_by)
         VALUES (1, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET text = excluded.text, enabled = excluded.enabled,
           updated_at = excluded.updated_at, updated_by = excluded.updated_by`
      ).run(text, enabled ? 1 : 0, now, req.verifiedPrincipal!.id);
      audit(
        req,
        'ADMIN_ANNOUNCEMENT_UPDATED',
        null,
        `Announcement enabled=${enabled} chars=${text.length}`
      );
      return res.json({ ok: true, text, enabled, updatedAt: now, updatedBy: req.verifiedPrincipal!.id });
    }
  );
}
