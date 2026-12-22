/**
 * Game expansion: achievements/badges, weekly leaderboard, async friend
 * challenges. Daily missions live in economyRoutes (missionProgress now
 * counts single-player runs + pretest pass + exam submits from server
 * tables); this module owns the rest.
 *
 * Central hook: every server-scored finish path (arena boss/blitz/tower/
 * match, bomb, PvP/AI, Daily Pretest pass, exam submit, friend challenge)
 * calls recordGameEvent exactly once per run/match/session (idempotent on
 * (uid, eventId)). Events feed the weekly leaderboard (Mon-Sun
 * Asia/Bangkok, normalized score points, per-event cap) and badge stats.
 * Badges are also derived from pre-existing tables (pvp stats/answers,
 * arena_runs, bomb_runs, daily_pretest_status, secure_exam_sessions) so
 * progress earned before this module existed still counts.
 *
 * Every coin reward goes through grantEconomyReward, i.e. inside the
 * global daily caps (600 coins / 900 XP per Bangkok day) and idempotent.
 * Badge rewards that are trimmed by the cap stay pending and are retried
 * on later syncs (once per Bangkok day) until fully granted, so earning a
 * badge on a capped day never loses the reward. Weekly top-3 and
 * challenge rewards are granted at claim/finish time inside the cap.
 */
import crypto from 'node:crypto';
import type { Request, RequestHandler, Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  bangkokDateKey,
  bangkokDayRangeMs,
  ensureEconomySchema,
  ensureEconomyWallet,
  grantEconomyReward,
  missionsDto,
  walletDto,
  weekendCoinMultiplier,
  type EconomyAuditFn,
} from './economyRoutes.ts';

export interface ExpansionPrincipal {
  id: string;
  email?: string;
  displayName?: string;
  role?: string;
  status?: string;
}

interface ExpansionRequest extends Request {
  verifiedPrincipal?: ExpansionPrincipal;
}

export interface GameExpansionDeps {
  db: DatabaseSync;
  requireVerifiedUser: (opts?: { bypassCache?: boolean }) => RequestHandler;
  logAudit: EconomyAuditFn;
  getClientIp: (req: Request) => string;
  /** Injectable clock for tests. */
  nowFn?: () => number;
  /**
   * Pretest/curfew/grade gate for create/join/start, wired in
   * secureExamRoutes from checkDailyPretestGate (kept injectable to avoid
   * a circular import with dailyPretest, which hooks recordGameEvent).
   */
  checkGate?: (
    principal: ExpansionPrincipal,
    now: number
  ) => { blocked: boolean; body?: unknown } | null;
}

export type GameMode =
  | 'pvp'
  | 'ai'
  | 'bomb'
  | 'boss'
  | 'blitz'
  | 'tower'
  | 'match'
  | 'pretest'
  | 'exam'
  | 'challenge'
  | 'mental'
  | 'vocab'
  | 'map'
  | 'sentence'
  | 'science'
  | 'listening'
  | 'reading'
  | 'fraction'
  | 'history'
  | 'quest'
  | 'remedial'
  | 'chart'
  | 'geometry'
  | 'idiom'
  | 'wordproblem'
  | 'sciencevisual'
  | 'dialogue'
  | 'civics';

const SUBJECTS = ['math', 'science', 'english', 'thai', 'social', 'aptitude'];
export const CHALLENGE_QUESTION_COUNT = 10;
export const CHALLENGE_PER_QUESTION_SEC = 20;
export const CHALLENGE_EXPIRY_MS = 48 * 60 * 60 * 1000;
export const CHALLENGE_FLAG_MS = 300;
const CHALLENGE_GRACE_MS = 2000;
export const WEEKLY_TOP_REWARDS = [150, 100, 60];
const MAX_EVENT_POINTS = 1500;

/* ============================ badges catalog ============================ */

export interface ExpansionBadgeDef {
  id: string;
  label: string;
  desc: string;
  reward: number;
}

/**
 * Win definitions (server stats only, flagged >= 3 runs never count):
 * boss = boss defeated, bomb = cleared a wave (defused >= 5),
 * blitz = correct >= 8, tower = floorsCleared >= 10,
 * match = wavesCleared >= 2 (pairs >= 12), pvp = won a human match,
 * mental/vocab = correct >= 10.
 * Ids first-win / wins-10 / correct-100 reuse the pre-existing economy
 * badges so they are not duplicated.
 */
export const EXPANSION_BADGES: ExpansionBadgeDef[] = [
  { id: 'first-win', label: 'ชนะ PvP ครั้งแรก', desc: 'ชนะแมตช์ PvP กับผู้เล่นจริงครั้งแรก', reward: 50 },
  { id: 'first-win-bomb', label: 'กู้ระเบิดสำเร็จครั้งแรก', desc: 'ผ่านเวฟกู้ระเบิดครั้งแรก (กู้ได้ 5 ลูกในรอบเดียว)', reward: 30 },
  { id: 'first-win-boss', label: 'ปราบบอสครั้งแรก', desc: 'ลด HP บอสจนหมดครั้งแรก', reward: 40 },
  { id: 'first-win-blitz', label: 'สายฟ้าครั้งแรก', desc: 'โหมดสายฟ้าตอบถูกอย่างน้อย 8 ข้อในรอบเดียว', reward: 30 },
  { id: 'first-win-tower', label: 'พิชิตหอคอยครั้งแรก', desc: 'ผ่านหอคอยอย่างน้อย 10 ชั้นในรอบเดียว', reward: 40 },
  { id: 'first-win-match', label: 'จับคู่สายฟ้าครั้งแรก', desc: 'จับคู่ผ่านอย่างน้อย 2 เวฟในรอบเดียว', reward: 30 },
  { id: 'first-win-mental', label: 'คิดเลขไวครั้งแรก', desc: 'โหมดคิดเลขไวตอบถูกอย่างน้อย 10 ข้อในรอบเดียว', reward: 30 },
  { id: 'first-win-vocab', label: 'พิมพ์ศัพท์ครั้งแรก', desc: 'โหมดพิมพ์ศัพท์ตอบถูกอย่างน้อย 10 คำในรอบเดียว', reward: 30 },
  { id: 'first-win-map', label: 'นักสำรวจแผนที่ไทย', desc: 'โหมดแผนที่ประเทศไทยตอบถูกอย่างน้อย 7 ข้อในรอบเดียว', reward: 30 },
  { id: 'first-win-sentence', label: 'นักเรียงประโยค', desc: 'โหมดเรียงประโยคตอบถูกอย่างน้อย 7 ข้อในรอบเดียว', reward: 30 },
  { id: 'science_lab', label: 'นักวิทยาศาสตร์น้อย', desc: 'โหมดห้องทดลองวิทย์ตอบถูกอย่างน้อย 7 ข้อในรอบเดียว', reward: 30 },
  { id: 'listening_ear', label: 'หูทองคำ', desc: 'โหมดฟังศัพท์ตอบถูกอย่างน้อย 7 ข้อในรอบเดียว', reward: 30 },
  { id: 'reading_master', label: 'นักอ่านจับใจความ', desc: 'โหมดอ่านจับใจความตอบถูกอย่างน้อย 7 ข้อในรอบเดียว', reward: 30 },
  { id: 'fraction_master', label: 'เซียนเศษส่วนภาพ', desc: 'โหมดเศษส่วนภาพตอบถูกอย่างน้อย 7 ข้อในรอบเดียว', reward: 30 },
  { id: 'history_master', label: 'นักเรียงประวัติศาสตร์', desc: 'โหมดเรียงเหตุการณ์ตอบถูกอย่างน้อย 6 ชุดในรอบเดียว', reward: 30 },
  { id: 'quest_hero', label: 'ผู้พิชิตเควสต์', desc: 'ผ่านด่านเควสต์เนื้อเรื่องครบ 30 ด่าน', reward: 150 },
  { id: 'remedial_hero', label: 'นักซ่อมจุดอ่อน', desc: 'โหมดซ่อมจุดอ่อนตอบถูกอย่างน้อย 7 ข้อในรอบเดียว', reward: 30 },
  { id: 'chart_reader', label: 'นักอ่านกราฟ', desc: 'โหมดอ่านตารางกราฟตอบถูกอย่างน้อย 7 ข้อในรอบเดียว', reward: 30 },
  { id: 'geometry_master', label: 'เซียนเรขาคณิต', desc: 'โหมดเรขาคณิตภาพตอบถูกอย่างน้อย 7 ข้อในรอบเดียว', reward: 30 },
  { id: 'idiom_master', label: 'เซียนสำนวนไทย', desc: 'โหมดคำไทยสำนวนตอบถูกอย่างน้อย 7 ข้อในรอบเดียว', reward: 30 },
  { id: 'wordproblem_master', label: 'เซียนโจทย์ปัญหา', desc: 'โหมดโจทย์ปัญหาคณิตขั้นตอนตอบถูกอย่างน้อย 7 ข้อในรอบเดียว', reward: 30 },
  { id: 'sciencevisual_master', label: 'นักวิทยาศาสตร์ภาพ', desc: 'โหมดวิทยาศาสตร์ภาพตอบถูกอย่างน้อย 7 ข้อในรอบเดียว', reward: 30 },
  { id: 'dialogue_master', label: 'นักสนทนาอังกฤษ', desc: 'โหมดอังกฤษสนทนาตอบถูกอย่างน้อย 7 ข้อในรอบเดียว', reward: 30 },
  { id: 'civics_master', label: 'พลเมืองดีเด่น', desc: 'โหมดสังคมพลเมืองตอบถูกอย่างน้อย 7 ข้อในรอบเดียว', reward: 30 },
  { id: 'season-top10', label: 'ติด Top 10 ฤดูกาล', desc: 'จบฤดูกาลรายเดือนด้วยอันดับ 1-10', reward: 100 },
  { id: 'pretest-streak-7', label: 'ผ่าน Pretest 7 วันติด', desc: 'ผ่าน Daily Pretest ติดต่อกัน 7 วัน', reward: 100 },
  { id: 'correct-100', label: 'ตอบถูกครบ 100 ข้อ', desc: 'ตอบถูกสะสมครบ 100 ข้อจากทุกโหมดเซิร์ฟเวอร์', reward: 50 },
  { id: 'correct-500', label: 'ตอบถูกครบ 500 ข้อ', desc: 'ตอบถูกสะสมครบ 500 ข้อจากทุกโหมดเซิร์ฟเวอร์', reward: 100 },
  { id: 'correct-1000', label: 'ตอบถูกครบ 1,000 ข้อ', desc: 'ตอบถูกสะสมครบ 1,000 ข้อจากทุกโหมดเซิร์ฟเวอร์', reward: 200 },
  { id: 'perfect-bomb', label: 'กู้ระเบิดสมบูรณ์แบบ', desc: 'กู้ระเบิดถูกทุกครั้งอย่างน้อย 10 ลูกในรอบเดียว', reward: 80 },
  { id: 'tower-floor-20', label: 'หอคอยชั้น 20', desc: 'ผ่านหอคอยถึงชั้น 20 ในรอบเดียว', reward: 100 },
  { id: 'match-perfect', label: 'จับคู่ไร้พลาด', desc: 'จับคู่ครบอย่างน้อย 1 เวฟโดยไม่จับผิดเลย', reward: 60 },
  { id: 'wins-10', label: 'ชนะ PvP ครบ 10 ครั้ง', desc: 'ชนะแมตช์ PvP กับผู้เล่นจริงสะสม 10 ครั้ง', reward: 100 },
];

/* ============================ schema ============================ */

export function ensureGameExpansionSchema(db: DatabaseSync): void {
  ensureEconomySchema(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS game_events (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      event_id TEXT NOT NULL,
      mode TEXT NOT NULL,
      correct INTEGER NOT NULL DEFAULT 0,
      answered INTEGER NOT NULL DEFAULT 0,
      win INTEGER NOT NULL DEFAULT 0,
      eligible INTEGER NOT NULL DEFAULT 1,
      perfect INTEGER NOT NULL DEFAULT 0,
      floors INTEGER NOT NULL DEFAULT 0,
      mismatches INTEGER NOT NULL DEFAULT 0,
      pairs INTEGER NOT NULL DEFAULT 0,
      waves INTEGER NOT NULL DEFAULT 0,
      score_points INTEGER NOT NULL DEFAULT 0,
      display_name TEXT,
      week_key TEXT NOT NULL,
      date_key TEXT NOT NULL,
      meta_json TEXT,
      created_at INTEGER NOT NULL,
      UNIQUE (uid, event_id)
    );
    CREATE INDEX IF NOT EXISTS idx_game_events_week ON game_events (week_key, uid);
    CREATE INDEX IF NOT EXISTS idx_game_events_uid_mode ON game_events (uid, mode);
    CREATE TABLE IF NOT EXISTS game_badge_rewards (
      uid TEXT NOT NULL,
      badge_id TEXT NOT NULL,
      reward INTEGER NOT NULL,
      granted INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (uid, badge_id)
    );
    CREATE TABLE IF NOT EXISTS game_weekly_claims (
      uid TEXT NOT NULL,
      week_key TEXT NOT NULL,
      rank INTEGER NOT NULL,
      reward INTEGER NOT NULL,
      granted INTEGER NOT NULL DEFAULT 0,
      claimed_at INTEGER NOT NULL,
      PRIMARY KEY (uid, week_key)
    );
    CREATE TABLE IF NOT EXISTS friend_challenges (
      code TEXT PRIMARY KEY,
      creator_uid TEXT NOT NULL,
      creator_name TEXT NOT NULL,
      opponent_uid TEXT,
      opponent_name TEXT,
      subject TEXT NOT NULL DEFAULT 'all',
      status TEXT NOT NULL DEFAULT 'waiting',
      questions_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      finished_at INTEGER,
      winner_uid TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_challenges_creator ON friend_challenges (creator_uid, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_challenges_opponent ON friend_challenges (opponent_uid, created_at DESC);
    CREATE TABLE IF NOT EXISTS challenge_attempts (
      code TEXT NOT NULL,
      uid TEXT NOT NULL,
      role TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'playing',
      current_index INTEGER NOT NULL DEFAULT 0,
      score INTEGER NOT NULL DEFAULT 0,
      correct INTEGER NOT NULL DEFAULT 0,
      flagged INTEGER NOT NULL DEFAULT 0,
      total_time_ms INTEGER NOT NULL DEFAULT 0,
      question_started_at INTEGER,
      started_at INTEGER NOT NULL,
      finished_at INTEGER,
      reward_granted INTEGER,
      PRIMARY KEY (code, uid)
    );
    CREATE TABLE IF NOT EXISTS challenge_answers (
      code TEXT NOT NULL,
      uid TEXT NOT NULL,
      idx INTEGER NOT NULL,
      choice INTEGER NOT NULL,
      correct INTEGER NOT NULL,
      points INTEGER NOT NULL DEFAULT 0,
      response_ms INTEGER NOT NULL,
      flagged INTEGER NOT NULL DEFAULT 0,
      answered_at INTEGER NOT NULL,
      PRIMARY KEY (code, uid, idx)
    );
    CREATE TABLE IF NOT EXISTS practice_seen_questions (
      uid TEXT NOT NULL,
      mode TEXT NOT NULL,
      deck TEXT NOT NULL,
      question_id TEXT NOT NULL,
      seen_at INTEGER NOT NULL,
      PRIMARY KEY (uid, mode, deck, question_id)
    );
    CREATE TABLE IF NOT EXISTS game_guilds (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      leader_uid TEXT NOT NULL,
      announcement TEXT NOT NULL DEFAULT '',
      announcement_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS game_guild_members (
      guild_id TEXT NOT NULL,
      uid TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL DEFAULT '',
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, uid)
    );
    CREATE INDEX IF NOT EXISTS idx_guild_members_guild ON game_guild_members (guild_id);
    CREATE TABLE IF NOT EXISTS guild_events (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      uid TEXT NOT NULL,
      kind TEXT NOT NULL,
      amount INTEGER NOT NULL DEFAULT 0,
      week_key TEXT NOT NULL,
      event_key TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE (event_key, kind)
    );
    CREATE INDEX IF NOT EXISTS idx_guild_events_guild_week ON guild_events (guild_id, week_key, kind);
    CREATE TABLE IF NOT EXISTS game_guild_mission_claims (
      guild_id TEXT NOT NULL,
      uid TEXT NOT NULL,
      week_key TEXT NOT NULL,
      mission_id TEXT NOT NULL,
      reward INTEGER NOT NULL,
      granted INTEGER NOT NULL DEFAULT 0,
      claimed_at INTEGER NOT NULL,
      PRIMARY KEY (uid, week_key, mission_id)
    );
  `);
}

function tableExists(db: DatabaseSync, name: string): boolean {
  try {
    const row = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(name) as { name: string } | undefined;
    return !!row;
  } catch {
    return false;
  }
}

function statNum(db: DatabaseSync, sql: string, binds: Array<string | number>): number {
  try {
    const row = db.prepare(sql).get(...binds) as unknown as { n: number } | undefined;
    return Number(row?.n ?? 0) || 0;
  } catch {
    return 0;
  }
}

/* ============================ week helpers (Mon-Sun, Bangkok) ============================ */

/** Monday (Bangkok) date key of the week containing `now`. */
export function weekKeyFor(now: number = Date.now()): string {
  const dateKey = bangkokDateKey(now);
  const [y, m, d] = dateKey.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun
  const monday = new Date(Date.UTC(y, m - 1, d) - ((dow + 6) % 7) * 86400000);
  return monday.toISOString().slice(0, 10);
}

export function addWeeksKey(weekKey: string, weeks: number): string {
  const [y, m, d] = weekKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + weeks * 7 * 86400000).toISOString().slice(0, 10);
}

export function weekRangeMs(weekKey: string): { startMs: number; endMs: number } {
  const { startMs } = bangkokDayRangeMs(weekKey);
  return { startMs, endMs: startMs + 7 * 86400000 };
}

/* ============================ central event recording ============================ */

export interface GameEventInput {
  uid: string;
  /** Idempotency id per run/match/session, e.g. `arena:<runId>`. */
  eventId: string;
  mode: GameMode;
  correct?: number;
  answered?: number;
  /** Raw mode score (PvP/challenge/match points). */
  score?: number;
  /** Explicit normalized weekly points (overrides computation). */
  scorePoints?: number;
  win?: boolean;
  /** False for flagged/ineligible runs: no weekly points, no badge credit. */
  eligible?: boolean;
  perfect?: boolean;
  floorsCleared?: number;
  mismatches?: number;
  pairsMatched?: number;
  wavesCleared?: number;
  displayName?: string | null;
  meta?: Record<string, unknown>;
  now?: number;
  audit?: EconomyAuditFn;
  actorRole?: string | null;
  ipAddress?: string;
}

/** Win thresholds for modes without an explicit victory flag. */
export function isModeWin(
  mode: GameMode,
  s: {
    correct?: number;
    floorsCleared?: number;
    pairsMatched?: number;
    wavesCleared?: number;
  }
): boolean {
  if (mode === 'bomb') return (s.wavesCleared ?? 0) >= 1;
  if (mode === 'blitz') return (s.correct ?? 0) >= 8;
  if (mode === 'tower') return (s.floorsCleared ?? 0) >= 10;
  if (mode === 'match') return (s.wavesCleared ?? 0) >= 2 || (s.pairsMatched ?? 0) >= 12;
  if (mode === 'mental' || mode === 'vocab') return (s.correct ?? 0) >= 10;
  if (mode === 'map' || mode === 'sentence' || mode === 'science' || mode === 'listening' || mode === 'reading' || mode === 'fraction' || mode === 'remedial' || mode === 'chart' || mode === 'geometry' || mode === 'idiom' || mode === 'wordproblem' || mode === 'sciencevisual' || mode === 'dialogue' || mode === 'civics') return (s.correct ?? 0) >= 7;
  if (mode === 'history') return (s.correct ?? 0) >= 6;
  if (mode === 'quest') return (s.correct ?? 0) >= 4;
  return false;
}

/**
 * Normalized weekly points per event (capped), so modes with different
 * raw scales compete on one board: PvP/AI/challenge/match use their
 * server points; bomb/boss/blitz 100 per correct (+200 boss victory);
 * tower 100 per floor; pretest 50 per correct; exam accuracy x 1000;
 * mental/vocab use their server score (100 per correct plus streak bonus).
 */
export function computeEventPoints(input: GameEventInput): number {
  if (input.eligible === false) return 0;
  let points: number;
  if (input.scorePoints !== undefined) {
    points = input.scorePoints;
  } else if (
    input.mode === 'pvp' || input.mode === 'ai' || input.mode === 'challenge' || input.mode === 'match' ||
    input.mode === 'mental' || input.mode === 'vocab' ||
    input.mode === 'map' || input.mode === 'sentence' ||
    input.mode === 'science' || input.mode === 'listening' ||
    input.mode === 'reading' || input.mode === 'fraction' || input.mode === 'history' || input.mode === 'quest' ||
    input.mode === 'remedial' || input.mode === 'chart' || input.mode === 'geometry' || input.mode === 'idiom' ||
    input.mode === 'wordproblem' || input.mode === 'sciencevisual' || input.mode === 'dialogue' || input.mode === 'civics'
  ) {
    points = input.score ?? (input.correct ?? 0) * 100;
  } else if (input.mode === 'tower') {
    points = (input.floorsCleared ?? input.correct ?? 0) * 100;
  } else if (input.mode === 'pretest') {
    points = (input.correct ?? 0) * 50;
  } else if (input.mode === 'exam') {
    const answered = input.answered ?? 0;
    points = answered > 0 ? Math.round(((input.correct ?? 0) / answered) * 1000) : 0;
  } else {
    points = (input.correct ?? 0) * 100 + (input.mode === 'boss' && input.win ? 200 : 0);
  }
  return Math.max(0, Math.min(MAX_EVENT_POINTS, Math.floor(points) || 0));
}

/* ============================ guild weekly mission hook ============================ */

export type GuildEventKind = 'correct' | 'games' | 'pretest_pass';

/** Guild id of the user's current guild, or null. */
export function guildIdForUser(db: DatabaseSync, uid: string): string | null {
  ensureGameExpansionSchema(db);
  const row = db
    .prepare('SELECT guild_id FROM game_guild_members WHERE uid = ?')
    .get(uid) as unknown as { guild_id: string } | undefined;
  return row?.guild_id ?? null;
}

/**
 * Record collective guild-mission progress for the guild the user belongs
 * to right now. Idempotent on (eventKey, kind): replays / double hooks
 * (modes4 finish + recordGameEvent) never double-count. Users without a
 * guild record nothing, so joining later does not retro-credit old play.
 */
export function recordGuildProgress(
  db: DatabaseSync,
  uid: string,
  kind: GuildEventKind,
  amount: number,
  eventKey: string,
  now: number = Date.now()
): boolean {
  if (!Number.isFinite(amount) || amount <= 0) return false;
  const guildId = guildIdForUser(db, uid);
  if (!guildId) return false;
  const res = db
    .prepare(
      `INSERT OR IGNORE INTO guild_events
         (id, guild_id, uid, kind, amount, week_key, event_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(`gev_guild_${crypto.randomUUID()}`, guildId, uid, kind,
      Math.floor(amount), weekKeyFor(now), `${uid}:${eventKey}`, now) as unknown as { changes: number };
  return Number(res.changes ?? 0) > 0;
}

/**
 * Central guild hook, called from recordGameEvent for every server-scored
 * finish (all modes incl. modes4 and the Daily Pretest pass, which records
 * a 'pretest' event): correct answers count toward the collective correct
 * mission; finished games count toward the games mission; a pretest pass
 * counts toward the pretest mission instead of the games mission.
 */
export function recordGuildProgressForEvent(
  db: DatabaseSync,
  uid: string,
  eventId: string,
  mode: GameMode,
  correct: number,
  now: number = Date.now()
): void {
  recordGuildProgress(db, uid, 'correct', correct, eventId, now);
  if (mode === 'pretest') {
    recordGuildProgress(db, uid, 'pretest_pass', 1, eventId, now);
  } else {
    recordGuildProgress(db, uid, 'games', 1, eventId, now);
  }
}

/**
 * Record one finished server run/match/session. Idempotent per
 * (uid, eventId): replays never double-count weekly score or badges.
 * Syncs badges (and any pending badge reward) afterwards.
 */
export function recordGameEvent(
  db: DatabaseSync,
  input: GameEventInput
): { recorded: boolean; scorePoints: number; newBadges: string[] } {
  ensureGameExpansionSchema(db);
  const now = input.now ?? Date.now();
  const correct = Math.max(0, Math.floor(input.correct ?? 0));
  const answered = Math.max(0, Math.floor(input.answered ?? 0));
  const win =
    input.win ??
    isModeWin(input.mode, {
      correct,
      floorsCleared: input.floorsCleared,
      pairsMatched: input.pairsMatched,
      wavesCleared: input.wavesCleared,
    });
  const scorePoints = computeEventPoints({ ...input, correct, answered, win });
  const res = db
    .prepare(
      `INSERT OR IGNORE INTO game_events
         (id, uid, event_id, mode, correct, answered, win, eligible, perfect, floors,
          mismatches, pairs, waves, score_points, display_name, week_key, date_key,
          meta_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      `gev_${crypto.randomUUID()}`,
      input.uid,
      input.eventId,
      input.mode,
      correct,
      answered,
      win ? 1 : 0,
      input.eligible === false ? 0 : 1,
      input.perfect ? 1 : 0,
      Math.max(0, Math.floor(input.floorsCleared ?? 0)),
      Math.max(0, Math.floor(input.mismatches ?? 0)),
      Math.max(0, Math.floor(input.pairsMatched ?? 0)),
      Math.max(0, Math.floor(input.wavesCleared ?? 0)),
      scorePoints,
      input.displayName?.slice(0, 40) ?? null,
      weekKeyFor(now),
      bangkokDateKey(now),
      input.meta ? JSON.stringify(input.meta) : null,
      now
    ) as unknown as { changes: number };
  const recorded = Number(res.changes ?? 0) > 0;
  if (recorded && input.eligible !== false) {
    try {
      recordGuildProgressForEvent(db, input.uid, input.eventId, input.mode, correct, now);
    } catch (err) {
      console.error('[game-expansion] guild progress hook failed', input.uid, err);
    }
  }
  let newBadges: string[] = [];
  try {
    newBadges = syncExpansionBadges(db, input.uid, now, {
      audit: input.audit,
      actorRole: input.actorRole,
      ipAddress: input.ipAddress,
    }).newlyEarned;
  } catch (err) {
    console.error('[game-expansion] badge sync failed', input.uid, err);
  }
  return { recorded, scorePoints, newBadges };
}

/* ============================ badge stats / sync ============================ */

interface BadgeStats {
  winsByMode: Record<string, number>;
  pvpWins: number;
  totalCorrect: number;
  perfectBomb: boolean;
  towerMaxFloors: number;
  matchPerfect: boolean;
  pretestStreak: number;
  questCleared: number;
}

function parseJsonObj(raw: string | null): Record<string, unknown> {
  try {
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function collectBadgeStats(db: DatabaseSync, uid: string): BadgeStats {
  const winsByMode: Record<string, number> = {};
  let eventCorrect = 0;
  let perfectBomb = false;
  let towerMaxFloors = 0;
  let matchPerfect = false;

  if (tableExists(db, 'game_events')) {
    const rows = db
      .prepare(
        `SELECT mode, COUNT(*) AS wins FROM game_events
         WHERE uid = ? AND eligible = 1 AND win = 1 GROUP BY mode`
      )
      .all(uid) as unknown as Array<{ mode: string; wins: number }>;
    for (const r of rows) winsByMode[r.mode] = Number(r.wins) || 0;
    eventCorrect = statNum(
      db,
      'SELECT COALESCE(SUM(correct),0) AS n FROM game_events WHERE uid = ? AND eligible = 1',
      [uid]
    );
    perfectBomb =
      statNum(
        db,
        `SELECT COUNT(*) AS n FROM game_events
         WHERE uid = ? AND mode = 'bomb' AND eligible = 1 AND perfect = 1`,
        [uid]
      ) > 0;
    towerMaxFloors = statNum(
      db,
      `SELECT COALESCE(MAX(floors),0) AS n FROM game_events
       WHERE uid = ? AND mode = 'tower' AND eligible = 1`,
      [uid]
    );
    matchPerfect =
      statNum(
        db,
        `SELECT COUNT(*) AS n FROM game_events
         WHERE uid = ? AND mode = 'match' AND eligible = 1 AND mismatches = 0 AND pairs >= 6`,
        [uid]
      ) > 0;
  }

  /* Legacy derivation from pre-existing tables (progress before events). */
  let legacyCorrect = 0;
  let pvpWins = winsByMode['pvp'] ?? 0;
  if (tableExists(db, 'pvp_player_stats')) {
    pvpWins = Math.max(
      pvpWins,
      statNum(db, 'SELECT COALESCE(wins,0) AS n FROM pvp_player_stats WHERE uid = ?', [uid])
    );
  }
  if (tableExists(db, 'pvp_match_answers')) {
    legacyCorrect += statNum(
      db,
      'SELECT COUNT(*) AS n FROM pvp_match_answers WHERE uid = ? AND correct = 1',
      [uid]
    );
  }
  if (tableExists(db, 'arena_runs')) {
    try {
      const rows = db
        .prepare(
          `SELECT mode, summary_json, state_json FROM arena_runs
           WHERE uid = ? AND status = 'finished' LIMIT 10000`
        )
        .all(uid) as unknown as Array<{
        mode: string;
        summary_json: string | null;
        state_json: string | null;
      }>;
      for (const row of rows) {
        const summary = parseJsonObj(row.summary_json);
        const state = parseJsonObj(row.state_json);
        if (Number(state.flagged ?? 0) >= 3) continue;
        const correct = Math.max(0, Math.floor(Number(summary.correct ?? 0)) || 0);
        const floors = Math.max(0, Math.floor(Number(summary.floorsCleared ?? 0)) || 0);
        const pairs = Math.max(0, Math.floor(Number(summary.pairsMatched ?? 0)) || 0);
        const waves = Math.max(0, Math.floor(Number(summary.wavesCleared ?? 0)) || 0);
        legacyCorrect += correct;
        const win =
          row.mode === 'boss'
            ? summary.victory === true
            : isModeWin(row.mode as GameMode, {
                correct,
                floorsCleared: floors,
                pairsMatched: pairs,
                wavesCleared: waves,
              });
        if (win) winsByMode[row.mode] = Math.max(winsByMode[row.mode] ?? 0, 1);
        if (row.mode === 'tower') towerMaxFloors = Math.max(towerMaxFloors, floors);
        if (row.mode === 'match' && Number(state.mismatches ?? 1) === 0 && pairs >= 6) {
          matchPerfect = true;
        }
      }
    } catch { /* optional table */ }
  }
  if (tableExists(db, 'bomb_runs')) {
    legacyCorrect += statNum(
      db,
      `SELECT COALESCE(SUM(defused),0) AS n FROM bomb_runs
       WHERE uid = ? AND status = 'finished' AND flagged_count < 3`,
      [uid]
    );
    if (
      statNum(
        db,
        `SELECT COUNT(*) AS n FROM bomb_runs
         WHERE uid = ? AND status = 'finished' AND flagged_count < 3 AND waves_cleared >= 1`,
        [uid]
      ) > 0
    ) {
      winsByMode['bomb'] = Math.max(winsByMode['bomb'] ?? 0, 1);
    }
    if (
      statNum(
        db,
        `SELECT COUNT(*) AS n FROM bomb_runs
         WHERE uid = ? AND status = 'finished' AND flagged_count < 3
           AND attempted >= 10 AND defused = attempted`,
        [uid]
      ) > 0
    ) {
      perfectBomb = true;
    }
  }
  if (tableExists(db, 'secure_exam_sessions')) {
    legacyCorrect += statNum(
      db,
      `SELECT COALESCE(SUM(score),0) AS n FROM secure_exam_sessions
       WHERE owner_user_id = ? AND status = 'completed' AND total_questions >= 5`,
      [uid]
    );
  }
  let pretestStreak = 0;
  if (tableExists(db, 'daily_pretest_status')) {
    legacyCorrect += statNum(
      db,
      'SELECT COALESCE(SUM(best_score),0) AS n FROM daily_pretest_status WHERE uid = ?',
      [uid]
    );
    try {
      const rows = db
        .prepare(
          `SELECT date_key FROM daily_pretest_status
           WHERE uid = ? AND passed_at IS NOT NULL ORDER BY date_key ASC`
        )
        .all(uid) as unknown as Array<{ date_key: string }>;
      let run = 0;
      let prev: string | null = null;
      for (const r of rows) {
        if (prev) {
          const [y, m, d] = prev.split('-').map(Number);
          const next = new Date(Date.UTC(y, m - 1, d) + 86400000).toISOString().slice(0, 10);
          run = next === r.date_key ? run + 1 : 1;
        } else {
          run = 1;
        }
        prev = r.date_key;
        pretestStreak = Math.max(pretestStreak, run);
      }
    } catch { /* optional table */ }
  }
  if (tableExists(db, 'challenge_attempts')) {
    legacyCorrect += statNum(
      db,
      `SELECT COALESCE(SUM(correct),0) AS n FROM challenge_attempts
       WHERE uid = ? AND status = 'finished' AND flagged < 3`,
      [uid]
    );
  }
  if (tableExists(db, 'game_modes2_runs')) {
    legacyCorrect += statNum(
      db,
      `SELECT COALESCE(SUM(correct),0) AS n FROM game_modes2_runs
       WHERE uid = ? AND status = 'finished' AND flagged < 3`,
      [uid]
    );
  }

  if (tableExists(db, 'game_modes3_runs')) {
    legacyCorrect += statNum(
      db,
      `SELECT COALESCE(SUM(correct),0) AS n FROM game_modes3_runs
       WHERE uid = ? AND status = 'finished' AND flagged < 3`,
      [uid]
    );
  }

  if (tableExists(db, 'game_modes4_runs')) {
    legacyCorrect += statNum(
      db,
      `SELECT COALESCE(SUM(correct),0) AS n FROM game_modes4_runs
       WHERE uid = ? AND status = 'finished' AND flagged < 3`,
      [uid]
    );
  }

  let questCleared = 0;
  if (tableExists(db, 'game_quest_progress')) {
    try {
      const row = db.prepare('SELECT cleared_json FROM game_quest_progress WHERE uid = ?').get(uid) as { cleared_json: string } | undefined;
      const arr = JSON.parse(row?.cleared_json ?? '[]');
      if (Array.isArray(arr)) questCleared = new Set(arr).size;
    } catch { questCleared = 0; }
  }
  if (tableExists(db, 'game_modes5_runs')) {
    legacyCorrect += statNum(db, `SELECT COALESCE(SUM(correct),0) AS n FROM game_modes5_runs WHERE uid = ? AND status = 'finished' AND flagged < 3`, [uid]);
  }

  return {
    winsByMode,
    pvpWins,
    // Events are the going-forward source; legacy tables cover history
    // before events existed (and arena/bomb rows pruned after 7 days).
    // max() avoids double-counting the overlap.
    totalCorrect: Math.max(eventCorrect, legacyCorrect),
    perfectBomb,
    towerMaxFloors,
    matchPerfect,
    pretestStreak,
    questCleared,
  };
}

function earnedBadgeIds(stats: BadgeStats): Set<string> {
  const earned = new Set<string>();
  if (stats.pvpWins >= 1) earned.add('first-win');
  if (stats.pvpWins >= 10) earned.add('wins-10');
  for (const mode of ['bomb', 'boss', 'blitz', 'tower', 'match', 'mental', 'vocab', 'map', 'sentence']) {
    if ((stats.winsByMode[mode] ?? 0) >= 1) earned.add(`first-win-${mode}`);
  }
  if ((stats.winsByMode['science'] ?? 0) >= 1) earned.add('science_lab');
  if ((stats.winsByMode['listening'] ?? 0) >= 1) earned.add('listening_ear');
  if ((stats.winsByMode['reading'] ?? 0) >= 1) earned.add('reading_master');
  if ((stats.winsByMode['fraction'] ?? 0) >= 1) earned.add('fraction_master');
  if ((stats.winsByMode['history'] ?? 0) >= 1) earned.add('history_master');
  if (stats.questCleared >= 30) earned.add('quest_hero');
  if ((stats.winsByMode['remedial'] ?? 0) >= 1) earned.add('remedial_hero');
  if ((stats.winsByMode['chart'] ?? 0) >= 1) earned.add('chart_reader');
  if ((stats.winsByMode['geometry'] ?? 0) >= 1) earned.add('geometry_master');
  if ((stats.winsByMode['idiom'] ?? 0) >= 1) earned.add('idiom_master');
  if ((stats.winsByMode['wordproblem'] ?? 0) >= 1) earned.add('wordproblem_master');
  if ((stats.winsByMode['sciencevisual'] ?? 0) >= 1) earned.add('sciencevisual_master');
  if ((stats.winsByMode['dialogue'] ?? 0) >= 1) earned.add('dialogue_master');
  if ((stats.winsByMode['civics'] ?? 0) >= 1) earned.add('civics_master');
  if (stats.pretestStreak >= 7) earned.add('pretest-streak-7');
  if (stats.totalCorrect >= 100) earned.add('correct-100');
  if (stats.totalCorrect >= 500) earned.add('correct-500');
  if (stats.totalCorrect >= 1000) earned.add('correct-1000');
  if (stats.perfectBomb) earned.add('perfect-bomb');
  if (stats.towerMaxFloors >= 20) earned.add('tower-floor-20');
  if (stats.matchPerfect) earned.add('match-perfect');
  return earned;
}

export interface BadgeDto {
  id: string;
  label: string;
  desc: string;
  earned: boolean;
  earnedAt: number | null;
  reward: number;
  rewardGranted: number;
  rewardPending: number;
}

/**
 * Grant newly-earned expansion badges into economy_badges and pay their
 * one-time coin reward inside the daily cap. Cap-trimmed remainders stay
 * pending in game_badge_rewards and retry once per Bangkok day.
 * Idempotent: repeat syncs never re-grant a badge or its reward.
 */
export function syncExpansionBadges(
  db: DatabaseSync,
  uid: string,
  now: number = Date.now(),
  opts: { audit?: EconomyAuditFn; actorRole?: string | null; ipAddress?: string } = {}
): { badges: BadgeDto[]; newlyEarned: string[] } {
  ensureGameExpansionSchema(db);
  ensureEconomyWallet(db, uid, now);
  const stats = collectBadgeStats(db, uid);
  const earned = earnedBadgeIds(stats);
  // Badges already granted (e.g. by syncEconomyBadges) also get their
  // one-time reward row, even if derivation can no longer see the proof.
  const existing = db
    .prepare('SELECT badge_id, granted_at FROM economy_badges WHERE uid = ?')
    .all(uid) as unknown as Array<{ badge_id: string; granted_at: number }>;
  const existingById = new Map(existing.map((r) => [r.badge_id, r.granted_at]));
  for (const def of EXPANSION_BADGES) {
    if (existingById.has(def.id)) earned.add(def.id);
  }

  const newlyEarned: string[] = [];
  for (const def of EXPANSION_BADGES) {
    if (!earned.has(def.id)) continue;
    if (!existingById.has(def.id)) {
      db.prepare(
        'INSERT OR IGNORE INTO economy_badges (uid, badge_id, granted_at) VALUES (?, ?, ?)'
      ).run(uid, def.id, now);
      existingById.set(def.id, now);
      newlyEarned.push(def.id);
    }
    db.prepare(
      `INSERT OR IGNORE INTO game_badge_rewards (uid, badge_id, reward, granted, created_at, updated_at)
       VALUES (?, ?, ?, 0, ?, ?)`
    ).run(uid, def.id, def.reward, now, now);
    const row = db
      .prepare('SELECT reward, granted FROM game_badge_rewards WHERE uid = ? AND badge_id = ?')
      .get(uid, def.id) as unknown as { reward: number; granted: number };
    const remaining = row.reward - row.granted;
    if (remaining <= 0) continue;
    const key = `badge:${def.id}:${bangkokDateKey(now)}`;
    const prior = db
      .prepare('SELECT id FROM economy_ledger WHERE uid = ? AND idempotency_key = ?')
      .get(uid, key);
    if (prior) continue; // already attempted today; retry tomorrow
    const grant = grantEconomyReward(db, {
      uid,
      coins: remaining,
      xp: 0,
      source: 'badge_reward',
      idempotencyKey: key,
      now,
      audit: opts.audit,
      actorRole: opts.actorRole,
      ipAddress: opts.ipAddress,
      meta: { badgeId: def.id, reward: def.reward },
    });
    if (!grant.replayed && grant.grantedCoins > 0) {
      db.prepare(
        `UPDATE game_badge_rewards SET granted = granted + ?, updated_at = ?
         WHERE uid = ? AND badge_id = ?`
      ).run(grant.grantedCoins, now, uid, def.id);
    }
  }

  const rewardRows = db
    .prepare('SELECT badge_id, reward, granted FROM game_badge_rewards WHERE uid = ?')
    .all(uid) as unknown as Array<{ badge_id: string; reward: number; granted: number }>;
  const rewardById = new Map(rewardRows.map((r) => [r.badge_id, r]));
  const badges = EXPANSION_BADGES.map((def) => {
    const earnedAt = existingById.get(def.id) ?? null;
    const granted = rewardById.get(def.id)?.granted ?? 0;
    return {
      id: def.id,
      label: def.label,
      desc: def.desc,
      earned: earnedAt !== null,
      earnedAt,
      reward: def.reward,
      rewardGranted: granted,
      rewardPending: earnedAt !== null ? Math.max(0, def.reward - granted) : 0,
    };
  });
  return { badges, newlyEarned };
}

/* ============================ weekly leaderboard ============================ */

interface Standing {
  uid: string;
  name: string;
  score: number;
  rank: number;
}

function displayNameFor(db: DatabaseSync, uid: string, weekKey: string): string {
  const fromEvent = db
    .prepare(
      `SELECT display_name FROM game_events
       WHERE uid = ? AND week_key = ? AND display_name IS NOT NULL AND display_name != ''
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(uid, weekKey) as unknown as { display_name: string } | undefined;
  if (fromEvent?.display_name) return fromEvent.display_name;
  if (tableExists(db, 'pvp_player_stats')) {
    const row = db
      .prepare('SELECT display_name FROM pvp_player_stats WHERE uid = ?')
      .get(uid) as unknown as { display_name: string } | undefined;
    if (row?.display_name) return row.display_name;
  }
  if (tableExists(db, 'users')) {
    try {
      const row = db
        .prepare('SELECT display_name FROM users WHERE id = ?')
        .get(uid) as unknown as { display_name: string } | undefined;
      if (row?.display_name) return row.display_name;
    } catch { /* shape differs */ }
  }
  return 'ผู้เล่น';
}

function weeklyStandings(db: DatabaseSync, weekKey: string): Standing[] {
  ensureGameExpansionSchema(db);
  const rows = db
    .prepare(
      `SELECT uid, SUM(score_points) AS score FROM game_events
       WHERE week_key = ? GROUP BY uid HAVING score > 0
       ORDER BY score DESC, uid ASC`
    )
    .all(weekKey) as unknown as Array<{ uid: string; score: number }>;
  const standings: Standing[] = [];
  rows.forEach((row, i) => {
    const score = Number(row.score) || 0;
    const rank = i > 0 && standings[i - 1].score === score ? standings[i - 1].rank : i + 1;
    standings.push({ uid: row.uid, name: displayNameFor(db, row.uid, weekKey), score, rank });
  });
  return standings;
}

export function weeklyDto(db: DatabaseSync, uid: string, now: number = Date.now()) {
  const weekKey = weekKeyFor(now);
  const prevKey = addWeeksKey(weekKey, -1);
  const current = weeklyStandings(db, weekKey);
  const mine = current.find((s) => s.uid === uid);
  const previousStandings = weeklyStandings(db, prevKey);
  const prevMine = previousStandings.find((s) => s.uid === uid);
  const claim = db
    .prepare('SELECT rank, reward, granted, claimed_at FROM game_weekly_claims WHERE uid = ? AND week_key = ?')
    .get(uid, prevKey) as unknown as
    | { rank: number; reward: number; granted: number; claimed_at: number }
    | undefined;
  const prevRank = prevMine?.rank ?? null;
  const prevReward =
    prevRank !== null && prevRank <= 3 ? WEEKLY_TOP_REWARDS[prevRank - 1] : 0;
  return {
    weekKey,
    weekStart: weekRangeMs(weekKey).startMs,
    weekEnd: weekRangeMs(weekKey).endMs,
    myRank: mine?.rank ?? null,
    myScore: mine?.score ?? 0,
    top: current.slice(0, 10).map((s) => ({ uid: s.uid, name: s.name, score: s.score, rank: s.rank })),
    previous: {
      weekKey: prevKey,
      myRank: prevRank,
      myScore: prevMine?.score ?? 0,
      // Claim window: the whole following week (7 days after week end).
      claimable: !claim && prevReward > 0,
      claimed: !!claim,
      reward: claim?.reward ?? prevReward,
      granted: claim?.granted ?? 0,
      claimExpiresAt: weekRangeMs(weekKey).endMs,
    },
  };
}

export type WeeklyClaimResult =
  | {
      ok: true;
      weekKey: string;
      rank: number;
      reward: number;
      grantedCoins: number;
      replayed: boolean;
      wallet: ReturnType<typeof walletDto>;
    }
  | { ok: false; code: 'WEEKLY_CLAIM_EXPIRED' | 'WEEKLY_NOT_CLAIMABLE'; error: string };

/**
 * Claim the previous week's top-3 reward once, inside the daily cap.
 * Weeks older than the previous week are expired (7-day claim window).
 */
export function claimWeeklyRewardForWeek(
  db: DatabaseSync,
  uid: string,
  weekKey: string,
  now: number = Date.now(),
  opts: { audit?: EconomyAuditFn; actorRole?: string | null; ipAddress?: string } = {}
): WeeklyClaimResult {
  ensureGameExpansionSchema(db);
  const currentKey = weekKeyFor(now);
  const prevKey = addWeeksKey(currentKey, -1);
  if (weekKey < prevKey) {
    return { ok: false, code: 'WEEKLY_CLAIM_EXPIRED', error: 'รางวัลสัปดาห์นั้นหมดเวลารับแล้ว (รับได้ภายใน 7 วันหลังจบสัปดาห์)' };
  }
  if (weekKey > prevKey) {
    return { ok: false, code: 'WEEKLY_NOT_CLAIMABLE', error: 'สัปดาห์นี้ยังไม่จบ ยังรับรางวัลไม่ได้' };
  }
  const existing = db
    .prepare('SELECT rank, reward, granted FROM game_weekly_claims WHERE uid = ? AND week_key = ?')
    .get(uid, weekKey) as unknown as { rank: number; reward: number; granted: number } | undefined;
  if (existing) {
    return {
      ok: true,
      weekKey,
      rank: existing.rank,
      reward: existing.reward,
      grantedCoins: existing.granted,
      replayed: true,
      wallet: walletDto(ensureEconomyWallet(db, uid, now)),
    };
  }
  const mine = weeklyStandings(db, weekKey).find((s) => s.uid === uid);
  if (!mine || mine.rank > 3) {
    return { ok: false, code: 'WEEKLY_NOT_CLAIMABLE', error: 'อันดับสัปดาห์ที่แล้วไม่อยู่ใน 3 อันดับแรก' };
  }
  const reward = WEEKLY_TOP_REWARDS[mine.rank - 1];
  const grant = grantEconomyReward(db, {
    uid,
    coins: reward,
    xp: 0,
    source: 'weekly_leaderboard',
    idempotencyKey: `weekly:${weekKey}:${uid}`,
    now,
    audit: opts.audit,
    actorRole: opts.actorRole,
    ipAddress: opts.ipAddress,
    meta: { weekKey, rank: mine.rank, score: mine.score },
  });
  db.prepare(
    `INSERT OR IGNORE INTO game_weekly_claims (uid, week_key, rank, reward, granted, claimed_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(uid, weekKey, mine.rank, reward, grant.grantedCoins, now);
  return {
    ok: true,
    weekKey,
    rank: mine.rank,
    reward,
    grantedCoins: grant.grantedCoins,
    replayed: grant.replayed,
    wallet: grant.wallet,
  };
}

/* ============================ friend challenges ============================ */

interface ChallengeQuestion {
  id: string;
  subject: string;
  stem: string;
  choices: string[];
  correctIndex: number;
  illustration: { type: string; data: Record<string, unknown> } | null;
}

interface ChallengeRow {
  code: string;
  creator_uid: string;
  creator_name: string;
  opponent_uid: string | null;
  opponent_name: string | null;
  subject: string;
  status: 'waiting' | 'active' | 'finished' | 'expired';
  questions_json: string;
  created_at: number;
  expires_at: number;
  finished_at: number | null;
  winner_uid: string | null;
}

interface AttemptRow {
  code: string;
  uid: string;
  role: string;
  status: 'playing' | 'finished';
  current_index: number;
  score: number;
  correct: number;
  flagged: number;
  total_time_ms: number;
  question_started_at: number | null;
  started_at: number;
  finished_at: number | null;
  reward_granted: number | null;
}

const ILLUSTRATION_TYPES = new Set([
  'geometry', 'bar_model', 'fraction_number_line', 'science_experiment',
  'circuit', 'human_body', 'chart_table', 'map_timeline', 'english_scene',
  'thai_reading', 'aptitude_pattern',
]);
const PASSAGE_DEPENDENT =
  /จากบทความ|จากข้อความข้างต้น|จากตารางข้างต้น|จากแผนภูมิข้างต้น|อ่านข้อความต่อไปนี้|read the passage|according to the passage/i;
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function computeChallengePoints(responseMs: number, correct: boolean): number {
  if (!correct) return 0;
  const elapsedSec = Math.max(0, responseMs / 1000);
  const remaining = Math.max(0, CHALLENGE_PER_QUESTION_SEC - elapsedSec);
  return 100 + Math.round((50 * remaining) / CHALLENGE_PER_QUESTION_SEC);
}

function sanitizeIllustration(
  type: string | null,
  raw: string | null
): { type: string; data: Record<string, unknown> } | null {
  const t = (type ?? 'none').trim() || 'none';
  if (t === 'none') return null;
  if (!ILLUSTRATION_TYPES.has(t) || !raw || raw.length > 20000) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const strip = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(strip);
      if (value && typeof value === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
          if (/correct|answer|explanation|solution|accepted|hint/i.test(k)) continue;
          out[k] = strip(v);
        }
        return out;
      }
      return value;
    };
    return { type: t, data: strip(parsed) as Record<string, unknown> };
  } catch {
    return null;
  }
}

/**
 * Pick 10 main-bank questions, excluding the creator's recently seen
 * questions (practice_seen_questions, any mode) when the bank allows,
 * and mark them seen for the creator under mode='challenge'.
 */
function pickChallengeQuestions(
  db: DatabaseSync,
  creatorUid: string,
  subject: string,
  now: number
): ChallengeQuestion[] | null {
  if (!tableExists(db, 'protected_questions')) return null;
  const recentSeen = new Set<string>(
    (
      db
        .prepare(
          `SELECT question_id FROM practice_seen_questions
           WHERE uid = ? ORDER BY seen_at DESC LIMIT 300`
        )
        .all(creatorUid) as unknown as Array<{ question_id: string }>
    ).map((r) => r.question_id)
  );
  const subjectClause = subject === 'all' ? '' : ' AND subject = ?';
  const binds: Array<string | number> =
    subject === 'all' ? [600] : [subject, 600];
  const rows = db
    .prepare(
      `SELECT id, subject, question_text, choices_json, correct_index,
              illustration_type, illustration_data_json
       FROM protected_questions
       WHERE active = 1 AND qc_status != 'REJECTED' AND question_type = 'mcq'
         AND difficulty IN ('BASIC','NORMAL','ADVANCED')${subjectClause}
       ORDER BY RANDOM() LIMIT ?`
    )
    .all(...binds) as unknown as Array<{
    id: string;
    subject: string;
    question_text: string;
    choices_json: string;
    correct_index: number;
    illustration_type: string | null;
    illustration_data_json: string | null;
  }>;

  const valid: ChallengeQuestion[] = [];
  const seenIds = new Set<string>();
  for (const row of rows) {
    if (seenIds.has(row.id)) continue;
    const stem = (row.question_text ?? '').trim();
    if (!stem || PASSAGE_DEPENDENT.test(stem)) continue;
    let choices: unknown;
    try {
      choices = JSON.parse(row.choices_json);
    } catch {
      continue;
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
      continue;
    }
    const rawType = (row.illustration_type ?? 'none').trim() || 'none';
    const illustration = sanitizeIllustration(row.illustration_type, row.illustration_data_json);
    if (rawType !== 'none' && !illustration) continue;
    seenIds.add(row.id);
    valid.push({
      id: row.id,
      subject: row.subject,
      stem,
      choices: choices as string[],
      correctIndex: row.correct_index,
      illustration,
    });
  }
  const fresh = valid.filter((q) => !recentSeen.has(q.id));
  const picked = [...fresh, ...valid.filter((q) => recentSeen.has(q.id))].slice(
    0,
    CHALLENGE_QUESTION_COUNT
  );
  if (picked.length < CHALLENGE_QUESTION_COUNT) return null;
  const mark = db.prepare(
    `INSERT OR REPLACE INTO practice_seen_questions (uid, mode, deck, question_id, seen_at)
     VALUES (?, 'challenge', ?, ?, ?)`
  );
  picked.forEach((q, i) => mark.run(creatorUid, subject, q.id, now + i));
  return picked;
}

function getChallenge(db: DatabaseSync, code: string): ChallengeRow | undefined {
  return db
    .prepare('SELECT * FROM friend_challenges WHERE code = ?')
    .get(code) as unknown as ChallengeRow | undefined;
}

function getAttempt(db: DatabaseSync, code: string, uid: string): AttemptRow | undefined {
  return db
    .prepare('SELECT * FROM challenge_attempts WHERE code = ? AND uid = ?')
    .get(code, uid) as unknown as AttemptRow | undefined;
}

function getAttempts(db: DatabaseSync, code: string): AttemptRow[] {
  return db
    .prepare('SELECT * FROM challenge_attempts WHERE code = ?')
    .all(code) as unknown as AttemptRow[];
}

interface RewardOpts {
  audit?: EconomyAuditFn;
  actorRole?: string | null;
  ipAddress?: string;
}

function grantChallengeReward(
  db: DatabaseSync,
  ch: ChallengeRow,
  attempt: AttemptRow,
  outcome: 'win' | 'loss' | 'draw',
  now: number,
  opts: RewardOpts
): number {
  if (attempt.reward_granted !== null) return attempt.reward_granted;
  const eligible = attempt.flagged < 3 && attempt.status === 'finished';
  // Weekend event doubles challenge coins (global daily cap still binds).
  const weekendMultiplier = eligible ? weekendCoinMultiplier(db, now) : 1;
  const coins =
    (!eligible ? 0 : outcome === 'win' ? 60 : outcome === 'draw' ? 35 : 20) * weekendMultiplier;
  const xp = !eligible ? 0 : outcome === 'win' ? 40 : outcome === 'draw' ? 30 : 20;
  const grant = grantEconomyReward(db, {
    uid: attempt.uid,
    coins,
    xp,
    source: 'friend_challenge',
    idempotencyKey: `challenge:${ch.code}:${attempt.uid}`,
    now,
    audit: opts.audit,
    actorRole: opts.actorRole,
    ipAddress: opts.ipAddress,
    meta: { code: ch.code, outcome, score: attempt.score, correct: attempt.correct, eligible: eligible ? 1 : 0, weekendMultiplier },
  });
  db.prepare('UPDATE challenge_attempts SET reward_granted = ? WHERE code = ? AND uid = ?').run(
    grant.grantedCoins,
    ch.code,
    attempt.uid
  );
  return grant.grantedCoins;
}

function recordChallengeEvent(
  db: DatabaseSync,
  ch: ChallengeRow,
  attempt: AttemptRow,
  outcome: 'win' | 'loss' | 'draw',
  now: number,
  opts: RewardOpts
): void {
  const name = attempt.uid === ch.creator_uid ? ch.creator_name : ch.opponent_name;
  try {
    recordGameEvent(db, {
      uid: attempt.uid,
      eventId: `challenge:${ch.code}:${attempt.uid}`,
      mode: 'challenge',
      correct: attempt.correct,
      answered: CHALLENGE_QUESTION_COUNT,
      score: attempt.score,
      win: outcome === 'win',
      eligible: attempt.flagged < 3,
      displayName: name,
      meta: { code: ch.code, outcome },
      now,
      audit: opts.audit,
      actorRole: opts.actorRole,
      ipAddress: opts.ipAddress,
    });
  } catch (err) {
    console.error('[game-expansion] challenge event record failed', ch.code, err);
  }
}

/** Both attempts finished: compare score, then total time; pay both. */
function finalizeChallenge(db: DatabaseSync, ch: ChallengeRow, now: number, opts: RewardOpts): ChallengeRow {
  const attempts = getAttempts(db, ch.code);
  const creator = attempts.find((a) => a.uid === ch.creator_uid);
  const opponent = ch.opponent_uid
    ? attempts.find((a) => a.uid === ch.opponent_uid)
    : undefined;
  if (!creator || !opponent || creator.status !== 'finished' || opponent.status !== 'finished') {
    return ch;
  }
  let winnerUid: string | null = null;
  if (creator.score !== opponent.score) {
    winnerUid = creator.score > opponent.score ? creator.uid : opponent.uid;
  } else if (creator.total_time_ms !== opponent.total_time_ms) {
    winnerUid = creator.total_time_ms < opponent.total_time_ms ? creator.uid : opponent.uid;
  }
  db.prepare(
    `UPDATE friend_challenges SET status = 'finished', finished_at = ?, winner_uid = ?
     WHERE code = ? AND status != 'finished'`
  ).run(now, winnerUid, ch.code);
  const outcomeOf = (a: AttemptRow): 'win' | 'loss' | 'draw' =>
    winnerUid === null ? 'draw' : a.uid === winnerUid ? 'win' : 'loss';
  for (const attempt of [creator, opponent]) {
    grantChallengeReward(db, ch, attempt, outcomeOf(attempt), now, opts);
    recordChallengeEvent(db, ch, attempt, outcomeOf(attempt), now, opts);
  }
  return getChallenge(db, ch.code) ?? ch;
}

/**
 * Lazy expiry: past 48h, a lone finisher wins by forfeit (reward paid,
 * the other side gets nothing); nobody finished -> expired, no rewards.
 */
function resolveChallenge(db: DatabaseSync, ch: ChallengeRow, now: number, opts: RewardOpts): ChallengeRow {
  if (ch.status === 'finished' || ch.status === 'expired') return ch;
  const finalized = finalizeChallenge(db, ch, now, opts);
  if (finalized.status === 'finished') return finalized;
  if (now <= ch.expires_at) return finalized;
  const attempts = getAttempts(db, ch.code);
  const finishers = attempts.filter((a) => a.status === 'finished');
  // Forfeit win only when an opponent actually joined; a creator who
  // plays alone and lets the challenge lapse gets no winner reward.
  if (finishers.length === 1 && ch.opponent_uid) {
    const winner = finishers[0];
    db.prepare(
      `UPDATE friend_challenges SET status = 'finished', finished_at = ?, winner_uid = ?
       WHERE code = ? AND status != 'finished'`
    ).run(now, winner.uid, ch.code);
    grantChallengeReward(db, ch, winner, 'win', now, opts);
    recordChallengeEvent(db, ch, winner, 'win', now, opts);
  } else {
    db.prepare(
      `UPDATE friend_challenges SET status = 'expired', finished_at = ?
       WHERE code = ? AND status != 'finished'`
    ).run(now, ch.code);
  }
  return getChallenge(db, ch.code) ?? ch;
}

function challengeDto(db: DatabaseSync, ch: ChallengeRow, uid: string) {
  const attempts = getAttempts(db, ch.code);
  const mine = attempts.find((a) => a.uid === uid);
  const otherUid = uid === ch.creator_uid ? ch.opponent_uid : ch.creator_uid;
  const other = otherUid ? attempts.find((a) => a.uid === otherUid) : undefined;
  const resolved = ch.status === 'finished' || ch.status === 'expired';
  const isParticipant = uid === ch.creator_uid || uid === ch.opponent_uid;
  let result: 'win' | 'loss' | 'draw' | null = null;
  if (ch.status === 'finished' && isParticipant) {
    result = ch.winner_uid === null ? 'draw' : ch.winner_uid === uid ? 'win' : 'loss';
  }
  return {
    code: ch.code,
    status: ch.status,
    subject: ch.subject,
    createdAt: ch.created_at,
    expiresAt: ch.expires_at,
    finishedAt: ch.finished_at,
    creatorName: ch.creator_name,
    opponentName: ch.opponent_name,
    isCreator: uid === ch.creator_uid,
    joined: isParticipant,
    myScore: mine && (mine.status === 'finished' || resolved) ? mine.score : mine ? mine.score : null,
    myCorrect: mine ? mine.correct : null,
    myFinished: mine?.status === 'finished',
    // Opponent score stays secret until the challenge is resolved.
    opponentScore: resolved && other ? other.score : null,
    opponentCorrect: resolved && other ? other.correct : null,
    opponentFinished: other?.status === 'finished',
    result,
    winnerUid: resolved ? ch.winner_uid : null,
    rewardGranted: mine?.reward_granted ?? null,
  };
}

function questionDto(q: ChallengeQuestion, index: number) {
  return {
    index,
    total: CHALLENGE_QUESTION_COUNT,
    stem: q.stem,
    choices: q.choices,
    illustration: q.illustration,
    subject: q.subject,
  };
}

/* ============================ routes ============================ */

export function registerGameExpansionRoutes(router: Router, deps: GameExpansionDeps): void {
  const { db, requireVerifiedUser, logAudit, getClientIp } = deps;
  const nowFn = deps.nowFn ?? (() => Date.now());
  ensureGameExpansionSchema(db);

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

  const principalOf = (req: ExpansionRequest, res: Res): ExpansionPrincipal | null => {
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

  const gateBlocked = (req: ExpansionRequest, res: Res, principal: ExpansionPrincipal, now: number): boolean => {
    if (!deps.checkGate) return false;
    const gate = deps.checkGate(principal, now);
    if (gate?.blocked) {
      res.status(403).json(gate.body ?? { ok: false, error: 'ยังเริ่มเล่นไม่ได้ในขณะนี้', code: 'GATE_BLOCKED' });
      return true;
    }
    return false;
  };

  const rewardOpts = (req: ExpansionRequest): RewardOpts => ({
    audit: logAudit,
    actorRole: req.verifiedPrincipal?.role ?? null,
    ipAddress: getClientIp(req),
  });

  const myChallenges = (uid: string, now: number, opts: RewardOpts) => {
    const rows = db
      .prepare(
        `SELECT * FROM friend_challenges
         WHERE creator_uid = ? OR opponent_uid = ?
         ORDER BY created_at DESC LIMIT 20`
      )
      .all(uid, uid) as unknown as ChallengeRow[];
    return rows.map((ch) => challengeDto(db, resolveChallenge(db, ch, now, opts), uid));
  };

  router.get('/game/expansion/me', requireVerifiedUser(), (req: ExpansionRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    const { badges } = syncExpansionBadges(db, principal.id, now, rewardOpts(req));
    return res.json({
      ok: true,
      missions: missionsDto(db, principal.id, bangkokDateKey(now)),
      badges,
      weekly: weeklyDto(db, principal.id, now),
      challenges: myChallenges(principal.id, now, rewardOpts(req)),
      wallet: walletDto(ensureEconomyWallet(db, principal.id, now)),
    });
  });

  router.post('/game/expansion/weekly/claim', requireVerifiedUser(), (req: ExpansionRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (rateLimited(principal.id, 'weekly-claim', 10, now)) {
      return fail(res, 429, 'กดถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
    }
    const prevKey = addWeeksKey(weekKeyFor(now), -1);
    const result = claimWeeklyRewardForWeek(db, principal.id, prevKey, now, rewardOpts(req));
    if (!result.ok) {
      return fail(res, 409, result.error, result.code, { weekly: weeklyDto(db, principal.id, now) });
    }
    logAudit({
      actorUserId: principal.id,
      actorRole: principal.role ?? null,
      eventType: 'WEEKLY_REWARD_CLAIMED',
      targetId: result.weekKey,
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: `Weekly claim week=${result.weekKey} rank=${result.rank} granted=${result.grantedCoins} replayed=${result.replayed}`,
    });
    return res.json({
      ok: true,
      weekKey: result.weekKey,
      rank: result.rank,
      reward: result.reward,
      grantedCoins: result.grantedCoins,
      replayed: result.replayed,
      wallet: result.wallet,
      weekly: weeklyDto(db, principal.id, now),
    });
  });

  router.post('/game/challenges', requireVerifiedUser(), (req: ExpansionRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (gateBlocked(req, res, principal, now)) return;
    if (rateLimited(principal.id, 'challenge-create', 10, now)) {
      return fail(res, 429, 'สร้างคำท้าถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawSubject = body.subject ?? body.subjectKey ?? 'all';
    const subject = rawSubject === null || rawSubject === '' ? 'all' : String(rawSubject);
    if (subject !== 'all' && !SUBJECTS.includes(subject)) {
      return fail(res, 400, 'วิชาไม่ถูกต้อง', 'INVALID_SUBJECT');
    }
    const questions = pickChallengeQuestions(db, principal.id, subject, now);
    if (!questions) {
      return fail(res, 503, 'คลังข้อสอบยังไม่พร้อม กรุณาลองใหม่อีกครั้ง', 'QUESTION_BANK_NOT_READY');
    }
    let code = '';
    for (let attempt = 0; attempt < 20 && !code; attempt++) {
      const candidate = Array.from(
        { length: 6 },
        () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]
      ).join('');
      if (!getChallenge(db, candidate)) code = candidate;
    }
    if (!code) return fail(res, 503, 'สร้างรหัสคำท้าไม่สำเร็จ กรุณาลองใหม่', 'CODE_GENERATION_FAILED');
    const expiresAt = now + CHALLENGE_EXPIRY_MS;
    db.prepare(
      `INSERT INTO friend_challenges
         (code, creator_uid, creator_name, subject, status, questions_json, created_at, expires_at)
       VALUES (?, ?, ?, ?, 'waiting', ?, ?, ?)`
    ).run(
      code,
      principal.id,
      (principal.displayName ?? 'ผู้เล่น').slice(0, 40),
      subject,
      JSON.stringify(questions),
      now,
      expiresAt
    );
    logAudit({
      actorUserId: principal.id,
      actorRole: principal.role ?? null,
      eventType: 'CHALLENGE_CREATED',
      targetId: code,
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: `Friend challenge created subject=${subject} expiresAt=${expiresAt}`,
    });
    const ch = getChallenge(db, code)!;
    return res.json({ ok: true, code, expiresAt, challenge: challengeDto(db, ch, principal.id) });
  });

  const loadChallenge = (req: ExpansionRequest, res: Res, now: number): ChallengeRow | null => {
    const code = String(req.params.code ?? '').trim().toUpperCase();
    const ch = getChallenge(db, code);
    if (!ch) {
      fail(res, 404, 'ไม่พบคำท้านี้', 'CHALLENGE_NOT_FOUND');
      return null;
    }
    return resolveChallenge(db, ch, now, rewardOpts(req));
  };

  router.get('/game/challenges/:code', requireVerifiedUser(), (req: ExpansionRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const ch = loadChallenge(req, res, nowFn());
    if (!ch) return;
    const dto = challengeDto(db, ch, principal.id);
    return res.json({ ok: true, ...dto, challenge: dto });
  });

  router.post('/game/challenges/:code/join', requireVerifiedUser(), (req: ExpansionRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (gateBlocked(req, res, principal, now)) return;
    if (rateLimited(principal.id, 'challenge-join', 20, now)) {
      return fail(res, 429, 'เข้าร่วมถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
    }
    const ch = loadChallenge(req, res, now);
    if (!ch) return;
    if (ch.creator_uid === principal.id) {
      return fail(res, 409, 'ผู้สร้างคำท้าเข้าร่วมเป็นคู่แข่งเองไม่ได้', 'CREATOR_CANNOT_JOIN', {
        challenge: challengeDto(db, ch, principal.id),
      });
    }
    if (ch.opponent_uid === principal.id) {
      return res.json({ ok: true, replayed: true, challenge: challengeDto(db, ch, principal.id) });
    }
    if (ch.status === 'expired') {
      return fail(res, 409, 'คำท้านี้หมดอายุแล้ว', 'CHALLENGE_EXPIRED', {
        challenge: challengeDto(db, ch, principal.id),
      });
    }
    if (ch.status === 'finished' || ch.opponent_uid) {
      return fail(res, 409, 'คำท้านี้มีคู่แข่งแล้ว', 'CHALLENGE_FULL', {
        challenge: challengeDto(db, ch, principal.id),
      });
    }
    db.prepare(
      `UPDATE friend_challenges SET opponent_uid = ?, opponent_name = ?, status = 'active'
       WHERE code = ? AND opponent_uid IS NULL`
    ).run(principal.id, (principal.displayName ?? 'ผู้เล่น').slice(0, 40), ch.code);
    const updated = getChallenge(db, ch.code)!;
    if (updated.opponent_uid !== principal.id) {
      return fail(res, 409, 'คำท้านี้มีคู่แข่งแล้ว', 'CHALLENGE_FULL', {
        challenge: challengeDto(db, updated, principal.id),
      });
    }
    logAudit({
      actorUserId: principal.id,
      actorRole: principal.role ?? null,
      eventType: 'CHALLENGE_JOINED',
      targetId: ch.code,
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: `Friend challenge joined creator=${ch.creator_uid}`,
    });
    return res.json({ ok: true, challenge: challengeDto(db, updated, principal.id) });
  });

  /** Record a timeout for the current question if its deadline passed. */
  const sweepAttemptTimeout = (
    ch: ChallengeRow,
    attempt: AttemptRow,
    now: number,
    opts: RewardOpts
  ): AttemptRow => {
    if (
      attempt.status !== 'playing' ||
      attempt.question_started_at === null ||
      now - attempt.question_started_at <= CHALLENGE_PER_QUESTION_SEC * 1000 + CHALLENGE_GRACE_MS
    ) {
      return attempt;
    }
    const idx = attempt.current_index;
    db.prepare(
      `INSERT OR IGNORE INTO challenge_answers
         (code, uid, idx, choice, correct, points, response_ms, flagged, answered_at)
       VALUES (?, ?, ?, -1, 0, 0, ?, 0, ?)`
    ).run(ch.code, attempt.uid, idx, CHALLENGE_PER_QUESTION_SEC * 1000, now);
    const nextIndex = idx + 1;
    const finished = nextIndex >= CHALLENGE_QUESTION_COUNT;
    db.prepare(
      `UPDATE challenge_attempts
       SET current_index = ?, total_time_ms = total_time_ms + ?,
           status = ?, question_started_at = ?, finished_at = ?
       WHERE code = ? AND uid = ?`
    ).run(
      nextIndex,
      CHALLENGE_PER_QUESTION_SEC * 1000,
      finished ? 'finished' : 'playing',
      finished ? null : now,
      finished ? now : null,
      ch.code,
      attempt.uid
    );
    if (finished) finalizeChallenge(db, getChallenge(db, ch.code) ?? ch, now, opts);
    return getAttempt(db, ch.code, attempt.uid) ?? attempt;
  };

  router.post('/game/challenges/:code/start', requireVerifiedUser(), (req: ExpansionRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (gateBlocked(req, res, principal, now)) return;
    if (rateLimited(principal.id, 'challenge-start', 30, now)) {
      return fail(res, 429, 'เริ่มถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
    }
    const ch = loadChallenge(req, res, now);
    if (!ch) return;
    const isCreator = ch.creator_uid === principal.id;
    const isOpponent = ch.opponent_uid === principal.id;
    if (!isCreator && !isOpponent) {
      return fail(res, 403, 'กรุณาเข้าร่วมคำท้าก่อนเริ่มเล่น', 'NOT_JOINED', {
        challenge: challengeDto(db, ch, principal.id),
      });
    }
    if (ch.status === 'expired') {
      return fail(res, 409, 'คำท้านี้หมดอายุแล้ว', 'CHALLENGE_EXPIRED', {
        challenge: challengeDto(db, ch, principal.id),
      });
    }
    let attempt = getAttempt(db, ch.code, principal.id);
    if (attempt?.status === 'finished') {
      return fail(res, 409, 'เล่นคำท้านี้ไปแล้ว เล่นซ้ำไม่ได้', 'ALREADY_FINISHED', {
        challenge: challengeDto(db, ch, principal.id),
      });
    }
    if (ch.status === 'finished') {
      return fail(res, 409, 'คำท้านี้จบแล้ว', 'CHALLENGE_FINISHED', {
        challenge: challengeDto(db, ch, principal.id),
      });
    }
    if (!attempt) {
      db.prepare(
        `INSERT INTO challenge_attempts
           (code, uid, role, status, current_index, question_started_at, started_at)
         VALUES (?, ?, ?, 'playing', 0, ?, ?)`
      ).run(ch.code, principal.id, isCreator ? 'creator' : 'opponent', now, now);
      attempt = getAttempt(db, ch.code, principal.id)!;
    } else {
      attempt = sweepAttemptTimeout(ch, attempt, now, rewardOpts(req));
      if (attempt.status === 'finished') {
        return fail(res, 409, 'เล่นคำท้านี้ไปแล้ว เล่นซ้ำไม่ได้', 'ALREADY_FINISHED', {
          challenge: challengeDto(db, getChallenge(db, ch.code) ?? ch, principal.id),
        });
      }
    }
    const questions = JSON.parse(ch.questions_json) as ChallengeQuestion[];
    const q = questions[attempt.current_index];
    const elapsedMs = attempt.question_started_at ? now - attempt.question_started_at : 0;
    return res.json({
      ok: true,
      question: questionDto(q, attempt.current_index),
      timeLeftSec: Math.max(
        0,
        Math.ceil((CHALLENGE_PER_QUESTION_SEC * 1000 - elapsedMs) / 1000)
      ),
      score: attempt.score,
      challenge: challengeDto(db, ch, principal.id),
    });
  });

  router.post('/game/challenges/:code/answer', requireVerifiedUser(), (req: ExpansionRequest, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (rateLimited(principal.id, 'challenge-answer', 120, now)) {
      return fail(res, 429, 'ตอบถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
    }
    const ch = loadChallenge(req, res, now);
    if (!ch) return;
    if (ch.status === 'finished' || ch.status === 'expired') {
      return fail(res, 409, 'คำท้านี้จบแล้ว', 'CHALLENGE_FINISHED', {
        challenge: challengeDto(db, ch, principal.id),
      });
    }
    const attempt = getAttempt(db, ch.code, principal.id);
    if (!attempt) {
      return fail(res, 409, 'ยังไม่ได้เริ่มเล่นคำท้านี้', 'NOT_STARTED', {
        challenge: challengeDto(db, ch, principal.id),
      });
    }
    if (attempt.status === 'finished') {
      return fail(res, 409, 'เล่นคำท้านี้จบแล้ว', 'ALREADY_FINISHED', {
        challenge: challengeDto(db, ch, principal.id),
      });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const index = body.index as number;
    const choice = body.choice as number;
    if (!Number.isInteger(index) || !Number.isInteger(choice) || choice < 0 || choice > 3) {
      return fail(res, 400, 'index และ choice (0-3) ไม่ถูกต้อง', 'INVALID_ANSWER');
    }
    if (index < attempt.current_index) {
      return fail(res, 409, 'ตอบข้อนี้ไปแล้ว', 'DUPLICATE_ANSWER');
    }
    if (index > attempt.current_index) {
      return fail(res, 409, 'ต้องตอบเรียงตามลำดับข้อ', 'OUT_OF_ORDER');
    }
    const questions = JSON.parse(ch.questions_json) as ChallengeQuestion[];
    const q = questions[attempt.current_index];
    const responseMs = attempt.question_started_at ? now - attempt.question_started_at : 0;
    const flagged = responseMs < CHALLENGE_FLAG_MS;
    const timeout = responseMs > CHALLENGE_PER_QUESTION_SEC * 1000 + CHALLENGE_GRACE_MS;
    const correct = !flagged && !timeout && choice === q.correctIndex;
    const points = computeChallengePoints(responseMs, correct);
    try {
      db.prepare(
        `INSERT INTO challenge_answers
           (code, uid, idx, choice, correct, points, response_ms, flagged, answered_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(ch.code, principal.id, index, choice, correct ? 1 : 0, points, responseMs, flagged ? 1 : 0, now);
    } catch {
      return fail(res, 409, 'ตอบข้อนี้ไปแล้ว', 'DUPLICATE_ANSWER');
    }
    const nextIndex = attempt.current_index + 1;
    const finished = nextIndex >= CHALLENGE_QUESTION_COUNT;
    db.prepare(
      `UPDATE challenge_attempts
       SET current_index = ?, score = score + ?, correct = correct + ?,
           flagged = flagged + ?, total_time_ms = total_time_ms + ?,
           status = ?, question_started_at = ?, finished_at = ?
       WHERE code = ? AND uid = ?`
    ).run(
      nextIndex,
      points,
      correct ? 1 : 0,
      flagged ? 1 : 0,
      Math.min(responseMs, CHALLENGE_PER_QUESTION_SEC * 1000),
      finished ? 'finished' : 'playing',
      finished ? null : now,
      finished ? now : null,
      ch.code,
      principal.id
    );
    let updatedChallenge = ch;
    if (finished) {
      updatedChallenge = finalizeChallenge(db, ch, now, rewardOpts(req));
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role ?? null,
        eventType: 'CHALLENGE_ATTEMPT_FINISHED',
        targetId: ch.code,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Challenge attempt finished score=${attempt.score + points} flagged=${attempt.flagged + (flagged ? 1 : 0)}`,
      });
    }
    const updatedAttempt = getAttempt(db, ch.code, principal.id) ?? attempt;
    return res.json({
      ok: true,
      correct,
      flagged,
      timeout,
      points,
      score: updatedAttempt.score,
      correctCount: updatedAttempt.correct,
      nextQuestion: finished ? null : questionDto(questions[nextIndex], nextIndex),
      timeLeftSec: finished ? 0 : CHALLENGE_PER_QUESTION_SEC,
      finished,
      challenge: challengeDto(db, updatedChallenge, principal.id),
    });
  });
}
