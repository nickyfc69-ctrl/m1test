/**
 * Modes4: ห้องทดลองวิทย์ (science lab experiments), ฟังศัพท์ (listening
 * vocab) and จับจุดเปลี่ยน (spot-the-change memory grid), plus guilds
 * (กิลด์) with collective weekly missions.
 *
 * Server-authoritative like modes2/modes3: prompts are generated here,
 * correct answers never leave this module before the player answers
 * (listening exception documented below), timers/scoring are server-side,
 * rewards use per-run cap 40 coins / 60 XP, per-mode daily source cap
 * 120 coins (arena_science / arena_listening / arena_spot), diminishing
 * runs 1-3 full, 4-6 half, 7+ flat 8c/12xp, weekend coin multiplier
 * before the per-mode cap, then grantEconomyReward (global 600/900
 * caps). The pretest/curfew/grade gate applies on run start only;
 * guild endpoints are auth-only (no gate for viewing/joining/claiming).
 *
 * No-repeat: science experiment ids (grade-filtered like sentence) and
 * listening vocab ids are tracked per user in practice_seen_questions
 * and never repeat until the pool is exhausted; the cycle then resets
 * keeping the most recent 20 out (modes3 mirror).
 *
 * Listening honesty note: the client speaks the word with TTS, so
 * `speakWord` must be in the prompt/replay payload. A determined player
 * can read speakWord in devtools — that is inherent to client-side TTS
 * and accepted; the correct Thai meaning / correct choice index is
 * never sent before answering, and spelling is graded server-side.
 *
 * Guild weekly missions are collective: progress lives in guild_events
 * (see gameExpansion.recordGuildProgressForEvent, hooked inside
 * recordGameEvent for every server-scored finish incl. modes4 and the
 * Daily Pretest pass). Guild leaderboard = sum of members' weekly
 * score_points from game_events. Mission rewards claim once per member
 * per week inside the global 600-coin daily cap.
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
  type EconomyAuditFn,
} from './economyRoutes.ts';
import {
  ensureGameExpansionSchema,
  recordGameEvent,
  recordGuildProgressForEvent,
  weekKeyFor,
  type GuildEventKind,
} from './gameExpansion.ts';
import { getGradePlanStatus, type GradeLevel } from './gradePlan.ts';
import { ARENA_MATCH_DECKS } from './arenaMatchDecks.ts';
import { sciencePoolForGrade, type ScienceLabItem } from './scienceLabBank.ts';

export interface Modes4Principal {
  id: string;
  email?: string;
  displayName?: string;
  role?: string;
  status?: string;
}

interface Modes4Request extends Request {
  verifiedPrincipal?: Modes4Principal;
}

export interface GameModes4Deps {
  db: DatabaseSync;
  requireVerifiedUser: (opts?: { bypassCache?: boolean }) => RequestHandler;
  logAudit: EconomyAuditFn;
  getClientIp: (req: Request) => string;
  nowFn?: () => number;
  rng?: () => number;
  checkGate?: (
    principal: Modes4Principal,
    now: number
  ) => { blocked: boolean; body?: unknown } | null;
}

export type Modes4Mode = 'science' | 'listening' | 'spot';

export const MODES4_RULES: Record<
  Modes4Mode,
  { labelTh: string; source: string; maxCoinsPerRun: number; maxXpPerRun: number; dailySourceCap: number; flatCoins: number; flatXp: number; perQuestionSec: number }
> = {
  science: { labelTh: 'ห้องทดลองวิทย์', source: 'arena_science', maxCoinsPerRun: 40, maxXpPerRun: 60, dailySourceCap: 120, flatCoins: 8, flatXp: 12, perQuestionSec: 30 },
  listening: { labelTh: 'ฟังศัพท์', source: 'arena_listening', maxCoinsPerRun: 40, maxXpPerRun: 60, dailySourceCap: 120, flatCoins: 8, flatXp: 12, perQuestionSec: 20 },
  spot: { labelTh: 'จับจุดเปลี่ยน', source: 'arena_spot', maxCoinsPerRun: 40, maxXpPerRun: 60, dailySourceCap: 120, flatCoins: 8, flatXp: 12, perQuestionSec: 15 },
};

export const MODES4_ROUNDS = 10;
export const MODES4_FLAG_MS = 300;
export const LISTENING_MAX_REPLAYS = 3;
export const SPOT_LIVES = 3;
const GRACE_MS = 2000;
const IDLE_ABANDON_MS = 30 * 60_000;
const KEEP_RECENT_ON_RESET = 20;
const START_RATE_PER_MIN = 30;
const ACTION_RATE_PER_MIN = 300;
const GUILD_RATE_PER_MIN = 60;

/* ============================ schema ============================ */

export function ensureGameModes4Schema(db: DatabaseSync): void {
  ensureEconomySchema(db);
  ensureGameExpansionSchema(db); // game_events, practice_seen_questions, guild tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS game_modes4_runs (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      mode TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'playing',
      grade TEXT,
      state_json TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      last_activity_at INTEGER NOT NULL,
      finished_at INTEGER,
      summary_json TEXT,
      correct INTEGER NOT NULL DEFAULT 0,
      answered INTEGER NOT NULL DEFAULT 0,
      flagged INTEGER NOT NULL DEFAULT 0,
      score INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_modes4_runs_uid_mode_status
      ON game_modes4_runs (uid, mode, status);
  `);
  try {
    db.prepare(
      `DELETE FROM game_modes4_runs
       WHERE status != 'playing'
         AND COALESCE(finished_at, last_activity_at) < ?`
    ).run(Date.now() - 7 * 24 * 60 * 60 * 1000);
  } catch { /* best-effort cleanup */ }
}

/* ============================ helpers ============================ */

type Rng = () => number;

function shuffled<T>(rng: Rng, arr: readonly T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function sample<T>(rng: Rng, arr: readonly T[], n: number): T[] {
  return shuffled(rng, arr).slice(0, n);
}

/* ============================ listening pool ============================ */

export interface ListeningWord {
  id: string;
  word: string;
  meaningTh: string;
}

let listeningPoolCache: ListeningWord[] | null = null;

/**
 * English vocab pool from the arena match decks (english_onet, which
 * already includes matchVocabExpansion). Deduped by word and by Thai
 * meaning so meaning choices can never contain two correct answers.
 */
export function listeningPool(): ListeningWord[] {
  if (listeningPoolCache) return listeningPoolCache;
  const deck = ARENA_MATCH_DECKS.find((d) => d.id === 'english_onet');
  const seenWords = new Set<string>();
  const seenMeanings = new Set<string>();
  const pool: ListeningWord[] = [];
  for (const pair of deck?.pairs ?? []) {
    const word = pair.leftText.trim();
    const meaningTh = pair.rightText.trim();
    if (!/^[A-Za-z][A-Za-z' -]*$/.test(word) || !meaningTh) continue;
    const wordKey = word.toLowerCase();
    if (seenWords.has(wordKey) || seenMeanings.has(meaningTh)) continue;
    seenWords.add(wordKey);
    seenMeanings.add(meaningTh);
    pool.push({ id: pair.id, word, meaningTh });
  }
  listeningPoolCache = pool;
  return pool;
}

export function normalizeSpelling(text: unknown): string {
  return String(text ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/* ============================ spot grids ============================ */

export const SPOT_SHAPES = ['circle', 'square', 'triangle', 'diamond', 'star', 'hexagon', 'heart', 'cross'] as const;
export const SPOT_COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'teal'] as const;

const SHAPE_LABEL_TH: Record<string, string> = {
  circle: 'วงกลม', square: 'สี่เหลี่ยม', triangle: 'สามเหลี่ยม', diamond: 'ข้าวหลามตัด',
  star: 'ดาว', hexagon: 'หกเหลี่ยม', heart: 'หัวใจ', cross: 'กากบาท',
};
const COLOR_LABEL_TH: Record<string, string> = {
  red: 'สีแดง', blue: 'สีน้ำเงิน', green: 'สีเขียว', yellow: 'สีเหลือง',
  purple: 'สีม่วง', orange: 'สีส้ม', pink: 'สีชมพู', teal: 'สีเขียวอมฟ้า',
};

export interface SpotCell {
  id: string;
  shape: string;
  color: string;
}

export interface SpotRound {
  gridSize: number;
  showMs: number;
  gridA: SpotCell[];
  gridB: SpotCell[];
  changedCellId: string;
  changeDescTh: string;
}

/** Grid size ramp 3x3 -> 5x5 across the 10 rounds. */
export function spotGridSizeFor(index: number): number {
  if (index <= 2) return 3;
  if (index <= 5) return 4;
  return 5;
}

/**
 * Memorize time is generous and grows with grid size so children can
 * actually scan every cell: 3x3 = 6s, 4x4 = 9s, 5x5 = 12s.
 * (Previously 4.5s shrinking to 2s — players reported ไม่เห็นเปลี่ยน.)
 */
export function spotShowMsFor(index: number): number {
  const gridSize = spotGridSizeFor(index);
  if (gridSize <= 3) return 6000;
  if (gridSize === 4) return 9000;
  return 12000;
}

/**
 * Build one spot round: gridA to memorize, gridB identical except exactly
 * one cell changes BOTH shape and color, so the change is unmistakably
 * visible (shape-only or color-only changes were too subtle / could look
 * identical). All shape/color combos in a grid are unique so the changed
 * cell is unambiguous.
 */
export function buildSpotRound(index: number, rng: Rng = Math.random): SpotRound {
  const gridSize = spotGridSizeFor(index);
  const cellCount = gridSize * gridSize;
  const combos: Array<{ shape: string; color: string }> = [];
  for (const shape of SPOT_SHAPES) for (const color of SPOT_COLORS) combos.push({ shape, color });
  const picked = sample(rng, combos, cellCount);
  const gridA: SpotCell[] = picked.map((c, i) => ({ id: `c${i}`, shape: c.shape, color: c.color }));

  const changedIdx = Math.floor(rng() * cellCount);
  const original = gridA[changedIdx];
  const usedCombos = new Set(gridA.map((c) => `${c.shape}/${c.color}`));
  let replacement = original;
  for (let attempt = 0; attempt < 50; attempt++) {
    const candidate = {
      shape: SPOT_SHAPES[Math.floor(rng() * SPOT_SHAPES.length)],
      color: SPOT_COLORS[Math.floor(rng() * SPOT_COLORS.length)],
    };
    // BOTH must differ so the changed cell can never look the same.
    if (candidate.shape === original.shape || candidate.color === original.color) continue;
    if (usedCombos.has(`${candidate.shape}/${candidate.color}`)) continue;
    replacement = { id: original.id, ...candidate };
    break;
  }
  if (replacement === original) {
    // Deterministic fallback: first free combo differing in both shape+color.
    const free = combos.find(
      (c) => !usedCombos.has(`${c.shape}/${c.color}`) && c.shape !== original.shape && c.color !== original.color
    ) ?? combos.find((c) => !usedCombos.has(`${c.shape}/${c.color}`)) ?? combos[0];
    replacement = { id: original.id, ...free };
  }
  const gridB = gridA.map((c, i) => (i === changedIdx ? replacement : c));
  const row = Math.floor(changedIdx / gridSize) + 1;
  const col = (changedIdx % gridSize) + 1;
  const changeDescTh =
    `ช่องแถวที่ ${row} คอลัมน์ที่ ${col} เปลี่ยนจาก${SHAPE_LABEL_TH[original.shape]}${COLOR_LABEL_TH[original.color]} ` +
    `เป็น${SHAPE_LABEL_TH[replacement.shape]}${COLOR_LABEL_TH[replacement.color]}`;
  return {
    gridSize,
    showMs: spotShowMsFor(index),
    gridA,
    gridB,
    changedCellId: original.id,
    changeDescTh,
  };
}

/* ============================ reward math (modes3 mirror) ============================ */

export interface Modes4RunStats {
  correct: number;
  answered: number;
  maxStreak: number;
  flagged: number;
  durationSec: number;
  finishedAllRounds: boolean;
}

export function computeModes4Reward(mode: Modes4Mode, s: Modes4RunStats) {
  const rules = MODES4_RULES[mode];
  const reasons: string[] = [];
  if (s.flagged >= 3) reasons.push('ตอบเร็วผิดปกติตั้งแต่ 3 ครั้งขึ้นไป');
  if (s.correct < 3) reasons.push('ตอบถูกน้อยกว่า 3 ข้อ');
  if (!s.finishedAllRounds && s.durationSec < 20) reasons.push('เล่นน้อยกว่า 20 วินาที');
  const accuracy = s.answered > 0 ? s.correct / s.answered : 0;
  const accBonus = accuracy >= 0.9 ? 10 : accuracy >= 0.7 ? 6 : accuracy >= 0.5 ? 3 : 0;
  const coins = Math.min(rules.maxCoinsPerRun, s.correct * 3 + accBonus + Math.min(5, s.maxStreak));
  const xp = Math.min(rules.maxXpPerRun, s.correct * 4 + accBonus + Math.min(10, s.maxStreak * 2));
  return { coins, xp, eligible: reasons.length === 0, ineligibleReasonsTh: reasons };
}

export function applyModes4Diminishing(
  mode: Modes4Mode, coins: number, xp: number, priorRewardedRunsToday: number
): { coins: number; xp: number; runNumber: number; tier: 'full' | 'half' | 'flat' } {
  const runNumber = priorRewardedRunsToday + 1;
  const rules = MODES4_RULES[mode];
  if (runNumber <= 3) return { coins, xp, runNumber, tier: 'full' };
  if (runNumber <= 6) return { coins: Math.floor(coins / 2), xp: Math.floor(xp / 2), runNumber, tier: 'half' };
  return { coins: Math.min(coins, rules.flatCoins), xp: Math.min(xp, rules.flatXp), runNumber, tier: 'flat' };
}

/* ============================ guild definitions ============================ */

export interface GuildMissionDef {
  id: string;
  labelTh: string;
  kind: GuildEventKind;
  target: number;
  reward: number;
}

export const GUILD_MISSIONS: GuildMissionDef[] = [
  { id: 'guild_correct_200', labelTh: 'สมาชิกกิลด์ตอบถูกสะสม 200 ข้อในสัปดาห์นี้', kind: 'correct', target: 200, reward: 100 },
  { id: 'guild_games_30', labelTh: 'สมาชิกกิลด์เล่นจบเกมสะสม 30 รอบในสัปดาห์นี้', kind: 'games', target: 30, reward: 80 },
  { id: 'guild_pretest_10', labelTh: 'สมาชิกกิลด์ผ่าน Daily Pretest สะสม 10 ครั้งในสัปดาห์นี้', kind: 'pretest_pass', target: 10, reward: 80 },
];

export const GUILD_NAME_MAX = 30;
export const GUILD_ANNOUNCEMENT_MAX = 200;

const BLOCKED_WORDS = ['เหี้ย', 'ไอ้สัตว์', 'สัส', 'fuck', 'shit', 'bitch', 'asshole', 'dick', 'pussy'];
const LINK_RE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|xyz|top|info|biz|co|th)\b)/i;

/** Profanity / link check for guild name + announcement (rejected, not stripped). */
export function containsBlockedText(text: string): boolean {
  const lower = text.toLowerCase();
  if (LINK_RE.test(text)) return true;
  return BLOCKED_WORDS.some((w) => lower.includes(w));
}

interface GuildRow {
  id: string;
  name: string;
  code: string;
  leader_uid: string;
  announcement: string;
  announcement_at: number | null;
  created_at: number;
}

interface GuildMemberRow {
  guild_id: string;
  uid: string;
  display_name: string;
  joined_at: number;
}

function guildOfUser(db: DatabaseSync, uid: string): { guild: GuildRow; member: GuildMemberRow } | null {
  const member = db
    .prepare('SELECT * FROM game_guild_members WHERE uid = ?')
    .get(uid) as unknown as GuildMemberRow | undefined;
  if (!member) return null;
  const guild = db
    .prepare('SELECT * FROM game_guilds WHERE id = ?')
    .get(member.guild_id) as unknown as GuildRow | undefined;
  if (!guild) return null;
  return { guild, member };
}

function memberWeeklyScore(db: DatabaseSync, uid: string, weekKey: string): number {
  const row = db
    .prepare('SELECT COALESCE(SUM(score_points), 0) AS s FROM game_events WHERE uid = ? AND week_key = ?')
    .get(uid, weekKey) as unknown as { s: number } | undefined;
  return Math.max(0, Number(row?.s ?? 0) || 0);
}

function guildMissionProgress(db: DatabaseSync, guildId: string, weekKey: string): Record<GuildEventKind, number> {
  const rows = db
    .prepare(
      `SELECT kind, COALESCE(SUM(amount), 0) AS total FROM guild_events
       WHERE guild_id = ? AND week_key = ? GROUP BY kind`
    )
    .all(guildId, weekKey) as unknown as Array<{ kind: string; total: number }>;
  const progress: Record<GuildEventKind, number> = { correct: 0, games: 0, pretest_pass: 0 };
  for (const r of rows) {
    if (r.kind in progress) progress[r.kind as GuildEventKind] = Math.max(0, Number(r.total) || 0);
  }
  return progress;
}

export function guildMeDto(db: DatabaseSync, uid: string, now: number = Date.now()) {
  ensureGameModes4Schema(db);
  const weekKey = weekKeyFor(now);
  const mine = guildOfUser(db, uid);

  let guild: Record<string, unknown> | null = null;
  let members: Array<{ name: string; weeklyScore: number; isLeader: boolean }> = [];
  let missions: Array<Record<string, unknown>>;

  if (mine) {
    const memberRows = db
      .prepare('SELECT * FROM game_guild_members WHERE guild_id = ? ORDER BY joined_at ASC, uid ASC')
      .all(mine.guild.id) as unknown as GuildMemberRow[];
    members = memberRows
      .map((m) => ({
        name: m.display_name || 'ผู้เล่น',
        weeklyScore: memberWeeklyScore(db, m.uid, weekKey),
        isLeader: m.uid === mine.guild.leader_uid,
      }))
      .sort((a, b) => b.weeklyScore - a.weeklyScore || a.name.localeCompare(b.name));
    const leader = memberRows.find((m) => m.uid === mine.guild.leader_uid);
    guild = {
      id: mine.guild.id,
      name: mine.guild.name,
      code: mine.guild.code,
      isLeader: mine.guild.leader_uid === uid,
      leaderName: leader?.display_name || 'ผู้เล่น',
      memberCount: memberRows.length,
      announcement: mine.guild.announcement ?? '',
      announcementAt: mine.guild.announcement_at ?? null,
    };
    const progress = guildMissionProgress(db, mine.guild.id, weekKey);
    const claims = db
      .prepare('SELECT mission_id FROM game_guild_mission_claims WHERE uid = ? AND week_key = ?')
      .all(uid, weekKey) as unknown as Array<{ mission_id: string }>;
    const claimedIds = new Set(claims.map((c) => c.mission_id));
    missions = GUILD_MISSIONS.map((def) => {
      const raw = progress[def.kind];
      return {
        id: def.id,
        labelTh: def.labelTh,
        progress: Math.min(raw, def.target),
        target: def.target,
        reward: def.reward,
        completed: raw >= def.target,
        claimed: claimedIds.has(def.id),
      };
    });
  } else {
    missions = GUILD_MISSIONS.map((def) => ({
      id: def.id,
      labelTh: def.labelTh,
      progress: 0,
      target: def.target,
      reward: def.reward,
      completed: false,
      claimed: false,
    }));
  }

  const guildRows = db.prepare('SELECT * FROM game_guilds').all() as unknown as GuildRow[];
  const leaderboard = guildRows
    .map((g) => {
      const memberRows = db
        .prepare('SELECT uid FROM game_guild_members WHERE guild_id = ?')
        .all(g.id) as unknown as Array<{ uid: string }>;
      const weeklyScore = memberRows.reduce((sum, m) => sum + memberWeeklyScore(db, m.uid, weekKey), 0);
      return { name: g.name, memberCount: memberRows.length, weeklyScore };
    })
    .sort((a, b) => b.weeklyScore - a.weeklyScore || a.name.localeCompare(b.name))
    .slice(0, 10);

  return { guild, members, missions, leaderboard };
}

/* ============================ routes ============================ */

interface Modes4RunRow {
  id: string;
  uid: string;
  mode: Modes4Mode;
  status: 'playing' | 'finished' | 'abandoned';
  grade: string | null;
  state_json: string;
  started_at: number;
  last_activity_at: number;
  finished_at: number | null;
  summary_json: string | null;
}

interface Modes4State {
  score: number;
  streak: number;
  maxStreak: number;
  correct: number;
  answered: number;
  flagged: number;
  index: number;
  lives: number;
  grade: GradeLevel;
  promptStartedAt: number;
  /** Secret current prompt (answers stay server-side). */
  current: Record<string, unknown> | null;
  usedIds: string[];
}

function freshState(grade: GradeLevel, now: number): Modes4State {
  return {
    score: 0, streak: 0, maxStreak: 0, correct: 0, answered: 0, flagged: 0,
    index: 0, lives: SPOT_LIVES, grade, promptStartedAt: now, current: null, usedIds: [],
  };
}

export function registerGameModes4Routes(router: Router, deps: GameModes4Deps): void {
  const { db, requireVerifiedUser, logAudit, getClientIp } = deps;
  const nowFn = deps.nowFn ?? (() => Date.now());
  const rng = deps.rng ?? Math.random;
  ensureGameModes4Schema(db);

  type Res = Parameters<RequestHandler>[1];
  const fail = (res: Res, status: number, error: string, code: string, extra: Record<string, unknown> = {}) =>
    res.status(status).json({ ok: false, error, code, ...extra });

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

  const principalOf = (req: Modes4Request, res: Res): Modes4Principal | null => {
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

  const gateBlocked = (res: Res, principal: Modes4Principal, now: number): boolean => {
    if (!deps.checkGate) return false;
    const gate = deps.checkGate(principal, now);
    if (gate?.blocked) {
      res.status(403).json(gate.body ?? { ok: false, error: 'ยังเริ่มเล่นไม่ได้ในขณะนี้', code: 'GATE_BLOCKED' });
      return true;
    }
    return false;
  };

  /* ---------- no-repeat picking (modes3 mirror) ---------- */

  const pickUnseen = (
    uid: string, seenMode: string, deck: string, poolIds: string[], usedInRun: string[], now: number
  ): string | null => {
    const used = new Set(usedInRun);
    const seenRows = db
      .prepare(
        `SELECT question_id FROM practice_seen_questions
         WHERE uid = ? AND mode = ? AND deck = ? ORDER BY seen_at DESC`
      )
      .all(uid, seenMode, deck) as unknown as Array<{ question_id: string }>;
    const seenIds = new Set(seenRows.map((r) => r.question_id));
    let candidates = poolIds.filter((id) => !seenIds.has(id) && !used.has(id));
    if (candidates.length === 0) {
      const keepRecent = seenRows.map((r) => r.question_id).filter((id) => !used.has(id)).slice(0, KEEP_RECENT_ON_RESET);
      db.prepare('DELETE FROM practice_seen_questions WHERE uid = ? AND mode = ? AND deck = ?').run(uid, seenMode, deck);
      const keepStmt = db.prepare(
        `INSERT OR IGNORE INTO practice_seen_questions (uid, mode, deck, question_id, seen_at) VALUES (?, ?, ?, ?, ?)`
      );
      keepRecent.forEach((id, i) => keepStmt.run(uid, seenMode, deck, id, now - (keepRecent.length - i)));
      const keepSet = new Set(keepRecent);
      candidates = poolIds.filter((id) => !keepSet.has(id) && !used.has(id));
      if (candidates.length === 0) candidates = poolIds.filter((id) => !used.has(id));
      if (candidates.length === 0) return null;
    }
    const id = candidates[Math.floor(rng() * candidates.length)];
    db.prepare(
      `INSERT OR REPLACE INTO practice_seen_questions (uid, mode, deck, question_id, seen_at) VALUES (?, ?, ?, ?, ?)`
    ).run(uid, seenMode, deck, id, now);
    return id;
  };

  const dealNext = (uid: string, mode: Modes4Mode, state: Modes4State, now: number): boolean => {
    state.promptStartedAt = now;
    if (mode === 'science') {
      const pool: ScienceLabItem[] = sciencePoolForGrade(state.grade);
      const id = pickUnseen(uid, 'science_lab', 'experiments', pool.map((s) => s.id), state.usedIds, now);
      if (!id) return false;
      const item = pool.find((s) => s.id === id);
      if (!item) return false;
      state.usedIds.push(id);
      const choices = shuffled(rng, item.choices);
      state.current = {
        itemId: item.id, kind: item.kind, grade: item.grade,
        titleTh: item.titleTh, scenarioTh: item.scenarioTh,
        variablesTh: item.variablesTh, questionTh: item.questionTh,
        choices, correctIndex: choices.indexOf(item.choices[item.correctIndex]),
        correctAnswerTh: item.choices[item.correctIndex],
        explanationTh: item.explanationTh,
      };
      return true;
    }
    if (mode === 'listening') {
      const pool = listeningPool();
      const id = pickUnseen(uid, 'listening_ear', 'vocab', pool.map((w) => w.id), state.usedIds, now);
      if (!id) return false;
      const item = pool.find((w) => w.id === id);
      if (!item) return false;
      state.usedIds.push(id);
      // Alternate meaning / spelling rounds.
      const answerType = state.index % 2 === 0 ? 'meaning' : 'spelling';
      let choices: string[] = [];
      let correctIndex = -1;
      if (answerType === 'meaning') {
        const wrong = sample(rng, pool.filter((w) => w.id !== item.id), 3).map((w) => w.meaningTh);
        choices = shuffled(rng, [item.meaningTh, ...wrong]);
        correctIndex = choices.indexOf(item.meaningTh);
      }
      state.current = {
        pairId: item.id, word: item.word, meaningTh: item.meaningTh,
        answerType, choices, correctIndex, replaysUsed: 0,
      };
      return true;
    }
    // spot
    const round = buildSpotRound(state.index, rng);
    state.current = {
      gridSize: round.gridSize, showMs: round.showMs,
      gridA: round.gridA, gridB: round.gridB,
      changedCellId: round.changedCellId, changeDescTh: round.changeDescTh,
      phase: 'memorize', memorizeStartedAt: now,
    };
    return true;
  };

  const promptFor = (mode: Modes4Mode, state: Modes4State, now: number) => {
    const current = state.current ?? {};
    let perQuestionSec = MODES4_RULES[mode].perQuestionSec;
    let timeLeftSec: number;
    if (mode === 'spot' && current.phase === 'memorize') {
      const showMs = Number(current.showMs ?? 0);
      perQuestionSec = Math.ceil(showMs / 1000);
      timeLeftSec = Math.max(0, Math.ceil((showMs - (now - Number(current.memorizeStartedAt ?? now))) / 1000));
    } else {
      const elapsedSec = Math.max(0, (now - state.promptStartedAt) / 1000);
      timeLeftSec = Math.max(0, Math.ceil(perQuestionSec - elapsedSec));
    }
    const base = {
      index: state.index,
      totalRounds: MODES4_ROUNDS,
      score: state.score,
      streak: state.streak,
      correct: state.correct,
      answered: state.answered,
      lives: state.lives,
      perQuestionSec,
      timeLeftSec,
    };
    if (mode === 'science') {
      return {
        ...base,
        science: {
          titleTh: String(current.titleTh ?? ''),
          scenarioTh: String(current.scenarioTh ?? ''),
          variablesTh: (current.variablesTh as string[]) ?? [],
          questionTh: String(current.questionTh ?? ''),
          choices: (current.choices as string[]) ?? [],
        },
      };
    }
    if (mode === 'listening') {
      return {
        ...base,
        listening: {
          answerType: String(current.answerType ?? 'meaning'),
          choices: (current.choices as string[]) ?? [],
          replaysLeft: Math.max(0, LISTENING_MAX_REPLAYS - Number(current.replaysUsed ?? 0)),
          // Client TTS needs the word; see honesty note in the file header.
          speakWord: String(current.word ?? ''),
        },
      };
    }
    const phase = current.phase === 'find' ? 'find' : 'memorize';
    return {
      ...base,
      spot: {
        grid: (phase === 'find' ? current.gridB : current.gridA) as SpotCell[] ?? [],
        gridSize: Number(current.gridSize ?? 3),
        showMs: phase === 'find' ? 0 : Number(current.showMs ?? 0),
        phase,
      },
    };
  };

  /* ---------- run persistence ---------- */

  const saveRun = (
    run: Modes4RunRow, state: Modes4State,
    patch: Partial<{ status: Modes4RunRow['status']; finishedAt: number | null; summary: Record<string, unknown> | null }>,
    now: number
  ): Modes4RunRow => {
    const next: Modes4RunRow = {
      ...run,
      status: patch.status ?? run.status,
      state_json: JSON.stringify(state),
      last_activity_at: now,
      finished_at: patch.finishedAt !== undefined ? patch.finishedAt : run.finished_at,
      summary_json: patch.summary !== undefined ? (patch.summary ? JSON.stringify(patch.summary) : null) : run.summary_json,
    };
    db.prepare(
      `UPDATE game_modes4_runs
       SET status = ?, state_json = ?, last_activity_at = ?, finished_at = ?,
           summary_json = ?, correct = ?, answered = ?, flagged = ?, score = ?
       WHERE id = ?`
    ).run(next.status, next.state_json, next.last_activity_at, next.finished_at, next.summary_json,
      state.correct, state.answered, state.flagged, state.score, next.id);
    return next;
  };

  const loadOwnedRun = (
    req: Modes4Request, res: Res, principal: Modes4Principal, now: number
  ): { run: Modes4RunRow; state: Modes4State } | null => {
    const id = String(req.params.runId ?? '');
    const run = db.prepare('SELECT * FROM game_modes4_runs WHERE id = ?').get(id) as unknown as Modes4RunRow | undefined;
    if (!run || run.uid !== principal.id) {
      fail(res, 404, 'ไม่พบรอบการเล่นนี้', 'RUN_NOT_FOUND');
      return null;
    }
    const state: Modes4State = { ...freshState('P6', now), ...(JSON.parse(run.state_json) as Partial<Modes4State>) };
    if (run.status === 'playing' && now - run.last_activity_at > IDLE_ABANDON_MS) {
      saveRun(run, state, { status: 'abandoned', finishedAt: now }, now);
      fail(res, 409, 'รอบนี้หมดอายุเพราะไม่มีการเคลื่อนไหวนานเกิน 30 นาที', 'RUN_EXPIRED', { abandoned: true });
      return null;
    }
    return { run, state };
  };

  /* ---------- finalize (modes3 mirror) ---------- */

  const finalizeRun = (
    run: Modes4RunRow, state: Modes4State, now: number, req: Modes4Request
  ): { run: Modes4RunRow; summary: Record<string, unknown> } => {
    if (run.status === 'finished' && run.summary_json) {
      return { run, summary: JSON.parse(run.summary_json) as Record<string, unknown> };
    }
    const mode = run.mode;
    const rules = MODES4_RULES[mode];
    const durationSec = Math.max(0, Math.floor((now - run.started_at) / 1000));
    const computed = computeModes4Reward(mode, {
      correct: state.correct, answered: state.answered, maxStreak: state.maxStreak,
      flagged: state.flagged, durationSec, finishedAllRounds: state.answered >= MODES4_ROUNDS,
    });
    const dateKey = bangkokDateKey(now);
    const ledgerAgg = db
      .prepare(
        `SELECT COALESCE(SUM(coins_delta), 0) AS coins_today,
                COALESCE(SUM(CASE WHEN coins_delta > 0 OR xp_delta > 0 THEN 1 ELSE 0 END), 0) AS rewarded_runs
         FROM economy_ledger WHERE uid = ? AND source = ? AND date_key = ?`
      )
      .get(run.uid, rules.source, dateKey) as unknown as { coins_today: number; rewarded_runs: number };
    const sourceCoinsToday = Math.max(0, Number(ledgerAgg?.coins_today ?? 0));
    const priorRewardedRuns = Math.max(0, Number(ledgerAgg?.rewarded_runs ?? 0));

    let coinsGranted = 0;
    let xpGranted = 0;
    let weekendMultiplier = 1;
    let wallet: ReturnType<typeof walletDto>;
    const notes: string[] = [];

    if (!computed.eligible) {
      wallet = walletDto(ensureEconomyWallet(db, run.uid, now));
      notes.push(`รอบนี้ยังไม่เข้าเงื่อนไขรับรางวัล (${computed.ineligibleReasonsTh.join(', ')})`);
    } else {
      const diminished = applyModes4Diminishing(mode, computed.coins, computed.xp, priorRewardedRuns);
      let coinsRequested = diminished.coins;
      const xpRequested = diminished.xp;
      weekendMultiplier = weekendCoinMultiplier(db, now);
      if (weekendMultiplier > 1) coinsRequested *= weekendMultiplier;
      const sourceRemaining = Math.max(0, rules.dailySourceCap - sourceCoinsToday);
      const sourceTrimmed = coinsRequested > sourceRemaining;
      if (sourceTrimmed) coinsRequested = sourceRemaining;
      const grant = grantEconomyReward(db, {
        uid: run.uid, coins: coinsRequested, xp: xpRequested,
        source: rules.source,
        idempotencyKey: `modes4:${run.id}`,
        meta: {
          runId: run.id, mode, grade: state.grade, correct: state.correct,
          answered: state.answered, score: state.score, maxStreak: state.maxStreak,
          flagged: state.flagged, durationSec, formulaCoins: computed.coins,
          formulaXp: computed.xp, runNumberToday: diminished.runNumber, weekendMultiplier,
        },
        now, audit: logAudit, actorRole: req.verifiedPrincipal?.role ?? null, ipAddress: getClientIp(req),
      });
      coinsGranted = grant.grantedCoins;
      xpGranted = grant.grantedXp;
      wallet = grant.wallet;
      notes.push(`ได้รับ ${coinsGranted} เหรียญ + ${xpGranted} XP`);
      if (weekendMultiplier > 1) notes.push('กิจกรรมสุดสัปดาห์ เหรียญ ×2 (ยังติดเพดานรายโหมดและเพดานรวมต่อวัน)');
      if (diminished.tier === 'half') notes.push(`เป็นรอบที่ ${diminished.runNumber} ของโหมดนี้วันนี้ รางวัลลดลงครึ่งหนึ่ง (รอบ 4–6)`);
      else if (diminished.tier === 'flat') notes.push(`เป็นรอบที่ ${diminished.runNumber} ของโหมดนี้วันนี้ รางวัลคงที่ ${rules.flatCoins} เหรียญ / ${rules.flatXp} XP (รอบที่ 7 เป็นต้นไป)`);
      if (sourceTrimmed) notes.push(`เหรียญจากโหมดนี้วันนี้ถึงเพดาน ${rules.dailySourceCap} เหรียญ/วันแล้ว จึงได้รับเท่าที่เหลือ`);
      if (coinsGranted < coinsRequested || xpGranted < xpRequested) notes.push('เหรียญ/XP รวมวันนี้ถึงเพดานรวม 600 เหรียญ / 900 XP ต่อวันแล้ว');
    }

    const summary: Record<string, unknown> = {
      runId: run.id, mode, correct: state.correct, answered: state.answered,
      totalRounds: MODES4_ROUNDS, score: state.score, maxStreak: state.maxStreak,
      lives: state.lives,
      coinsGranted, xpGranted, eligible: computed.eligible,
      rewardNoteTh: notes.join(' · '), weekendMultiplier, wallet, durationSec, flagged: state.flagged,
    };
    const saved = saveRun(run, state, { status: 'finished', finishedAt: now, summary }, now);
    try {
      // Weekly/season score + badges + guild missions all flow from here:
      // recordGameEvent hooks guild_events internally (correct + games).
      recordGameEvent(db, {
        uid: run.uid,
        eventId: `modes4:${run.id}`,
        mode,
        correct: state.correct,
        answered: state.answered,
        score: state.score,
        win: state.correct >= 7,
        eligible: computed.eligible,
        displayName: req.verifiedPrincipal?.displayName ?? null,
        meta: { runId: run.id, grade: state.grade, maxStreak: state.maxStreak },
        now, audit: logAudit, actorRole: req.verifiedPrincipal?.role ?? null, ipAddress: getClientIp(req),
      });
      // Explicit modes4-finish guild hook (idempotent on the same event id,
      // so this never double-counts with the recordGameEvent hook).
      if (computed.eligible) {
        recordGuildProgressForEvent(db, run.uid, `modes4:${run.id}`, mode, state.correct, now);
      }
    } catch (err) {
      console.error('[game-modes4] event record failed', run.id, err);
    }
    logAudit({
      actorUserId: run.uid, actorRole: req.verifiedPrincipal?.role ?? null,
      eventType: 'MODES4_RUN_FINISHED', targetId: run.id, status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: `Modes4 ${mode} run finished correct=${state.correct}/${state.answered} granted=${coinsGranted}c/${xpGranted}xp eligible=${computed.eligible} weekendMultiplier=${weekendMultiplier}`,
    });
    return { run: saved, summary };
  };

  /* ---------- run start ---------- */

  router.post('/game/modes4/runs', requireVerifiedUser(), (req: Modes4Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const modeRaw = String((req.body as Record<string, unknown> | undefined)?.mode ?? '');
    if (modeRaw !== 'science' && modeRaw !== 'listening' && modeRaw !== 'spot') {
      return fail(res, 400, 'โหมดเกมไม่ถูกต้อง', 'INVALID_MODE');
    }
    const mode = modeRaw as Modes4Mode;
    const now = nowFn();
    if (gateBlocked(res, principal, now)) return;
    if (rateLimited(principal.id, 'modes4-start', START_RATE_PER_MIN, now)) {
      return fail(res, 429, 'เริ่มรอบถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
    }
    const grade: GradeLevel = getGradePlanStatus(db, principal.id, now).grade ?? 'P6';
    const state = freshState(grade, now);
    if (!dealNext(principal.id, mode, state, now)) {
      return fail(res, 503, 'คลังคำถามไม่พร้อมใช้งาน กรุณาลองใหม่', 'POOL_UNAVAILABLE');
    }
    db.prepare(
      `UPDATE game_modes4_runs SET status = 'abandoned', finished_at = ?
       WHERE uid = ? AND mode = ? AND status = 'playing'`
    ).run(now, principal.id, mode);
    const runId = `modes4_${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO game_modes4_runs
         (id, uid, mode, status, grade, state_json, started_at, last_activity_at, created_at)
       VALUES (?, ?, ?, 'playing', ?, ?, ?, ?, ?)`
    ).run(runId, principal.id, mode, grade, JSON.stringify(state), now, now, now);
    return res.json({ ok: true, runId, mode, prompt: promptFor(mode, state, now) });
  });

  /* ---------- spot advance (memorize -> find) ---------- */

  router.post('/game/modes4/runs/:runId/advance', requireVerifiedUser(), (req: Modes4Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (rateLimited(principal.id, 'modes4-action', ACTION_RATE_PER_MIN, now)) {
      return fail(res, 429, 'ส่งคำสั่งถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
    }
    const loaded = loadOwnedRun(req, res, principal, now);
    if (!loaded) return;
    const { run, state } = loaded;
    if (run.mode !== 'spot') {
      return fail(res, 400, 'โหมดนี้ไม่มีขั้นตอนจำภาพ', 'INVALID_MODE_FOR_ACTION');
    }
    if (run.status !== 'playing' || !state.current) {
      return fail(res, 409, 'รอบนี้จบไปแล้ว กรุณาเริ่มรอบใหม่', 'RUN_NOT_PLAYING');
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (Number(body.index) !== state.index) {
      return fail(res, 409, 'คำสั่งซ้ำหรือข้ามข้อ กรุณารอข้อปัจจุบัน', 'ANSWER_OUT_OF_ORDER');
    }
    if (state.current.phase === 'find') {
      // Idempotent retry: already advanced, return the find prompt again.
      return res.json({ ok: true, prompt: promptFor('spot', state, now) });
    }
    const memorizeStartedAt = Number(state.current.memorizeStartedAt ?? now);
    const showMs = Number(state.current.showMs ?? 0);
    const elapsedMs = now - memorizeStartedAt;
    if (elapsedMs < showMs) {
      return fail(res, 409, 'ยังอยู่ในช่วงจำภาพ กรุณารอให้ครบเวลา', 'TOO_EARLY', {
        retryAfterMs: showMs - elapsedMs,
      });
    }
    state.current.phase = 'find';
    state.promptStartedAt = now;
    saveRun(run, state, {}, now);
    return res.json({ ok: true, prompt: promptFor('spot', state, now) });
  });

  /* ---------- listening replay ---------- */

  router.post('/game/modes4/runs/:runId/replay', requireVerifiedUser(), (req: Modes4Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (rateLimited(principal.id, 'modes4-action', ACTION_RATE_PER_MIN, now)) {
      return fail(res, 429, 'ขอฟังซ้ำถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
    }
    const loaded = loadOwnedRun(req, res, principal, now);
    if (!loaded) return;
    const { run, state } = loaded;
    if (run.mode !== 'listening') {
      return fail(res, 400, 'โหมดนี้ไม่มีการฟังซ้ำ', 'INVALID_MODE_FOR_ACTION');
    }
    if (run.status !== 'playing' || !state.current) {
      return fail(res, 409, 'รอบนี้จบไปแล้ว กรุณาเริ่มรอบใหม่', 'RUN_NOT_PLAYING');
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (Number(body.index) !== state.index) {
      return fail(res, 409, 'คำสั่งซ้ำหรือข้ามข้อ กรุณารอข้อปัจจุบัน', 'ANSWER_OUT_OF_ORDER');
    }
    const replaysUsed = Number(state.current.replaysUsed ?? 0);
    if (replaysUsed >= LISTENING_MAX_REPLAYS) {
      return fail(res, 409, `ฟังซ้ำครบ ${LISTENING_MAX_REPLAYS} ครั้งแล้วสำหรับข้อนี้`, 'REPLAY_LIMIT_REACHED', {
        replaysLeft: 0,
      });
    }
    state.current.replaysUsed = replaysUsed + 1;
    saveRun(run, state, {}, now);
    return res.json({
      ok: true,
      replaysLeft: LISTENING_MAX_REPLAYS - (replaysUsed + 1),
      // Client TTS needs the word; see honesty note in the file header.
      speakWord: String(state.current.word ?? ''),
    });
  });

  /* ---------- answer ---------- */

  router.post('/game/modes4/runs/:runId/answer', requireVerifiedUser(), (req: Modes4Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (rateLimited(principal.id, 'modes4-action', ACTION_RATE_PER_MIN, now)) {
      return fail(res, 429, 'ส่งคำตอบถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
    }
    const loaded = loadOwnedRun(req, res, principal, now);
    if (!loaded) return;
    const { run, state } = loaded;
    const mode = run.mode;
    if (run.status === 'finished' && run.summary_json) {
      return res.json({ ok: true, finished: true, summary: JSON.parse(run.summary_json) });
    }
    if (run.status !== 'playing' || !state.current) {
      return fail(res, 409, 'รอบนี้จบไปแล้ว กรุณาเริ่มรอบใหม่', 'RUN_NOT_PLAYING');
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (Number(body.index) !== state.index) {
      return fail(res, 409, 'คำตอบซ้ำหรือข้ามข้อ กรุณารอข้อปัจจุบัน', 'ANSWER_OUT_OF_ORDER');
    }
    if (mode === 'spot' && state.current.phase !== 'find') {
      return fail(res, 409, 'ยังอยู่ในช่วงจำภาพ ต้องรอภาพเปลี่ยนก่อนจึงตอบได้', 'SPOT_NOT_READY');
    }

    const perQuestionMs = MODES4_RULES[mode].perQuestionSec * 1000;
    const elapsedMs = now - state.promptStartedAt;
    const timeout = elapsedMs > perQuestionMs + GRACE_MS;
    const flagged = !timeout && elapsedMs < MODES4_FLAG_MS;

    let correct = false;
    let correctAnswerTh = '';
    let explanationTh = '';
    // Spot only: before/after grids returned AFTER answering so the UI can
    // show exactly what changed. Never included in a prompt (no leak).
    let spotReveal: Record<string, unknown> | undefined;
    if (mode === 'science') {
      const choice = Number(body.choiceIndex);
      const choices = (state.current.choices as string[]) ?? [];
      if (!Number.isInteger(choice) || choice < 0 || choice >= choices.length) {
        return fail(res, 400, 'ตัวเลือกไม่ถูกต้อง', 'INVALID_CHOICE');
      }
      correct = choice === Number(state.current.correctIndex);
      correctAnswerTh = String(state.current.correctAnswerTh ?? '');
      explanationTh = String(state.current.explanationTh ?? '');
    } else if (mode === 'listening') {
      const word = String(state.current.word ?? '');
      const meaningTh = String(state.current.meaningTh ?? '');
      if (state.current.answerType === 'meaning') {
        const choice = Number(body.choiceIndex);
        const choices = (state.current.choices as string[]) ?? [];
        if (!Number.isInteger(choice) || choice < 0 || choice >= choices.length) {
          return fail(res, 400, 'ตัวเลือกไม่ถูกต้อง', 'INVALID_CHOICE');
        }
        correct = choice === Number(state.current.correctIndex);
      } else {
        if (typeof body.text !== 'string' || normalizeSpelling(body.text) === '') {
          return fail(res, 400, 'กรุณาพิมพ์คำศัพท์ที่ได้ยิน', 'INVALID_TEXT');
        }
        correct = normalizeSpelling(body.text) === normalizeSpelling(word);
      }
      correctAnswerTh = `${word} แปลว่า ${meaningTh}`;
      explanationTh = `คำว่า "${word}" แปลว่า ${meaningTh}`;
    } else {
      const cellId = String(body.cellId ?? '');
      const gridA = (state.current.gridA as SpotCell[]) ?? [];
      const gridB = (state.current.gridB as SpotCell[]) ?? [];
      // Timeout with no tap is a valid wrong answer, not a 400.
      if (!timeout && !gridB.some((c) => c.id === cellId)) {
        return fail(res, 400, 'ช่องที่เลือกไม่ถูกต้อง', 'INVALID_CELL');
      }
      correct = !timeout && cellId === String(state.current.changedCellId ?? '');
      correctAnswerTh = String(state.current.changeDescTh ?? '');
      explanationTh = String(state.current.changeDescTh ?? '');
      spotReveal = {
        gridSize: Number(state.current.gridSize ?? 3),
        beforeGrid: gridA,
        afterGrid: gridB,
        changedCellId: String(state.current.changedCellId ?? ''),
        selectedCellId: gridB.some((c) => c.id === cellId) ? cellId : null,
      };
    }
    if (timeout || flagged) correct = false;

    state.answered += 1;
    if (flagged) state.flagged += 1;
    let points = 0;
    if (correct) {
      state.correct += 1;
      state.streak += 1;
      state.maxStreak = Math.max(state.maxStreak, state.streak);
      const speedBonus = Math.max(0, Math.round(50 * (1 - Math.min(elapsedMs, perQuestionMs) / perQuestionMs)));
      points = 100 + speedBonus + Math.min(50, (state.streak - 1) * 10);
      state.score += points;
    } else {
      state.streak = 0;
      if (mode === 'spot') state.lives = Math.max(0, state.lives - 1);
    }
    state.index += 1;

    const resultBase = {
      ok: true, correct, flagged, timeout, points, score: state.score,
      streak: state.streak, correctCount: state.correct, answered: state.answered,
      lives: state.lives, correctAnswerTh, explanationTh,
      ...(spotReveal ? { spotReveal } : {}),
    };
    const finishedAll = state.answered >= MODES4_ROUNDS || (mode === 'spot' && state.lives <= 0);
    if (finishedAll) {
      const { summary } = finalizeRun(run, state, now, req);
      return res.json({ ...resultBase, finished: true, summary });
    }
    if (!dealNext(principal.id, mode, state, now)) {
      const { summary } = finalizeRun(run, state, now, req);
      return res.json({ ...resultBase, finished: true, summary });
    }
    saveRun(run, state, {}, now);
    return res.json({ ...resultBase, finished: false, nextPrompt: promptFor(mode, state, now) });
  });

  router.post('/game/modes4/runs/:runId/abandon', requireVerifiedUser(), (req: Modes4Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    const loaded = loadOwnedRun(req, res, principal, now);
    if (!loaded) return;
    const { run, state } = loaded;
    if (run.status === 'playing') saveRun(run, state, { status: 'abandoned', finishedAt: now }, now);
    return res.json({ ok: true });
  });

  /* ============================ guild routes (auth only, no gate) ============================ */

  const guildRateLimited = (res: Res, principal: Modes4Principal, now: number): boolean => {
    if (rateLimited(principal.id, 'guild', GUILD_RATE_PER_MIN, now)) {
      fail(res, 429, 'ทำรายการกิลด์ถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
      return true;
    }
    return false;
  };

  const displayNameOf = (principal: Modes4Principal): string =>
    (principal.displayName ?? '').trim().slice(0, 40) || 'ผู้เล่น';

  router.get('/game/guild/me', requireVerifiedUser(), (req: Modes4Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    // Keep the stored member name fresh for members/leader lists.
    if (principal.displayName) {
      try {
        db.prepare('UPDATE game_guild_members SET display_name = ? WHERE uid = ?')
          .run(displayNameOf(principal), principal.id);
      } catch { /* best effort */ }
    }
    return res.json({ ok: true, ...guildMeDto(db, principal.id, now) });
  });

  router.post('/game/guild', requireVerifiedUser(), (req: Modes4Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (guildRateLimited(res, principal, now)) return;
    const name = String((req.body as Record<string, unknown> | undefined)?.name ?? '').trim();
    if (name.length < 2 || name.length > GUILD_NAME_MAX) {
      return fail(res, 400, `ชื่อกิลด์ต้องยาว 2–${GUILD_NAME_MAX} ตัวอักษร`, 'INVALID_GUILD_NAME');
    }
    if (containsBlockedText(name)) {
      return fail(res, 400, 'ชื่อกิลด์มีคำไม่เหมาะสมหรือลิงก์ กรุณาเปลี่ยนชื่อ', 'BLOCKED_TEXT');
    }
    if (guildOfUser(db, principal.id)) {
      return fail(res, 409, 'คุณอยู่ในกิลด์อยู่แล้ว ออกจากกิลด์เดิมก่อนจึงสร้างใหม่ได้', 'ALREADY_IN_GUILD');
    }
    const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let attempt = 0; attempt < 20; attempt++) {
      code = Array.from({ length: 6 }, () => CODE_CHARS[Math.floor(rng() * CODE_CHARS.length)]).join('');
      const clash = db.prepare('SELECT id FROM game_guilds WHERE code = ?').get(code);
      if (!clash) break;
      code = '';
    }
    if (!code) return fail(res, 503, 'สร้างรหัสกิลด์ไม่สำเร็จ กรุณาลองใหม่', 'CODE_UNAVAILABLE');
    const guildId = `guild_${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO game_guilds (id, name, code, leader_uid, announcement, announcement_at, created_at)
       VALUES (?, ?, ?, ?, '', NULL, ?)`
    ).run(guildId, name, code, principal.id, now);
    db.prepare(
      'INSERT INTO game_guild_members (guild_id, uid, display_name, joined_at) VALUES (?, ?, ?, ?)'
    ).run(guildId, principal.id, displayNameOf(principal), now);
    logAudit({
      actorUserId: principal.id, actorRole: principal.role ?? null,
      eventType: 'GUILD_CREATED', targetId: guildId, status: 'SUCCESS',
      ipAddress: getClientIp(req), detail: `Guild created name=${name}`,
    });
    return res.json({ ok: true, ...guildMeDto(db, principal.id, now) });
  });

  router.post('/game/guild/join', requireVerifiedUser(), (req: Modes4Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (guildRateLimited(res, principal, now)) return;
    const code = String((req.body as Record<string, unknown> | undefined)?.code ?? '').trim().toUpperCase();
    if (!code) return fail(res, 400, 'กรุณาใส่รหัสกิลด์', 'INVALID_GUILD_CODE');
    if (guildOfUser(db, principal.id)) {
      return fail(res, 409, 'คุณอยู่ในกิลด์อยู่แล้ว ออกจากกิลด์เดิมก่อนจึงเข้าร่วมใหม่ได้', 'ALREADY_IN_GUILD');
    }
    const guild = db.prepare('SELECT * FROM game_guilds WHERE code = ?').get(code) as unknown as GuildRow | undefined;
    if (!guild) return fail(res, 404, 'ไม่พบกิลด์จากรหัสนี้ กรุณาตรวจสอบรหัสอีกครั้ง', 'GUILD_NOT_FOUND');
    db.prepare(
      'INSERT INTO game_guild_members (guild_id, uid, display_name, joined_at) VALUES (?, ?, ?, ?)'
    ).run(guild.id, principal.id, displayNameOf(principal), now);
    logAudit({
      actorUserId: principal.id, actorRole: principal.role ?? null,
      eventType: 'GUILD_JOINED', targetId: guild.id, status: 'SUCCESS',
      ipAddress: getClientIp(req), detail: `Joined guild ${guild.name}`,
    });
    return res.json({ ok: true, ...guildMeDto(db, principal.id, now) });
  });

  router.post('/game/guild/leave', requireVerifiedUser(), (req: Modes4Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (guildRateLimited(res, principal, now)) return;
    const mine = guildOfUser(db, principal.id);
    if (!mine) return fail(res, 409, 'คุณไม่ได้อยู่ในกิลด์ใด', 'NOT_IN_GUILD');
    db.prepare('DELETE FROM game_guild_members WHERE uid = ?').run(principal.id);
    const remaining = db
      .prepare('SELECT * FROM game_guild_members WHERE guild_id = ? ORDER BY joined_at ASC, uid ASC')
      .all(mine.guild.id) as unknown as GuildMemberRow[];
    if (remaining.length === 0) {
      db.prepare('DELETE FROM game_guilds WHERE id = ?').run(mine.guild.id);
    } else if (mine.guild.leader_uid === principal.id) {
      // Leadership passes to the longest-standing remaining member.
      db.prepare('UPDATE game_guilds SET leader_uid = ? WHERE id = ?')
        .run(remaining[0].uid, mine.guild.id);
    }
    logAudit({
      actorUserId: principal.id, actorRole: principal.role ?? null,
      eventType: 'GUILD_LEFT', targetId: mine.guild.id, status: 'SUCCESS',
      ipAddress: getClientIp(req), detail: `Left guild ${mine.guild.name}`,
    });
    return res.json({ ok: true, ...guildMeDto(db, principal.id, now) });
  });

  router.post('/game/guild/announcement', requireVerifiedUser(), (req: Modes4Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (guildRateLimited(res, principal, now)) return;
    const mine = guildOfUser(db, principal.id);
    if (!mine || mine.guild.leader_uid !== principal.id) {
      return fail(res, 403, 'เฉพาะหัวหน้ากิลด์เท่านั้นที่ตั้งประกาศได้', 'LEADER_ONLY');
    }
    const text = String((req.body as Record<string, unknown> | undefined)?.text ?? '').trim();
    if (text.length > GUILD_ANNOUNCEMENT_MAX) {
      return fail(res, 400, `ประกาศยาวเกิน ${GUILD_ANNOUNCEMENT_MAX} ตัวอักษร`, 'ANNOUNCEMENT_TOO_LONG');
    }
    if (containsBlockedText(text)) {
      return fail(res, 400, 'ประกาศมีคำไม่เหมาะสมหรือลิงก์ กรุณาแก้ไข', 'BLOCKED_TEXT');
    }
    db.prepare('UPDATE game_guilds SET announcement = ?, announcement_at = ? WHERE id = ?')
      .run(text, text ? now : null, mine.guild.id);
    return res.json({ ok: true, ...guildMeDto(db, principal.id, now) });
  });

  router.post('/game/guild/missions/claim', requireVerifiedUser(), (req: Modes4Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (guildRateLimited(res, principal, now)) return;
    const missionId = String((req.body as Record<string, unknown> | undefined)?.missionId ?? '');
    const def = GUILD_MISSIONS.find((m) => m.id === missionId);
    if (!def) return fail(res, 400, 'ไม่พบภารกิจกิลด์นี้', 'INVALID_MISSION');
    const mine = guildOfUser(db, principal.id);
    if (!mine) return fail(res, 409, 'คุณไม่ได้อยู่ในกิลด์ใด', 'NOT_IN_GUILD');
    const weekKey = weekKeyFor(now);
    const existing = db
      .prepare('SELECT granted FROM game_guild_mission_claims WHERE uid = ? AND week_key = ? AND mission_id = ?')
      .get(principal.id, weekKey, missionId) as unknown as { granted: number } | undefined;
    if (existing) {
      return fail(res, 409, 'รับรางวัลภารกิจนี้ของสัปดาห์นี้ไปแล้ว', 'ALREADY_CLAIMED', {
        coinsGranted: existing.granted,
        ...guildMeDto(db, principal.id, now),
      });
    }
    const progress = guildMissionProgress(db, mine.guild.id, weekKey)[def.kind];
    if (progress < def.target) {
      return fail(res, 409, 'ภารกิจกิลด์นี้ยังไม่สำเร็จ', 'MISSION_NOT_COMPLETED', {
        progress: Math.min(progress, def.target),
        target: def.target,
        ...guildMeDto(db, principal.id, now),
      });
    }
    const grant = grantEconomyReward(db, {
      uid: principal.id, coins: def.reward, xp: 0,
      source: 'guild_mission',
      idempotencyKey: `guild:${weekKey}:${principal.id}:${missionId}`,
      meta: { guildId: mine.guild.id, missionId, weekKey, progress },
      now, audit: logAudit, actorRole: principal.role ?? null, ipAddress: getClientIp(req),
    });
    db.prepare(
      `INSERT OR IGNORE INTO game_guild_mission_claims
         (guild_id, uid, week_key, mission_id, reward, granted, claimed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(mine.guild.id, principal.id, weekKey, missionId, def.reward, grant.grantedCoins, now);
    logAudit({
      actorUserId: principal.id, actorRole: principal.role ?? null,
      eventType: 'GUILD_MISSION_CLAIMED', targetId: mine.guild.id, status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: `Guild mission ${missionId} claimed granted=${grant.grantedCoins} week=${weekKey}`,
    });
    return res.json({
      ok: true,
      missionId,
      reward: def.reward,
      coinsGranted: grant.grantedCoins,
      claimed: true,
      wallet: grant.wallet,
      ...guildMeDto(db, principal.id, now),
    });
  });
}
