import crypto from 'node:crypto';
import type { Request, RequestHandler, Router } from 'express';
import { DatabaseSync } from 'node:sqlite';
import { bangkokDateKey, grantEconomyReward } from './economyRoutes.ts';
import {
  checkCurfewGate,
  curfewBlockedBody,
  getCurfewStatus,
  type CurfewStatus,
} from './curfew.ts';

/**
 * Daily Pretest gate.
 *
 * Every day each STUDENT should pass a 20-question mixed-subject pretest
 * (>= 14/20, 70%: math 4, english 4, science 3, thai 3, social 3,
 * aptitude 3). Fail = retake a full fresh 20 set (strict). From the gate time (default 18:00 Asia/Bangkok) until passed,
 * starting other exams/practice/game modes is blocked server-side with
 * 403 + code DAILY_PRETEST_REQUIRED. Before the gate time nothing is
 * blocked; admins/parents are exempt; lessons/reading/shop stay open;
 * runs already in progress may finish (only START endpoints check).
 * Retakes draw a fresh set, avoiding yesterday's and the previous
 * attempt's questions when the bank allows.
 */

export const DAILY_PRETEST_DEFAULTS = {
  enabled: true,
  gateHour: 18,
  gateMinute: 0,
  questionCount: 20,
  passCount: 14,
} as const;

export interface DailyPretestSettings {
  enabled: boolean;
  gateHour: number;
  gateMinute: number;
  questionCount: number;
  passCount: number;
}

export interface DailyPretestStatus {
  dateKey: string;
  attempts: number;
  bestScore: number;
  passed: boolean;
  passedAt: number | null;
  lastScore: number | null;
  gateActive: boolean;
  blocked: boolean;
  settings: DailyPretestSettings;
}

interface StatusRow {
  uid: string;
  date_key: string;
  attempts: number;
  best_score: number;
  last_score: number | null;
  passed_at: number | null;
  last_question_ids_json: string;
  updated_at: number;
}

interface SessionRow {
  id: string;
  uid: string;
  date_key: string;
  question_ids_json: string;
  status: 'playing' | 'submitted';
  score: number | null;
  started_at: number;
  submitted_at: number | null;
}

const SUBJECTS = ['math', 'science', 'english', 'thai', 'social', 'aptitude'];
/** Fixed subject distribution for the default 20-question set. */
export const DAILY_PRETEST_DISTRIBUTION: Record<string, number> = {
  math: 4,
  english: 4,
  science: 3,
  thai: 3,
  social: 3,
  aptitude: 3,
};
/** Pass reward (once per Bangkok day, inside global 600/900 caps). */
export const DAILY_PRETEST_PASS_COINS = 30;
export const DAILY_PRETEST_PASS_XP = 45;
/** Extra when passed before the gate time. */
export const DAILY_PRETEST_ONTIME_BONUS_COINS = 10;
export const DAILY_PRETEST_ONTIME_BONUS_XP = 15;
export const SUBJECT_LABEL_TH: Record<string, string> = {
  math: 'คณิตศาสตร์',
  science: 'วิทยาศาสตร์',
  english: 'ภาษาอังกฤษ',
  thai: 'ภาษาไทย',
  social: 'สังคมศึกษา',
  aptitude: 'ความถนัด',
};

export function ensureDailyPretestSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS daily_pretest_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL DEFAULT 1,
      gate_hour INTEGER NOT NULL DEFAULT 18,
      gate_minute INTEGER NOT NULL DEFAULT 0,
      question_count INTEGER NOT NULL DEFAULT 20,
      pass_count INTEGER NOT NULL DEFAULT 14,
      updated_at INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT
    );
    CREATE TABLE IF NOT EXISTS daily_pretest_status (
      uid TEXT NOT NULL,
      date_key TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      best_score INTEGER NOT NULL DEFAULT 0,
      last_score INTEGER,
      passed_at INTEGER,
      last_question_ids_json TEXT NOT NULL DEFAULT '[]',
      updated_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (uid, date_key)
    );
    CREATE TABLE IF NOT EXISTS daily_pretest_sessions (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      date_key TEXT NOT NULL,
      question_ids_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'playing',
      score INTEGER,
      started_at INTEGER NOT NULL,
      submitted_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_daily_pretest_sessions_uid_date
      ON daily_pretest_sessions (uid, date_key, status);
  `);
}

export function getDailyPretestSettings(db: DatabaseSync): DailyPretestSettings {
  ensureDailyPretestSchema(db);
  const row = db
    .prepare('SELECT * FROM daily_pretest_settings WHERE id = 1')
    .get() as
    | {
        enabled: number;
        gate_hour: number;
        gate_minute: number;
        question_count: number;
        pass_count: number;
      }
    | undefined;
  if (!row) return { ...DAILY_PRETEST_DEFAULTS };
  return {
    enabled: Boolean(row.enabled),
    gateHour: row.gate_hour,
    gateMinute: row.gate_minute,
    questionCount: row.question_count,
    passCount: row.pass_count,
  };
}

export function saveDailyPretestSettings(
  db: DatabaseSync,
  input: Partial<DailyPretestSettings>,
  updatedBy: string,
  now: number = Date.now()
): DailyPretestSettings {
  ensureDailyPretestSchema(db);
  const current = getDailyPretestSettings(db);
  const next: DailyPretestSettings = {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : current.enabled,
    gateHour: clampInt(input.gateHour, 0, 23, current.gateHour),
    gateMinute: clampInt(input.gateMinute, 0, 59, current.gateMinute),
    questionCount: clampInt(input.questionCount, 1, 50, current.questionCount),
    passCount: clampInt(input.passCount, 1, 50, current.passCount),
  };
  if (next.passCount > next.questionCount) next.passCount = next.questionCount;
  db.prepare(
    `INSERT INTO daily_pretest_settings
       (id, enabled, gate_hour, gate_minute, question_count, pass_count, updated_at, updated_by)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       enabled = excluded.enabled, gate_hour = excluded.gate_hour,
       gate_minute = excluded.gate_minute, question_count = excluded.question_count,
       pass_count = excluded.pass_count, updated_at = excluded.updated_at,
       updated_by = excluded.updated_by`
  ).run(
    next.enabled ? 1 : 0,
    next.gateHour,
    next.gateMinute,
    next.questionCount,
    next.passCount,
    now,
    updatedBy
  );
  return next;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? Math.floor(value) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/** Minutes since midnight in Asia/Bangkok for a timestamp. */
export function bangkokMinutesOfDay(nowMs: number): number {
  const shifted = new Date(nowMs + 7 * 60 * 60 * 1000);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

function addDaysKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d) + days * 24 * 60 * 60 * 1000);
  return dt.toISOString().slice(0, 10);
}

function getStatusRow(db: DatabaseSync, uid: string, dateKey: string): StatusRow | undefined {
  return db
    .prepare('SELECT * FROM daily_pretest_status WHERE uid = ? AND date_key = ?')
    .get(uid, dateKey) as unknown as StatusRow | undefined;
}

export function getDailyPretestStatus(
  db: DatabaseSync,
  uid: string,
  now: number = Date.now()
): DailyPretestStatus {
  ensureDailyPretestSchema(db);
  const settings = getDailyPretestSettings(db);
  const dateKey = bangkokDateKey(now);
  const row = getStatusRow(db, uid, dateKey);
  const passed = Boolean(row?.passed_at);
  const gateActive =
    settings.enabled &&
    bangkokMinutesOfDay(now) >= settings.gateHour * 60 + settings.gateMinute;
  return {
    dateKey,
    attempts: row?.attempts ?? 0,
    bestScore: row?.best_score ?? 0,
    passed,
    passedAt: row?.passed_at ?? null,
    lastScore: row?.last_score ?? null,
    gateActive,
    blocked: gateActive && !passed,
    settings,
  };
}

export interface DailyPretestGateResult {
  blocked: boolean;
  status: DailyPretestStatus | null;
  /** Set when blocked by weekday curfew instead of the pretest. */
  curfew: CurfewStatus | null;
}

/**
 * Gate check for START endpoints. Only STUDENT accounts are gated;
 * ADMIN/SUPER_ADMIN/PARENT (and principals without a role in tests)
 * are exempt.
 */
export function checkDailyPretestGate(
  db: DatabaseSync,
  principal: { id: string; role?: string } | null | undefined,
  now: number = Date.now()
): DailyPretestGateResult {
  if (!principal?.id || principal.role !== 'STUDENT') {
    return { blocked: false, status: null, curfew: null };
  }
  // Weekday curfew first: unlocked tonight lifts everything; locked
  // curfew blocks even if the pretest is already passed. Daily Pretest
  // itself stays available during curfew (its start is not gated).
  const curfew = checkCurfewGate(db, principal, now);
  if (curfew.unlockedTonight) {
    return { blocked: false, status: getDailyPretestStatus(db, principal.id, now), curfew: curfew.status };
  }
  if (curfew.blocked) {
    return { blocked: true, status: getDailyPretestStatus(db, principal.id, now), curfew: curfew.status };
  }
  const status = getDailyPretestStatus(db, principal.id, now);
  return { blocked: status.blocked, status, curfew: curfew.status };
}

export function dailyPretestBlockedBody(
  status: DailyPretestStatus | null,
  curfew?: CurfewStatus | null
) {
  if (curfew?.blocked) {
    return { ...curfewBlockedBody(curfew), dailyPretest: status };
  }
  const gate = status
    ? `${String(status.settings.gateHour).padStart(2, '0')}:${String(status.settings.gateMinute).padStart(2, '0')}`
    : '18:00';
  return {
    ok: false,
    error: `ถึงเวลาทำ Daily Pretest ประจำวันแล้ว (${gate} น.) กรุณาทำให้ผ่านก่อนจึงจะทำข้อสอบอื่นหรือเล่นเกมได้`,
    code: 'DAILY_PRETEST_REQUIRED',
    dailyPretest: status,
  };
}

/* ============================ question picking ============================ */

interface PretestQuestionRow {
  id: string;
  subject: string;
  question_text: string;
  choices_json: string;
  correct_index: number;
  explanation: string;
  illustration_type: string | null;
  illustration_data_json: string | null;
}

function shuffle<T>(arr: T[], rng: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function subjectQuotas(count: number): Record<string, number> {
  const total = Object.values(DAILY_PRETEST_DISTRIBUTION).reduce((a, b) => a + b, 0);
  const quotas: Record<string, number> = {};
  let assigned = 0;
  const remainders: { subject: string; frac: number }[] = [];
  for (const subject of SUBJECTS) {
    const exact = (DAILY_PRETEST_DISTRIBUTION[subject] / total) * count;
    quotas[subject] = Math.floor(exact);
    assigned += quotas[subject];
    remainders.push({ subject, frac: exact - Math.floor(exact) });
  }
  remainders.sort((a, b) => b.frac - a.frac);
  for (let i = 0; assigned < count && i < remainders.length; i += 1) {
    quotas[remainders[i].subject] += 1;
    assigned += 1;
  }
  return quotas;
}

function pickQuestions(
  db: DatabaseSync,
  count: number,
  excludeIds: Set<string>,
  rng: () => number
): PretestQuestionRow[] {
  const bySubject = new Map<string, PretestQuestionRow[]>();
  for (const subject of SUBJECTS) {
    const rows = db
      .prepare(
        `SELECT id, subject, question_text, choices_json, correct_index, explanation,
                illustration_type, illustration_data_json
         FROM protected_questions
         WHERE subject = ? AND active = 1
         ORDER BY RANDOM() LIMIT 120`
      )
      .all(subject) as unknown as PretestQuestionRow[];
    bySubject.set(subject, shuffle(rows, rng));
  }
  const quotas = subjectQuotas(count);
  const picked: PretestQuestionRow[] = [];
  const used = new Set<string>();
  const takeFrom = (subject: string, preferUnseen: boolean): boolean => {
    const pool = bySubject.get(subject) ?? [];
    const idx = pool.findIndex(
      (q) => !used.has(q.id) && (!preferUnseen || !excludeIds.has(q.id))
    );
    if (idx < 0) return false;
    const [q] = pool.splice(idx, 1);
    used.add(q.id);
    picked.push(q);
    return true;
  };
  // Fill each subject quota first (unseen preferred), then top up from
  // any subject if a quota could not be met.
  for (const preferUnseen of [true, false]) {
    for (const subject of SUBJECTS) {
      let have = picked.filter((q) => q.subject === subject).length;
      while (have < quotas[subject] && takeFrom(subject, preferUnseen)) have += 1;
    }
    if (picked.length >= count) break;
  }
  for (const preferUnseen of [true, false]) {
    let progressed = true;
    while (picked.length < count && progressed) {
      progressed = false;
      for (const subject of shuffle(SUBJECTS, rng)) {
        if (picked.length >= count) break;
        if (takeFrom(subject, preferUnseen)) progressed = true;
      }
    }
    if (picked.length >= count) break;
  }
  return shuffle(picked, rng);
}

function questionDto(q: PretestQuestionRow) {
  let choices: string[] = [];
  try {
    choices = (JSON.parse(q.choices_json) as unknown[]).map(String);
  } catch {
    choices = [];
  }
  let illustrationData: Record<string, unknown> | null = null;
  if (q.illustration_data_json) {
    try {
      const parsed = JSON.parse(q.illustration_data_json) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        illustrationData = parsed as Record<string, unknown>;
      }
    } catch {
      illustrationData = null;
    }
  }
  return {
    id: q.id,
    subject: q.subject,
    subjectLabel: SUBJECT_LABEL_TH[q.subject] ?? q.subject,
    questionText: q.question_text,
    choices,
    illustration_type: q.illustration_type ?? 'none',
    illustration_data: illustrationData,
  };
}

/* ============================ routes ============================ */

export interface DailyPretestDeps {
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
  rng?: () => number;
}

interface PretestRequest extends Request {
  verifiedPrincipal?: { id: string; role?: string; status?: string };
}

export function registerDailyPretestRoutes(router: Router, deps: DailyPretestDeps): void {
  const { db, requireVerifiedUser, logAudit, getClientIp } = deps;
  const nowFn = deps.nowFn ?? (() => Date.now());
  const rng = deps.rng ?? Math.random;
  ensureDailyPretestSchema(db);

  router.get('/daily-pretest/status', requireVerifiedUser(), (req: PretestRequest, res) => {
    const principal = req.verifiedPrincipal;
    if (!principal?.id) return res.status(401).json({ ok: false, error: 'กรุณาเข้าสู่ระบบก่อน' });
    const status = getDailyPretestStatus(db, principal.id, nowFn());
    const curfew = getCurfewStatus(db, principal.id, nowFn());
    return res.json({
      ok: true,
      ...status,
      exempt: principal.role !== 'STUDENT',
      blocked:
        principal.role === 'STUDENT'
          ? !curfew.unlockedTonight && (status.blocked || curfew.blocked)
          : false,
      curfew: {
        ...curfew,
        blocked: principal.role === 'STUDENT' ? curfew.blocked : false,
      },
    });
  });

  router.post('/daily-pretest/start', requireVerifiedUser(), (req: PretestRequest, res) => {
    const principal = req.verifiedPrincipal;
    if (!principal?.id) return res.status(401).json({ ok: false, error: 'กรุณาเข้าสู่ระบบก่อน' });
    const now = nowFn();
    const status = getDailyPretestStatus(db, principal.id, now);
    const { settings, dateKey } = status;

    // Abandon any unfinished attempt from today; retake = fresh set.
    db.prepare(
      `UPDATE daily_pretest_sessions SET status = 'submitted', submitted_at = ?
       WHERE uid = ? AND date_key = ? AND status = 'playing'`
    ).run(now, principal.id, dateKey);

    const exclude = new Set<string>();
    // No-repeat vs the previous 7 days' sets (and today's last attempt)
    // as far as the bank allows; pickQuestions falls back if exhausted.
    const recentRows = db
      .prepare(
        `SELECT last_question_ids_json FROM daily_pretest_status
         WHERE uid = ? AND date_key >= ? AND date_key <= ?`
      )
      .all(principal.id, addDaysKey(dateKey, -7), dateKey) as unknown as {
      last_question_ids_json: string;
    }[];
    for (const row of recentRows) {
      try {
        for (const id of JSON.parse(row.last_question_ids_json) as string[]) exclude.add(id);
      } catch {
        /* ignore */
      }
    }

    const questions = pickQuestions(db, settings.questionCount, exclude, rng);
    if (questions.length === 0) {
      return res.status(503).json({ ok: false, error: 'คลังข้อสอบยังไม่พร้อม กรุณาลองใหม่อีกครั้ง' });
    }
    const sessionId = `dpre_${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO daily_pretest_sessions
         (id, uid, date_key, question_ids_json, status, started_at)
       VALUES (?, ?, ?, ?, 'playing', ?)`
    ).run(sessionId, principal.id, dateKey, JSON.stringify(questions.map((q) => q.id)), now);

    return res.json({
      ok: true,
      sessionId,
      dateKey,
      questions: questions.map(questionDto),
      questionCount: questions.length,
      passCount: settings.passCount,
      status,
    });
  });

  router.post(
    '/daily-pretest/sessions/:id/submit',
    requireVerifiedUser(),
    (req: PretestRequest, res) => {
      const principal = req.verifiedPrincipal;
      if (!principal?.id) return res.status(401).json({ ok: false, error: 'กรุณาเข้าสู่ระบบก่อน' });
      const now = nowFn();
      const session = db
        .prepare('SELECT * FROM daily_pretest_sessions WHERE id = ?')
        .get(String(req.params.id ?? '')) as unknown as SessionRow | undefined;
      if (!session || session.uid !== principal.id) {
        return res.status(404).json({ ok: false, error: 'ไม่พบชุด Daily Pretest นี้', code: 'RUN_NOT_FOUND' });
      }
      if (session.status !== 'playing') {
        return res.status(409).json({ ok: false, error: 'ชุดนี้ส่งคำตอบไปแล้ว กรุณาเริ่มชุดใหม่' });
      }
      const questionIds = JSON.parse(session.question_ids_json) as string[];
      const rawAnswers = (req.body as { answers?: unknown } | undefined)?.answers;
      const answers: Record<string, number> = {};
      if (rawAnswers && typeof rawAnswers === 'object' && !Array.isArray(rawAnswers)) {
        for (const [k, v] of Object.entries(rawAnswers as Record<string, unknown>)) {
          if (typeof v === 'number' && Number.isInteger(v)) answers[k] = v;
        }
      } else if (Array.isArray(rawAnswers)) {
        rawAnswers.forEach((v, i) => {
          if (typeof v === 'number' && Number.isInteger(v) && questionIds[i]) {
            answers[questionIds[i]] = v;
          }
        });
      }

      const placeholders = questionIds.map(() => '?').join(',');
      const rows = db
        .prepare(
          `SELECT id, subject, question_text, choices_json, correct_index, explanation,
                  illustration_type, illustration_data_json
           FROM protected_questions WHERE id IN (${placeholders})`
        )
        .all(...questionIds) as unknown as PretestQuestionRow[];
      const byId = new Map(rows.map((r) => [r.id, r]));
      let score = 0;
      const review = questionIds.map((qid) => {
        const q = byId.get(qid);
        const selected = answers[qid] ?? null;
        const correct = Boolean(q && selected === q.correct_index);
        if (correct) score += 1;
        return {
          id: qid,
          subject: q?.subject ?? '',
          subjectLabel: q ? (SUBJECT_LABEL_TH[q.subject] ?? q.subject) : '',
          questionText: q?.question_text ?? '',
          choices: q ? questionDto(q).choices : [],
          selectedIndex: selected,
          correctIndex: q?.correct_index ?? -1,
          correct,
          explanationTh: q?.explanation ?? '',
        };
      });

      const settings = getDailyPretestSettings(db);
      const passedNow = score >= settings.passCount;
      db.prepare(
        `UPDATE daily_pretest_sessions SET status = 'submitted', score = ?, submitted_at = ?
         WHERE id = ?`
      ).run(score, now, session.id);

      const existing = getStatusRow(db, principal.id, session.date_key);
      const passedAt = existing?.passed_at ?? (passedNow ? now : null);
      db.prepare(
        `INSERT INTO daily_pretest_status
           (uid, date_key, attempts, best_score, last_score, passed_at, last_question_ids_json, updated_at)
         VALUES (?, ?, 1, ?, ?, ?, ?, ?)
         ON CONFLICT(uid, date_key) DO UPDATE SET
           attempts = attempts + 1,
           best_score = MAX(best_score, excluded.best_score),
           last_score = excluded.last_score,
           passed_at = COALESCE(passed_at, excluded.passed_at),
           last_question_ids_json = excluded.last_question_ids_json,
           updated_at = excluded.updated_at`
      ).run(
        principal.id,
        session.date_key,
        score,
        score,
        passedAt,
        JSON.stringify(questionIds),
        now
      );

      // Pass reward once per day (idempotent), inside global caps;
      // on-time bonus when passed before the gate time.
      let reward: { coinsGranted: number; xpGranted: number; onTimeBonus: boolean } | null = null;
      if (passedNow && !existing?.passed_at) {
        const onTime =
          bangkokMinutesOfDay(now) < settings.gateHour * 60 + settings.gateMinute;
        const grant = grantEconomyReward(db, {
          uid: principal.id,
          coins: DAILY_PRETEST_PASS_COINS + (onTime ? DAILY_PRETEST_ONTIME_BONUS_COINS : 0),
          xp: DAILY_PRETEST_PASS_XP + (onTime ? DAILY_PRETEST_ONTIME_BONUS_XP : 0),
          source: 'daily_pretest',
          idempotencyKey: `daily_pretest:${principal.id}:${session.date_key}`,
          meta: { dateKey: session.date_key, score, onTimeBonus: onTime ? 1 : 0 },
          now,
          audit: logAudit,
          actorRole: principal.role ?? null,
          ipAddress: getClientIp(req),
        });
        reward = {
          coinsGranted: grant.grantedCoins,
          xpGranted: grant.grantedXp,
          onTimeBonus: onTime,
        };
      }

      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role ?? null,
        eventType: 'DAILY_PRETEST_SUBMITTED',
        targetId: session.id,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Daily Pretest ${session.date_key} score=${score}/${questionIds.length} passed=${passedNow}`,
      });

      const status = getDailyPretestStatus(db, principal.id, now);
      return res.json({
        ok: true,
        score,
        questionCount: questionIds.length,
        passCount: settings.passCount,
        passed: passedNow,
        reward,
        review,
        status: { ...status, blocked: principal.role === 'STUDENT' ? status.blocked : false },
      });
    }
  );

  /* ---------- admin settings ---------- */

  const requireAdmin = (req: PretestRequest, res: Parameters<RequestHandler>[1]): boolean => {
    const role = req.verifiedPrincipal?.role;
    if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
      res.status(403).json({ ok: false, error: 'เฉพาะแอดมินเท่านั้น' });
      return false;
    }
    return true;
  };

  router.get(
    '/admin/daily-pretest/settings',
    requireVerifiedUser({ bypassCache: true }),
    (req: PretestRequest, res) => {
      if (!requireAdmin(req, res)) return;
      return res.json({ ok: true, settings: getDailyPretestSettings(db) });
    }
  );

  router.put(
    '/admin/daily-pretest/settings',
    requireVerifiedUser({ bypassCache: true }),
    (req: PretestRequest, res) => {
      if (!requireAdmin(req, res)) return;
      const settings = saveDailyPretestSettings(
        db,
        (req.body ?? {}) as Partial<DailyPretestSettings>,
        req.verifiedPrincipal!.id,
        nowFn()
      );
      logAudit({
        actorUserId: req.verifiedPrincipal!.id,
        actorRole: req.verifiedPrincipal!.role ?? null,
        eventType: 'DAILY_PRETEST_SETTINGS_UPDATED',
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Daily Pretest settings ${JSON.stringify(settings)}`,
      });
      return res.json({ ok: true, settings });
    }
  );
}
