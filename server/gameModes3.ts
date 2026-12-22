/**
 * Modes3: แผนที่ประเทศไทย (Thai map quiz), เรียงประโยค (sentence
 * ordering), pet evolution/care (สัตว์เลี้ยงคู่หู) and monthly season
 * leaderboard (ลีกฤดูกาลรายเดือน).
 *
 * Server-authoritative like modes2: prompts are generated here, the
 * correct answer / correct token order never leaves this module before
 * the player answers, timers and scoring are server-side, rewards use
 * per-run cap 40 coins / 60 XP, per-mode daily source cap 120 coins
 * (arena_map / arena_sentence), diminishing runs 1-3 full, 4-6 half,
 * 7+ flat 8c/12xp, weekend coin multiplier before the per-mode cap,
 * then grantEconomyReward (global 600/900 caps). The pretest/curfew/
 * grade gate applies on game start only. Pet care and season claim are
 * shop-like actions (no gate), XP/coins still inside the daily caps.
 *
 * No-repeat: map question instances (province x type = 231) and
 * sentence ids are tracked per user in practice_seen_questions and
 * never repeat until the pool is exhausted; the cycle then resets
 * keeping the most recent 20 out (arena match mirror).
 *
 * Season points are the SUM of game_events.score_points whose
 * Bangkok date_key falls in the calendar month. Previous-season
 * top-10 rewards are claimable during the following month only.
 */
import crypto from 'node:crypto';
import type { Request, RequestHandler, Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  bangkokDateKey,
  ensureEconomySchema,
  ensureEconomyWallet,
  getEconomyLevelInfo,
  getWeekendEvent,
  grantEconomyReward,
  inventoryDto,
  walletDto,
  weekendCoinMultiplier,
  ECONOMY_CATALOG,
  type EconomyAuditFn,
} from './economyRoutes.ts';
import {
  ensureGameExpansionSchema,
  recordGameEvent,
} from './gameExpansion.ts';
import { getGradePlanStatus, type GradeLevel } from './gradePlan.ts';
import { THAI_PROVINCES, THAI_REGIONS, type ThaiProvince } from './thaiProvinces.ts';
import { SENTENCE_BANK, type SentenceItem } from './sentenceBank.ts';

export interface Modes3Principal {
  id: string;
  email?: string;
  displayName?: string;
  role?: string;
  status?: string;
}

interface Modes3Request extends Request {
  verifiedPrincipal?: Modes3Principal;
}

export interface GameModes3Deps {
  db: DatabaseSync;
  requireVerifiedUser: (opts?: { bypassCache?: boolean }) => RequestHandler;
  logAudit: EconomyAuditFn;
  getClientIp: (req: Request) => string;
  nowFn?: () => number;
  rng?: () => number;
  checkGate?: (
    principal: Modes3Principal,
    now: number
  ) => { blocked: boolean; body?: unknown } | null;
}

export type Modes3Mode = 'map' | 'sentence';

export const MODES3_RULES: Record<
  Modes3Mode,
  { labelTh: string; source: string; maxCoinsPerRun: number; maxXpPerRun: number; dailySourceCap: number; flatCoins: number; flatXp: number; perQuestionSec: number }
> = {
  map: { labelTh: 'แผนที่ประเทศไทย', source: 'arena_map', maxCoinsPerRun: 40, maxXpPerRun: 60, dailySourceCap: 120, flatCoins: 8, flatXp: 12, perQuestionSec: 20 },
  sentence: { labelTh: 'เรียงประโยค', source: 'arena_sentence', maxCoinsPerRun: 40, maxXpPerRun: 60, dailySourceCap: 120, flatCoins: 8, flatXp: 12, perQuestionSec: 30 },
};

export const MODES3_ROUNDS = 10;
export const MODES3_FLAG_MS = 300;
export const SENTENCE_HINT_COST_SEC = 5;
const GRACE_MS = 2000;
const IDLE_ABANDON_MS = 30 * 60_000;
const KEEP_RECENT_ON_RESET = 20;
const START_RATE_PER_MIN = 30;
const ACTION_RATE_PER_MIN = 300;

/* ============================ pet constants ============================ */

export const PET_FEED_MAX_PER_DAY = 3;
export const PET_PLAY_MAX_PER_DAY = 5;
export const PET_FEED_XP = 5;
export const PET_PLAY_XP = 3;
export const PET_FEED_HAPPINESS = 20;
export const PET_PLAY_HAPPINESS = 10;
/** Happiness decay: -1 per 2 hours away. */
export const PET_DECAY_MS_PER_POINT = 2 * 60 * 60 * 1000;

export interface PetStage { stage: number; labelTh: string; emoji: string; minLevel: number }

export const PET_STAGES: PetStage[] = [
  { stage: 1, labelTh: 'ลูกแมวน้อย', emoji: '🐱', minLevel: 1 },
  { stage: 2, labelTh: 'แมวนักเรียน', emoji: '🎒', minLevel: 3 },
  { stage: 3, labelTh: 'อัศวินเหมียว', emoji: '⚔️', minLevel: 5 },
  { stage: 4, labelTh: 'มหาปราชญ์เหมียว', emoji: '🧙', minLevel: 7 },
  { stage: 5, labelTh: 'ตำนานเหมียว O-NET', emoji: '👑', minLevel: 10 },
];

export function petStageForLevel(level: number): PetStage {
  let current = PET_STAGES[0];
  for (const s of PET_STAGES) if (level >= s.minLevel) current = s;
  return current;
}

export function decayedHappiness(happiness: number, lastDecayAt: number, now: number): number {
  const lost = Math.floor(Math.max(0, now - lastDecayAt) / PET_DECAY_MS_PER_POINT);
  return Math.max(0, Math.min(100, Math.floor(happiness) - lost));
}

/* ============================ season constants ============================ */

export const SEASON_TOP_REWARDS = [300, 250, 200, 150, 120, 100, 80, 60, 50, 40];

/** Bangkok calendar-month key (YYYY-MM) containing `now`. */
export function seasonKeyFor(now: number = Date.now()): string {
  return bangkokDateKey(now).slice(0, 7);
}

export function addMonthsKey(seasonKey: string, months: number): string {
  const [y, m] = seasonKey.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const yy = Math.floor(total / 12);
  const mm = (total % 12) + 1;
  return `${yy}-${String(mm).padStart(2, '0')}`;
}

const THAI_MONTHS = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];

export function seasonLabelTh(seasonKey: string): string {
  const [y, m] = seasonKey.split('-').map(Number);
  return `ฤดูกาล${THAI_MONTHS[m - 1]} ${y + 543}`;
}

/* ============================ schema ============================ */

export function ensureGameModes3Schema(db: DatabaseSync): void {
  ensureEconomySchema(db);
  ensureGameExpansionSchema(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS game_modes3_runs (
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
    CREATE INDEX IF NOT EXISTS idx_modes3_runs_uid_mode_status
      ON game_modes3_runs (uid, mode, status);
    CREATE TABLE IF NOT EXISTS game_pet_state (
      uid TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT 'เหมียวน้อย',
      happiness INTEGER NOT NULL DEFAULT 70,
      last_decay_at INTEGER NOT NULL,
      care_date_key TEXT NOT NULL DEFAULT '',
      feed_count INTEGER NOT NULL DEFAULT 0,
      play_count INTEGER NOT NULL DEFAULT 0,
      equipped_accessory TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS game_season_claims (
      uid TEXT NOT NULL,
      season_key TEXT NOT NULL,
      rank INTEGER NOT NULL,
      reward INTEGER NOT NULL,
      granted INTEGER NOT NULL DEFAULT 0,
      claimed_at INTEGER NOT NULL,
      PRIMARY KEY (uid, season_key)
    );
    CREATE TABLE IF NOT EXISTS practice_seen_questions (
      uid TEXT NOT NULL,
      mode TEXT NOT NULL,
      deck TEXT NOT NULL,
      question_id TEXT NOT NULL,
      seen_at INTEGER NOT NULL,
      PRIMARY KEY (uid, mode, deck, question_id)
    );
  `);
  try {
    db.prepare(
      `DELETE FROM game_modes3_runs
       WHERE status != 'playing'
         AND COALESCE(finished_at, last_activity_at) < ?`
    ).run(Date.now() - 7 * 24 * 60 * 60 * 1000);
  } catch { /* best-effort cleanup */ }
}

/* ============================ map questions ============================ */

type Rng = () => number;

export type MapQuestionType = 'region' | 'neighbor' | 'fact';

export interface MapQuestion {
  instanceId: string;
  type: MapQuestionType;
  province: string;
  promptTh: string;
  choices: string[];
  correctIndex: number;
  /** Region to highlight on the schematic map (null = no leak-safe hint). */
  mapRegion: string | null;
  explanationTh: string;
}

export function mapInstanceIds(): string[] {
  const ids: string[] = [];
  for (const p of THAI_PROVINCES) {
    ids.push(`${p.name}:region`, `${p.name}:neighbor`, `${p.name}:fact`);
  }
  return ids;
}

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

export function buildMapQuestion(instanceId: string, rng: Rng = Math.random): MapQuestion | null {
  const sep = instanceId.lastIndexOf(':');
  if (sep < 0) return null;
  const name = instanceId.slice(0, sep);
  const type = instanceId.slice(sep + 1) as MapQuestionType;
  const province = THAI_PROVINCES.find((p) => p.name === name);
  if (!province || !['region', 'neighbor', 'fact'].includes(type)) return null;

  if (type === 'region') {
    const wrong = sample(rng, THAI_REGIONS.filter((r) => r !== province.region), 3);
    const choices = shuffled(rng, [province.region, ...wrong]);
    return {
      instanceId, type, province: name,
      promptTh: `จังหวัด${name} อยู่ในภาคใดของประเทศไทย?`,
      choices,
      correctIndex: choices.indexOf(province.region),
      mapRegion: null,
      explanationTh: `จังหวัด${name} อยู่ใน${province.region}`,
    };
  }
  if (type === 'neighbor') {
    const neighborSet = new Set(province.neighbors);
    const correct = province.neighbors[Math.floor(rng() * province.neighbors.length)];
    const sameRegionWrong = THAI_PROVINCES.filter(
      (p) => p.region === province.region && p.name !== name && !neighborSet.has(p.name)
    ).map((p) => p.name);
    const otherWrong = THAI_PROVINCES.filter(
      (p) => p.name !== name && !neighborSet.has(p.name) && !sameRegionWrong.includes(p.name)
    ).map((p) => p.name);
    const wrong = [...sample(rng, sameRegionWrong, 3), ...sample(rng, otherWrong, 3)].slice(0, 3);
    const choices = shuffled(rng, [correct, ...wrong]);
    return {
      instanceId, type, province: name,
      promptTh: `จังหวัดใดมีอาณาเขตติดกับจังหวัด${name}?`,
      choices,
      correctIndex: choices.indexOf(correct),
      mapRegion: province.region,
      explanationTh: `จังหวัด${correct} ติดกับจังหวัด${name} (จังหวัดข้างเคียง: ${province.neighbors.join(', ')})`,
    };
  }
  // fact
  const sameRegion = THAI_PROVINCES.filter((p) => p.region === province.region && p.name !== name).map((p) => p.name);
  const wrong = sample(rng, sameRegion, 3);
  const choices = shuffled(rng, [name, ...wrong]);
  return {
    instanceId, type, province: name,
    promptTh: `“${province.fact}” คือจังหวัดใด?`,
    choices,
    correctIndex: choices.indexOf(name),
    mapRegion: province.region,
    explanationTh: `คือจังหวัด${name} ใน${province.region}`,
  };
}

/* ============================ sentence questions ============================ */

const GRADE_ORDER: Record<GradeLevel, number> = { P4: 4, P5: 5, P6: 6 };

export function sentencePoolForGrade(grade: GradeLevel): SentenceItem[] {
  return SENTENCE_BANK.filter((s) => GRADE_ORDER[s.grade] <= GRADE_ORDER[grade]);
}

/** Shuffled chips; never identical to the correct order. */
export function shuffledTokens(tokens: readonly string[], rng: Rng = Math.random): string[] {
  for (let attempt = 0; attempt < 20; attempt++) {
    const out = shuffled(rng, tokens);
    if (out.some((t, i) => t !== tokens[i])) return out;
  }
  const out = [...tokens];
  [out[0], out[1]] = [out[1], out[0]];
  return out;
}

export function isSentenceOrderCorrect(tokens: readonly string[], given: unknown): boolean {
  if (!Array.isArray(given) || given.length !== tokens.length) return false;
  return tokens.every((t, i) => String(given[i]) === t);
}

/* ============================ reward math ============================ */

export interface Modes3RunStats {
  correct: number;
  answered: number;
  maxStreak: number;
  flagged: number;
  durationSec: number;
  finishedAllRounds: boolean;
}

export function computeModes3Reward(mode: Modes3Mode, s: Modes3RunStats) {
  const rules = MODES3_RULES[mode];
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

export function applyModes3Diminishing(
  mode: Modes3Mode, coins: number, xp: number, priorRewardedRunsToday: number
): { coins: number; xp: number; runNumber: number; tier: 'full' | 'half' | 'flat' } {
  const runNumber = priorRewardedRunsToday + 1;
  const rules = MODES3_RULES[mode];
  if (runNumber <= 3) return { coins, xp, runNumber, tier: 'full' };
  if (runNumber <= 6) return { coins: Math.floor(coins / 2), xp: Math.floor(xp / 2), runNumber, tier: 'half' };
  return { coins: Math.min(coins, rules.flatCoins), xp: Math.min(xp, rules.flatXp), runNumber, tier: 'flat' };
}

/* ============================ pet ============================ */

interface PetRow {
  uid: string;
  name: string;
  happiness: number;
  last_decay_at: number;
  care_date_key: string;
  feed_count: number;
  play_count: number;
  equipped_accessory: string | null;
}

function loadPet(db: DatabaseSync, uid: string, now: number): PetRow {
  ensureGameModes3Schema(db);
  let row = db.prepare('SELECT * FROM game_pet_state WHERE uid = ?').get(uid) as unknown as PetRow | undefined;
  if (!row) {
    db.prepare(
      `INSERT OR IGNORE INTO game_pet_state (uid, name, happiness, last_decay_at, created_at, updated_at)
       VALUES (?, 'เหมียวน้อย', 70, ?, ?, ?)`
    ).run(uid, now, now, now);
    row = db.prepare('SELECT * FROM game_pet_state WHERE uid = ?').get(uid) as unknown as PetRow;
  }
  // Apply happiness decay + daily care counter reset, persisted.
  const happiness = decayedHappiness(row.happiness, row.last_decay_at, now);
  const decaySteps = Math.floor(Math.max(0, now - row.last_decay_at) / PET_DECAY_MS_PER_POINT);
  const lastDecayAt = decaySteps > 0 ? row.last_decay_at + decaySteps * PET_DECAY_MS_PER_POINT : row.last_decay_at;
  const todayKey = bangkokDateKey(now);
  const sameDay = row.care_date_key === todayKey;
  const next: PetRow = {
    ...row,
    happiness,
    last_decay_at: lastDecayAt,
    care_date_key: todayKey,
    feed_count: sameDay ? row.feed_count : 0,
    play_count: sameDay ? row.play_count : 0,
  };
  if (
    next.happiness !== row.happiness || next.last_decay_at !== row.last_decay_at ||
    next.care_date_key !== row.care_date_key || next.feed_count !== row.feed_count ||
    next.play_count !== row.play_count
  ) {
    db.prepare(
      `UPDATE game_pet_state SET happiness = ?, last_decay_at = ?, care_date_key = ?,
         feed_count = ?, play_count = ?, updated_at = ? WHERE uid = ?`
    ).run(next.happiness, next.last_decay_at, next.care_date_key, next.feed_count, next.play_count, now, uid);
  }
  return next;
}

const ACCESSORY_LABELS: Record<string, string> = {
  scholar_cap: 'หมวกนักปราชญ์',
  science_goggles: 'แว่นวิทยาศาสตร์',
  hero_cape: 'ผ้าคลุมฮีโร่',
  headset_pro: 'หูฟังโปร',
  lucky_star: 'ดาวนำโชค',
  onet_crown: 'มงกุฎ O-NET',
};

export function petDto(db: DatabaseSync, uid: string, now: number = Date.now()) {
  const pet = loadPet(db, uid, now);
  const wallet = ensureEconomyWallet(db, uid, now);
  const level = getEconomyLevelInfo(wallet.xp).level;
  const stage = petStageForLevel(level);
  const nextStage = PET_STAGES.find((s) => s.minLevel > level) ?? null;
  const inventory = inventoryDto(db, uid);
  const ownedAccessories = inventory.ownedAccessories.filter((id) => id in ACCESSORY_LABELS);
  const equippedAccessory =
    pet.equipped_accessory && ownedAccessories.includes(pet.equipped_accessory)
      ? pet.equipped_accessory
      : null;
  return {
    name: pet.name,
    happiness: pet.happiness,
    moodTh: pet.happiness >= 80 ? 'มีความสุขมาก' : pet.happiness >= 50 ? 'อารมณ์ดี' : pet.happiness >= 25 ? 'เริ่มเหงา' : 'เหงามาก ต้องการการดูแล',
    level,
    stage: stage.stage,
    stageLabelTh: stage.labelTh,
    stageEmoji: stage.emoji,
    nextStage: nextStage ? { stage: nextStage.stage, labelTh: nextStage.labelTh, minLevel: nextStage.minLevel } : null,
    feedLeftToday: Math.max(0, PET_FEED_MAX_PER_DAY - pet.feed_count),
    playLeftToday: Math.max(0, PET_PLAY_MAX_PER_DAY - pet.play_count),
    feedMaxPerDay: PET_FEED_MAX_PER_DAY,
    playMaxPerDay: PET_PLAY_MAX_PER_DAY,
    ownedAccessories: ownedAccessories.map((id) => ({ id, labelTh: ACCESSORY_LABELS[id] })),
    equippedAccessory,
    equippedAccessoryLabelTh: equippedAccessory ? ACCESSORY_LABELS[equippedAccessory] : null,
  };
}

/* ============================ season ============================ */

interface Standing { uid: string; name: string; score: number; rank: number }

function seasonStandings(db: DatabaseSync, seasonKey: string): Standing[] {
  ensureGameModes3Schema(db);
  const rows = db
    .prepare(
      `SELECT uid, SUM(score_points) AS score FROM game_events
       WHERE substr(date_key, 1, 7) = ? GROUP BY uid HAVING score > 0
       ORDER BY score DESC, uid ASC`
    )
    .all(seasonKey) as unknown as Array<{ uid: string; score: number }>;
  const nameOf = (uid: string): string => {
    const row = db
      .prepare(
        `SELECT display_name FROM game_events
         WHERE uid = ? AND substr(date_key, 1, 7) = ? AND display_name IS NOT NULL AND display_name != ''
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(uid, seasonKey) as unknown as { display_name: string } | undefined;
    return row?.display_name ?? 'ผู้เล่น';
  };
  const standings: Standing[] = [];
  rows.forEach((row, i) => {
    const score = Number(row.score) || 0;
    const rank = i > 0 && standings[i - 1].score === score ? standings[i - 1].rank : i + 1;
    standings.push({ uid: row.uid, name: nameOf(row.uid), score, rank });
  });
  return standings;
}

/** Grant the season top-10 badge (once ever + per-season record in archive). */
function syncSeasonBadge(db: DatabaseSync, uid: string, seasonKey: string, now: number): void {
  try {
    db.prepare(
      'INSERT OR IGNORE INTO economy_badges (uid, badge_id, granted_at) VALUES (?, ?, ?)'
    ).run(uid, 'season-top10', now);
    db.prepare(
      'INSERT OR IGNORE INTO economy_badges (uid, badge_id, granted_at) VALUES (?, ?, ?)'
    ).run(uid, `season-${seasonKey}-top10`, now);
  } catch { /* badges table shape guard */ }
}

export function seasonDto(db: DatabaseSync, uid: string, now: number = Date.now()) {
  ensureGameModes3Schema(db);
  const currentKey = seasonKeyFor(now);
  const prevKey = addMonthsKey(currentKey, -1);
  const current = seasonStandings(db, currentKey);
  const mine = current.find((s) => s.uid === uid);
  const prev = seasonStandings(db, prevKey);
  const prevMine = prev.find((s) => s.uid === uid);
  const claim = db
    .prepare('SELECT rank, reward, granted FROM game_season_claims WHERE uid = ? AND season_key = ?')
    .get(uid, prevKey) as unknown as { rank: number; reward: number; granted: number } | undefined;
  const prevRank = prevMine?.rank ?? null;
  const prevReward = prevRank !== null && prevRank <= 10 ? SEASON_TOP_REWARDS[prevRank - 1] : 0;
  if (prevReward > 0) syncSeasonBadge(db, uid, prevKey, now);

  const archive = [];
  for (let back = 1; back <= 6; back++) {
    const key = addMonthsKey(currentKey, -back);
    const standings = seasonStandings(db, key);
    if (standings.length === 0) continue;
    const myEntry = standings.find((s) => s.uid === uid);
    archive.push({
      seasonKey: key,
      labelTh: seasonLabelTh(key),
      top: standings.slice(0, 3).map((s) => ({ name: s.name, score: s.score, rank: s.rank })),
      myRank: myEntry?.rank ?? null,
      myScore: myEntry?.score ?? 0,
      badgeEarned: (myEntry?.rank ?? 99) <= 10,
    });
  }

  return {
    seasonKey: currentKey,
    labelTh: seasonLabelTh(currentKey),
    myRank: mine?.rank ?? null,
    myScore: mine?.score ?? 0,
    top: current.slice(0, 10).map((s) => ({ uid: s.uid, name: s.name, score: s.score, rank: s.rank })),
    rewards: SEASON_TOP_REWARDS,
    previous: {
      seasonKey: prevKey,
      labelTh: seasonLabelTh(prevKey),
      myRank: prevRank,
      myScore: prevMine?.score ?? 0,
      claimable: !claim && prevReward > 0,
      claimed: !!claim,
      reward: claim?.reward ?? prevReward,
      granted: claim?.granted ?? 0,
      badgeEarned: prevReward > 0,
    },
    archive,
  };
}

export type SeasonClaimResult =
  | { ok: true; seasonKey: string; rank: number; reward: number; grantedCoins: number; replayed: boolean; wallet: ReturnType<typeof walletDto> }
  | { ok: false; code: 'SEASON_CLAIM_EXPIRED' | 'SEASON_NOT_CLAIMABLE'; error: string };

/** Claim previous-season top-10 reward once, inside the daily cap. */
export function claimSeasonReward(
  db: DatabaseSync,
  uid: string,
  seasonKey: string,
  now: number = Date.now(),
  opts: { audit?: EconomyAuditFn; actorRole?: string | null; ipAddress?: string } = {}
): SeasonClaimResult {
  ensureGameModes3Schema(db);
  const prevKey = addMonthsKey(seasonKeyFor(now), -1);
  if (seasonKey < prevKey) {
    return { ok: false, code: 'SEASON_CLAIM_EXPIRED', error: 'รางวัลฤดูกาลนั้นหมดเวลารับแล้ว (รับได้ภายในเดือนถัดไป)' };
  }
  if (seasonKey > prevKey) {
    return { ok: false, code: 'SEASON_NOT_CLAIMABLE', error: 'ฤดูกาลนี้ยังไม่จบ ยังรับรางวัลไม่ได้' };
  }
  const existing = db
    .prepare('SELECT rank, reward, granted FROM game_season_claims WHERE uid = ? AND season_key = ?')
    .get(uid, seasonKey) as unknown as { rank: number; reward: number; granted: number } | undefined;
  if (existing) {
    return {
      ok: true, seasonKey, rank: existing.rank, reward: existing.reward,
      grantedCoins: existing.granted, replayed: true,
      wallet: walletDto(ensureEconomyWallet(db, uid, now)),
    };
  }
  const mine = seasonStandings(db, seasonKey).find((s) => s.uid === uid);
  if (!mine || mine.rank > 10) {
    return { ok: false, code: 'SEASON_NOT_CLAIMABLE', error: 'อันดับฤดูกาลที่แล้วไม่อยู่ใน 10 อันดับแรก' };
  }
  const reward = SEASON_TOP_REWARDS[mine.rank - 1];
  const grant = grantEconomyReward(db, {
    uid, coins: reward, xp: 0,
    source: 'season_leaderboard',
    idempotencyKey: `season:${seasonKey}:${uid}`,
    now, audit: opts.audit, actorRole: opts.actorRole, ipAddress: opts.ipAddress,
    meta: { seasonKey, rank: mine.rank, score: mine.score },
  });
  db.prepare(
    `INSERT OR IGNORE INTO game_season_claims (uid, season_key, rank, reward, granted, claimed_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(uid, seasonKey, mine.rank, reward, grant.grantedCoins, now);
  syncSeasonBadge(db, uid, seasonKey, now);
  return {
    ok: true, seasonKey, rank: mine.rank, reward,
    grantedCoins: grant.grantedCoins, replayed: grant.replayed, wallet: grant.wallet,
  };
}

/* ============================ routes ============================ */

interface Modes3RunRow {
  id: string;
  uid: string;
  mode: Modes3Mode;
  status: 'playing' | 'finished' | 'abandoned';
  grade: string | null;
  state_json: string;
  started_at: number;
  last_activity_at: number;
  finished_at: number | null;
  summary_json: string | null;
}

interface Modes3State {
  score: number;
  streak: number;
  maxStreak: number;
  correct: number;
  answered: number;
  flagged: number;
  index: number;
  grade: GradeLevel;
  promptStartedAt: number;
  hintUsed: boolean;
  /** Secret current prompt. map: MapQuestion; sentence: {id,lang,tokens,hint,shuffled}. */
  current: Record<string, unknown> | null;
  usedIds: string[];
}

function freshState(grade: GradeLevel, now: number): Modes3State {
  return {
    score: 0, streak: 0, maxStreak: 0, correct: 0, answered: 0, flagged: 0,
    index: 0, grade, promptStartedAt: now, hintUsed: false, current: null, usedIds: [],
  };
}

export function registerGameModes3Routes(router: Router, deps: GameModes3Deps): void {
  const { db, requireVerifiedUser, logAudit, getClientIp } = deps;
  const nowFn = deps.nowFn ?? (() => Date.now());
  const rng = deps.rng ?? Math.random;
  ensureGameModes3Schema(db);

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

  const principalOf = (req: Modes3Request, res: Res): Modes3Principal | null => {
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

  const gateBlocked = (res: Res, principal: Modes3Principal, now: number): boolean => {
    if (!deps.checkGate) return false;
    const gate = deps.checkGate(principal, now);
    if (gate?.blocked) {
      res.status(403).json(gate.body ?? { ok: false, error: 'ยังเริ่มเล่นไม่ได้ในขณะนี้', code: 'GATE_BLOCKED' });
      return true;
    }
    return false;
  };

  /* ---------- no-repeat picking ---------- */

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

  const dealNext = (uid: string, mode: Modes3Mode, state: Modes3State, now: number): boolean => {
    state.hintUsed = false;
    state.promptStartedAt = now;
    if (mode === 'map') {
      const id = pickUnseen(uid, 'thai_map', 'provinces', mapInstanceIds(), state.usedIds, now);
      if (!id) return false;
      const q = buildMapQuestion(id, rng);
      if (!q) return false;
      state.usedIds.push(id);
      state.current = { ...q };
      return true;
    }
    const pool = sentencePoolForGrade(state.grade);
    const id = pickUnseen(uid, 'sentence_order', 'sentences', pool.map((s) => s.id), state.usedIds, now);
    if (!id) return false;
    const item = pool.find((s) => s.id === id);
    if (!item) return false;
    state.usedIds.push(id);
    state.current = {
      id: item.id, lang: item.lang, grade: item.grade,
      tokens: item.tokens, hint: item.hint, shuffled: shuffledTokens(item.tokens, rng),
    };
    return true;
  };

  const promptFor = (mode: Modes3Mode, state: Modes3State, now: number) => {
    const perQuestionSec = MODES3_RULES[mode].perQuestionSec;
    const elapsedSec = Math.max(0, (now - state.promptStartedAt) / 1000);
    const base = {
      index: state.index,
      totalRounds: MODES3_ROUNDS,
      score: state.score,
      streak: state.streak,
      correct: state.correct,
      answered: state.answered,
      perQuestionSec,
      timeLeftSec: Math.max(0, Math.ceil(perQuestionSec - elapsedSec)),
    };
    if (mode === 'map') {
      return {
        ...base,
        type: String(state.current?.type ?? ''),
        promptTh: String(state.current?.promptTh ?? ''),
        choices: (state.current?.choices as string[]) ?? [],
        mapRegion: (state.current?.mapRegion as string | null) ?? null,
        regions: THAI_REGIONS,
      };
    }
    return {
      ...base,
      lang: String(state.current?.lang ?? 'th'),
      chips: (state.current?.shuffled as string[]) ?? [],
      hintUsed: state.hintUsed,
      hintCostSec: SENTENCE_HINT_COST_SEC,
    };
  };

  /* ---------- run persistence ---------- */

  const saveRun = (
    run: Modes3RunRow, state: Modes3State,
    patch: Partial<{ status: Modes3RunRow['status']; finishedAt: number | null; summary: Record<string, unknown> | null }>,
    now: number
  ): Modes3RunRow => {
    const next: Modes3RunRow = {
      ...run,
      status: patch.status ?? run.status,
      state_json: JSON.stringify(state),
      last_activity_at: now,
      finished_at: patch.finishedAt !== undefined ? patch.finishedAt : run.finished_at,
      summary_json: patch.summary !== undefined ? (patch.summary ? JSON.stringify(patch.summary) : null) : run.summary_json,
    };
    db.prepare(
      `UPDATE game_modes3_runs
       SET status = ?, state_json = ?, last_activity_at = ?, finished_at = ?,
           summary_json = ?, correct = ?, answered = ?, flagged = ?, score = ?
       WHERE id = ?`
    ).run(next.status, next.state_json, next.last_activity_at, next.finished_at, next.summary_json,
      state.correct, state.answered, state.flagged, state.score, next.id);
    return next;
  };

  const loadOwnedRun = (
    req: Modes3Request, res: Res, principal: Modes3Principal, mode: Modes3Mode, now: number
  ): { run: Modes3RunRow; state: Modes3State } | null => {
    const id = String(req.params.runId ?? '');
    const run = db.prepare('SELECT * FROM game_modes3_runs WHERE id = ?').get(id) as unknown as Modes3RunRow | undefined;
    if (!run || run.uid !== principal.id || run.mode !== mode) {
      fail(res, 404, 'ไม่พบรอบการเล่นนี้', 'RUN_NOT_FOUND');
      return null;
    }
    const state: Modes3State = { ...freshState('P6', now), ...(JSON.parse(run.state_json) as Partial<Modes3State>) };
    if (run.status === 'playing' && now - run.last_activity_at > IDLE_ABANDON_MS) {
      saveRun(run, state, { status: 'abandoned', finishedAt: now }, now);
      fail(res, 409, 'รอบนี้หมดอายุเพราะไม่มีการเคลื่อนไหวนานเกิน 30 นาที', 'RUN_EXPIRED', { abandoned: true });
      return null;
    }
    return { run, state };
  };

  /* ---------- finalize ---------- */

  const finalizeRun = (
    run: Modes3RunRow, state: Modes3State, now: number, req: Modes3Request
  ): { run: Modes3RunRow; summary: Record<string, unknown> } => {
    if (run.status === 'finished' && run.summary_json) {
      return { run, summary: JSON.parse(run.summary_json) as Record<string, unknown> };
    }
    const mode = run.mode;
    const rules = MODES3_RULES[mode];
    const durationSec = Math.max(0, Math.floor((now - run.started_at) / 1000));
    const computed = computeModes3Reward(mode, {
      correct: state.correct, answered: state.answered, maxStreak: state.maxStreak,
      flagged: state.flagged, durationSec, finishedAllRounds: state.answered >= MODES3_ROUNDS,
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
      const diminished = applyModes3Diminishing(mode, computed.coins, computed.xp, priorRewardedRuns);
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
        idempotencyKey: `modes3:${run.id}`,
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
      totalRounds: MODES3_ROUNDS, score: state.score, maxStreak: state.maxStreak,
      coinsGranted, xpGranted, eligible: computed.eligible,
      rewardNoteTh: notes.join(' · '), weekendMultiplier, wallet, durationSec, flagged: state.flagged,
    };
    const saved = saveRun(run, state, { status: 'finished', finishedAt: now, summary }, now);
    try {
      recordGameEvent(db, {
        uid: run.uid,
        eventId: `modes3:${run.id}`,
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
    } catch (err) {
      console.error('[game-modes3] event record failed', run.id, err);
    }
    logAudit({
      actorUserId: run.uid, actorRole: req.verifiedPrincipal?.role ?? null,
      eventType: 'MODES3_RUN_FINISHED', targetId: run.id, status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: `Modes3 ${mode} run finished correct=${state.correct}/${state.answered} granted=${coinsGranted}c/${xpGranted}xp eligible=${computed.eligible} weekendMultiplier=${weekendMultiplier}`,
    });
    return { run: saved, summary };
  };

  const rulesDto = () => ({
    map: {
      labelTh: MODES3_RULES.map.labelTh, rounds: MODES3_ROUNDS,
      perQuestionSec: MODES3_RULES.map.perQuestionSec, poolSize: mapInstanceIds().length,
      provinceCount: THAI_PROVINCES.length, regions: THAI_REGIONS,
      maxCoinsPerRun: 40, maxXpPerRun: 60, dailySourceCap: 120, flatCoins: 8, flatXp: 12, minCorrect: 3,
    },
    sentence: {
      labelTh: MODES3_RULES.sentence.labelTh, rounds: MODES3_ROUNDS,
      perQuestionSec: MODES3_RULES.sentence.perQuestionSec, poolSize: SENTENCE_BANK.length,
      hintCostSec: SENTENCE_HINT_COST_SEC,
      maxCoinsPerRun: 40, maxXpPerRun: 60, dailySourceCap: 120, flatCoins: 8, flatXp: 12, minCorrect: 3,
    },
  });

  /* ---------- me ---------- */

  router.get('/game/modes3/me', requireVerifiedUser(), (req: Modes3Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    return res.json({
      ok: true,
      weekend: getWeekendEvent(db, now),
      rules: rulesDto(),
      pet: petDto(db, principal.id, now),
      season: seasonDto(db, principal.id, now),
      wallet: walletDto(ensureEconomyWallet(db, principal.id, now)),
    });
  });

  /* ---------- start / answer / hint / finish / abandon ---------- */

  const parseMode = (req: Modes3Request, res: Res): Modes3Mode | null => {
    const mode = String(req.params.mode ?? '');
    if (mode !== 'map' && mode !== 'sentence') {
      fail(res, 400, 'โหมดเกมไม่ถูกต้อง', 'INVALID_MODE');
      return null;
    }
    return mode;
  };

  router.post('/game/modes3/:mode/start', requireVerifiedUser(), (req: Modes3Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const mode = parseMode(req, res);
    if (!mode) return;
    const now = nowFn();
    if (gateBlocked(res, principal, now)) return;
    if (rateLimited(principal.id, 'modes3-start', START_RATE_PER_MIN, now)) {
      return fail(res, 429, 'เริ่มรอบถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
    }
    const grade: GradeLevel = getGradePlanStatus(db, principal.id, now).grade ?? 'P6';
    const state = freshState(grade, now);
    if (!dealNext(principal.id, mode, state, now)) {
      return fail(res, 503, 'คลังคำถามไม่พร้อมใช้งาน กรุณาลองใหม่', 'POOL_UNAVAILABLE');
    }
    db.prepare(
      `UPDATE game_modes3_runs SET status = 'abandoned', finished_at = ?
       WHERE uid = ? AND mode = ? AND status = 'playing'`
    ).run(now, principal.id, mode);
    const runId = `modes3_${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO game_modes3_runs
         (id, uid, mode, status, grade, state_json, started_at, last_activity_at, created_at)
       VALUES (?, ?, ?, 'playing', ?, ?, ?, ?, ?)`
    ).run(runId, principal.id, mode, grade, JSON.stringify(state), now, now, now);
    return res.json({ ok: true, runId, mode, prompt: promptFor(mode, state, now) });
  });

  router.post('/game/modes3/:mode/:runId/answer', requireVerifiedUser(), (req: Modes3Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const mode = parseMode(req, res);
    if (!mode) return;
    const now = nowFn();
    if (rateLimited(principal.id, 'modes3-action', ACTION_RATE_PER_MIN, now)) {
      return fail(res, 429, 'ส่งคำตอบถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
    }
    const loaded = loadOwnedRun(req, res, principal, mode, now);
    if (!loaded) return;
    const { run, state } = loaded;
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
    const perQuestionMs = MODES3_RULES[mode].perQuestionSec * 1000;
    const elapsedMs = now - state.promptStartedAt;
    const timeout = elapsedMs > perQuestionMs + GRACE_MS;
    const flagged = !timeout && elapsedMs < MODES3_FLAG_MS;

    let correct = false;
    let correctAnswerTh = '';
    if (mode === 'map') {
      const choice = Number(body.choice);
      const choices = (state.current.choices as string[]) ?? [];
      if (!Number.isInteger(choice) || choice < 0 || choice >= choices.length) {
        return fail(res, 400, 'ตัวเลือกไม่ถูกต้อง', 'INVALID_CHOICE');
      }
      correct = choice === Number(state.current.correctIndex);
      correctAnswerTh = String(state.current.explanationTh ?? '');
    } else {
      const tokens = (state.current.tokens as string[]) ?? [];
      if (!Array.isArray(body.tokens)) {
        return fail(res, 400, 'กรุณาส่งลำดับคำที่เรียงแล้ว', 'INVALID_TOKENS');
      }
      correct = isSentenceOrderCorrect(tokens, body.tokens);
      correctAnswerTh = tokens.join(state.current.lang === 'en' ? ' ' : '');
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
    }
    state.index += 1;

    const finishedAll = state.answered >= MODES3_ROUNDS;
    if (finishedAll) {
      const { summary } = finalizeRun(run, state, now, req);
      return res.json({
        ok: true, correct, flagged, timeout, points, score: state.score,
        streak: state.streak, correctCount: state.correct, answered: state.answered,
        correctAnswerTh, finished: true, summary,
      });
    }
    if (!dealNext(principal.id, mode, state, now)) {
      const { summary } = finalizeRun(run, state, now, req);
      return res.json({
        ok: true, correct, flagged, timeout, points, score: state.score,
        streak: state.streak, correctCount: state.correct, answered: state.answered,
        correctAnswerTh, finished: true, summary,
      });
    }
    saveRun(run, state, {}, now);
    return res.json({
      ok: true, correct, flagged, timeout, points, score: state.score,
      streak: state.streak, correctCount: state.correct, answered: state.answered,
      correctAnswerTh, finished: false, nextPrompt: promptFor(mode, state, now),
    });
  });

  router.post('/game/modes3/sentence/:runId/hint', requireVerifiedUser(), (req: Modes3Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (rateLimited(principal.id, 'modes3-action', ACTION_RATE_PER_MIN, now)) {
      return fail(res, 429, 'ขอคำใบ้ถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
    }
    const loaded = loadOwnedRun(req, res, principal, 'sentence', now);
    if (!loaded) return;
    const { run, state } = loaded;
    if (run.status !== 'playing' || !state.current) {
      return fail(res, 409, 'รอบนี้จบไปแล้ว กรุณาเริ่มรอบใหม่', 'RUN_NOT_PLAYING');
    }
    if (state.hintUsed) {
      return fail(res, 409, 'ข้อนี้ใช้คำใบ้ไปแล้ว', 'HINT_ALREADY_USED');
    }
    state.hintUsed = true;
    // Hint costs time: shift the prompt start back so less time remains.
    state.promptStartedAt -= SENTENCE_HINT_COST_SEC * 1000;
    saveRun(run, state, {}, now);
    const tokens = (state.current.tokens as string[]) ?? [];
    return res.json({
      ok: true,
      hintTh: String(state.current.hint ?? ''),
      firstToken: tokens[0] ?? '',
      costSec: SENTENCE_HINT_COST_SEC,
      prompt: promptFor('sentence', state, now),
    });
  });

  router.post('/game/modes3/:mode/:runId/finish', requireVerifiedUser(), (req: Modes3Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const mode = parseMode(req, res);
    if (!mode) return;
    const now = nowFn();
    const loaded = loadOwnedRun(req, res, principal, mode, now);
    if (!loaded) return;
    const { run, state } = loaded;
    if (run.status === 'abandoned') {
      return fail(res, 409, 'รอบนี้ถูกยกเลิกไปแล้ว', 'RUN_ABANDONED');
    }
    const { summary } = finalizeRun(run, state, now, req);
    return res.json({ ok: true, finished: true, summary });
  });

  router.post('/game/modes3/:mode/:runId/abandon', requireVerifiedUser(), (req: Modes3Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const mode = parseMode(req, res);
    if (!mode) return;
    const now = nowFn();
    const loaded = loadOwnedRun(req, res, principal, mode, now);
    if (!loaded) return;
    const { run, state } = loaded;
    if (run.status === 'playing') saveRun(run, state, { status: 'abandoned', finishedAt: now }, now);
    return res.json({ ok: true, abandoned: true });
  });

  /* ---------- pet care ---------- */

  const petCare = (action: 'feed' | 'play') => (req: Modes3Request, res: Res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (rateLimited(principal.id, 'pet-care', 60, now)) {
      return fail(res, 429, 'ดูแลสัตว์เลี้ยงถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
    }
    const pet = loadPet(db, principal.id, now);
    const max = action === 'feed' ? PET_FEED_MAX_PER_DAY : PET_PLAY_MAX_PER_DAY;
    const count = action === 'feed' ? pet.feed_count : pet.play_count;
    if (count >= max) {
      return fail(res, 409,
        action === 'feed' ? `วันนี้ให้อาหารครบ ${max} ครั้งแล้ว พรุ่งนี้มาใหม่นะ` : `วันนี้เล่นด้วยครบ ${max} ครั้งแล้ว พรุ่งนี้มาใหม่นะ`,
        'PET_CARE_QUOTA_REACHED');
    }
    const happinessGain = action === 'feed' ? PET_FEED_HAPPINESS : PET_PLAY_HAPPINESS;
    const xp = action === 'feed' ? PET_FEED_XP : PET_PLAY_XP;
    const nextCount = count + 1;
    db.prepare(
      `UPDATE game_pet_state SET happiness = ?, ${action === 'feed' ? 'feed_count' : 'play_count'} = ?, updated_at = ?
       WHERE uid = ?`
    ).run(Math.min(100, pet.happiness + happinessGain), nextCount, now, principal.id);
    const grant = grantEconomyReward(db, {
      uid: principal.id, coins: 0, xp,
      source: 'pet_care',
      idempotencyKey: `pet-care:${action}:${bangkokDateKey(now)}:${nextCount}:${principal.id}`,
      now, audit: logAudit, actorRole: principal.role ?? null, ipAddress: getClientIp(req),
      meta: { action, countToday: nextCount },
    });
    logAudit({
      actorUserId: principal.id, actorRole: principal.role ?? null,
      eventType: action === 'feed' ? 'PET_FED' : 'PET_PLAYED', targetId: principal.id,
      status: 'SUCCESS', ipAddress: getClientIp(req),
      detail: `Pet ${action} countToday=${nextCount} xpGranted=${grant.grantedXp}`,
    });
    return res.json({
      ok: true, action, xpGranted: grant.grantedXp,
      pet: petDto(db, principal.id, now), wallet: grant.wallet,
    });
  };

  router.post('/game/pet/feed', requireVerifiedUser(), petCare('feed'));
  router.post('/game/pet/play', requireVerifiedUser(), petCare('play'));

  router.post('/game/pet/rename', requireVerifiedUser(), (req: Modes3Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    const name = String((req.body as Record<string, unknown>)?.name ?? '').trim().slice(0, 24);
    if (!name) return fail(res, 400, 'กรุณาใส่ชื่อสัตว์เลี้ยง', 'INVALID_NAME');
    loadPet(db, principal.id, now);
    db.prepare('UPDATE game_pet_state SET name = ?, updated_at = ? WHERE uid = ?').run(name, now, principal.id);
    return res.json({ ok: true, pet: petDto(db, principal.id, now) });
  });

  router.post('/game/pet/equip', requireVerifiedUser(), (req: Modes3Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    const raw = (req.body as Record<string, unknown>)?.accessoryId;
    const accessoryId = raw === null || raw === '' ? null : String(raw ?? '');
    loadPet(db, principal.id, now);
    if (accessoryId !== null) {
      const catalogIds = new Set(ECONOMY_CATALOG.accessories.map((a) => a.id as string));
      if (!catalogIds.has(accessoryId)) {
        return fail(res, 400, 'เครื่องประดับไม่ถูกต้อง', 'INVALID_ACCESSORY');
      }
      const owned = inventoryDto(db, principal.id).ownedAccessories;
      if (!owned.includes(accessoryId)) {
        return fail(res, 403, 'ยังไม่มีเครื่องประดับชิ้นนี้ ซื้อได้ที่ร้านค้า', 'ACCESSORY_NOT_OWNED');
      }
    }
    db.prepare('UPDATE game_pet_state SET equipped_accessory = ?, updated_at = ? WHERE uid = ?')
      .run(accessoryId, now, principal.id);
    return res.json({ ok: true, pet: petDto(db, principal.id, now) });
  });

  /* ---------- season ---------- */

  router.get('/game/season', requireVerifiedUser(), (req: Modes3Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    return res.json({ ok: true, season: seasonDto(db, principal.id, nowFn()) });
  });

  router.post('/game/season/claim', requireVerifiedUser(), (req: Modes3Request, res) => {
    const principal = principalOf(req, res);
    if (!principal) return;
    const now = nowFn();
    if (rateLimited(principal.id, 'season-claim', 30, now)) {
      return fail(res, 429, 'กดรับรางวัลถี่เกินไป กรุณารอสักครู่', 'RATE_LIMITED');
    }
    const seasonKey = String((req.body as Record<string, unknown>)?.seasonKey ?? addMonthsKey(seasonKeyFor(now), -1));
    const result = claimSeasonReward(db, principal.id, seasonKey, now, {
      audit: logAudit, actorRole: principal.role ?? null, ipAddress: getClientIp(req),
    });
    if (!result.ok) return fail(res, 409, result.error, result.code);
    const { ok: _ok, ...claim } = result;
    return res.json({ ok: true, ...claim, season: seasonDto(db, principal.id, now) });
  });
}
