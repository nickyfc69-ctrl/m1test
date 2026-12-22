/**
 * Modes2: server-scored Mental Math (คิดเลขไว), Sequence Memory
 * (ความจำลำดับ) and Vocab Typing (พิมพ์ศัพท์), plus the classroom
 * league (ลีกห้องเรียน) and the admin weekend-event toggle.
 *
 * The server generates every prompt and owns all timers/deadlines,
 * scoring and rewards. Mental answers and the English vocab word never
 * leave this module before the player answers (the correct answer is
 * revealed only in the answer response); sequence values are sent only
 * in the show-phase prompt and an answer submitted before the show
 * phase ends is rejected 409 TOO_EARLY.
 *
 * Rewards mirror arena blitz/match: per-run cap 40 coins / 60 XP,
 * per-mode daily source cap 120 coins (arena_mental / arena_sequence /
 * arena_vocab), diminishing runs 1-3 full, 4-6 half, 7+ flat 8c/12xp,
 * weekend coin multiplier applied after diminishing and BEFORE the
 * per-mode cap clamp, then grantEconomyReward (global 600/900 caps).
 * The pretest/curfew/grade gate applies on start only, like arena.
 * League weekly score is the SUM of members' game_events score_points
 * for the current Bangkok week; league pays no coins.
 */
import crypto from 'node:crypto';
import type { Request, RequestHandler, Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  bangkokDateKey,
  ensureEconomySchema,
  ensureEconomyWallet,
  getWeekendEvent,
  grantEconomyReward,
  setWeekendDoubleEnabled,
  walletDto,
  weekendCoinMultiplier,
  type EconomyAuditFn,
} from './economyRoutes.ts';
import {
  ensureGameExpansionSchema,
  recordGameEvent,
  weekKeyFor,
} from './gameExpansion.ts';
import { ARENA_MATCH_DECKS } from './arenaMatchDecks.ts';
import { getGradePlanStatus, type GradeLevel } from './gradePlan.ts';

export interface Modes2Principal {
  id: string;
  email?: string;
  displayName?: string;
  role?: string;
  status?: string;
}

interface Modes2Request extends Request {
  verifiedPrincipal?: Modes2Principal;
}

export interface GameModes2Deps {
  db: DatabaseSync;
  requireVerifiedUser: (opts?: { bypassCache?: boolean }) => RequestHandler;
  logAudit: EconomyAuditFn;
  getClientIp: (req: Request) => string;
  /** Injectable clock for tests. */
  nowFn?: () => number;
  /** Injectable RNG for tests (prompt generation / vocab picking). */
  rng?: () => number;
  /**
   * Pretest/curfew/grade gate for start, wired in secureExamRoutes from
   * checkDailyPretestGate (same pattern as gameExpansion).
   */
  checkGate?: (
    principal: Modes2Principal,
    now: number
  ) => { blocked: boolean; body?: unknown } | null;
}

export type Modes2Mode = 'mental' | 'sequence' | 'vocab';

export const MODES2_RULES: Record<
  Modes2Mode,
  {
    labelTh: string;
    source: string;
    maxCoinsPerRun: number;
    maxXpPerRun: number;
    dailySourceCap: number;
    flatCoins: number;
    flatXp: number;
  }
> = {
  mental: { labelTh: 'คิดเลขไว', source: 'arena_mental', maxCoinsPerRun: 40, maxXpPerRun: 60, dailySourceCap: 120, flatCoins: 8, flatXp: 12 },
  sequence: { labelTh: 'ความจำลำดับ', source: 'arena_sequence', maxCoinsPerRun: 40, maxXpPerRun: 60, dailySourceCap: 120, flatCoins: 8, flatXp: 12 },
  vocab: { labelTh: 'พิมพ์ศัพท์', source: 'arena_vocab', maxCoinsPerRun: 40, maxXpPerRun: 60, dailySourceCap: 120, flatCoins: 8, flatXp: 12 },
};

export const MODES2_DURATION_SEC = 60;
export const MODES2_FLAG_MS = 300;
const GRACE_MS = 2000;
const IDLE_ABANDON_MS = 30 * 60_000;
const KEEP_RECENT_ON_RESET = 20;
const START_RATE_PER_MIN = 30;
const ACTION_RATE_PER_MIN = 300;
const LEAGUE_RATE_PER_MIN = 30;
export const SEQUENCE_START_LENGTH = 3;
export const SEQUENCE_LIVES = 3;
export const SEQUENCE_ROUND_CAP = 15;
export const SEQUENCE_RECALL_SEC = 30;
const VOCAB_DECK_ID = 'english_onet';
const VOCAB_SEEN_MODE = 'vocab_typing';

/* ============================ schema ============================ */

export function ensureGameModes2Schema(db: DatabaseSync): void {
  ensureEconomySchema(db);
  ensureGameExpansionSchema(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS game_modes2_runs (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      mode TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'playing',
      grade TEXT,
      state_json TEXT NOT NULL,
      deadline_at INTEGER,
      started_at INTEGER NOT NULL,
      last_activity_at INTEGER NOT NULL,
      finished_at INTEGER,
      summary_json TEXT,
      correct INTEGER NOT NULL DEFAULT 0,
      answered INTEGER NOT NULL DEFAULT 0,
      flagged INTEGER NOT NULL DEFAULT 0,
      rounds_cleared INTEGER NOT NULL DEFAULT 0,
      score INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_modes2_runs_uid_mode_status
      ON game_modes2_runs (uid, mode, status);
    CREATE INDEX IF NOT EXISTS idx_modes2_runs_uid_finished
      ON game_modes2_runs (uid, finished_at);
    CREATE TABLE IF NOT EXISTS league_teams (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      created_by TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS league_members (
      uid TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      display_name TEXT NOT NULL,
      joined_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_league_members_team ON league_members (team_id);
    CREATE TABLE IF NOT EXISTS practice_seen_questions (
      uid TEXT NOT NULL,
      mode TEXT NOT NULL,
      deck TEXT NOT NULL,
      question_id TEXT NOT NULL,
      seen_at INTEGER NOT NULL,
      PRIMARY KEY (uid, mode, deck, question_id)
    );
  `);
  // Finished/abandoned runs are kept for idempotent finish + mission
  // counting; prune after 7 days like arena/bomb runs.
  try {
    db.prepare(
      `DELETE FROM game_modes2_runs
       WHERE status != 'playing'
         AND COALESCE(finished_at, last_activity_at) < ?`
    ).run(Date.now() - 7 * 24 * 60 * 60 * 1000);
  } catch {
    /* best-effort cleanup */
  }
}

/* ============================ mental math generation ============================ */

type Rng = () => number;
const randInt = (rng: Rng, min: number, max: number): number =>
  min + Math.floor(rng() * (max - min + 1));
const pick = <T,>(rng: Rng, arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)];

/** Format a decimal built from integer units (tenths/hundredths). */
function fmtUnits(units: number, per: 10 | 100): string {
  const sign = units < 0 ? '-' : '';
  const abs = Math.abs(units);
  const whole = Math.floor(abs / per);
  const frac = String(abs % per).padStart(per === 10 ? 1 : 2, '0').replace(/0+$/, '');
  return frac ? `${sign}${whole}.${frac}` : `${sign}${whole}`;
}

export interface MentalQuestion {
  text: string;
  answer: number;
}

type MentalGen = (rng: Rng, tier: number) => MentalQuestion;

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

const MENTAL_GENERATORS: Record<GradeLevel, MentalGen[]> = {
  P4: [
    (rng, tier) => {
      const hi = tier >= 2 ? 99 : 49;
      const a = randInt(rng, 12, hi);
      const b = randInt(rng, 11, hi);
      return { text: `${a} + ${b} = ?`, answer: a + b };
    },
    (rng, tier) => {
      const a = randInt(rng, tier >= 2 ? 101 : 35, tier >= 2 ? 499 : 99);
      const b = randInt(rng, 11, a - 5);
      return { text: `${a} − ${b} = ?`, answer: a - b };
    },
    (rng) => {
      const a = randInt(rng, 2, 9);
      const b = randInt(rng, 2, 9);
      return { text: `${a} × ${b} = ?`, answer: a * b };
    },
    (rng) => {
      const b = randInt(rng, 2, 9);
      const q = randInt(rng, 2, 9);
      return { text: `${b * q} ÷ ${b} = ?`, answer: q };
    },
    (rng) => {
      const a = randInt(rng, 5, 30);
      const b = randInt(rng, 5, 30);
      const c = randInt(rng, 5, 30);
      return { text: `${a} + ${b} + ${c} = ?`, answer: a + b + c };
    },
    (rng) => {
      const a = randInt(rng, 3, 9);
      const b = pick(rng, [10, 20, 30, 40, 50, 60, 70, 80, 90]);
      return { text: `${a} × ${b} = ?`, answer: a * b };
    },
    (rng, tier) => {
      const total = randInt(rng, 30, tier >= 2 ? 300 : 100);
      const known = randInt(rng, 6, total - 4);
      return { text: `□ + ${known} = ${total} แล้ว □ เท่ากับเท่าไร`, answer: total - known };
    },
    (rng) => {
      const a = randInt(rng, 101, 499);
      const b = randInt(rng, 101, 499);
      return { text: `${a} + ${b} = ?`, answer: a + b };
    },
    (rng) => {
      const a = randInt(rng, 11, 19);
      const b = randInt(rng, 3, 9);
      return { text: `${a} × ${b} = ?`, answer: a * b };
    },
  ],
  P5: [
    (rng) => {
      const a = randInt(rng, 125, 899);
      const b = randInt(rng, 125, 899);
      return { text: `${a} + ${b} = ?`, answer: a + b };
    },
    (rng) => {
      const a = randInt(rng, 300, 999);
      const b = randInt(rng, 101, a - 20);
      return { text: `${a} − ${b} = ?`, answer: a - b };
    },
    (rng) => {
      const a = randInt(rng, 12, 99);
      const b = randInt(rng, 3, 9);
      return { text: `${a} × ${b} = ?`, answer: a * b };
    },
    (rng) => {
      const b = randInt(rng, 3, 9);
      const q = randInt(rng, 12, 99);
      return { text: `${b * q} ÷ ${b} = ?`, answer: q };
    },
    (rng) => {
      const x = randInt(rng, 12, 98);
      const y = randInt(rng, 11, 89);
      return { text: `${fmtUnits(x, 10)} + ${fmtUnits(y, 10)} = ?`, answer: (x + y) / 10 };
    },
    (rng) => {
      const p = pick(rng, [10, 20, 25, 50]);
      const base = p === 25 ? randInt(rng, 4, 20) * 20 : randInt(rng, 6, 45) * 20;
      return { text: `${p}% ของ ${base} = ?`, answer: (base * p) / 100 };
    },
    (rng) => {
      const [num, den] = pick(rng, [[1, 2], [1, 3], [1, 4], [2, 3], [3, 4], [1, 5]] as const);
      const base = randInt(rng, 6, 40) * den;
      return { text: `${num}/${den} ของ ${base} = ?`, answer: (base / den) * num };
    },
    (rng) => {
      const a = pick(rng, [11, 12]);
      const b = randInt(rng, 11, 19);
      return { text: `${a} × ${b} = ?`, answer: a * b };
    },
    (rng) => {
      const b = randInt(rng, 3, 12);
      const q = randInt(rng, 4, 15);
      return { text: `□ × ${b} = ${b * q} แล้ว □ เท่ากับเท่าไร`, answer: q };
    },
    (rng) => {
      const x = randInt(rng, 500, 2000);
      const y = randInt(rng, 125, x - 50);
      return { text: `${fmtUnits(x, 100)} − ${fmtUnits(y, 100)} = ?`, answer: (x - y) / 100 };
    },
  ],
  P6: [
    (rng, tier) => {
      const a = randInt(rng, 12, tier >= 2 ? 69 : 49);
      const b = randInt(rng, 11, tier >= 2 ? 39 : 29);
      return { text: `${a} × ${b} = ?`, answer: a * b };
    },
    (rng) => {
      const b = randInt(rng, 11, 19);
      const q = randInt(rng, 13, 69);
      return { text: `${b * q} ÷ ${b} = ?`, answer: q };
    },
    (rng) => {
      const p = pick(rng, [15, 30, 40, 60, 75, 80]);
      const base = randInt(rng, 4, 30) * 20;
      return { text: `${p}% ของ ${base} = ?`, answer: (base * p) / 100 };
    },
    (rng) => {
      const a = randInt(rng, 8, 60);
      const b = randInt(rng, 3, 12);
      const c = randInt(rng, 3, 12);
      return { text: `${a} + ${b} × ${c} = ?`, answer: a + b * c };
    },
    (rng) => {
      if (rng() < 0.5) {
        const a = randInt(rng, 11, 25);
        return { text: `${a}² = ?`, answer: a * a };
      }
      const a = randInt(rng, 12, 25);
      return { text: `√${a * a} = ?`, answer: a };
    },
    (rng) => {
      const x = randInt(rng, 12, 99);
      const b = randInt(rng, 3, 9);
      return { text: `${fmtUnits(x, 10)} × ${b} = ?`, answer: (x * b) / 10 };
    },
    (rng) => {
      const a = randInt(rng, 6, 40);
      const b = randInt(rng, a + 3, a + 45);
      return { text: `${a} − ${b} = ?`, answer: a - b };
    },
    (rng) => {
      const p = pick(rng, [10, 20, 25, 50]);
      const base = p === 25 ? randInt(rng, 4, 16) * 20 : randInt(rng, 5, 30) * 20;
      return {
        text: `${base} เพิ่มขึ้น ${p}% เป็นเท่าไร`,
        answer: base + (base * p) / 100,
      };
    },
    (rng) => {
      const mean = randInt(rng, 10, 60);
      const d = randInt(rng, 2, Math.min(12, mean - 2));
      const nums = [mean - d, mean, mean + d];
      for (let i = nums.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [nums[i], nums[j]] = [nums[j], nums[i]];
      }
      return { text: `ค่าเฉลี่ยของ ${nums.join(', ')} = ?`, answer: mean };
    },
    (rng) => {
      const b = randInt(rng, 3, 9);
      const q = randInt(rng, 6, 20);
      const a = randInt(rng, 10, b * q - 10);
      return { text: `(${a} + ${b * q - a}) ÷ ${b} = ?`, answer: q };
    },
    (rng) => {
      const x = randInt(rng, 125, 1500);
      const y = randInt(rng, 125, 1500);
      return { text: `${fmtUnits(x, 100)} + ${fmtUnits(y, 100)} = ?`, answer: (x + y) / 100 };
    },
    (rng) => {
      const g = randInt(rng, 3, 12);
      const a = g * randInt(rng, 2, 9);
      let b = g * randInt(rng, 2, 9);
      if (b === a) b += g;
      return { text: `ห.ร.ม. ของ ${a} และ ${b} = ?`, answer: gcd(a, b) };
    },
  ],
};

/**
 * Generate one mental-math question for the student's grade. Difficulty
 * ramps with the correct count: tier = correct/4 (cap 4) unlocks later
 * (harder) templates and wider operand ranges.
 */
export function generateMentalQuestion(
  grade: GradeLevel,
  correctCount: number,
  rng: Rng = Math.random
): MentalQuestion {
  const gens = MENTAL_GENERATORS[grade];
  const tier = Math.min(4, Math.floor(Math.max(0, correctCount) / 4));
  const available = Math.min(gens.length, 4 + tier * 2);
  return gens[Math.floor(rng() * available)](rng, tier);
}

const THAI_DIGITS: Record<string, string> = {
  '๐': '0', '๑': '1', '๒': '2', '๓': '3', '๔': '4',
  '๕': '5', '๖': '6', '๗': '7', '๘': '8', '๙': '9',
};

/**
 * Parse a typed numeric answer: tolerant of commas/spaces, Thai digits,
 * a leading +, decimals and simple fractions (1/2). Null when unparsable.
 */
export function parseNumericAnswer(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/[๐-๙]/g, (ch) => THAI_DIGITS[ch])
    .replace(/[,\s_]/g, '')
    .replace(/−/g, '-');
  if (!cleaned) return null;
  const frac = cleaned.match(/^([+-]?\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/);
  if (frac) {
    const den = Number(frac[2]);
    if (den === 0) return null;
    return Number(frac[1]) / den;
  }
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/* ============================ sequence generation ============================ */

export interface SequenceItem {
  value: string;
  label: string;
  color: string;
}

const SEQUENCE_COLORS: Array<{ value: string; color: string }> = [
  { value: 'แดง', color: '#ef4444' },
  { value: 'น้ำเงิน', color: '#3b82f6' },
  { value: 'เขียว', color: '#22c55e' },
  { value: 'เหลือง', color: '#eab308' },
  { value: 'ม่วง', color: '#a855f7' },
  { value: 'ส้ม', color: '#f97316' },
  { value: 'ชมพู', color: '#ec4899' },
  { value: 'ฟ้า', color: '#06b6d4' },
];

const SEQUENCE_WORDS = [
  'แมว', 'หมา', 'นก', 'ปลา', 'ช้าง', 'ม้า', 'เสือ', 'สิงโต', 'กระต่าย', 'เต่า',
  'ผีเสื้อ', 'ดอกไม้', 'ต้นไม้', 'ดาว', 'ทะเล', 'ภูเขา', 'แม่น้ำ', 'ฝน', 'ลม', 'เมฆ',
  'รุ้ง', 'ข้าว', 'นม', 'ขนม', 'กล้วย', 'ส้ม', 'มะม่วง', 'หนังสือ', 'ดินสอ', 'โรงเรียน',
  'ครู', 'เพื่อน', 'บ้าน', 'รถ', 'เรือ', 'พระอาทิตย์', 'พระจันทร์', 'ผลไม้', 'แอปเปิล', 'เครื่องบิน',
];

/** Show-phase duration for a sequence length (client hides after this). */
export function sequenceShowMs(length: number): number {
  return 1000 + length * 600;
}

/**
 * Generate one sequence: numbers and colors from round 1, Thai vocab
 * words mixed in from round 3. Adjacent identical values are avoided.
 */
export function generateSequence(length: number, round: number, rng: Rng = Math.random): SequenceItem[] {
  const items: SequenceItem[] = [];
  let guard = 0;
  while (items.length < length && guard++ < length * 50) {
    const roll = rng();
    let item: SequenceItem;
    if (round >= 3 && roll < 0.25) {
      const word = pick(rng, SEQUENCE_WORDS);
      item = { value: word, label: word, color: '#64748b' };
    } else if (roll < 0.6) {
      const c = pick(rng, SEQUENCE_COLORS);
      item = { value: c.value, label: c.value, color: c.color };
    } else {
      const digit = randInt(rng, 1, 9);
      item = {
        value: String(digit),
        label: String(digit),
        color: SEQUENCE_COLORS[digit % SEQUENCE_COLORS.length].color,
      };
    }
    if (items.length > 0 && items[items.length - 1].value === item.value) continue;
    items.push(item);
  }
  return items;
}

/* ============================ vocab helpers ============================ */

export function vocabPairs() {
  return ARENA_MATCH_DECKS.find((d) => d.id === VOCAB_DECK_ID)?.pairs ?? [];
}

function normalizeVocab(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Tolerant vocab check: case/extra spaces ignored, slash alternatives in
 * the stored word all accepted, spaces/hyphens/apostrophes optional.
 */
export function isVocabAnswerCorrect(english: string, raw: unknown): boolean {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  const given = normalizeVocab(raw);
  const givenCompact = given.replace(/[\s'-]/g, '');
  return english
    .split('/')
    .map((alt) => normalizeVocab(alt))
    .filter(Boolean)
    .some((alt) => alt === given || alt.replace(/[\s'-]/g, '') === givenCompact);
}

/* ============================ reward math ============================ */

export interface Modes2RunStats {
  correct: number;
  answered: number;
  maxStreak: number;
  roundsCleared: number;
  flagged: number;
  durationSec: number;
  expiredNaturally: boolean;
}

export interface Modes2RewardComputation {
  coins: number;
  xp: number;
  eligible: boolean;
  ineligibleReasonsTh: string[];
}

function accuracyBonus(accuracy: number, tiers: [number, number, number]): number {
  if (accuracy >= 0.9) return tiers[0];
  if (accuracy >= 0.7) return tiers[1];
  if (accuracy >= 0.5) return tiers[2];
  return 0;
}

/** Per-run formula + eligibility, before diminishing / caps (arena mirror). */
export function computeModes2Reward(mode: Modes2Mode, s: Modes2RunStats): Modes2RewardComputation {
  const rules = MODES2_RULES[mode];
  const reasons: string[] = [];
  let coins = 0;
  let xp = 0;
  if (s.flagged >= 3) reasons.push('ตอบเร็วผิดปกติตั้งแต่ 3 ครั้งขึ้นไป');

  if (mode === 'sequence') {
    if (s.roundsCleared < 2) reasons.push('จำถูกน้อยกว่า 2 รอบ');
    coins = Math.min(rules.maxCoinsPerRun, s.roundsCleared * 3 + Math.min(10, s.maxStreak * 2));
    xp = Math.min(rules.maxXpPerRun, s.roundsCleared * 4 + Math.min(15, s.maxStreak * 2));
  } else {
    if (s.correct < 3) reasons.push('ตอบถูกน้อยกว่า 3 ข้อ');
    if (!s.expiredNaturally && s.durationSec < 20) reasons.push('เล่นน้อยกว่า 20 วินาที');
    const accuracy = s.answered > 0 ? s.correct / s.answered : 0;
    coins = Math.min(
      rules.maxCoinsPerRun,
      s.correct * 2 + accuracyBonus(accuracy, [10, 6, 3]) + Math.min(5, s.maxStreak)
    );
    xp = Math.min(rules.maxXpPerRun, s.correct * 3 + accuracyBonus(accuracy, [15, 10, 5]));
  }
  return { coins, xp, eligible: reasons.length === 0, ineligibleReasonsTh: reasons };
}

/** Diminishing by prior rewarded runs today: 1-3 full, 4-6 half, 7+ flat. */
export function applyModes2Diminishing(
  mode: Modes2Mode,
  coins: number,
  xp: number,
  priorRewardedRunsToday: number
): { coins: number; xp: number; runNumber: number; tier: 'full' | 'half' | 'flat' } {
  const runNumber = priorRewardedRunsToday + 1;
  const rules = MODES2_RULES[mode];
  if (runNumber <= 3) return { coins, xp, runNumber, tier: 'full' };
  if (runNumber <= 6) {
    return { coins: Math.floor(coins / 2), xp: Math.floor(xp / 2), runNumber, tier: 'half' };
  }
  return { coins: Math.min(coins, rules.flatCoins), xp: Math.min(xp, rules.flatXp), runNumber, tier: 'flat' };
}

/* ============================ classroom league ============================ */

interface LeagueTeamRow {
  id: string;
  name: string;
  code: string;
  created_by: string;
  created_at: number;
}

const LEAGUE_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function leagueWeeklyScores(db: DatabaseSync, weekKey: string): Map<string, number> {
  const rows = db
    .prepare(
      `SELECT uid, COALESCE(SUM(score_points), 0) AS score FROM game_events
       WHERE week_key = ? GROUP BY uid`
    )
    .all(weekKey) as unknown as Array<{ uid: string; score: number }>;
  return new Map(rows.map((r) => [r.uid, Math.max(0, Math.floor(Number(r.score) || 0))]));
}

/**
 * League standings for the current Bangkok week. Team weeklyScore is the
 * SUM of members' game_events score_points; the join code is only shown
 * to team members and the team creator. No coin rewards.
 */
export function leagueDto(db: DatabaseSync, uid: string, now: number = Date.now()) {
  ensureGameModes2Schema(db);
  const weekKey = weekKeyFor(now);
  const scores = leagueWeeklyScores(db, weekKey);
  const teams = db
    .prepare('SELECT * FROM league_teams ORDER BY created_at ASC, id ASC LIMIT 200')
    .all() as unknown as LeagueTeamRow[];
  const members = db
    .prepare('SELECT uid, team_id, display_name FROM league_members')
    .all() as unknown as Array<{ uid: string; team_id: string; display_name: string }>;
  const membersByTeam = new Map<string, typeof members>();
  for (const m of members) {
    const list = membersByTeam.get(m.team_id) ?? [];
    list.push(m);
    membersByTeam.set(m.team_id, list);
  }
  const myMembership = members.find((m) => m.uid === uid);

  const standings = teams
    .map((team) => {
      const teamMembers = membersByTeam.get(team.id) ?? [];
      const weeklyScore = teamMembers.reduce((sum, m) => sum + (scores.get(m.uid) ?? 0), 0);
      return { team, teamMembers, weeklyScore };
    })
    .sort((a, b) => b.weeklyScore - a.weeklyScore || a.team.name.localeCompare(b.team.name, 'th'));

  let rank = 0;
  let prevScore: number | null = null;
  const ranked = standings.map((entry, i) => {
    if (prevScore === null || entry.weeklyScore !== prevScore) rank = i + 1;
    prevScore = entry.weeklyScore;
    return { ...entry, rank };
  });

  const canSeeCode = (team: LeagueTeamRow): boolean =>
    team.created_by === uid || myMembership?.team_id === team.id;

  const teamsDto = ranked.map(({ team, teamMembers, weeklyScore, rank: teamRank }) => ({
    id: team.id,
    name: team.name,
    code: canSeeCode(team) ? team.code : null,
    memberCount: teamMembers.length,
    weeklyScore,
    rank: teamRank,
  }));

  let myTeam: Record<string, unknown> | null = null;
  if (myMembership) {
    const mine = ranked.find((entry) => entry.team.id === myMembership.team_id);
    if (mine) {
      myTeam = {
        id: mine.team.id,
        name: mine.team.name,
        code: mine.team.code,
        memberCount: mine.teamMembers.length,
        weeklyScore: mine.weeklyScore,
        rank: mine.rank,
        members: mine.teamMembers
          .map((m) => ({
            uid: m.uid,
            name: m.display_name,
            weeklyScore: scores.get(m.uid) ?? 0,
          }))
          .sort((a, b) => b.weeklyScore - a.weeklyScore || a.name.localeCompare(b.name, 'th')),
      };
    }
  }
  return { weekKey, myTeam, teams: teamsDto };
}

/* ============================ routes ============================ */

interface Modes2RunRow {
  id: string;
  uid: string;
  mode: Modes2Mode;
  status: 'playing' | 'finished' | 'abandoned';
  grade: string | null;
  state_json: string;
  deadline_at: number | null;
  started_at: number;
  last_activity_at: number;
  finished_at: number | null;
  summary_json: string | null;
}

interface Modes2State {
  score: number;
  streak: number;
  maxStreak: number;
  correct: number;
  answered: number;
  flagged: number;
  /** Next prompt index (mental/vocab). */
  index: number;
  promptStartedAt: number;
  grade: GradeLevel;
  /** Current secret prompt: mental {text,answer} / vocab {pairId,english,thai}. */
  current: Record<string, unknown> | null;
  usedPairIds: string[];
  /** Sequence fields. */
  round: number;
  length: number;
  lives: number;
  roundsCleared: number;
  sequence: SequenceItem[];
  showStartedAt: number;
  showMs: number;
  recallDeadlineAt: number;
  expiredNaturally: boolean;
}

function freshState(grade: GradeLevel, now: number): Modes2State {
  return {
    score: 0,
    streak: 0,
    maxStreak: 0,
    correct: 0,
    answered: 0,
    flagged: 0,
    index: 0,
    promptStartedAt: now,
    grade,
    current: null,
    usedPairIds: [],
    round: 1,
    length: SEQUENCE_START_LENGTH,
    lives: SEQUENCE_LIVES,
    roundsCleared: 0,
    sequence: [],
    showStartedAt: now,
    showMs: sequenceShowMs(SEQUENCE_START_LENGTH),
    recallDeadlineAt: now + sequenceShowMs(SEQUENCE_START_LENGTH) + SEQUENCE_RECALL_SEC * 1000,
    expiredNaturally: false,
  };
}

export function registerGameModes2Routes(router: Router, deps: GameModes2Deps): void {
  const { db, requireVerifiedUser, logAudit, getClientIp } = deps;
  const nowFn = deps.nowFn ?? (() => Date.now());
  const rng = deps.rng ?? Math.random;
  ensureGameModes2Schema(db);

  type Res = Parameters<RequestHandler>[1];
  const fail = (
    res: Res,
    status: number,
    error: string,
    code: string,
    extra: Record<string, unknown> = {}
  ) => res.status(status).json({ ok: false, error, code, ...extra });

  const hits = new Map<string, number[]>();
  const rateLimited = (uid: string, bucket: string, limit: number, now: number): boolean => {
    const key = `${bucket}:${uid}`;
    const recent = (hits.get(key) ?? []).filter((t) => now - t < 60000);
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 5000) {
      for (const [k, v] of hits) if (v.every((t) => now - t >= 60000)) hits.delete(k);
    }
    return recent.length > limit;
  };

  const principalOf = (req: Modes2Request, res: Res): Modes2Principal | null => {
    const principal = req.verifiedPrincipal;
    if (!principal?.id) {
      fail(res, 401, 'กรุณาเข้าสู่ระบบก่อนเล่น', 'AUTH_REQUIRED');
      return null;
    }
    if (principal.status && principal.status !== 'ACTIVE') {
      fail(res, 403, 'บัญชีนี้ยังไม่เปิดใช้งาน', 'ACCOUNT_NOT_ACTIVE');
      return null;
    }
    return principal;
  };

  const roleOf = (principal: Modes2Principal): string => (principal.role ?? '').toUpperCase();
  const isAdmin = (principal: Modes2Principal): boolean =>
    roleOf(principal) === 'ADMIN' || roleOf(principal) === 'SUPER_ADMIN';

  const gateBlocked = (res: Res, principal: Modes2Principal, now: number): boolean => {
    if (!deps.checkGate) return false;
    const gate = deps.checkGate(principal, now);
    if (gate?.blocked) {
      res
        .status(403)
        .json(gate.body ?? { ok: false, error: 'ยังเริ่มเล่นไม่ได้ในขณะนี้', code: 'GATE_BLOCKED' });
      return true;
    }
    return false;
  };

  /* ---------- run persistence ---------- */

  const saveRun = (
    run: Modes2RunRow,
    state: Modes2State,
    patch: Partial<{
      status: Modes2RunRow['status'];
      deadlineAt: number | null;
      finishedAt: number | null;
      summary: Record<string, unknown> | null;
    }>,
    now: number
  ): Modes2RunRow => {
    const next: Modes2RunRow = {
      ...run,
      status: patch.status ?? run.status,
      state_json: JSON.stringify(state),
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
      `UPDATE game_modes2_runs
       SET status = ?, state_json = ?, deadline_at = ?, last_activity_at = ?,
           finished_at = ?, summary_json = ?, correct = ?, answered = ?,
           flagged = ?, rounds_cleared = ?, score = ?
       WHERE id = ?`
    ).run(
      next.status,
      next.state_json,
      next.deadline_at,
      next.last_activity_at,
      next.finished_at,
      next.summary_json,
      state.correct,
      state.answered,
      state.flagged,
      state.roundsCleared,
      state.score,
      next.id
    );
    return next;
  };

  const loadOwnedRun = (
    req: Modes2Request,
    res: Res,
    principal: Modes2Principal,
    mode: Modes2Mode,
    now: number
  ): { run: Modes2RunRow; state: Modes2State } | null => {
    const id = String(req.params.runId ?? '');
    const run = db.prepare('SELECT * FROM game_modes2_runs WHERE id = ?').get(id) as unknown as
      | Modes2RunRow
      | undefined;
    if (!run || run.uid !== principal.id || run.mode !== mode) {
      fail(res, 404, 'ไม่พบรอบการเล่นนี้', 'RUN_NOT_FOUND');
      return null;
    }
    const state: Modes2State = { ...freshState('P6', now), ...(JSON.parse(run.state_json) as Partial<Modes2State>) };
    if (run.status === 'playing' && now - run.last_activity_at > IDLE_ABANDON_MS) {
      saveRun(run, state, { status: 'abandoned', finishedAt: now }, now);
      fail(res, 409, 'รอบนี้หมดอายุเพราะไม่มีการเคลื่อนไหวนานเกิน 30 นาที', 'RUN_EXPIRED', {
        abandoned: true,
      });
      return null;
    }
    return { run, state };
  };

  /* ---------- prompts (secrets stay server-side) ---------- */

  const mentalPrompt = (state: Modes2State) => ({
    index: state.index,
    text: String(state.current?.text ?? ''),
    streak: state.streak,
    score: state.score,
    correct: state.correct,
    answered: state.answered,
  });

  const vocabPrompt = (state: Modes2State) => ({
    index: state.index,
    thai: String(state.current?.thai ?? ''),
    wordLength: String(state.current?.english ?? '').split('/')[0].trim().length,
    streak: state.streak,
    score: state.score,
    correct: state.correct,
    answered: state.answered,
  });

  const sequencePrompt = (state: Modes2State) => ({
    round: state.round,
    sequence: state.sequence,
    lives: state.lives,
    score: state.score,
    showMs: state.showMs,
    recallSec: SEQUENCE_RECALL_SEC,
  });

  const promptFor = (mode: Modes2Mode, state: Modes2State) =>
    mode === 'mental' ? mentalPrompt(state) : mode === 'vocab' ? vocabPrompt(state) : sequencePrompt(state);

  const dealMental = (state: Modes2State): void => {
    const q = generateMentalQuestion(state.grade, state.correct, rng);
    state.current = { text: q.text, answer: q.answer };
  };

  /**
   * Pick the next vocab pair: no-repeat via practice_seen_questions
   * (mode='vocab_typing', deck='english_onet'), never repeating inside
   * the current run; on exhaustion the cycle resets keeping the most
   * recent 20 seen pairs out of the new cycle (arena match mirror).
   * Marked seen at deal time.
   */
  const dealVocab = (uid: string, state: Modes2State, now: number): boolean => {
    const pairs = vocabPairs();
    if (pairs.length === 0) return false;
    const used = new Set(state.usedPairIds);
    const seenRows = db
      .prepare(
        `SELECT question_id FROM practice_seen_questions
         WHERE uid = ? AND mode = ? AND deck = ? ORDER BY seen_at DESC`
      )
      .all(uid, VOCAB_SEEN_MODE, VOCAB_DECK_ID) as unknown as Array<{ question_id: string }>;
    const seenIds = new Set(seenRows.map((r) => r.question_id));
    let candidates = pairs.filter((p) => !seenIds.has(p.id) && !used.has(p.id));
    if (candidates.length === 0) {
      const keepRecent = seenRows
        .map((r) => r.question_id)
        .filter((id) => !used.has(id))
        .slice(0, KEEP_RECENT_ON_RESET);
      db.prepare(
        'DELETE FROM practice_seen_questions WHERE uid = ? AND mode = ? AND deck = ?'
      ).run(uid, VOCAB_SEEN_MODE, VOCAB_DECK_ID);
      const keepStmt = db.prepare(
        `INSERT OR IGNORE INTO practice_seen_questions (uid, mode, deck, question_id, seen_at)
         VALUES (?, ?, ?, ?, ?)`
      );
      keepRecent.forEach((id, i) =>
        keepStmt.run(uid, VOCAB_SEEN_MODE, VOCAB_DECK_ID, id, now - (keepRecent.length - i))
      );
      const keepSet = new Set(keepRecent);
      candidates = pairs.filter((p) => !keepSet.has(p.id) && !used.has(p.id));
      if (candidates.length === 0) candidates = pairs.filter((p) => !used.has(p.id));
      if (candidates.length === 0) return false;
    }
    const pair = candidates[Math.floor(rng() * candidates.length)];
    db.prepare(
      `INSERT OR REPLACE INTO practice_seen_questions (uid, mode, deck, question_id, seen_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(uid, VOCAB_SEEN_MODE, VOCAB_DECK_ID, pair.id, now);
    state.usedPairIds.push(pair.id);
    state.current = { pairId: pair.id, english: pair.leftText, thai: pair.rightText };
    return true;
  };

  const dealSequence = (state: Modes2State, now: number): void => {
    state.sequence = generateSequence(state.length, state.round, rng);
    state.showMs = sequenceShowMs(state.length);
    state.showStartedAt = now;
    state.recallDeadlineAt = now + state.showMs + SEQUENCE_RECALL_SEC * 1000;
  };

  /* ---------- finalize / rewards ---------- */

  const buildSummary = (
    run: Modes2RunRow,
    state: Modes2State,
    fields: {
      coinsGranted: number;
      xpGranted: number;
      eligible: boolean;
      rewardNoteTh: string;
      weekendMultiplier: number;
      wallet: ReturnType<typeof walletDto>;
      durationSec: number;
    }
  ): Record<string, unknown> => ({
    runId: run.id,
    mode: run.mode,
    correct: state.correct,
    answered: state.answered,
    score: state.score,
    maxStreak: state.maxStreak,
    roundsCleared: state.roundsCleared,
    coinsGranted: fields.coinsGranted,
    xpGranted: fields.xpGranted,
    eligible: fields.eligible,
    rewardNoteTh: fields.rewardNoteTh,
    weekendMultiplier: fields.weekendMultiplier,
    wallet: fields.wallet,
    durationSec: fields.durationSec,
    flagged: state.flagged,
  });

  const finalizeRun = (
    run: Modes2RunRow,
    state: Modes2State,
    now: number,
    req: Modes2Request
  ): { run: Modes2RunRow; summary: Record<string, unknown> } => {
    if (run.status === 'finished' && run.summary_json) {
      return { run, summary: JSON.parse(run.summary_json) as Record<string, unknown> };
    }
    const mode = run.mode;
    const rules = MODES2_RULES[mode];
    const durationSec =
      mode === 'sequence'
        ? Math.max(0, Math.floor((now - run.started_at) / 1000))
        : Math.min(MODES2_DURATION_SEC, Math.max(0, Math.floor((now - run.started_at) / 1000)));
    const computed = computeModes2Reward(mode, {
      correct: state.correct,
      answered: state.answered,
      maxStreak: state.maxStreak,
      roundsCleared: state.roundsCleared,
      flagged: state.flagged,
      durationSec,
      expiredNaturally: state.expiredNaturally,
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

    let coinsGranted = 0;
    let xpGranted = 0;
    let weekendMultiplier = 1;
    let wallet: ReturnType<typeof walletDto>;
    const notes: string[] = [];

    if (!computed.eligible) {
      // Mirror arena: ineligible runs grant nothing; the stored summary
      // makes finish/answer replays idempotent.
      wallet = walletDto(ensureEconomyWallet(db, run.uid, now));
      notes.push(`รอบนี้ยังไม่เข้าเงื่อนไขรับรางวัล (${computed.ineligibleReasonsTh.join(', ')})`);
    } else {
      const diminished = applyModes2Diminishing(mode, computed.coins, computed.xp, priorRewardedRuns);
      let coinsRequested = diminished.coins;
      const xpRequested = diminished.xp;
      // Weekend multiplier BEFORE the per-mode daily source cap clamp.
      weekendMultiplier = weekendCoinMultiplier(db, now);
      if (weekendMultiplier > 1) coinsRequested *= weekendMultiplier;
      const sourceRemaining = Math.max(0, rules.dailySourceCap - sourceCoinsToday);
      const sourceTrimmed = coinsRequested > sourceRemaining;
      if (sourceTrimmed) coinsRequested = sourceRemaining;

      const grant = grantEconomyReward(db, {
        uid: run.uid,
        coins: coinsRequested,
        xp: xpRequested,
        source: rules.source,
        idempotencyKey: `modes2:${run.id}`,
        meta: {
          runId: run.id,
          mode,
          grade: state.grade,
          correct: state.correct,
          answered: state.answered,
          score: state.score,
          maxStreak: state.maxStreak,
          roundsCleared: state.roundsCleared,
          flagged: state.flagged,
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

    const summary = buildSummary(run, state, {
      coinsGranted,
      xpGranted,
      eligible: computed.eligible,
      rewardNoteTh: notes.join(' · '),
      weekendMultiplier,
      wallet,
      durationSec,
    });
    const saved = saveRun(run, state, { status: 'finished', finishedAt: now, summary }, now);
    try {
      recordGameEvent(db, {
        uid: run.uid,
        eventId: `modes2:${run.id}`,
        mode,
        correct: state.correct,
        answered: state.answered,
        score: state.score,
        win:
          mode === 'sequence' ? state.roundsCleared >= 5 : state.correct >= 10,
        eligible: computed.eligible,
        roundsCleared: state.roundsCleared,
        displayName: req.verifiedPrincipal?.displayName ?? null,
        meta: { runId: run.id, grade: state.grade, maxStreak: state.maxStreak },
        now,
        audit: logAudit,
        actorRole: req.verifiedPrincipal?.role ?? null,
        ipAddress: getClientIp(req),
      });
    } catch (err) {
      console.error('[game-modes2] event record failed', run.id, err);
    }
    logAudit({
      actorUserId: run.uid,
      actorRole: req.verifiedPrincipal?.role ?? null,
      eventType: 'MODES2_RUN_FINISHED',
      targetId: run.id,
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: `Modes2 ${mode} run finished correct=${state.correct}/${state.answered} roundsCleared=${state.roundsCleared} granted=${coinsGranted}c/${xpGranted}xp eligible=${computed.eligible} weekendMultiplier=${weekendMultiplier}`,
    });
    return { run: saved, summary };
  };

  const rulesDto = () => ({
    mental: {
      labelTh: MODES2_RULES.mental.labelTh,
      durationSec: MODES2_DURATION_SEC,
      maxCoinsPerRun: MODES2_RULES.mental.maxCoinsPerRun,
      maxXpPerRun: MODES2_RULES.mental.maxXpPerRun,
      dailySourceCap: MODES2_RULES.mental.dailySourceCap,
      flatCoins: MODES2_RULES.mental.flatCoins,
      flatXp: MODES2_RULES.mental.flatXp,
      minCorrect: 3,
    },
    sequence: {
      labelTh: MODES2_RULES.sequence.labelTh,
      startLength: SEQUENCE_START_LENGTH,
      lives: SEQUENCE_LIVES,
      roundCap: SEQUENCE_ROUND_CAP,
      recallSec: SEQUENCE_RECALL_SEC,
      maxCoinsPerRun: MODES2_RULES.sequence.maxCoinsPerRun,
      maxXpPerRun: MODES2_RULES.sequence.maxXpPerRun,
      dailySourceCap: MODES2_RULES.sequence.dailySourceCap,
      flatCoins: MODES2_RULES.sequence.flatCoins,
      flatXp: MODES2_RULES.sequence.flatXp,
      minRoundsCleared: 2,
    },
    vocab: {
      labelTh: MODES2_RULES.vocab.labelTh,
      durationSec: MODES2_DURATION_SEC,
      deckSize: vocabPairs().length,
      maxCoinsPerRun: MODES2_RULES.vocab.maxCoinsPerRun,
      maxXpPerRun: MODES2_RULES.vocab.maxXpPerRun,
      dailySourceCap: MODES2_RULES.vocab.dailySourceCap,
      flatCoins: MODES2_RULES.vocab.flatCoins,
      flatXp: MODES2_RULES.vocab.flatXp,
      minCorrect: 3,
    },
  });

  /* ---------- me ---------- */

  router.get('/game/modes2/me', requireVerifiedUser(), (req: Modes2Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    const league = leagueDto(db, principal.id, now);
    return res.json({
      ok: true,
      weekend: getWeekendEvent(db, now),
      league: { myTeam: league.myTeam, teams: league.teams },
      rules: rulesDto(),
      wallet: walletDto(ensureEconomyWallet(db, principal.id, now)),
    });
  });

  /* ---------- start / answer / finish / abandon ---------- */

  const parseMode = (req: Modes2Request, res: Res): Modes2Mode | null => {
    const mode = String(req.params.mode ?? '');
    if (mode !== 'mental' && mode !== 'sequence' && mode !== 'vocab') {
      fail(res, 400, 'โหมดเกมไม่ถูกต้อง', 'INVALID_MODE');
      return null;
    }
    return mode;
  };

  router.post('/game/modes2/:mode/start', requireVerifiedUser(), (req: Modes2Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const mode = parseMode(req, res);
    if (!mode) return;
    const now = nowFn();
    if (gateBlocked(res, principal, now)) return;
    if (rateLimited(principal.id, 'modes2-start', START_RATE_PER_MIN, now)) {
      return fail(res, 429, 'เริ่มรอบถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
    }
    // Mental difficulty follows the student's grade; the gate blocks
    // students without a grade, admins/graduated fall back to P6.
    const grade: GradeLevel =
      mode === 'mental' ? (getGradePlanStatus(db, principal.id, now).grade ?? 'P6') : 'P6';
    const state = freshState(grade, now);
    if (mode === 'mental') dealMental(state);
    if (mode === 'vocab' && !dealVocab(principal.id, state, now)) {
      return fail(res, 503, 'คลังคำศัพท์ไม่พร้อมใช้งาน กรุณาลองใหม่', 'VOCAB_UNAVAILABLE');
    }
    if (mode === 'sequence') dealSequence(state, now);
    const deadlineAt =
      mode === 'sequence' ? state.recallDeadlineAt : now + MODES2_DURATION_SEC * 1000;

    // A new run abandons the prior playing run of the same mode.
    db.prepare(
      `UPDATE game_modes2_runs SET status = 'abandoned', finished_at = ?
       WHERE uid = ? AND mode = ? AND status = 'playing'`
    ).run(now, principal.id, mode);
    const runId = `modes2_${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO game_modes2_runs
         (id, uid, mode, status, grade, state_json, deadline_at, started_at,
          last_activity_at, created_at)
       VALUES (?, ?, ?, 'playing', ?, ?, ?, ?, ?, ?)`
    ).run(runId, principal.id, mode, grade, JSON.stringify(state), deadlineAt, now, now, now);

    return res.json({
      ok: true,
      runId,
      mode,
      grade: mode === 'mental' ? grade : undefined,
      timeLeftSec: Math.max(0, Math.ceil((deadlineAt - now) / 1000)),
      deadlineAt,
      prompt: promptFor(mode, state),
    });
  });

  const answerBase = (state: Modes2State) => ({
    score: state.score,
    streak: state.streak,
    maxStreak: state.maxStreak,
    correctCount: state.correct,
    answered: state.answered,
    flaggedCount: state.flagged,
  });

  router.post(
    '/game/modes2/:mode/:runId/answer',
    requireVerifiedUser(),
    (req: Modes2Request, res) => {
      const principal = principalOf(req, res);
      if (!principal) return;
      const mode = parseMode(req, res);
      if (!mode) return;
      const now = nowFn();
      if (rateLimited(principal.id, 'modes2-action', ACTION_RATE_PER_MIN, now)) {
        return fail(res, 429, 'เล่นถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
      }
      const loaded = loadOwnedRun(req, res, principal, mode, now);
      if (!loaded) return;
      const { run, state } = loaded;
      if (run.status === 'finished') {
        return fail(res, 409, 'รอบนี้จบแล้ว', 'RUN_FINISHED', {
          finished: true,
          summary: run.summary_json ? JSON.parse(run.summary_json) : null,
        });
      }
      if (run.status === 'abandoned') {
        return fail(res, 409, 'รอบนี้ถูกยกเลิกแล้ว', 'RUN_ABANDONED', { abandoned: true });
      }
      const body = (req.body ?? {}) as Record<string, unknown>;

      /* ----- sequence answer ----- */
      if (mode === 'sequence') {
        const round = body.round;
        if (!Number.isInteger(round) || round !== state.round) {
          return fail(res, 409, 'รอบนี้ตอบไปแล้วหรือลำดับรอบไม่ถูกต้อง', 'DUPLICATE_ANSWER');
        }
        if (
          !Array.isArray(body.sequence) ||
          body.sequence.some((v) => typeof v !== 'string' && typeof v !== 'number')
        ) {
          return fail(res, 400, 'รูปแบบลำดับคำตอบไม่ถูกต้อง', 'INVALID_SEQUENCE');
        }
        if (now < state.showStartedAt + state.showMs) {
          return fail(res, 409, 'รอดูจนจบก่อนแล้วค่อยตอบ', 'TOO_EARLY', {
            retryAfterMs: state.showStartedAt + state.showMs - now,
          });
        }
        const submitted = (body.sequence as Array<string | number>).map((v) => String(v));
        const expected = state.sequence.map((item) => item.value);
        const timeout = now > state.recallDeadlineAt + GRACE_MS;
        const correct =
          !timeout &&
          submitted.length === expected.length &&
          submitted.every((value, i) => value === expected[i]);
        state.answered += 1;
        if (correct) {
          state.roundsCleared += 1;
          state.correct = state.roundsCleared;
          state.streak += 1;
          state.maxStreak = Math.max(state.maxStreak, state.streak);
          state.score += state.length * 10;
          state.length += 1;
        } else {
          state.lives -= 1;
          state.streak = 0;
          state.length = Math.max(SEQUENCE_START_LENGTH, state.length - 1);
        }
        const finished = state.lives <= 0 || state.round >= SEQUENCE_ROUND_CAP;
        if (finished) {
          const { summary } = finalizeRun(run, state, now, req);
          return res.json({
            ok: true,
            correct,
            flagged: false,
            timeout,
            ...answerBase(state),
            lives: state.lives,
            round: state.round,
            timeLeftSec: 0,
            finished: true,
            nextPrompt: null,
            summary,
            correctSequence: expected,
          });
        }
        state.round += 1;
        dealSequence(state, now);
        saveRun(run, state, { deadlineAt: state.recallDeadlineAt }, now);
        return res.json({
          ok: true,
          correct,
          flagged: false,
          timeout,
          ...answerBase(state),
          lives: state.lives,
          round: state.round,
          timeLeftSec: Math.max(0, Math.ceil((state.recallDeadlineAt - now) / 1000)),
          finished: false,
          nextPrompt: sequencePrompt(state),
          summary: null,
          correctSequence: expected,
        });
      }

      /* ----- mental / vocab answer ----- */
      const index = body.index;
      if (!Number.isInteger(index) || index !== state.index) {
        return fail(res, 409, 'ข้อนี้ตอบไปแล้วหรือลำดับข้อไม่ถูกต้อง', 'DUPLICATE_ANSWER');
      }
      const deadlineAt = run.deadline_at ?? run.started_at + MODES2_DURATION_SEC * 1000;
      const correctAnswer =
        mode === 'mental' ? Number(state.current?.answer ?? 0) : String(state.current?.english ?? '');
      if (now > deadlineAt + GRACE_MS) {
        state.expiredNaturally = true;
        const { summary } = finalizeRun(run, state, now, req);
        return res.json({
          ok: true,
          correct: false,
          flagged: false,
          timeout: true,
          ...answerBase(state),
          timeLeftSec: 0,
          finished: true,
          nextPrompt: null,
          summary,
          correctAnswer,
        });
      }
      let correctRaw: boolean;
      if (mode === 'mental') {
        const parsed = parseNumericAnswer(body.answer);
        if (parsed === null) {
          return fail(res, 400, 'กรุณากรอกคำตอบเป็นตัวเลข', 'INVALID_ANSWER');
        }
        correctRaw = Math.abs(parsed - Number(state.current?.answer ?? NaN)) <= 0.0051;
      } else {
        if (typeof body.answer !== 'string' || !body.answer.trim()) {
          return fail(res, 400, 'กรุณาพิมพ์คำศัพท์ภาษาอังกฤษ', 'INVALID_ANSWER');
        }
        correctRaw = isVocabAnswerCorrect(String(state.current?.english ?? ''), body.answer);
      }
      const flagged = now - state.promptStartedAt < MODES2_FLAG_MS;
      const correct = correctRaw && !flagged;
      state.answered += 1;
      state.index += 1;
      if (flagged) state.flagged += 1;
      if (correct) {
        state.correct += 1;
        state.streak += 1;
        state.maxStreak = Math.max(state.maxStreak, state.streak);
        state.score += 100 + Math.min(state.streak - 1, 10) * 10;
      } else {
        state.streak = 0;
      }
      if (now >= deadlineAt) {
        state.expiredNaturally = true;
        const { summary } = finalizeRun(run, state, now, req);
        return res.json({
          ok: true,
          correct,
          flagged,
          timeout: false,
          ...answerBase(state),
          timeLeftSec: 0,
          finished: true,
          nextPrompt: null,
          summary,
          correctAnswer,
        });
      }
      if (mode === 'mental') dealMental(state);
      else if (!dealVocab(principal.id, state, now)) {
        const { summary } = finalizeRun(run, state, now, req);
        return res.json({
          ok: true,
          correct,
          flagged,
          timeout: false,
          ...answerBase(state),
          timeLeftSec: 0,
          finished: true,
          nextPrompt: null,
          summary,
          correctAnswer,
        });
      }
      state.promptStartedAt = now;
      saveRun(run, state, {}, now);
      return res.json({
        ok: true,
        correct,
        flagged,
        timeout: false,
        ...answerBase(state),
        timeLeftSec: Math.max(0, Math.ceil((deadlineAt - now) / 1000)),
        finished: false,
        nextPrompt: promptFor(mode, state),
        summary: null,
        correctAnswer,
      });
    }
  );

  router.post(
    '/game/modes2/:mode/:runId/finish',
    requireVerifiedUser(),
    (req: Modes2Request, res) => {
      const principal = principalOf(req, res);
      if (!principal) return;
      const mode = parseMode(req, res);
      if (!mode) return;
      const now = nowFn();
      if (rateLimited(principal.id, 'modes2-action', ACTION_RATE_PER_MIN, now)) {
        return fail(res, 429, 'เล่นถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
      }
      const loaded = loadOwnedRun(req, res, principal, mode, now);
      if (!loaded) return;
      const { run, state } = loaded;
      if (run.status === 'abandoned') {
        return fail(res, 409, 'รอบนี้ถูกยกเลิกแล้ว', 'RUN_ABANDONED', { abandoned: true });
      }
      if (
        mode !== 'sequence' &&
        run.deadline_at !== null &&
        now >= run.deadline_at
      ) {
        state.expiredNaturally = true;
      }
      // Idempotent: finalizeRun returns the stored summary for finished runs.
      const { summary } = finalizeRun(run, state, now, req);
      return res.json({ ok: true, finished: true, summary });
    }
  );

  router.post(
    '/game/modes2/:mode/:runId/abandon',
    requireVerifiedUser(),
    (req: Modes2Request, res) => {
      const principal = principalOf(req, res);
      if (!principal) return;
      const mode = parseMode(req, res);
      if (!mode) return;
      const now = nowFn();
      if (rateLimited(principal.id, 'modes2-action', ACTION_RATE_PER_MIN, now)) {
        return fail(res, 429, 'เล่นถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
      }
      const loaded = loadOwnedRun(req, res, principal, mode, now);
      if (!loaded) return;
      const { run, state } = loaded;
      if (run.status === 'finished') {
        return fail(res, 409, 'รอบนี้จบแล้ว ยกเลิกไม่ได้', 'RUN_FINISHED', {
          finished: true,
          summary: run.summary_json ? JSON.parse(run.summary_json) : null,
        });
      }
      if (run.status === 'playing') {
        const summary = buildSummary(run, state, {
          coinsGranted: 0,
          xpGranted: 0,
          eligible: false,
          rewardNoteTh: 'ยกเลิกรอบนี้ จึงไม่ได้รางวัล',
          weekendMultiplier: weekendCoinMultiplier(db, now),
          wallet: walletDto(ensureEconomyWallet(db, run.uid, now)),
          durationSec: Math.max(0, Math.floor((now - run.started_at) / 1000)),
        });
        saveRun(run, state, { status: 'abandoned', finishedAt: now, summary }, now);
        return res.json({ ok: true, abandoned: true, summary });
      }
      return res.json({
        ok: true,
        abandoned: true,
        summary: run.summary_json ? JSON.parse(run.summary_json) : null,
      });
    }
  );

  /* ---------- classroom league ---------- */

  router.get('/game/league', requireVerifiedUser(), (req: Modes2Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (principal.displayName && principal.displayName !== principal.id) {
      db.prepare('UPDATE league_members SET display_name = ? WHERE uid = ?').run(
        principal.displayName.slice(0, 40),
        principal.id
      );
    }
    const league = leagueDto(db, principal.id, now);
    return res.json({ ok: true, weekKey: league.weekKey, myTeam: league.myTeam, teams: league.teams });
  });

  router.post('/game/league/teams', requireVerifiedUser(), (req: Modes2Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (!isAdmin(principal) && roleOf(principal) !== 'TEACHER') {
      return fail(res, 403, 'เฉพาะครูหรือผู้ดูแลเท่านั้นที่สร้างทีมได้', 'FORBIDDEN');
    }
    if (rateLimited(principal.id, 'league-create', LEAGUE_RATE_PER_MIN, now)) {
      return fail(res, 429, 'สร้างทีมถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (name.length < 2 || name.length > 40) {
      return fail(res, 400, 'ชื่อทีมต้องยาว 2–40 ตัวอักษร', 'INVALID_TEAM_NAME');
    }
    let code: string | null = null;
    for (let attempt = 0; attempt < 20 && !code; attempt++) {
      const candidate = Array.from(
        { length: 6 },
        () => LEAGUE_CODE_ALPHABET[crypto.randomInt(LEAGUE_CODE_ALPHABET.length)]
      ).join('');
      const taken = db.prepare('SELECT id FROM league_teams WHERE code = ?').get(candidate);
      if (!taken) code = candidate;
    }
    if (!code) return fail(res, 503, 'สร้างรหัสทีมไม่สำเร็จ กรุณาลองใหม่', 'CODE_GENERATION_FAILED');
    const teamId = `team_${crypto.randomUUID()}`;
    db.prepare(
      'INSERT INTO league_teams (id, name, code, created_by, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(teamId, name, code, principal.id, now);
    logAudit({
      actorUserId: principal.id,
      actorRole: principal.role ?? null,
      eventType: 'LEAGUE_TEAM_CREATED',
      targetId: teamId,
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: `League team created name=${name}`,
    });
    const league = leagueDto(db, principal.id, now);
    return res.json({
      ok: true,
      team: league.teams.find((t) => t.id === teamId) ?? { id: teamId, name, code, memberCount: 0, weeklyScore: 0, rank: league.teams.length },
      myTeam: league.myTeam,
      teams: league.teams,
    });
  });

  router.post('/game/league/join', requireVerifiedUser(), (req: Modes2Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    // Joining a team is not playing: no pretest/curfew/grade gate.
    if (rateLimited(principal.id, 'league-join', 20, now)) {
      return fail(res, 429, 'ลองรหัสทีมถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
    }
    const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    if (!code) return fail(res, 400, 'กรุณากรอกรหัสทีม', 'INVALID_TEAM_CODE');
    const team = db.prepare('SELECT * FROM league_teams WHERE code = ?').get(code) as unknown as
      | LeagueTeamRow
      | undefined;
    if (!team) return fail(res, 404, 'ไม่พบทีมจากรหัสนี้', 'TEAM_NOT_FOUND');
    const membership = db
      .prepare('SELECT team_id FROM league_members WHERE uid = ?')
      .get(principal.id) as unknown as { team_id: string } | undefined;
    if (membership && membership.team_id !== team.id) {
      return fail(res, 409, 'อยู่ในทีมอื่นอยู่แล้ว ต้องออกจากทีมเดิมก่อน', 'ALREADY_IN_TEAM');
    }
    if (!membership) {
      db.prepare(
        'INSERT INTO league_members (uid, team_id, display_name, joined_at) VALUES (?, ?, ?, ?)'
      ).run(principal.id, team.id, (principal.displayName ?? 'ผู้เล่น').slice(0, 40), now);
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role ?? null,
        eventType: 'LEAGUE_TEAM_JOINED',
        targetId: team.id,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `League team joined team=${team.name}`,
      });
    }
    const league = leagueDto(db, principal.id, now);
    return res.json({ ok: true, weekKey: league.weekKey, myTeam: league.myTeam, teams: league.teams });
  });

  router.post('/game/league/leave', requireVerifiedUser(), (req: Modes2Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (rateLimited(principal.id, 'league-leave', LEAGUE_RATE_PER_MIN, now)) {
      return fail(res, 429, 'กดถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
    }
    const resDel = db.prepare('DELETE FROM league_members WHERE uid = ?').run(principal.id) as unknown as {
      changes: number;
    };
    const left = Number(resDel.changes ?? 0) > 0;
    if (left) {
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role ?? null,
        eventType: 'LEAGUE_TEAM_LEFT',
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: 'League team left',
      });
    }
    const league = leagueDto(db, principal.id, now);
    return res.json({
      ok: true,
      left,
      weekKey: league.weekKey,
      myTeam: league.myTeam,
      teams: league.teams,
    });
  });

  /* ---------- admin weekend toggle ---------- */

  const weekendDto = (now: number) => {
    const weekend = getWeekendEvent(db, now);
    return { ok: true, ...weekend, weekend };
  };

  router.get('/admin/game-event/weekend', requireVerifiedUser(), (req: Modes2Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    if (!isAdmin(principal)) {
      return fail(res, 403, 'เฉพาะผู้ดูแลเท่านั้น', 'FORBIDDEN');
    }
    return res.json(weekendDto(nowFn()));
  });

  router.put('/admin/game-event/weekend', requireVerifiedUser(), (req: Modes2Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    if (!isAdmin(principal)) {
      return fail(res, 403, 'เฉพาะผู้ดูแลเท่านั้น', 'FORBIDDEN');
    }
    if (typeof req.body?.enabled !== 'boolean') {
      return fail(res, 400, 'กรุณาระบุ enabled เป็น true หรือ false', 'INVALID_ENABLED');
    }
    const now = nowFn();
    setWeekendDoubleEnabled(db, req.body.enabled, principal.id, now);
    logAudit({
      actorUserId: principal.id,
      actorRole: principal.role ?? null,
      eventType: 'GAME_EVENT_WEEKEND_UPDATED',
      targetId: 'weekend_double',
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: `Weekend double-coins event ${req.body.enabled ? 'enabled' : 'disabled'}`,
    });
    return res.json(weekendDto(now));
  });
}
