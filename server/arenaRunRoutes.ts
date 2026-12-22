/**
 * Server-scored arena runs: Boss / Speed Blitz / Tower / Match Blitz.
 *
 * The server owns question selection (main bank, no-repeat cycles via
 * practice_seen_questions), answer checking, all timers/deadlines, boss HP,
 * hearts, combo, tower floors/multiplier, match board + pair ids, scoring
 * and rewards. correctIndex/explanation/hint never leave this module except
 * the single answered question's reveal (hint only via the hint powerup),
 * and match cards never carry pairId.
 *
 * Rewards go through grantEconomyReward (global caps 600 coins / 900 XP per
 * Bangkok day). Per-source daily sub-caps and diminishing returns are
 * computed here from economy_ledger (source + date_key) and clamped before
 * the grant, so economyRoutes needs no arena-specific columns.
 *
 * Powerups consume the server arena inventory (economy_inventory
 * item_type='arena_powerup': fiftyFifty / heartTimeBoost / hintRadar)
 * transactionally with an idempotent ledger row, mirroring
 * consumeMatchPowerup (which is match-scoped to item_type='powerup'
 * fifty/extraTime and therefore not reusable for arena inventory).
 */
import crypto from 'node:crypto';
import type { Request, RequestHandler, Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  bangkokDateKey,
  ensureEconomySchema,
  ensureEconomyWallet,
  grantEconomyReward,
  walletDto,
  weekendCoinMultiplier,
} from './economyRoutes.ts';
import { ARENA_MATCH_DECKS } from './arenaMatchDecks.ts';
import { checkDailyPretestGate, dailyPretestBlockedBody } from './dailyPretest.ts';
import { recordGameEvent } from './gameExpansion.ts';


export interface ArenaPrincipal {
  id: string;
  email?: string;
  displayName?: string;
  role?: string;
  status?: string;
}

interface ArenaRequest extends Request {
  verifiedPrincipal?: ArenaPrincipal;
}

export interface ArenaAuditParams {
  actorUserId?: string | null;
  actorRole?: string | null;
  eventType: string;
  targetId?: string | null;
  status: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
  ipAddress?: string;
  detail: string;
}

export interface ArenaRunDeps {
  db: DatabaseSync;
  requireVerifiedUser: (opts?: { bypassCache?: boolean }) => RequestHandler;
  logAudit: (params: ArenaAuditParams) => void;
  getClientIp: (req: Request) => string;
  /** Injectable clock for tests. */
  nowFn?: () => number;
  /** Injectable RNG for tests (shuffle / fifty elimination). */
  rng?: () => number;
}

export type ArenaMode = 'boss' | 'blitz' | 'tower' | 'match';

export const ARENA_MODE_RULES: Record<
  ArenaMode,
  { source: string; maxCoinsPerRun: number; maxXpPerRun: number; dailySourceCap: number; flatCoins: number; flatXp: number }
> = {
  boss: { source: 'arena_boss', maxCoinsPerRun: 50, maxXpPerRun: 75, dailySourceCap: 150, flatCoins: 10, flatXp: 15 },
  blitz: { source: 'arena_blitz', maxCoinsPerRun: 40, maxXpPerRun: 60, dailySourceCap: 120, flatCoins: 8, flatXp: 12 },
  tower: { source: 'arena_tower', maxCoinsPerRun: 60, maxXpPerRun: 90, dailySourceCap: 180, flatCoins: 10, flatXp: 15 },
  match: { source: 'arena_match', maxCoinsPerRun: 40, maxXpPerRun: 60, dailySourceCap: 120, flatCoins: 8, flatXp: 12 },
};

/** Mirrors client ARENA_BOSSES (src/lib/gameArenaEngine.ts). */
export const ARENA_BOSS_CONFIGS: Record<
  string,
  { subjects: string[]; questionCount: number; maxHp: number; gradeLevel?: string }
> = {
  'boss-onet-guardian': { subjects: ['math', 'thai', 'science', 'english'], questionCount: 12, maxHp: 120, gradeLevel: 'P6' },
  'boss-math-dragon': { subjects: ['math'], questionCount: 10, maxHp: 100 },
  'boss-science-octopus': { subjects: ['science'], questionCount: 10, maxHp: 100 },
  'boss-thai-knight': { subjects: ['thai'], questionCount: 10, maxHp: 100 },
  'boss-english-captain': { subjects: ['english'], questionCount: 10, maxHp: 100 },
  'boss-m1-grand': {
    subjects: ['math', 'science', 'english', 'thai', 'social', 'aptitude'],
    questionCount: 15,
    maxHp: 150,
  },
};

const ALL_SUBJECTS = ['math', 'science', 'english', 'thai', 'social', 'aptitude'];
const ONET_SUBJECTS = ['math', 'thai', 'science', 'english'];
const SUBJECT_LABEL_TH: Record<string, string> = {
  math: 'คณิตศาสตร์',
  science: 'วิทยาศาสตร์',
  english: 'ภาษาอังกฤษ',
  thai: 'ภาษาไทย',
  social: 'สังคมศึกษา',
  aptitude: 'ความถนัดและเหตุผล',
};

const FLAG_MS = 300;
const SPEED_CRIT_MS = 10_000;
const GRACE_MS = 2_000;
const IDLE_ABANDON_MS = 30 * 60_000;
const KEEP_RECENT_ON_RESET = 20;
const BLITZ_SECONDS = 60;
const BLITZ_COMBO_BONUS_SEC = 5;
const MATCH_SECONDS = 45;
const MATCH_WAVE_PAIRS = 6;
const MATCH_WAVE_BONUS_SEC = 8;
const MATCH_MISMATCH_PENALTY_SEC = 2;
const HEART_BOOST_BLITZ_SEC = 15;
const START_RATE_PER_MIN = 30;
const ACTION_RATE_PER_MIN = 300;

const ILLUSTRATION_TYPES = new Set([
  'geometry',
  'bar_model',
  'fraction_number_line',
  'science_experiment',
  'circuit',
  'human_body',
  'chart_table',
  'map_timeline',
  'english_scene',
  'thai_reading',
  'aptitude_pattern',
]);

/** Stems that depend on a passage/table not carried with the question. */
const PASSAGE_DEPENDENT =
  /จากบทความ|จากข้อความข้างต้น|จากตารางข้างต้น|จากแผนภูมิข้างต้น|อ่านข้อความต่อไปนี้|read the passage|according to the passage/i;

/* ============================ pure reward math ============================ */

function accuracyBonus(accuracy: number, tiers: [number, number, number]): number {
  if (accuracy >= 0.9) return tiers[0];
  if (accuracy >= 0.7) return tiers[1];
  if (accuracy >= 0.5) return tiers[2];
  return 0;
}

export interface ArenaRunStats {
  correct: number;
  answered: number;
  maxCombo: number;
  flagged: number;
  durationSec: number;
  victory: boolean;
  floorsCleared: number;
  multiplier: number;
  pairsMatched: number;
  wavesCleared: number;
}

export interface ArenaRewardComputation {
  coins: number;
  xp: number;
  eligible: boolean;
  ineligibleReasonsTh: string[];
}

/** Per-run formula + eligibility, before diminishing / daily caps. */
export function computeArenaReward(mode: ArenaMode, s: ArenaRunStats): ArenaRewardComputation {
  const rules = ARENA_MODE_RULES[mode];
  const accuracy = s.answered > 0 ? s.correct / s.answered : 0;
  const coinAcc = accuracyBonus(accuracy, [10, 6, 3]);
  const xpAcc = accuracyBonus(accuracy, [15, 10, 5]);
  const reasons: string[] = [];
  let coins = 0;
  let xp = 0;

  if (s.flagged >= 3) reasons.push('ตอบเร็วผิดปกติตั้งแต่ 3 ครั้งขึ้นไป');

  if (mode === 'boss') {
    if (s.answered < 5) reasons.push('ตอบไม่ครบ 5 ข้อ');
    if (s.durationSec < 20) reasons.push('ใช้เวลาน้อยกว่า 20 วินาที');
    coins = Math.min(rules.maxCoinsPerRun, s.correct * 3 + (s.victory ? 15 : 0) + coinAcc + Math.min(5, s.maxCombo));
    xp = Math.min(rules.maxXpPerRun, s.correct * 4 + (s.victory ? 20 : 0) + xpAcc);
  } else if (mode === 'blitz') {
    if (s.correct < 3) reasons.push('ตอบถูกน้อยกว่า 3 ข้อ');
    if (s.durationSec < 20) reasons.push('เล่นน้อยกว่า 20 วินาที');
    coins = Math.min(rules.maxCoinsPerRun, s.correct * 2 + coinAcc + Math.min(5, s.maxCombo));
    xp = Math.min(rules.maxXpPerRun, s.correct * 3 + xpAcc);
  } else if (mode === 'tower') {
    if (s.floorsCleared < 3) reasons.push('ผ่านน้อยกว่า 3 ชั้น');
    if (s.durationSec < 20) reasons.push('ใช้เวลาน้อยกว่า 20 วินาที');
    coins = Math.min(
      rules.maxCoinsPerRun,
      Math.round((s.floorsCleared * 3 + coinAcc + Math.min(10, s.maxCombo)) * s.multiplier)
    );
    xp = Math.min(rules.maxXpPerRun, Math.round((s.floorsCleared * 4 + xpAcc) * s.multiplier));
  } else {
    if (s.pairsMatched < 4) reasons.push('จับคู่ถูกน้อยกว่า 4 คู่');
    coins = Math.min(rules.maxCoinsPerRun, s.pairsMatched * 2 + Math.min(10, s.wavesCleared * 3) + Math.min(5, s.maxCombo));
    xp = Math.min(rules.maxXpPerRun, s.pairsMatched * 3 + s.wavesCleared * 5);
  }

  return { coins, xp, eligible: reasons.length === 0, ineligibleReasonsTh: reasons };
}

/**
 * Diminishing by prior rewarded runs today for the same source:
 * runs 1-3 full, 4-6 half (floor), 7+ flat (never above the formula).
 */
export function applyArenaDiminishing(
  mode: ArenaMode,
  coins: number,
  xp: number,
  priorRewardedRunsToday: number
): { coins: number; xp: number; runNumber: number; tier: 'full' | 'half' | 'flat' } {
  const runNumber = priorRewardedRunsToday + 1;
  const rules = ARENA_MODE_RULES[mode];
  if (runNumber <= 3) return { coins, xp, runNumber, tier: 'full' };
  if (runNumber <= 6) {
    return { coins: Math.floor(coins / 2), xp: Math.floor(xp / 2), runNumber, tier: 'half' };
  }
  return {
    coins: Math.min(coins, rules.flatCoins),
    xp: Math.min(xp, rules.flatXp),
    runNumber,
    tier: 'flat',
  };
}

/* ============================ schema / state ============================ */

export function ensureArenaSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS arena_runs (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      mode TEXT NOT NULL,
      boss_id TEXT,
      subject_key TEXT NOT NULL,
      deck_id TEXT,
      status TEXT NOT NULL,
      state_json TEXT NOT NULL,
      current_question_json TEXT,
      pending_question_json TEXT,
      question_started_at INTEGER,
      deadline_at INTEGER,
      started_at INTEGER NOT NULL,
      last_activity_at INTEGER NOT NULL,
      finished_at INTEGER,
      summary_json TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_arena_runs_uid_mode_status
      ON arena_runs (uid, mode, status);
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
  // Runs live in SQLite (survive process restarts on the same disk), but
  // finished/abandoned rows are only needed for idempotent finish/reward
  // audit — prune after 7 days so the table cannot grow without bound.
  try {
    db.prepare(
      `DELETE FROM arena_runs
       WHERE status != 'playing'
         AND COALESCE(finished_at, last_activity_at) < ?`
    ).run(Date.now() - 7 * 24 * 60 * 60 * 1000);
  } catch {
    /* best-effort cleanup */
  }
}

interface ArenaQuestionSnapshot {
  id: string;
  subject: string;
  questionText: string;
  choices: string[];
  correctIndex: number;
  explanation: string;
  hint: string;
  illustration_type: string;
  illustration_data: Record<string, unknown> | null;
}

interface ArenaCard {
  cardId: string;
  pairId: string;
  side: 'left' | 'right';
  text: string;
  categoryTag: string;
  matched: boolean;
}

interface ArenaState {
  correct: number;
  answered: number;
  combo: number;
  maxCombo: number;
  flagged: number;
  hearts: number;
  bossHp: number | null;
  maxHp: number | null;
  questionLimit: number | null;
  floor: number;
  floorsCleared: number;
  multiplier: number;
  milestonePending: boolean;
  score: number;
  pairsMatched: number;
  wavesCleared: number;
  attempts: number;
  mismatches: number;
  victory: boolean;
  poolSize: number;
  seenInCycle: number;
  cycleReset: boolean;
  powerupsUsed: { fifty: boolean; hint: boolean; heart: boolean };
  cards: ArenaCard[];
  /** Next wave pre-dealt (and pre-sent to the client) so wave transitions need no extra round-trip. */
  nextCards: ArenaCard[];
  deckQueue: string[];
  lastResolveAt: number | null;
  lastClientAttemptAt: number | null;
}

interface ArenaRunRow {
  id: string;
  uid: string;
  mode: ArenaMode;
  boss_id: string | null;
  subject_key: string;
  deck_id: string | null;
  status: 'playing' | 'finished' | 'abandoned';
  state_json: string;
  current_question_json: string | null;
  pending_question_json: string | null;
  question_started_at: number | null;
  deadline_at: number | null;
  started_at: number;
  last_activity_at: number;
  finished_at: number | null;
  summary_json: string | null;
  created_at: number;
}

function freshState(): ArenaState {
  return {
    correct: 0,
    answered: 0,
    combo: 0,
    maxCombo: 0,
    flagged: 0,
    hearts: 3,
    bossHp: null,
    maxHp: null,
    questionLimit: null,
    floor: 1,
    floorsCleared: 0,
    multiplier: 1,
    milestonePending: false,
    score: 0,
    pairsMatched: 0,
    wavesCleared: 0,
    attempts: 0,
    mismatches: 0,
    victory: false,
    poolSize: 0,
    seenInCycle: 0,
    cycleReset: false,
    powerupsUsed: { fifty: false, hint: false, heart: false },
    cards: [],
    nextCards: [],
    deckQueue: [],
    lastResolveAt: null,
    lastClientAttemptAt: null,
  };
}

function sanitizeIllustrationData(raw: string | null): Record<string, unknown> | null {
  if (!raw || raw.length > 20000) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(strip);
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
        if (/correct|answer|explanation|solution|accepted|hint/i.test(key)) continue;
        out[key] = strip(v);
      }
      return out;
    }
    return value;
  };
  return strip(parsed) as Record<string, unknown>;
}

function questionDto(q: ArenaQuestionSnapshot | null) {
  if (!q) return null;
  return {
    id: q.id,
    subject: q.subject,
    subjectLabel: SUBJECT_LABEL_TH[q.subject] ?? q.subject,
    questionText: q.questionText,
    choices: q.choices,
    illustration_type: q.illustration_type,
    illustration_data: q.illustration_data,
  };
}

function cardsDto(cards: ArenaCard[]) {
  return cards.map((c) => ({
    cardId: c.cardId,
    side: c.side,
    text: c.text,
    categoryTag: c.categoryTag,
    matched: c.matched,
  }));
}

/* ============================ routes ============================ */

export function registerArenaRunRoutes(router: Router, deps: ArenaRunDeps): void {
  const { db, requireVerifiedUser, logAudit, getClientIp } = deps;
  const nowFn = deps.nowFn ?? (() => Date.now());
  const rng = deps.rng ?? Math.random;
  ensureArenaSchema(db);
  ensureEconomySchema(db);

  const hits = new Map<string, number[]>();
  const rateLimited = (uid: string, bucket: string, limit: number, now: number): boolean => {
    const key = `${bucket}:${uid}`;
    const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= limit) {
      hits.set(key, recent);
      return true;
    }
    recent.push(now);
    hits.set(key, recent);
    return false;
  };

  const shuffle = <T,>(arr: T[]): T[] => {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };

  const parseState = (run: ArenaRunRow): ArenaState => ({
    ...freshState(),
    ...(JSON.parse(run.state_json) as Partial<ArenaState>),
  });
  const parseQuestion = (raw: string | null): ArenaQuestionSnapshot | null =>
    raw ? (JSON.parse(raw) as ArenaQuestionSnapshot) : null;

  const saveRun = (
    run: ArenaRunRow,
    state: ArenaState,
    patch: Partial<{
      status: ArenaRunRow['status'];
      current: ArenaQuestionSnapshot | null;
      pending: ArenaQuestionSnapshot | null;
      questionStartedAt: number | null;
      deadlineAt: number | null;
      finishedAt: number | null;
      summary: Record<string, unknown> | null;
    }>,
    now: number
  ): ArenaRunRow => {
    const next: ArenaRunRow = {
      ...run,
      status: patch.status ?? run.status,
      state_json: JSON.stringify(state),
      current_question_json:
        patch.current !== undefined
          ? patch.current
            ? JSON.stringify(patch.current)
            : null
          : run.current_question_json,
      pending_question_json:
        patch.pending !== undefined
          ? patch.pending
            ? JSON.stringify(patch.pending)
            : null
          : run.pending_question_json,
      question_started_at:
        patch.questionStartedAt !== undefined ? patch.questionStartedAt : run.question_started_at,
      deadline_at: patch.deadlineAt !== undefined ? patch.deadlineAt : run.deadline_at,
      last_activity_at: now,
      finished_at: patch.finishedAt !== undefined ? patch.finishedAt : run.finished_at,
      summary_json:
        patch.summary !== undefined
          ? patch.summary
            ? JSON.stringify(patch.summary)
            : null
          : run.summary_json,
    };
    db.prepare(
      `UPDATE arena_runs SET status = ?, state_json = ?, current_question_json = ?,
         pending_question_json = ?, question_started_at = ?, deadline_at = ?,
         last_activity_at = ?, finished_at = ?, summary_json = ?
       WHERE id = ?`
    ).run(
      next.status,
      next.state_json,
      next.current_question_json,
      next.pending_question_json,
      next.question_started_at,
      next.deadline_at,
      next.last_activity_at,
      next.finished_at,
      next.summary_json,
      next.id
    );
    return next;
  };

  const stateDto = (run: ArenaRunRow, state: ArenaState, now: number) => ({
    bossHp: state.bossHp,
    maxHp: state.maxHp,
    hearts: state.hearts,
    combo: state.combo,
    maxCombo: state.maxCombo,
    correct: state.correct,
    answered: state.answered,
    flagged: state.flagged,
    floor: state.floor,
    floorsCleared: state.floorsCleared,
    multiplier: state.multiplier,
    milestonePending: state.milestonePending,
    score: state.score,
    pairsMatched: state.pairsMatched,
    wavesCleared: state.wavesCleared,
    attempts: state.attempts,
    questionLimit: state.questionLimit,
    victory: state.victory,
    deadlineAt: run.deadline_at,
    timeLeftSec:
      run.deadline_at === null ? null : Math.max(0, Math.ceil((run.deadline_at - now) / 1000)),
    powerupsUsed: state.powerupsUsed,
  });

  /* ---------- question picking with no-repeat cycles ---------- */

  interface BankRow {
    id: string;
    subject: string;
    question_text: string;
    choices_json: string;
    correct_index: number;
    explanation: string;
    hint: string | null;
    illustration_type: string | null;
    illustration_data_json: string | null;
  }

  const subjectFilterFor = (
    mode: ArenaMode,
    bossId: string | null,
    subjectKey: string
  ): { subjects: string[]; gradeLevel: string | null } => {
    if (mode === 'boss' && bossId && ARENA_BOSS_CONFIGS[bossId]) {
      const cfg = ARENA_BOSS_CONFIGS[bossId];
      return { subjects: cfg.subjects, gradeLevel: cfg.gradeLevel ?? null };
    }
    if (subjectKey === 'onet') return { subjects: ONET_SUBJECTS, gradeLevel: 'P6' };
    if (subjectKey === 'all') return { subjects: ALL_SUBJECTS, gradeLevel: null };
    return { subjects: [subjectKey], gradeLevel: null };
  };

  const poolCount = (subjects: string[], gradeLevel: string | null): number => {
    const gradeClause = gradeLevel ? ' AND grade_level = ?' : '';
    const binds: Array<string | number> = gradeLevel ? [...subjects, gradeLevel] : [...subjects];
    const row = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM protected_questions
         WHERE active = 1 AND qc_status != 'REJECTED' AND question_type = 'mcq'
           AND difficulty IN ('BASIC','NORMAL','ADVANCED')
           AND subject IN (${subjects.map(() => '?').join(',')})${gradeClause}`
      )
      .get(...binds) as unknown as { cnt: number };
    return Number(row?.cnt ?? 0);
  };

  const toSnapshot = (row: BankRow): ArenaQuestionSnapshot | null => {
    const stem = (row.question_text ?? '').trim();
    if (!stem || PASSAGE_DEPENDENT.test(stem)) return null;
    let choices: unknown;
    try {
      choices = JSON.parse(row.choices_json);
    } catch {
      return null;
    }
    if (
      !Array.isArray(choices) ||
      choices.length !== 4 ||
      choices.some((c) => typeof c !== 'string' || !c.trim()) ||
      new Set(choices.map((c) => (c as string).trim())).size !== 4 ||
      !Number.isInteger(row.correct_index) ||
      row.correct_index < 0 ||
      row.correct_index > 3
    ) {
      return null;
    }
    const rawType = (row.illustration_type ?? 'none').trim() || 'none';
    if (rawType !== 'none' && !ILLUSTRATION_TYPES.has(rawType)) return null;
    const illustrationData =
      rawType === 'none' ? null : sanitizeIllustrationData(row.illustration_data_json);
    if (rawType !== 'none' && !illustrationData) return null;
    return {
      id: row.id,
      subject: row.subject,
      questionText: stem,
      choices: choices as string[],
      correctIndex: row.correct_index,
      explanation: row.explanation ?? '',
      hint: (row.hint ?? '').trim(),
      illustration_type: rawType,
      illustration_data: illustrationData,
    };
  };

  /**
   * Pick one unseen question for uid+mode+subjectKey and mark it seen.
   * On pool exhaustion the cycle resets keeping the most recent 20 seen.
   */
  const pickQuestion = (
    uid: string,
    mode: ArenaMode,
    bossId: string | null,
    subjectKey: string,
    excludeIds: Set<string>,
    now: number
  ): { question: ArenaQuestionSnapshot; poolSize: number; seenInCycle: number; cycleReset: boolean } | null => {
    const seenMode = `arena_${mode}`;
    let { subjects, gradeLevel } = subjectFilterFor(mode, bossId, subjectKey);
    let poolSize = poolCount(subjects, gradeLevel);
    if (poolSize === 0 && gradeLevel) {
      // Grade-filtered pool empty (e.g. bank not tagged P6): fall back to subjects only.
      gradeLevel = null;
      poolSize = poolCount(subjects, null);
    }
    if (poolSize === 0) return null;

    const seenRows = db
      .prepare(
        `SELECT question_id FROM practice_seen_questions
         WHERE uid = ? AND mode = ? AND deck = ? ORDER BY seen_at DESC`
      )
      .all(uid, seenMode, subjectKey) as unknown as Array<{ question_id: string }>;

    const tryPick = (exclude: Set<string>): ArenaQuestionSnapshot | null => {
      const gradeClause = gradeLevel ? ' AND grade_level = ?' : '';
      const binds: Array<string | number> = gradeLevel
        ? [...subjects, gradeLevel, 120]
        : [...subjects, 120];
      const rows = db
        .prepare(
          `SELECT id, subject, question_text, choices_json, correct_index, explanation, hint,
                  illustration_type, illustration_data_json
           FROM protected_questions
           WHERE active = 1 AND qc_status != 'REJECTED' AND question_type = 'mcq'
             AND difficulty IN ('BASIC','NORMAL','ADVANCED')
             AND subject IN (${subjects.map(() => '?').join(',')})${gradeClause}
           ORDER BY RANDOM() LIMIT ?`
        )
        .all(...binds) as unknown as BankRow[];
      for (const row of rows) {
        if (exclude.has(row.id)) continue;
        const snap = toSnapshot(row);
        if (snap) return snap;
      }
      return null;
    };

    let cycleReset = false;
    let picked = tryPick(new Set([...seenRows.map((r) => r.question_id), ...excludeIds]));
    if (!picked) {
      cycleReset = true;
      const keepRecent = seenRows.slice(0, KEEP_RECENT_ON_RESET).map((r) => r.question_id);
      db.prepare(
        'DELETE FROM practice_seen_questions WHERE uid = ? AND mode = ? AND deck = ?'
      ).run(uid, seenMode, subjectKey);
      const keepStmt = db.prepare(
        `INSERT OR IGNORE INTO practice_seen_questions (uid, mode, deck, question_id, seen_at)
         VALUES (?, ?, ?, ?, ?)`
      );
      keepRecent.forEach((id, i) =>
        keepStmt.run(uid, seenMode, subjectKey, id, now - (keepRecent.length - i))
      );
      picked = tryPick(new Set([...keepRecent, ...excludeIds]));
      if (!picked) return null;
    }

    db.prepare(
      `INSERT OR REPLACE INTO practice_seen_questions (uid, mode, deck, question_id, seen_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(uid, seenMode, subjectKey, picked.id, now);
    const seenAfter = db
      .prepare(
        'SELECT COUNT(*) AS cnt FROM practice_seen_questions WHERE uid = ? AND mode = ? AND deck = ?'
      )
      .get(uid, seenMode, subjectKey) as unknown as { cnt: number };
    return {
      question: picked,
      poolSize,
      seenInCycle: Number(seenAfter?.cnt ?? 1),
      cycleReset,
    };
  };

  /* ---------- match board ---------- */

  /**
   * Deal one match wave of pairs the user has NOT seen in this deck cycle
   * (practice_seen_questions, mode='arena_match'), marking them seen at deal
   * time so repeats cannot occur across games/devices until the whole deck
   * pool is exhausted. On exhaustion the cycle resets keeping the most
   * recent 20 pairs (plus any pairs currently on the board / pre-dealt)
   * out of the first new wave. A short final wave (< MATCH_WAVE_PAIRS) is
   * dealt rather than repeating pairs early.
   */
  const dealWave = (
    uid: string,
    state: ArenaState,
    deckId: string,
    now: number,
    excludePairIds: Set<string> = new Set()
  ): ArenaCard[] => {
    const deck = ARENA_MATCH_DECKS.find((d) => d.id === deckId) ?? ARENA_MATCH_DECKS[0];
    state.poolSize = deck.pairs.length;
    const seenRows = db
      .prepare(
        `SELECT question_id FROM practice_seen_questions
         WHERE uid = ? AND mode = 'arena_match' AND deck = ? ORDER BY seen_at DESC`
      )
      .all(uid, deck.id) as unknown as Array<{ question_id: string }>;
    const seenIds = new Set(seenRows.map((r) => r.question_id));
    let candidates = deck.pairs.filter((pair) => !seenIds.has(pair.id) && !excludePairIds.has(pair.id));
    if (candidates.length === 0) {
      state.cycleReset = true;
      const keepRecent = seenRows
        .map((r) => r.question_id)
        .filter((id) => !excludePairIds.has(id))
        .slice(0, KEEP_RECENT_ON_RESET);
      db.prepare(
        "DELETE FROM practice_seen_questions WHERE uid = ? AND mode = 'arena_match' AND deck = ?"
      ).run(uid, deck.id);
      const keepStmt = db.prepare(
        `INSERT OR IGNORE INTO practice_seen_questions (uid, mode, deck, question_id, seen_at)
         VALUES (?, 'arena_match', ?, ?, ?)`
      );
      keepRecent.forEach((id, i) => keepStmt.run(uid, deck.id, id, now - (keepRecent.length - i)));
      const keepSet = new Set(keepRecent);
      candidates = deck.pairs.filter((pair) => !keepSet.has(pair.id) && !excludePairIds.has(pair.id));
    }
    const wavePairs = shuffle(candidates).slice(0, MATCH_WAVE_PAIRS);
    const markStmt = db.prepare(
      `INSERT OR REPLACE INTO practice_seen_questions (uid, mode, deck, question_id, seen_at)
       VALUES (?, 'arena_match', ?, ?, ?)`
    );
    wavePairs.forEach((pair, i) => markStmt.run(uid, deck.id, pair.id, now + i));
    const seenAfter = db
      .prepare(
        "SELECT COUNT(*) AS cnt FROM practice_seen_questions WHERE uid = ? AND mode = 'arena_match' AND deck = ?"
      )
      .get(uid, deck.id) as unknown as { cnt: number };
    state.seenInCycle = Number(seenAfter?.cnt ?? wavePairs.length);
    const cards: ArenaCard[] = [];
    for (const pair of wavePairs) {
      cards.push({
        cardId: `card_${crypto.randomUUID()}`,
        pairId: pair.id,
        side: 'left',
        text: pair.leftText,
        categoryTag: pair.categoryTag,
        matched: false,
      });
      cards.push({
        cardId: `card_${crypto.randomUUID()}`,
        pairId: pair.id,
        side: 'right',
        text: pair.rightText,
        categoryTag: pair.categoryTag,
        matched: false,
      });
    }
    return shuffle(cards);
  };

  /* ---------- powerup consumption (arena inventory) ---------- */

  const consumeArenaPowerup = (
    uid: string,
    runId: string,
    itemId: 'fiftyFifty' | 'heartTimeBoost' | 'hintRadar',
    now: number
  ): boolean => {
    ensureEconomySchema(db);
    const key = `arena_powerup:${runId}:${uid}:${itemId}`;
    const nested = (db as unknown as { isTransaction?: boolean }).isTransaction === true;
    const work = (): boolean => {
      const wallet = ensureEconomyWallet(db, uid, now);
      const prior = db
        .prepare('SELECT id FROM economy_ledger WHERE uid = ? AND idempotency_key = ?')
        .get(uid, key);
      if (prior) return true;
      const row = db
        .prepare(
          "SELECT qty FROM economy_inventory WHERE uid = ? AND item_type = 'arena_powerup' AND item_id = ?"
        )
        .get(uid, itemId) as unknown as { qty: number } | undefined;
      if (!row || row.qty <= 0) return false;
      db.prepare(
        "UPDATE economy_inventory SET qty = qty - 1 WHERE uid = ? AND item_type = 'arena_powerup' AND item_id = ? AND qty > 0"
      ).run(uid, itemId);
      db.prepare(
        `INSERT INTO economy_ledger
           (id, uid, idempotency_key, source, coins_delta, xp_delta, balance_after, xp_after, meta_json, date_key, created_at)
         VALUES (?, ?, ?, 'arena_powerup_use', 0, 0, ?, ?, ?, ?, ?)`
      ).run(
        `eco_${crypto.randomUUID()}`,
        uid,
        key,
        wallet.coins,
        wallet.xp,
        JSON.stringify({ runId, powerup: itemId }),
        bangkokDateKey(now),
        now
      );
      return true;
    };
    if (nested) return work();
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = work();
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
  };

  /* ---------- finalize / rewards ---------- */

  const finalizeRun = (
    run: ArenaRunRow,
    state: ArenaState,
    now: number,
    req: ArenaRequest
  ): { run: ArenaRunRow; summary: Record<string, unknown> } => {
    if (run.status === 'finished' && run.summary_json) {
      return { run, summary: JSON.parse(run.summary_json) as Record<string, unknown> };
    }
    const mode = run.mode;
    const rules = ARENA_MODE_RULES[mode];
    const durationSec = Math.max(0, Math.floor((now - run.started_at) / 1000));
    const answered = mode === 'match' ? state.attempts : state.answered;
    const correct = mode === 'match' ? state.pairsMatched : state.correct;
    const computed = computeArenaReward(mode, {
      correct: state.correct,
      answered: state.answered,
      maxCombo: state.maxCombo,
      flagged: state.flagged,
      durationSec,
      victory: state.victory,
      floorsCleared: state.floorsCleared,
      multiplier: state.multiplier,
      pairsMatched: state.pairsMatched,
      wavesCleared: state.wavesCleared,
    });

    const dateKey = bangkokDateKey(now);
    const ledgerAgg = db
      .prepare(
        `SELECT COALESCE(SUM(coins_delta), 0) AS coins_today,
                COALESCE(SUM(CASE WHEN coins_delta > 0 OR xp_delta > 0 THEN 1 ELSE 0 END), 0) AS rewarded_runs
         FROM economy_ledger WHERE uid = ? AND source = ? AND date_key = ?`
      )
      .get(run.uid, rules.source, dateKey) as unknown as {
      coins_today: number;
      rewarded_runs: number;
    };
    const sourceCoinsToday = Math.max(0, Number(ledgerAgg?.coins_today ?? 0));
    const priorRewardedRuns = Math.max(0, Number(ledgerAgg?.rewarded_runs ?? 0));

    let coinsRequested = 0;
    let xpRequested = 0;
    let weekendMultiplier = 1;
    let coinsGranted = 0;
    let xpGranted = 0;
    let wallet: ReturnType<typeof walletDto>;
    const notes: string[] = [];

    if (!computed.eligible) {
      wallet = walletDto(ensureEconomyWallet(db, run.uid, now));
      notes.push(`รอบนี้ยังไม่เข้าเงื่อนไขรับรางวัล (${computed.ineligibleReasonsTh.join(', ')})`);
    } else {
      const diminished = applyArenaDiminishing(mode, computed.coins, computed.xp, priorRewardedRuns);
      coinsRequested = diminished.coins;
      xpRequested = diminished.xp;
      // Weekend event doubles coins BEFORE the per-source daily cap clamp.
      weekendMultiplier = weekendCoinMultiplier(db, now);
      if (weekendMultiplier > 1) coinsRequested *= weekendMultiplier;
      // Per-source daily sub-cap (coins), clamped before the global-cap grant.
      const sourceRemaining = Math.max(0, rules.dailySourceCap - sourceCoinsToday);
      const sourceTrimmed = coinsRequested > sourceRemaining;
      if (sourceTrimmed) coinsRequested = sourceRemaining;

      const grant = grantEconomyReward(db, {
        uid: run.uid,
        coins: coinsRequested,
        xp: xpRequested,
        source: rules.source,
        idempotencyKey: `arena:${run.id}`,
        meta: {
          runId: run.id,
          mode,
          bossId: run.boss_id,
          subjectKey: run.subject_key,
          deckId: run.deck_id,
          correct,
          answered,
          maxCombo: state.maxCombo,
          floorsCleared: state.floorsCleared,
          multiplier: state.multiplier,
          pairsMatched: state.pairsMatched,
          wavesCleared: state.wavesCleared,
          victory: state.victory ? 1 : 0,
          durationSec,
          formulaCoins: computed.coins,
          formulaXp: computed.xp,
          runNumberToday: diminished.runNumber,
          weekendMultiplier,
        },
        now,
        audit: logAudit,
        actorRole: req.verifiedPrincipal?.role ?? null,
        ipAddress: getClientIp(req),
      });
      coinsGranted = grant.grantedCoins;
      xpGranted = grant.grantedXp;
      wallet = grant.wallet;

      notes.push(`ได้รับ ${coinsGranted} เหรียญ + ${xpGranted} XP`);
      if (weekendMultiplier > 1) {
        notes.push('กิจกรรมสุดสัปดาห์ เหรียญ ×2 (ยังติดเพดานรายโหมดและเพดานรวมต่อวัน)');
      }
      if (diminished.tier === 'half') {
        notes.push(
          `เป็นรอบที่ ${diminished.runNumber} ของโหมดนี้วันนี้ รางวัลลดลงครึ่งหนึ่ง (รอบ 4–6)`
        );
      } else if (diminished.tier === 'flat') {
        notes.push(
          `เป็นรอบที่ ${diminished.runNumber} ของโหมดนี้วันนี้ รางวัลคงที่ ${rules.flatCoins} เหรียญ / ${rules.flatXp} XP (รอบที่ 7 เป็นต้นไป)`
        );
      }
      if (sourceTrimmed) {
        notes.push(
          `เหรียญจากโหมดนี้วันนี้ถึงเพดาน ${rules.dailySourceCap} เหรียญ/วันแล้ว จึงได้รับเท่าที่เหลือ`
        );
      }
      if (coinsGranted < coinsRequested || xpGranted < xpRequested) {
        notes.push('เหรียญ/XP รวมวันนี้ถึงเพดานรวม 600 เหรียญ / 900 XP ต่อวันแล้ว');
      }
    }

    const summary: Record<string, unknown> = {
      runId: run.id,
      mode,
      correct,
      answered,
      accuracy: answered > 0 ? Math.round((correct / answered) * 1000) / 1000 : 0,
      maxCombo: state.maxCombo,
      floorsCleared: state.floorsCleared,
      pairsMatched: state.pairsMatched,
      wavesCleared: state.wavesCleared,
      score: state.score,
      victory: mode === 'boss' ? state.victory : false,
      durationSec,
      coinsGranted,
      xpGranted,
      coinsRequested,
      xpRequested,
      eligible: computed.eligible,
      rewardNoteTh: notes.join(' · '),
      weekendMultiplier,
      wallet,
    };
    const saved = saveRun(
      run,
      state,
      { status: 'finished', finishedAt: now, summary, pending: null },
      now
    );
    try {
      recordGameEvent(db, {
        uid: run.uid,
        eventId: `arena:${run.id}`,
        mode,
        correct,
        answered,
        score: state.score,
        win: mode === 'boss' ? state.victory : undefined,
        eligible: computed.eligible,
        floorsCleared: state.floorsCleared,
        mismatches: state.mismatches,
        pairsMatched: state.pairsMatched,
        wavesCleared: state.wavesCleared,
        displayName: req.verifiedPrincipal?.displayName ?? null,
        meta: { runId: run.id, bossId: run.boss_id, subjectKey: run.subject_key },
        now,
        audit: logAudit,
        actorRole: req.verifiedPrincipal?.role ?? null,
        ipAddress: getClientIp(req),
      });
    } catch (err) {
      console.error('[game-expansion] arena event record failed', run.id, err);
    }
    logAudit({
      actorUserId: run.uid,
      actorRole: req.verifiedPrincipal?.role ?? null,
      eventType: 'ARENA_RUN_FINISHED',
      targetId: run.id,
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: `Arena ${mode} run finished correct=${correct}/${answered} granted=${coinsGranted}c/${xpGranted}xp eligible=${computed.eligible}`,
    });
    return { run: saved, summary };
  };

  /* ---------- request guards ---------- */

  type Res = Parameters<RequestHandler>[1];
  const fail = (res: Res, status: number, error: string, extra: Record<string, unknown> = {}) =>
    res.status(status).json({ ok: false, error, ...extra });

  const principalOf = (req: ArenaRequest, res: Res): ArenaPrincipal | null => {
    const principal = req.verifiedPrincipal;
    if (!principal?.id) {
      fail(res, 401, 'กรุณาเข้าสู่ระบบก่อนเล่น');
      return null;
    }
    // requireVerifiedUser already enforces ACTIVE; double-check when present.
    if (principal.status && principal.status !== 'ACTIVE') {
      fail(res, 403, 'บัญชีนี้ยังไม่เปิดใช้งาน');
      return null;
    }
    return principal;
  };

  const loadOwnedRun = (
    req: ArenaRequest,
    res: Res,
    principal: ArenaPrincipal,
    now: number
  ): { run: ArenaRunRow; state: ArenaState } | null => {
    const id = String(req.params.id ?? '');
    const run = db.prepare('SELECT * FROM arena_runs WHERE id = ?').get(id) as unknown as
      | ArenaRunRow
      | undefined;
    if (!run || run.uid !== principal.id) {
      // Distinct code so clients can auto-start a fresh run instead of
      // dead-ending (e.g. the run was created on an instance whose
      // ephemeral disk was replaced by a deploy).
      fail(res, 404, 'ไม่พบรอบการเล่นนี้', { code: 'RUN_NOT_FOUND' });
      return null;
    }
    const state = parseState(run);
    if (run.status === 'playing' && now - run.last_activity_at > IDLE_ABANDON_MS) {
      saveRun(run, state, { status: 'abandoned', pending: null }, now);
      fail(res, 409, 'รอบนี้หมดอายุเพราะไม่มีการเคลื่อนไหวนานเกิน 30 นาที', { abandoned: true });
      return null;
    }
    return { run, state };
  };

  const guardActionRate = (res: Res, uid: string, now: number): boolean => {
    if (rateLimited(uid, 'arena-action', ACTION_RATE_PER_MIN, now)) {
      fail(res, 429, 'เล่นถี่เกินไป กรุณารอสักครู่');
      return false;
    }
    return true;
  };

  /* ---------- start run ---------- */

  router.post('/game/arena/runs', requireVerifiedUser(), (req: ArenaRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    const pretestGate = checkDailyPretestGate(db, principal, now);
    if (pretestGate.blocked) {
      return res.status(403).json(dailyPretestBlockedBody(pretestGate.status, pretestGate.curfew, pretestGate.gradePlan));
    }
    if (rateLimited(principal.id, 'arena-start', START_RATE_PER_MIN, now)) {
      return fail(res, 429, 'เริ่มรอบถี่เกินไป กรุณารอสักครู่');
    }
    const body = (req.body ?? {}) as {
      mode?: unknown;
      bossId?: unknown;
      subject?: unknown;
      deckId?: unknown;
    };
    const mode = body.mode as ArenaMode;
    if (!['boss', 'blitz', 'tower', 'match'].includes(mode)) {
      return fail(res, 400, 'โหมดการเล่นไม่ถูกต้อง');
    }

    let bossId: string | null = null;
    let deckId: string | null = null;
    let subjectKey = 'all';
    if (mode === 'boss') {
      bossId = typeof body.bossId === 'string' ? body.bossId : 'boss-m1-grand';
      if (!ARENA_BOSS_CONFIGS[bossId]) return fail(res, 400, 'ไม่พบบอสนี้');
      subjectKey = bossId;
    } else if (mode === 'match') {
      deckId = typeof body.deckId === 'string' ? body.deckId : 'english_onet';
      if (!ARENA_MATCH_DECKS.some((d) => d.id === deckId)) {
        return fail(res, 400, 'ไม่พบชุดการ์ดนี้');
      }
      subjectKey = deckId;
    } else {
      const subject = typeof body.subject === 'string' ? body.subject : 'all';
      const allowed =
        mode === 'tower'
          ? ['onet', 'all', 'math', 'science', 'english', 'thai']
          : ['onet', 'all', ...ALL_SUBJECTS];
      if (!allowed.includes(subject)) return fail(res, 400, 'วิชาไม่ถูกต้อง');
      subjectKey = subject;
    }

    try {
      // Starting a new run abandons any prior playing run of same user+mode
      // (and sweeps idle runs of other modes).
      db.prepare(
        `UPDATE arena_runs SET status = 'abandoned', pending_question_json = NULL
         WHERE uid = ? AND status = 'playing' AND (mode = ? OR last_activity_at < ?)`
      ).run(principal.id, mode, now - IDLE_ABANDON_MS);

      const state = freshState();
      let current: ArenaQuestionSnapshot | null = null;
      let deadlineAt: number | null = null;

      if (mode === 'boss') {
        const cfg = ARENA_BOSS_CONFIGS[bossId!];
        state.bossHp = cfg.maxHp;
        state.maxHp = cfg.maxHp;
        state.questionLimit = cfg.questionCount;
      }
      if (mode === 'blitz') deadlineAt = now + BLITZ_SECONDS * 1000;
      if (mode === 'match') {
        deadlineAt = now + MATCH_SECONDS * 1000;
        state.cards = dealWave(principal.id, state, deckId!, now);
        // Pre-deal + pre-send the next wave so clearing a board swaps
        // instantly on the client with no extra round-trip.
        state.nextCards = dealWave(
          principal.id,
          state,
          deckId!,
          now,
          new Set(state.cards.map((c) => c.pairId))
        );
      } else {
        const picked = pickQuestion(principal.id, mode, bossId, subjectKey, new Set(), now);
        if (!picked) {
          return fail(res, 503, 'คลังข้อสอบสำหรับโหมดนี้ยังไม่พร้อม กรุณาลองใหม่อีกครั้ง');
        }
        current = picked.question;
        state.poolSize = picked.poolSize;
        state.seenInCycle = picked.seenInCycle;
        state.cycleReset = picked.cycleReset;
      }

      const runId = `arena_${crypto.randomUUID()}`;
      db.prepare(
        `INSERT INTO arena_runs
           (id, uid, mode, boss_id, subject_key, deck_id, status, state_json,
            current_question_json, pending_question_json, question_started_at,
            deadline_at, started_at, last_activity_at, finished_at, summary_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'playing', ?, ?, NULL, ?, ?, ?, ?, NULL, NULL, ?)`
      ).run(
        runId,
        principal.id,
        mode,
        bossId,
        subjectKey,
        deckId,
        JSON.stringify(state),
        current ? JSON.stringify(current) : null,
        current ? now : null,
        deadlineAt,
        now,
        now,
        now
      );
      const run = db.prepare('SELECT * FROM arena_runs WHERE id = ?').get(runId) as unknown as ArenaRunRow;
      const rules = ARENA_MODE_RULES[mode];
      return res.json({
        ok: true,
        runId,
        mode,
        bossId,
        subject: subjectKey,
        deckId,
        question: questionDto(current),
        cards: mode === 'match' ? cardsDto(state.cards) : null,
        nextCards: mode === 'match' ? cardsDto(state.nextCards) : null,
        state: stateDto(run, state, now),
        poolSize: state.poolSize,
        seenInCycle: state.seenInCycle,
        cycleReset: state.cycleReset,
        rewardRules: {
          maxCoinsPerRun: rules.maxCoinsPerRun,
          maxXpPerRun: rules.maxXpPerRun,
          dailySourceCap: rules.dailySourceCap,
        },
      });
    } catch (err) {
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role ?? null,
        eventType: 'ARENA_RUN_START_ERROR',
        status: 'FAILURE',
        ipAddress: getClientIp(req),
        detail: err instanceof Error ? err.message : 'unknown error',
      });
      return fail(res, 500, 'เริ่มรอบไม่สำเร็จ กรุณาลองใหม่');
    }
  });

  /* ---------- answer (boss / blitz / tower) ---------- */

  router.post('/game/arena/runs/:id/answer', requireVerifiedUser(), (req: ArenaRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (!guardActionRate(res, principal.id, now)) return;
    const loaded = loadOwnedRun(req, res, principal, now);
    if (!loaded) return;
    const { run, state } = loaded;
    if (run.mode === 'match') return fail(res, 400, 'โหมดจับคู่ใช้การจับคู่การ์ดแทน');
    if (run.status === 'finished') return fail(res, 409, 'รอบนี้จบแล้ว');
    if (run.status !== 'playing') return fail(res, 409, 'รอบนี้ถูกยกเลิกแล้ว');

    const body = (req.body ?? {}) as { questionId?: unknown; selectedIndex?: unknown };
    const current = parseQuestion(run.current_question_json);
    const pending = parseQuestion(run.pending_question_json);
    if (!current || run.question_started_at === null) {
      return fail(res, 409, 'ยังไม่มีข้อที่กำลังตอบ กรุณาเรียกข้อถัดไปก่อน');
    }
    if (body.questionId !== current.id) {
      return fail(res, 409, 'ข้อที่ตอบไม่ตรงกับข้อปัจจุบัน');
    }
    const selectedIndex = body.selectedIndex;
    if (
      typeof selectedIndex !== 'number' ||
      !Number.isInteger(selectedIndex) ||
      selectedIndex < 0 ||
      selectedIndex > 3
    ) {
      return fail(res, 400, 'ตัวเลือกไม่ถูกต้อง');
    }

    // Blitz deadline: answer after deadline + grace does not count; run ends.
    if (run.mode === 'blitz' && run.deadline_at !== null && now > run.deadline_at + GRACE_MS) {
      const { run: saved, summary } = finalizeRun(run, state, now, req);
      return res.json({
        ok: true,
        correct: false,
        flagged: false,
        correctIndex: current.correctIndex,
        explanationTh: '',
        damage: 0,
        speedCrit: false,
        gameOver: true,
        victory: false,
        nextQuestion: null,
        state: stateDto(saved, state, now),
        summary,
      });
    }

    const responseMs = now - run.question_started_at;
    const flagged = responseMs < FLAG_MS;
    const speedCrit = !flagged && responseMs <= SPEED_CRIT_MS;
    const isCorrect = !flagged && selectedIndex === current.correctIndex;

    state.answered += 1;
    if (flagged) state.flagged += 1;
    // Answering past a tower milestone without pushing = keep climbing as-is.
    state.milestonePending = false;
    let damage = 0;

    if (isCorrect) {
      state.correct += 1;
      state.combo += 1;
      state.maxCombo = Math.max(state.maxCombo, state.combo);
      if (run.mode === 'boss') {
        damage = (state.combo >= 3 ? 28 : 16) + (speedCrit ? 6 : 0);
        state.bossHp = Math.max(0, (state.bossHp ?? 0) - damage);
      } else if (run.mode === 'blitz') {
        if (state.combo % 3 === 0 && run.deadline_at !== null) {
          run.deadline_at += BLITZ_COMBO_BONUS_SEC * 1000;
        }
      } else if (run.mode === 'tower') {
        state.floorsCleared += 1;
        state.floor = state.floorsCleared + 1;
        if (state.floorsCleared % 5 === 0) state.milestonePending = true;
      }
    } else {
      state.combo = 0;
      if (run.mode === 'boss' || run.mode === 'tower') {
        state.hearts = Math.max(0, state.hearts - 1);
      }
    }

    let gameOver = false;
    if (run.mode === 'boss') {
      if ((state.bossHp ?? 0) <= 0) {
        state.victory = true;
        gameOver = true;
      } else if (state.hearts <= 0) {
        state.victory = false;
        gameOver = true;
      } else if (state.questionLimit !== null && state.answered >= state.questionLimit) {
        state.victory = (state.bossHp ?? 0) <= (state.maxHp ?? 0) * 0.35;
        gameOver = true;
      }
    } else if (run.mode === 'tower') {
      if (state.hearts <= 0) gameOver = true;
    } else if (run.mode === 'blitz') {
      if (run.deadline_at !== null && now >= run.deadline_at) gameOver = true;
    }

    let nextQuestion: ArenaQuestionSnapshot | null = null;
    if (!gameOver) {
      const exclude = new Set<string>([current.id]);
      if (pending) exclude.add(pending.id);
      const picked = pickQuestion(run.uid, run.mode, run.boss_id, run.subject_key, exclude, now);
      if (!picked) {
        // Bank exhausted mid-run: boss uses the questions-exhausted rule.
        if (run.mode === 'boss') {
          state.victory = (state.bossHp ?? 0) <= (state.maxHp ?? 0) * 0.35;
        }
        gameOver = true;
      } else {
        nextQuestion = picked.question;
        state.poolSize = picked.poolSize;
        state.seenInCycle = picked.seenInCycle;
        if (picked.cycleReset) state.cycleReset = true;
      }
    }

    if (gameOver) {
      const { run: saved, summary } = finalizeRun(run, state, now, req);
      return res.json({
        ok: true,
        correct: isCorrect,
        flagged,
        correctIndex: current.correctIndex,
        explanationTh: current.explanation,
        damage,
        speedCrit: isCorrect && speedCrit,
        gameOver: true,
        victory: run.mode === 'boss' ? state.victory : false,
        nextQuestion: null,
        state: stateDto(saved, state, now),
        summary,
      });
    }

    // Next question is pending: its timer starts on POST /next.
    const saved = saveRun(
      run,
      state,
      { current: null, pending: nextQuestion, questionStartedAt: null, deadlineAt: run.deadline_at },
      now
    );
    return res.json({
      ok: true,
      correct: isCorrect,
      flagged,
      correctIndex: current.correctIndex,
      explanationTh: current.explanation,
      damage,
      speedCrit: isCorrect && speedCrit,
      gameOver: false,
      victory: false,
      nextQuestion: questionDto(nextQuestion),
      state: stateDto(saved, state, now),
      summary: null,
    });
  });

  /* ---------- activate pending question ---------- */

  router.post('/game/arena/runs/:id/next', requireVerifiedUser(), (req: ArenaRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (!guardActionRate(res, principal.id, now)) return;
    const loaded = loadOwnedRun(req, res, principal, now);
    if (!loaded) return;
    const { run, state } = loaded;
    if (run.status !== 'playing') return fail(res, 409, 'รอบนี้จบหรือถูกยกเลิกแล้ว');
    const body = (req.body ?? {}) as { questionId?: unknown };
    const current = parseQuestion(run.current_question_json);
    const pending = parseQuestion(run.pending_question_json);
    if (current && body.questionId === current.id && run.question_started_at !== null) {
      return res.json({ ok: true, state: stateDto(run, state, now) });
    }
    if (!pending || body.questionId !== pending.id) {
      return fail(res, 409, 'ข้อถัดไปไม่ตรงกับที่เซิร์ฟเวอร์เตรียมไว้');
    }
    // Blitz: activating after the deadline ends the run instead.
    if (run.mode === 'blitz' && run.deadline_at !== null && now > run.deadline_at + GRACE_MS) {
      const { summary } = finalizeRun(run, state, now, req);
      return res.json({ ok: true, gameOver: true, summary });
    }
    const saved = saveRun(
      run,
      state,
      { current: pending, pending: null, questionStartedAt: now },
      now
    );
    return res.json({ ok: true, state: stateDto(saved, state, now) });
  });

  /* ---------- tower push-luck ---------- */

  router.post('/game/arena/runs/:id/push', requireVerifiedUser(), (req: ArenaRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (!guardActionRate(res, principal.id, now)) return;
    const loaded = loadOwnedRun(req, res, principal, now);
    if (!loaded) return;
    const { run, state } = loaded;
    if (run.mode !== 'tower') return fail(res, 400, 'ใช้ได้เฉพาะโหมดหอคอย');
    if (run.status !== 'playing') return fail(res, 409, 'รอบนี้จบหรือถูกยกเลิกแล้ว');
    if (!state.milestonePending) {
      return fail(res, 409, 'ยังไม่ถึงชั้นรางวัล (ทุก 5 ชั้น) จึงเสี่ยงต่อไม่ได้');
    }
    state.milestonePending = false;
    state.multiplier = Math.round((state.multiplier + 0.25) * 100) / 100;
    state.hearts = Math.min(3, state.hearts + 1);
    const pending = parseQuestion(run.pending_question_json);
    const current = parseQuestion(run.current_question_json);
    const saved = saveRun(run, state, {}, now);
    return res.json({
      ok: true,
      state: stateDto(saved, state, now),
      nextQuestion: questionDto(pending ?? current),
    });
  });

  /* ---------- powerups (once per run, server inventory) ---------- */

  const activeQuestionOrFail = (
    run: ArenaRunRow,
    res: Res,
    questionId: unknown
  ): ArenaQuestionSnapshot | null => {
    const current = parseQuestion(run.current_question_json);
    if (!current || run.question_started_at === null) {
      fail(res, 409, 'ยังไม่มีข้อที่กำลังตอบ');
      return null;
    }
    if (questionId !== current.id) {
      fail(res, 409, 'ข้อไม่ตรงกับข้อปัจจุบัน');
      return null;
    }
    return current;
  };

  router.post('/game/arena/runs/:id/fifty', requireVerifiedUser(), (req: ArenaRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (!guardActionRate(res, principal.id, now)) return;
    const loaded = loadOwnedRun(req, res, principal, now);
    if (!loaded) return;
    const { run, state } = loaded;
    if (run.mode === 'match') return fail(res, 400, 'โหมดจับคู่ใช้ตัดช้อยส์ไม่ได้');
    if (run.status !== 'playing') return fail(res, 409, 'รอบนี้จบหรือถูกยกเลิกแล้ว');
    if (state.powerupsUsed.fifty) return fail(res, 409, 'ใช้ตัดช้อยส์ในรอบนี้ไปแล้ว');
    const body = (req.body ?? {}) as { questionId?: unknown };
    const current = activeQuestionOrFail(run, res, body.questionId);
    if (!current) return;
    if (!consumeArenaPowerup(run.uid, run.id, 'fiftyFifty', now)) {
      return fail(res, 409, 'ไม่มีไอเทมตัดช้อยส์ 50:50 ในกระเป๋า');
    }
    state.powerupsUsed.fifty = true;
    const wrongIndices = shuffle([0, 1, 2, 3].filter((i) => i !== current.correctIndex));
    const eliminatedIndices = wrongIndices.slice(0, 2).sort((a, b) => a - b);
    saveRun(run, state, {}, now);
    return res.json({ ok: true, eliminatedIndices });
  });

  router.post('/game/arena/runs/:id/hint', requireVerifiedUser(), (req: ArenaRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (!guardActionRate(res, principal.id, now)) return;
    const loaded = loadOwnedRun(req, res, principal, now);
    if (!loaded) return;
    const { run, state } = loaded;
    if (run.mode === 'match') return fail(res, 400, 'โหมดจับคู่ใช้เรดาร์คำใบ้ไม่ได้');
    if (run.status !== 'playing') return fail(res, 409, 'รอบนี้จบหรือถูกยกเลิกแล้ว');
    if (state.powerupsUsed.hint) return fail(res, 409, 'ใช้เรดาร์คำใบ้ในรอบนี้ไปแล้ว');
    const body = (req.body ?? {}) as { questionId?: unknown };
    const current = activeQuestionOrFail(run, res, body.questionId);
    if (!current) return;
    if (!current.hint) return fail(res, 409, 'ข้อนี้ไม่มีคำใบ้ จึงยังไม่หักไอเทม');
    if (!consumeArenaPowerup(run.uid, run.id, 'hintRadar', now)) {
      return fail(res, 409, 'ไม่มีไอเทมเรดาร์คำใบ้ในกระเป๋า');
    }
    state.powerupsUsed.hint = true;
    saveRun(run, state, {}, now);
    return res.json({ ok: true, hintTh: current.hint });
  });

  router.post(
    '/game/arena/runs/:id/heart-boost',
    requireVerifiedUser(),
    (req: ArenaRequest, res) => {
      const principal = principalOf(req, res);
      if (!principal) return;
      const now = nowFn();
      if (!guardActionRate(res, principal.id, now)) return;
      const loaded = loadOwnedRun(req, res, principal, now);
      if (!loaded) return;
      const { run, state } = loaded;
      if (run.mode === 'match') return fail(res, 400, 'โหมดจับคู่ใช้หัวใจ/เวลาเพิ่มไม่ได้');
      if (run.status !== 'playing') return fail(res, 409, 'รอบนี้จบหรือถูกยกเลิกแล้ว');
      if (state.powerupsUsed.heart) return fail(res, 409, 'ใช้หัวใจ/เวลาเพิ่มในรอบนี้ไปแล้ว');
      if (!consumeArenaPowerup(run.uid, run.id, 'heartTimeBoost', now)) {
        return fail(res, 409, 'ไม่มีไอเทมหัวใจ/เวลาเพิ่มในกระเป๋า');
      }
      state.powerupsUsed.heart = true;
      let deadlineAt = run.deadline_at;
      if (run.mode === 'blitz' && deadlineAt !== null) {
        deadlineAt += HEART_BOOST_BLITZ_SEC * 1000;
      } else {
        state.hearts += 1;
      }
      const saved = saveRun(run, state, { deadlineAt }, now);
      return res.json({ ok: true, state: stateDto(saved, state, now) });
    }
  );

  /* ---------- match attempt (single + batched) ---------- */

  interface MatchAttemptBody {
    cardA?: unknown;
    cardB?: unknown;
    clientAttemptAt?: unknown;
  }

  type MatchVerdict = Record<string, unknown> & { ok: boolean; gameOver?: boolean };

  /**
   * Judge one match attempt against the in-memory state copy. Mutates
   * `state` and `run.deadline_at`; the caller persists once (single save
   * per request, even for a batch). Slim payload: cards/nextCards are
   * only sent when the wave changes or the game ends — the client marks
   * a matched pair locally from the verdict.
   */
  const applyMatchAttempt = (
    run: ArenaRunRow,
    state: ArenaState,
    body: MatchAttemptBody,
    now: number,
    req: ArenaRequest
  ): MatchVerdict => {
    const cardA = state.cards.find((c) => c.cardId === body.cardA);
    const cardB = state.cards.find((c) => c.cardId === body.cardB);
    if (!cardA || !cardB || cardA.cardId === cardB.cardId) {
      return { ok: false, status: 400, error: 'การ์ดที่เลือกไม่ถูกต้อง' };
    }
    if (cardA.matched || cardB.matched) {
      return { ok: false, status: 409, error: 'การ์ดคู่นี้จับคู่ไปแล้ว' };
    }

    const baseVerdict = (extra: Record<string, unknown>): MatchVerdict => ({
      ok: true,
      score: state.score,
      combo: state.combo,
      maxCombo: state.maxCombo,
      pairsMatched: state.pairsMatched,
      wavesCleared: state.wavesCleared,
      poolSize: state.poolSize,
      seenInCycle: state.seenInCycle,
      cycleReset: state.cycleReset,
      cards: null,
      nextCards: null,
      ...extra,
    });

    // After deadline + grace the attempt does not count; run ends.
    if (run.deadline_at !== null && now > run.deadline_at + GRACE_MS) {
      const { summary } = finalizeRun(run, state, now, req);
      return baseVerdict({
        matched: false,
        flagged: false,
        timeLeftSec: 0,
        deadlineAt: run.deadline_at,
        cards: cardsDto(state.cards),
        nextCards: cardsDto(state.nextCards),
        waveCleared: false,
        gameOver: true,
        summary,
      });
    }

    // Optimistic clients queue attempts, so server arrival spacing can
    // bunch up after network lag and must not flag honest fast play.
    // Judge spam spacing by the client's own attempt timestamp (clamped,
    // monotonic per run); reward caps and the mismatch time penalty
    // still bound any abuse.
    const clientAttemptAt =
      typeof body.clientAttemptAt === 'number' && Number.isFinite(body.clientAttemptAt)
        ? Math.min(body.clientAttemptAt, now + 5000)
        : now;
    const flagged =
      state.lastClientAttemptAt !== null &&
      clientAttemptAt - state.lastClientAttemptAt < FLAG_MS;
    state.lastClientAttemptAt = Math.max(state.lastClientAttemptAt ?? 0, clientAttemptAt);
    state.attempts += 1;
    state.lastResolveAt = now;
    let matched = false;
    let waveCleared = false;
    let deadlineAt = run.deadline_at ?? now;

    if (flagged) {
      // Spam guard: a too-fast attempt never resolves as a match.
      state.flagged += 1;
      state.combo = 0;
      state.mismatches += 1;
      deadlineAt -= MATCH_MISMATCH_PENALTY_SEC * 1000;
    } else if (cardA.pairId === cardB.pairId && cardA.side !== cardB.side) {
      matched = true;
      cardA.matched = true;
      cardB.matched = true;
      state.pairsMatched += 1;
      state.combo += 1;
      state.maxCombo = Math.max(state.maxCombo, state.combo);
      state.score += 20 + Math.min(state.combo, 10) * 5;
      if (state.cards.every((c) => c.matched)) {
        waveCleared = true;
        state.wavesCleared += 1;
        deadlineAt += MATCH_WAVE_BONUS_SEC * 1000;
        // Promote the pre-dealt wave the client already has, then
        // pre-deal the following one for the next transition.
        state.cards =
          state.nextCards.length > 0
            ? state.nextCards
            : dealWave(run.uid, state, run.deck_id ?? 'english_onet', now);
        state.nextCards = dealWave(
          run.uid,
          state,
          run.deck_id ?? 'english_onet',
          now,
          new Set(state.cards.map((c) => c.pairId))
        );
      }
    } else {
      state.combo = 0;
      state.mismatches += 1;
      deadlineAt -= MATCH_MISMATCH_PENALTY_SEC * 1000;
    }
    run.deadline_at = deadlineAt;

    if (now >= deadlineAt) {
      const { summary } = finalizeRun(run, state, now, req);
      return baseVerdict({
        matched,
        flagged,
        timeLeftSec: 0,
        deadlineAt,
        cards: cardsDto(state.cards),
        nextCards: cardsDto(state.nextCards),
        waveCleared,
        gameOver: true,
        summary,
      });
    }

    return baseVerdict({
      matched,
      flagged,
      timeLeftSec: Math.max(0, Math.ceil((deadlineAt - now) / 1000)),
      deadlineAt,
      cards: waveCleared ? cardsDto(state.cards) : null,
      nextCards: waveCleared ? cardsDto(state.nextCards) : null,
      waveCleared,
      gameOver: false,
      summary: null,
    });
  };

  const loadMatchRun = (req: ArenaRequest, res: Res) => {
    const principal = principalOf(req, res);
    if (!principal) return null;
    const now = nowFn();
    if (!guardActionRate(res, principal.id, now)) return null;
    const loaded = loadOwnedRun(req, res, principal, now);
    if (!loaded) return null;
    const { run, state } = loaded;
    if (run.mode !== 'match') {
      fail(res, 400, 'ใช้ได้เฉพาะโหมดจับคู่');
      return null;
    }
    if (run.status === 'finished') {
      fail(res, 409, 'รอบนี้จบแล้ว');
      return null;
    }
    if (run.status !== 'playing') {
      fail(res, 409, 'รอบนี้ถูกยกเลิกแล้ว');
      return null;
    }
    return { run, state, now };
  };

  router.post(
    '/game/arena/runs/:id/match-attempt',
    requireVerifiedUser(),
    (req: ArenaRequest, res) => {
      const loaded = loadMatchRun(req, res);
      if (!loaded) return;
      const { run, state, now } = loaded;
      const verdict = applyMatchAttempt(run, state, (req.body ?? {}) as MatchAttemptBody, now, req);
      if (!verdict.ok) {
        return fail(res, Number(verdict.status ?? 400), String(verdict.error ?? 'จับคู่ไม่สำเร็จ'));
      }
      if (!verdict.gameOver) saveRun(run, state, { deadlineAt: run.deadline_at }, now);
      return res.json(verdict);
    }
  );

  /**
   * Batched attempts: rapid taps are judged in ONE request (one auth
   * check, one DB save) instead of a serialized round-trip per pair,
   * which was the main perceived lag. Verdicts come back in order;
   * processing stops at game over. Invalid entries get ok:false
   * verdicts without failing the whole batch.
   */
  router.post(
    '/game/arena/runs/:id/match-attempts',
    requireVerifiedUser(),
    (req: ArenaRequest, res) => {
      const loaded = loadMatchRun(req, res);
      if (!loaded) return;
      const { run, state, now } = loaded;
      const raw = (req.body as { attempts?: unknown } | undefined)?.attempts;
      if (!Array.isArray(raw) || raw.length === 0) {
        return fail(res, 400, 'ไม่มีรายการจับคู่');
      }
      const attempts = raw.slice(0, 12) as MatchAttemptBody[];
      const verdicts: MatchVerdict[] = [];
      let gameOver = false;
      for (const attempt of attempts) {
        const verdict = applyMatchAttempt(run, state, attempt ?? {}, now, req);
        verdicts.push(verdict);
        if (verdict.gameOver) {
          gameOver = true;
          break;
        }
      }
      if (!gameOver) saveRun(run, state, { deadlineAt: run.deadline_at }, now);
      return res.json({ ok: true, verdicts, gameOver });
    }
  );

  /* ---------- match resync (optimistic client recovery) ---------- */

  router.post('/game/arena/runs/:id/sync', requireVerifiedUser(), (req: ArenaRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (!guardActionRate(res, principal.id, now)) return;
    const loaded = loadOwnedRun(req, res, principal, now);
    if (!loaded) return;
    const { run, state } = loaded;
    if (run.mode !== 'match') return fail(res, 400, 'ใช้ได้เฉพาะโหมดจับคู่');
    const summary =
      run.status === 'finished' && run.summary_json
        ? (JSON.parse(run.summary_json) as Record<string, unknown>)
        : null;
    return res.json({
      ok: true,
      status: run.status,
      score: state.score,
      combo: state.combo,
      maxCombo: state.maxCombo,
      pairsMatched: state.pairsMatched,
      wavesCleared: state.wavesCleared,
      timeLeftSec:
        run.deadline_at === null ? null : Math.max(0, Math.ceil((run.deadline_at - now) / 1000)),
      deadlineAt: run.deadline_at,
      cards: cardsDto(state.cards),
      nextCards: cardsDto(state.nextCards),
      poolSize: state.poolSize,
      seenInCycle: state.seenInCycle,
      cycleReset: state.cycleReset,
      gameOver: run.status === 'finished',
      summary,
    });
  });

  /* ---------- finish / abandon ---------- */

  router.post('/game/arena/runs/:id/finish', requireVerifiedUser(), (req: ArenaRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (!guardActionRate(res, principal.id, now)) return;
    const loaded = loadOwnedRun(req, res, principal, now);
    if (!loaded) return;
    const { run, state } = loaded;
    if (run.status === 'abandoned') return fail(res, 409, 'รอบนี้ถูกยกเลิกแล้ว');
    // Idempotent: finalizeRun returns the stored summary for finished runs.
    const { summary } = finalizeRun(run, state, now, req);
    return res.json({ ok: true, summary });
  });

  router.post('/game/arena/runs/:id/abandon', requireVerifiedUser(), (req: ArenaRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (!guardActionRate(res, principal.id, now)) return;
    const loaded = loadOwnedRun(req, res, principal, now);
    if (!loaded) return;
    const { run, state } = loaded;
    if (run.status === 'finished') return fail(res, 409, 'รอบนี้จบแล้ว ยกเลิกไม่ได้');
    if (run.status === 'playing') {
      saveRun(run, state, { status: 'abandoned', pending: null }, now);
    }
    return res.json({ ok: true, abandoned: true });
  });
}
