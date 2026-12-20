/**
 * Practice-game question serving from the main bank (no-repeat cycles).
 *
 * Bomb Defusal used to loop 46 hardcoded true/false statements, so a long
 * run repeated the same items ~5x. This module serves statements converted
 * from the main 4,200-question bank instead:
 *   statement = "<stem> คำตอบคือ “<proposed choice>”"
 * with the correct choice proposed ~50% (true) and a distractor ~50% (false).
 *
 * No-repeat guarantee: every served question id is persisted per user in
 * `practice_seen_questions` (mode+deck scoped) and excluded from later
 * batches — across games, not just within a run — until the eligible pool
 * for that deck is exhausted. On exhaustion the cycle resets (seen rows
 * cleared except the most recent 20, which stay excluded so nothing repeats
 * immediately) and the response flags `cycleReset` so the client can tell
 * the player. Client-sent seenIds (this run) are excluded too.
 *
 * Practice mode grants 0 coins/XP, so the statement truth value and the
 * explanation ride in the batch for instant feedback. correctIndex of the
 * source MCQ is never sent.
 */
import type { Request, RequestHandler, Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { checkDailyPretestGate, dailyPretestBlockedBody } from './dailyPretest.ts';


export interface PracticePrincipal {
  id: string;
  email?: string;
  role?: string;
  status?: string;
}

interface PracticeRequest extends Request {
  verifiedPrincipal?: PracticePrincipal;
}

export interface PracticeGameDeps {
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
}

export type BombDeckKey = 'all' | 'math' | 'science' | 'lang';

export const BOMB_DECK_SUBJECTS: Record<BombDeckKey, string[]> = {
  all: ['math', 'science', 'english', 'thai', 'social', 'aptitude'],
  math: ['math'],
  science: ['science'],
  lang: ['english', 'thai'],
};

export const SUBJECT_LABEL_TH: Record<string, string> = {
  math: 'คณิตศาสตร์',
  science: 'วิทยาศาสตร์',
  english: 'ภาษาอังกฤษ',
  thai: 'ภาษาไทย',
  social: 'สังคมศึกษา',
  aptitude: 'ความถนัดและเหตุผล',
};

const MAX_BATCH = 60;
const MAX_CLIENT_SEEN = 2000;
const KEEP_RECENT_ON_RESET = 20;
const RATE_LIMIT_PER_MIN = 30;

interface BankRow {
  id: string;
  subject: string;
  question_text: string;
  choices_json: string;
  correct_index: number;
  explanation: string;
  illustration_type: string | null;
  illustration_data_json: string | null;
}

export interface BombStatementOut {
  id: string;
  deck: Exclude<BombDeckKey, 'all'> | 'social' | 'aptitude';
  subject: string;
  subjectLabel: string;
  statement: string;
  isTrue: boolean;
  explanationTh: string;
  illustration_type: string;
  illustration_data: Record<string, unknown> | null;
}

/** Choices that make a converted statement ambiguous/awkward. */
const AMBIGUOUS_CHOICE = /ถูกทุกข้อ|ผิดทุกข้อ|ไม่มีข้อใดถูก|ไม่มีข้อถูก|ทุกข้อที่กล่าวมา|all of the above|none of the above/i;
/** Stems that depend on a passage/table not carried into the statement. */
const PASSAGE_DEPENDENT = /จากบทความ|จากข้อความข้างต้น|จากตารางข้างต้น|จากแผนภูมิข้างต้น|อ่านข้อความต่อไปนี้|read the passage|according to the passage/i;

export function isConvertible(row: BankRow): string[] | null {
  const stem = (row.question_text ?? '').trim();
  if (!stem || stem.length > 240) return null;
  if (PASSAGE_DEPENDENT.test(stem)) return null;
  let choices: unknown;
  try {
    choices = JSON.parse(row.choices_json);
  } catch {
    return null;
  }
  if (!Array.isArray(choices) || choices.length !== 4) return null;
  const texts = choices.map((c) => (typeof c === 'string' ? c.trim() : ''));
  if (texts.some((t) => !t || t.length > 90 || AMBIGUOUS_CHOICE.test(t))) return null;
  if (new Set(texts).size !== 4) return null;
  if (!Number.isInteger(row.correct_index) || row.correct_index < 0 || row.correct_index > 3) return null;
  return texts;
}

function sanitizeIllustrationData(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (/correct|answer|solution/i.test(key)) continue;
      clean[key] = value;
    }
    return Object.keys(clean).length > 0 ? clean : null;
  } catch {
    return null;
  }
}

export function buildStatement(
  row: BankRow,
  choices: string[],
  makeTrue: boolean,
  rng: () => number = Math.random
): BombStatementOut {
  const correctText = choices[row.correct_index];
  let proposed = correctText;
  if (!makeTrue) {
    const distractors = choices.filter((_, i) => i !== row.correct_index);
    proposed = distractors[Math.floor(rng() * distractors.length)];
  }
  const stem = row.question_text.trim().replace(/\s+/g, ' ');
  const deck: BombStatementOut['deck'] =
    row.subject === 'math'
      ? 'math'
      : row.subject === 'science'
        ? 'science'
        : row.subject === 'english' || row.subject === 'thai'
          ? 'lang'
          : (row.subject as 'social' | 'aptitude');
  const illustrationType = (row.illustration_type ?? 'none').trim() || 'none';
  const explanation = (row.explanation ?? '').trim();
  return {
    id: row.id,
    deck,
    subject: row.subject,
    subjectLabel: SUBJECT_LABEL_TH[row.subject] ?? row.subject,
    statement: `${stem} — คำตอบคือ “${proposed}”`,
    isTrue: makeTrue,
    explanationTh:
      `${makeTrue ? 'จริง' : 'เท็จ'} — คำตอบที่ถูกต้องคือ “${correctText}”` +
      (explanation ? ` ${explanation}` : ''),
    illustration_type: illustrationType,
    illustration_data:
      illustrationType === 'none' ? null : sanitizeIllustrationData(row.illustration_data_json),
  };
}

export function ensurePracticeSeenTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS practice_seen_questions (
      uid TEXT NOT NULL,
      mode TEXT NOT NULL,
      deck TEXT NOT NULL,
      question_id TEXT NOT NULL,
      seen_at INTEGER NOT NULL,
      PRIMARY KEY (uid, mode, deck, question_id)
    );
    CREATE INDEX IF NOT EXISTS idx_practice_seen_lookup
      ON practice_seen_questions (uid, mode, deck, seen_at);
  `);
}

function candidateRows(
  db: DatabaseSync,
  subjects: string[],
  excludeIds: Set<string>,
  limit: number
): BankRow[] {
  const placeholders = subjects.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT id, subject, question_text, choices_json, correct_index, explanation,
              illustration_type, illustration_data_json
       FROM protected_questions
       WHERE active = 1 AND qc_status != 'REJECTED' AND question_type = 'mcq'
         AND difficulty IN ('BASIC','NORMAL','ADVANCED')
         AND subject IN (${placeholders})
       ORDER BY RANDOM()
       LIMIT ?`
    )
    .all(...subjects, limit) as unknown as BankRow[];
  return rows.filter((r) => !excludeIds.has(r.id));
}

export interface BombBatchResult {
  statements: BombStatementOut[];
  poolSize: number;
  seenInCycle: number;
  cycleReset: boolean;
}

/**
 * Core batch selection (exported for tests). Persists served ids as seen.
 * `rng` is injectable for deterministic tests.
 */
export function serveBombBatch(
  db: DatabaseSync,
  uid: string,
  deck: BombDeckKey,
  count: number,
  clientSeenIds: string[] = [],
  rng: () => number = Math.random,
  opts: { randomTrueFlags?: boolean } = {}
): BombBatchResult {
  ensurePracticeSeenTable(db);
  const subjects = BOMB_DECK_SUBJECTS[deck];
  const want = Math.max(1, Math.min(MAX_BATCH, Math.floor(count) || 30));

  const poolSizeRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM protected_questions
       WHERE active = 1 AND qc_status != 'REJECTED' AND question_type = 'mcq'
         AND difficulty IN ('BASIC','NORMAL','ADVANCED')
         AND subject IN (${subjects.map(() => '?').join(',')})`
    )
    .get(...subjects) as unknown as { cnt: number };
  const poolSize = Number(poolSizeRow?.cnt ?? 0);

  const seenRows = db
    .prepare(
      `SELECT question_id FROM practice_seen_questions
       WHERE uid = ? AND mode = 'bomb' AND deck = ? ORDER BY seen_at DESC`
    )
    .all(uid, deck) as unknown as Array<{ question_id: string }>;
  const serverSeen = new Set(seenRows.map((r) => r.question_id));
  const clientSeen = new Set(clientSeenIds.slice(0, MAX_CLIENT_SEEN));
  const exclude = new Set<string>([...serverSeen, ...clientSeen]);

  const picked: Array<{ row: BankRow; choices: string[] }> = [];
  const pickedIds = new Set<string>();
  const collect = (excludeSet: Set<string>, need: number) => {
    // Over-fetch: some rows fail conversion checks.
    let guard = 0;
    while (need > 0 && guard < 6) {
      guard += 1;
      const rows = candidateRows(db, subjects, excludeSet, Math.max(need * 4, 40));
      let progressed = false;
      for (const row of rows) {
        if (need <= 0) break;
        if (pickedIds.has(row.id)) continue;
        const choices = isConvertible(row);
        if (!choices) continue;
        const illType = (row.illustration_type ?? 'none').trim() || 'none';
        if (illType !== 'none' && !sanitizeIllustrationData(row.illustration_data_json)) continue;
        picked.push({ row, choices });
        pickedIds.add(row.id);
        need -= 1;
        progressed = true;
      }
      if (!progressed) break;
    }
    return need;
  };

  let remaining = collect(exclude, want);
  let cycleReset = false;

  if (remaining > 0 && poolSize > 0) {
    // Eligible pool exhausted for this user/deck: start a new cycle.
    // Keep the most recent ids seen so nothing repeats immediately, and
    // still honour this run's clientSeenIds.
    cycleReset = true;
    const keepRecent = seenRows.slice(0, KEEP_RECENT_ON_RESET).map((r) => r.question_id);
    db.prepare(
      `DELETE FROM practice_seen_questions WHERE uid = ? AND mode = 'bomb' AND deck = ?`
    ).run(uid, deck);
    const now = Date.now();
    const keepStmt = db.prepare(
      `INSERT OR IGNORE INTO practice_seen_questions (uid, mode, deck, question_id, seen_at)
       VALUES (?, 'bomb', ?, ?, ?)`
    );
    keepRecent.forEach((id, i) => keepStmt.run(uid, deck, id, now - (keepRecent.length - i)));
    const resetExclude = new Set<string>([...keepRecent, ...clientSeen, ...pickedIds]);
    remaining = collect(resetExclude, remaining);
  }

  // Balanced true/false: exactly half (rounded) true, order shuffled.
  // Server-scored runs serve one statement at a time, where the balanced
  // split would always be false (floor(1/2) = 0), so they opt into an
  // independent ~50% coin flip per statement instead.
  let flags: boolean[];
  if (opts.randomTrueFlags) {
    flags = picked.map(() => rng() < 0.5);
  } else {
    const trueCount = Math.floor(picked.length / 2);
    flags = picked.map((_, i) => i < trueCount);
    for (let i = flags.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [flags[i], flags[j]] = [flags[j], flags[i]];
    }
  }
  const statements = picked.map((p, i) => buildStatement(p.row, p.choices, flags[i], rng));

  const now = Date.now();
  const insert = db.prepare(
    `INSERT OR REPLACE INTO practice_seen_questions (uid, mode, deck, question_id, seen_at)
     VALUES (?, 'bomb', ?, ?, ?)`
  );
  statements.forEach((s, i) => insert.run(uid, deck, s.id, now + i));

  const seenAfter = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM practice_seen_questions
       WHERE uid = ? AND mode = 'bomb' AND deck = ?`
    )
    .get(uid, deck) as unknown as { cnt: number };

  return {
    statements,
    poolSize,
    seenInCycle: Number(seenAfter?.cnt ?? statements.length),
    cycleReset,
  };
}

export function registerPracticeGameRoutes(router: Router, deps: PracticeGameDeps): void {
  const { db, requireVerifiedUser, logAudit, getClientIp } = deps;
  ensurePracticeSeenTable(db);
  const hits = new Map<string, number[]>();

  router.post('/game/bomb/statements', requireVerifiedUser(), (req: PracticeRequest, res) => {
    const principal = req.verifiedPrincipal;
    if (!principal?.id) {
      return res.status(401).json({ ok: false, error: 'กรุณาเข้าสู่ระบบก่อนเล่น' });
    }
    const now = Date.now();
    const pretestGate = checkDailyPretestGate(db, principal, now);
    if (pretestGate.blocked) {
      return res.status(403).json(dailyPretestBlockedBody(pretestGate.status, pretestGate.curfew, pretestGate.gradePlan));
    }
    const recent = (hits.get(principal.id) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= RATE_LIMIT_PER_MIN) {
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role ?? null,
        eventType: 'PRACTICE_BOMB_RATE_LIMIT',
        status: 'BLOCKED',
        ipAddress: getClientIp(req),
        detail: 'Bomb statement batch rate limit exceeded',
      });
      return res.status(429).json({ ok: false, error: 'เรียกคำถามถี่เกินไป กรุณารอสักครู่' });
    }
    recent.push(now);
    hits.set(principal.id, recent);

    const body = (req.body ?? {}) as { deck?: unknown; count?: unknown; seenIds?: unknown };
    const deck: BombDeckKey =
      body.deck === 'math' || body.deck === 'science' || body.deck === 'lang' || body.deck === 'all'
        ? body.deck
        : 'all';
    const count = typeof body.count === 'number' ? body.count : 30;
    const seenIds = Array.isArray(body.seenIds)
      ? body.seenIds.filter((x): x is string => typeof x === 'string').slice(0, MAX_CLIENT_SEEN)
      : [];

    try {
      const result = serveBombBatch(db, principal.id, deck, count, seenIds);
      if (result.statements.length === 0) {
        return res.status(503).json({
          ok: false,
          error: 'คลังข้อสอบสำหรับเด็คนี้ยังไม่พร้อม กรุณาลองใหม่อีกครั้ง',
        });
      }
      return res.json({ ok: true, deck, ...result });
    } catch (err) {
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role ?? null,
        eventType: 'PRACTICE_BOMB_SERVE_ERROR',
        status: 'FAILURE',
        ipAddress: getClientIp(req),
        detail: err instanceof Error ? err.message : 'unknown error',
      });
      return res.status(500).json({ ok: false, error: 'โหลดคำถามไม่สำเร็จ กรุณาลองใหม่' });
    }
  });
}
