/**
 * Server-authoritative economy (anti-farming).
 *
 * The server owns wallets, inventory, daily earning caps, mission progress,
 * chest RNG and every coin/XP grant. Clients only send intents
 * (purchase/equip/claim/open) with an idempotency key; prices, rewards and
 * progress are always computed here from the catalog and server match/exam
 * tables. Every balance change is written to economy_ledger with a
 * per-user unique idempotency key, so replays never double-grant.
 *
 * Earning is capped per Asia/Bangkok day (coins 600 / XP 900) with tighter
 * sub-caps for AI matches (150 coins), exam submits (150 coins / 300 XP) and
 * server-scored Bomb Defusal runs (180 coins),
 * plus diminishing returns for repeated AI wins (per level) and repeated
 * 1v1 wins against the same opponent.
 */
import crypto from 'node:crypto';
import type { Request, RequestHandler, Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';

export interface EconomyPrincipal {
  id: string;
  email?: string;
  displayName?: string;
  role?: string;
  status?: string;
}

interface EconomyRequest extends Request {
  verifiedPrincipal?: EconomyPrincipal;
}

export interface EconomyAuditParams {
  actorUserId?: string | null;
  actorRole?: string | null;
  eventType: string;
  targetId?: string | null;
  status: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
  ipAddress?: string;
  detail: string;
}

export interface EconomyDeps {
  db: DatabaseSync;
  requireVerifiedUser: (opts?: { bypassCache?: boolean }) => RequestHandler;
  logAudit: (params: EconomyAuditParams) => void;
  getClientIp: (req: Request) => string;
}

export type EconomyAuditFn = (params: EconomyAuditParams) => void;

/* ============================ constants / catalog ============================ */

export const WELCOME_COINS = 90;
export const COIN_DAILY_CAP = 600;
export const XP_DAILY_CAP = 900;
export const AI_COIN_DAILY_CAP = 150;
export const EXAM_COIN_DAILY_CAP = 150;
export const EXAM_XP_DAILY_CAP = 300;
export const BOMB_COIN_DAILY_CAP = 180;
export const CHEST_MAX_OPENS_PER_DAY = 3;
export const CHEST_COST = 80;
/** Cosmetic pet treat: costs coins, grants NO XP/coins (pet is cosmetic only). */
export const PET_TREAT_COST = 25;
export const PET_TREAT_XP = 0;
export const PET_TREAT_MAX_PER_DAY = 3;
export const LEGACY_COIN_CAP = 500;
export const LEGACY_XP_CAP = 1000;
export const LEGACY_POWERUP_CAP = 5;

export const DEFAULT_SKIN_ID = 'skin-cat-student';
export const DEFAULT_FRAME_ID = 'frame-basic';

/** Server catalog — mirrors the client shop; client-sent prices are ignored. */
export const ECONOMY_CATALOG = {
  skins: [
    { id: 'skin-cat-student', price: 0 },
    { id: 'skin-owl', price: 60 },
    { id: 'skin-fox', price: 80 },
    { id: 'skin-panda', price: 100 },
    { id: 'skin-rabbit', price: 120 },
    { id: 'skin-turtle', price: 150 },
    { id: 'skin-lion', price: 180 },
    { id: 'skin-dragon', price: 220 },
    { id: 'skin-unicorn', price: 280 },
  ],
  frames: [
    { id: 'frame-basic', price: 0 },
    { id: 'frame-ocean', price: 50 },
    { id: 'frame-forest', price: 70 },
    { id: 'frame-sunset', price: 90 },
    { id: 'frame-royal', price: 120 },
    { id: 'frame-gold', price: 160 },
    { id: 'frame-rainbow', price: 200 },
  ],
  powerups: [
    { id: 'fifty', price: 30 },
    { id: 'extraTime', price: 25 },
  ],
  accessories: [
    { id: 'scholar_cap', price: 80 },
    { id: 'science_goggles', price: 120 },
    { id: 'hero_cape', price: 160 },
    { id: 'headset_pro', price: 180 },
    { id: 'lucky_star', price: 220 },
    { id: 'onet_crown', price: 300 },
  ],
  arenaPowerups: [
    { id: 'fiftyFifty', price: 35 },
    { id: 'heartTimeBoost', price: 40 },
    { id: 'hintRadar', price: 25 },
  ],
} as const;

export type EconomyItemType = 'skin' | 'frame' | 'powerup' | 'accessory' | 'arenaPowerup';

const CATALOG_BY_TYPE: Record<EconomyItemType, ReadonlyArray<{ id: string; price: number }>> = {
  skin: ECONOMY_CATALOG.skins,
  frame: ECONOMY_CATALOG.frames,
  powerup: ECONOMY_CATALOG.powerups,
  accessory: ECONOMY_CATALOG.accessories,
  arenaPowerup: ECONOMY_CATALOG.arenaPowerups,
};

/** Inventory item_type values stored in economy_inventory. */
const INVENTORY_TYPE: Record<EconomyItemType, string> = {
  skin: 'skin',
  frame: 'frame',
  powerup: 'powerup',
  accessory: 'accessory',
  arenaPowerup: 'arena_powerup',
};

const UNIQUE_ITEM_TYPES = new Set<EconomyItemType>(['skin', 'frame', 'accessory']);

export type MissionMetric =
  | 'matches'
  | 'correct'
  | 'soloRuns'
  | 'pretestPass'
  | 'examSubmits'
  | 'distinctModes';

/**
 * Daily missions. `matches`/`correct` count every server-scored activity
 * (PvP/AI matches, single-player bomb/boss/blitz/tower/match runs, friend
 * challenges, Daily Pretest pass, exam submits) — see missionProgress.
 * Existing ids (play1/correct10/play3) keep working unchanged.
 */
export const DAILY_MISSIONS: Array<{
  id: string;
  label: string;
  metric: MissionMetric;
  target: number;
  reward: number;
}> = [
  { id: 'play1', label: 'เล่นแมตช์หรือโหมดใดก็ได้ 1 รอบ', metric: 'matches', target: 1, reward: 30 },
  { id: 'correct10', label: 'ตอบถูก 10 ข้อวันนี้', metric: 'correct', target: 10, reward: 50 },
  { id: 'play3', label: 'เล่นแมตช์หรือโหมดใดก็ได้ 3 รอบ', metric: 'matches', target: 3, reward: 60 },
  { id: 'solo1', label: 'เล่นโหมดเดี่ยว (กู้ระเบิด/บอส/สายฟ้า/หอคอย/จับคู่/คิดเลขไว/พิมพ์ศัพท์/แผนที่ไทย/เรียงประโยค/ห้องทดลองวิทย์/ฟังศัพท์) 1 รอบ', metric: 'soloRuns', target: 1, reward: 30 },
  { id: 'pretest1', label: 'ผ่าน Daily Pretest วันนี้', metric: 'pretestPass', target: 1, reward: 40 },
  { id: 'exam1', label: 'ส่งข้อสอบ 1 ชุดวันนี้', metric: 'examSubmits', target: 1, reward: 40 },
  { id: 'modes3', label: 'เล่นครบ 3 โหมดต่างกันวันนี้', metric: 'distinctModes', target: 3, reward: 60 },
  { id: 'correct25', label: 'ตอบถูก 25 ข้อวันนี้', metric: 'correct', target: 25, reward: 80 },
];

/* ============================ pure helpers (unit-testable) ============================ */

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Asia/Bangkok calendar date key (YYYY-MM-DD) for a timestamp. */
export function bangkokDateKey(input: number | Date = Date.now()): string {
  const dt = input instanceof Date ? input : new Date(input);
  const shifted = new Date(dt.getTime() + BANGKOK_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** [startMs, endMs) epoch range covering one Bangkok calendar day. */
export function bangkokDayRangeMs(dateKey: string): { startMs: number; endMs: number } {
  const [y, m, d] = dateKey.split('-').map(Number);
  const startMs = Date.UTC(y, m - 1, d) - BANGKOK_OFFSET_MS;
  return { startMs, endMs: startMs + 24 * 60 * 60 * 1000 };
}

const LEVEL_TITLES = [
  'นักเรียนนักผจญภัย',
  'ผู้กล้าฝึกหัด',
  'นักสู้คลังโจทย์',
  'อัศวินสายฟ้า',
  'ปราชญ์น้อย ป.6',
  'ยอดฝีมือ O-NET',
  'ผู้พิชิตห้องเรียนพิเศษ',
  'ปรมาจารย์สอบเข้า ม.1',
];

/** Same curve/titles as client getLevelInfo: level = floor(xp/150)+1. */
export function getEconomyLevelInfo(xp: number): {
  level: number;
  levelTitleTh: string;
  xpIntoLevel: number;
  xpForNextLevel: number;
} {
  const safeXp = Math.max(0, Math.floor(xp));
  const level = Math.floor(safeXp / 150) + 1;
  return {
    level,
    levelTitleTh: LEVEL_TITLES[Math.min(LEVEL_TITLES.length - 1, level - 1)],
    xpIntoLevel: safeXp % 150,
    xpForNextLevel: 150,
  };
}

/** Clamp a requested grant to the remaining daily allowance. */
export function applyDailyCap(requested: number, earnedToday: number, cap: number): number {
  const want = Math.max(0, Math.floor(requested));
  const remaining = Math.max(0, cap - Math.max(0, Math.floor(earnedToday)));
  return Math.min(want, remaining);
}

export type PvpOutcome = 'win' | 'draw' | 'loss';
export type AiBotLevel = 'easy' | 'normal' | 'hard' | 'expert';

const AI_WIN_COINS: Record<AiBotLevel, number> = { easy: 20, normal: 35, hard: 55, expert: 80 };
const AI_WIN_XP_BONUS: Record<AiBotLevel, number> = { easy: 0, normal: 10, hard: 20, expert: 35 };

/** Base PvP reward before diminishing returns / caps. */
export function computePvpBaseReward(input: {
  mode: '1v1' | 'tournament' | '2v2' | 'ai';
  outcome: PvpOutcome;
  rank?: number | null;
  botLevel?: AiBotLevel | null;
  correct: number;
}): { coins: number; xp: number } {
  const correct = Math.max(0, Math.floor(input.correct));
  if (input.mode === 'ai') {
    const level = input.botLevel ?? 'normal';
    if (input.outcome === 'win') {
      return { coins: AI_WIN_COINS[level] + correct, xp: 30 + AI_WIN_XP_BONUS[level] };
    }
    if (input.outcome === 'draw') {
      return { coins: Math.floor(AI_WIN_COINS[level] / 2) + correct, xp: 20 };
    }
    return { coins: 5 + correct, xp: 10 };
  }
  const humanXp =
    (input.outcome === 'win' ? 50 : input.outcome === 'draw' ? 35 : 25) + correct * 3;
  if (input.mode === 'tournament') {
    const rank = input.rank ?? 99;
    const base = rank === 1 ? 80 : rank === 2 ? 60 : rank === 3 ? 45 : 20;
    return { coins: base + correct * 2, xp: humanXp };
  }
  if (input.mode === '2v2') {
    const base = input.outcome === 'win' ? 50 : input.outcome === 'draw' ? 30 : 20;
    return { coins: base + correct * 2, xp: humanXp };
  }
  const base = input.outcome === 'win' ? 60 : input.outcome === 'draw' ? 35 : 20;
  return { coins: base + correct * 2, xp: humanXp };
}

/**
 * AI-win diminishing per bot level per day: first 3 wins full, next 3 half,
 * after that a flat 5 coins / 5 XP.
 */
export function applyAiWinDiminishing(
  coins: number,
  xp: number,
  priorAiWinsTodayAtLevel: number
): { coins: number; xp: number; tier: 'full' | 'half' | 'floor' } {
  const prior = Math.max(0, Math.floor(priorAiWinsTodayAtLevel));
  if (prior < 3) return { coins, xp, tier: 'full' };
  if (prior < 6) return { coins: Math.floor(coins / 2), xp: Math.floor(xp / 2), tier: 'half' };
  return { coins: 5, xp: 5, tier: 'floor' };
}

/**
 * Same-opponent 1v1 win diminishing per day: first 3 full, wins 4–6 half,
 * after 6 wins a flat 10 coins (XP stays at half).
 */
export function applySameOpponentDiminishing(
  coins: number,
  xp: number,
  priorWinsVsOpponentToday: number
): { coins: number; xp: number; tier: 'full' | 'half' | 'floor' } {
  const prior = Math.max(0, Math.floor(priorWinsVsOpponentToday));
  if (prior < 3) return { coins, xp, tier: 'full' };
  if (prior < 6) return { coins: Math.floor(coins / 2), xp: Math.floor(xp / 2), tier: 'half' };
  return { coins: 10, xp: Math.floor(xp / 2), tier: 'floor' };
}

/* ============================ weekend double-coins event ============================ */

export interface WeekendEvent {
  /** Admin toggle (default on). */
  enabled: boolean;
  /** Today (Asia/Bangkok) is Saturday or Sunday. */
  isWeekend: boolean;
  /** enabled && isWeekend: the multiplier currently applies. */
  active: boolean;
  /** 2 while active, otherwise 1. */
  multiplier: number;
}

/** Saturday/Sunday in Asia/Bangkok for a timestamp. */
export function isBangkokWeekend(now: number = Date.now()): boolean {
  const [y, m, d] = bangkokDateKey(now).split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun, 6=Sat
  return dow === 0 || dow === 6;
}

/**
 * Weekend event state. The toggle lives in game_event_settings (single
 * row, default enabled when no row/table yet). Game reward paths multiply
 * COINS by `multiplier` after diminishing returns and BEFORE per-mode /
 * per-source daily caps, so the caps (and the global 600/900) still bind.
 * Missions, badges, weekly claims, exam/pretest rewards and the chest
 * never multiply.
 */
export function getWeekendEvent(db: DatabaseSync, now: number = Date.now()): WeekendEvent {
  let enabled = true;
  try {
    if (tableExists(db, 'game_event_settings')) {
      const row = db
        .prepare('SELECT weekend_double_enabled FROM game_event_settings WHERE id = 1')
        .get() as unknown as { weekend_double_enabled: number } | undefined;
      if (row) enabled = Number(row.weekend_double_enabled) !== 0;
    }
  } catch {
    /* partial test DB: default enabled */
  }
  const isWeekend = isBangkokWeekend(now);
  const active = enabled && isWeekend;
  return { enabled, isWeekend, active, multiplier: active ? 2 : 1 };
}

/** Admin toggle for the weekend event; returns the resulting state. */
export function setWeekendDoubleEnabled(
  db: DatabaseSync,
  enabled: boolean,
  by: string | null,
  now: number = Date.now()
): WeekendEvent {
  ensureEconomySchema(db);
  db.prepare(
    `INSERT INTO game_event_settings (id, weekend_double_enabled, updated_at, updated_by)
     VALUES (1, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET weekend_double_enabled = excluded.weekend_double_enabled,
       updated_at = excluded.updated_at, updated_by = excluded.updated_by`
  ).run(enabled ? 1 : 0, now, by);
  return getWeekendEvent(db, now);
}

/** Coin multiplier for game rewards right now (2 on an active weekend). */
export function weekendCoinMultiplier(db: DatabaseSync, now: number = Date.now()): number {
  return getWeekendEvent(db, now).multiplier;
}

/* ============================ schema ============================ */

export const INFLATION_CLAMP_COIN_CAP = 1000;
export const INFLATION_CLAMP_XP_CAP = 1500;
export const INFLATION_CLAMP_KEY = 'inflation_clamp_2026';

/**
 * One-time remediation of inflated legacy balances (practice-mode client
 * grants before server economy). Wallets above the caps are clamped once,
 * with a negative ledger adjustment; afterwards balances may grow past the
 * caps again through legitimate server rewards. Idempotent via ledger key.
 */
export function clampInflatedWallets(db: DatabaseSync, now = Date.now()): number {
  if (!tableExists(db, 'economy_wallets') || !tableExists(db, 'economy_ledger')) return 0;
  const rows = db.prepare(
    `SELECT * FROM economy_wallets
     WHERE (coins > ? OR xp > ?)
       AND NOT EXISTS (SELECT 1 FROM economy_ledger l
                       WHERE l.uid = economy_wallets.uid AND l.idempotency_key = ?)`
  ).all(INFLATION_CLAMP_COIN_CAP, INFLATION_CLAMP_XP_CAP, INFLATION_CLAMP_KEY) as unknown as WalletRow[];
  let clamped = 0;
  for (const w of rows) {
    const coins = Math.min(w.coins, INFLATION_CLAMP_COIN_CAP);
    const xp = Math.min(w.xp, INFLATION_CLAMP_XP_CAP);
    withTxn(db, () => {
      if (findLedger(db, w.uid, INFLATION_CLAMP_KEY)) return;
      db.prepare('UPDATE economy_wallets SET coins = ?, xp = ?, updated_at = ? WHERE uid = ?')
        .run(coins, xp, now, w.uid);
      insertLedger(db, {
        uid: w.uid, idempotencyKey: INFLATION_CLAMP_KEY, source: INFLATION_CLAMP_KEY,
        coinsDelta: coins - w.coins, xpDelta: xp - w.xp,
        balanceAfter: coins, xpAfter: xp,
        meta: { reason: 'legacy_practice_inflation', beforeCoins: w.coins, beforeXp: w.xp },
        dateKey: bangkokDateKey(now), now,
      });
      clamped += 1;
    });
  }
  return clamped;
}

export function ensureEconomySchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS economy_wallets (
      uid TEXT PRIMARY KEY,
      coins INTEGER NOT NULL DEFAULT 0,
      xp INTEGER NOT NULL DEFAULT 0,
      legacy_imported_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS economy_ledger (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      source TEXT NOT NULL,
      coins_delta INTEGER NOT NULL DEFAULT 0,
      xp_delta INTEGER NOT NULL DEFAULT 0,
      balance_after INTEGER NOT NULL,
      xp_after INTEGER NOT NULL,
      meta_json TEXT,
      date_key TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE (uid, idempotency_key)
    );
    CREATE TABLE IF NOT EXISTS economy_inventory (
      uid TEXT NOT NULL,
      item_type TEXT NOT NULL,
      item_id TEXT NOT NULL,
      qty INTEGER NOT NULL DEFAULT 1,
      equipped INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (uid, item_type, item_id)
    );
    CREATE TABLE IF NOT EXISTS economy_daily (
      uid TEXT NOT NULL,
      date_key TEXT NOT NULL,
      coins_earned INTEGER NOT NULL DEFAULT 0,
      xp_earned INTEGER NOT NULL DEFAULT 0,
      ai_coins INTEGER NOT NULL DEFAULT 0,
      exam_coins INTEGER NOT NULL DEFAULT 0,
      exam_xp INTEGER NOT NULL DEFAULT 0,
      bomb_coins INTEGER NOT NULL DEFAULT 0,
      chest_opens INTEGER NOT NULL DEFAULT 0,
      pet_treats INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (uid, date_key)
    );
    CREATE TABLE IF NOT EXISTS economy_badges (
      uid TEXT NOT NULL,
      badge_id TEXT NOT NULL,
      granted_at INTEGER NOT NULL,
      PRIMARY KEY (uid, badge_id)
    );
    CREATE INDEX IF NOT EXISTS idx_economy_ledger_uid_ts ON economy_ledger(uid, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_economy_ledger_uid_date_source ON economy_ledger(uid, date_key, source);
    CREATE TABLE IF NOT EXISTS game_event_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      weekend_double_enabled INTEGER NOT NULL DEFAULT 1,
      updated_at INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT
    );
  `);
  // Migration for databases created before the bomb-run sub-cap existed.
  const dailyCols = db.prepare('PRAGMA table_info(economy_daily)').all() as unknown as Array<{
    name: string;
  }>;
  if (!dailyCols.some((c) => c.name === 'bomb_coins')) {
    db.exec('ALTER TABLE economy_daily ADD COLUMN bomb_coins INTEGER NOT NULL DEFAULT 0');
  }
  clampInflatedWallets(db);
}

/* ============================ row types / internal access ============================ */

interface WalletRow {
  uid: string;
  coins: number;
  xp: number;
  legacy_imported_at: number | null;
  created_at: number;
  updated_at: number;
}

interface DailyRow {
  uid: string;
  date_key: string;
  coins_earned: number;
  xp_earned: number;
  ai_coins: number;
  exam_coins: number;
  exam_xp: number;
  bomb_coins: number;
  chest_opens: number;
  pet_treats: number;
}

interface LedgerRow {
  id: string;
  uid: string;
  idempotency_key: string;
  source: string;
  coins_delta: number;
  xp_delta: number;
  balance_after: number;
  xp_after: number;
  meta_json: string | null;
  date_key: string;
  created_at: number;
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

function tableExists(db: DatabaseSync, name: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name) as { name: string } | undefined;
  return !!row;
}

function getWalletRow(db: DatabaseSync, uid: string): WalletRow | undefined {
  return db.prepare('SELECT * FROM economy_wallets WHERE uid = ?').get(uid) as unknown as
    | WalletRow
    | undefined;
}

function getDailyRow(db: DatabaseSync, uid: string, dateKey: string): DailyRow {
  db.prepare(
    'INSERT OR IGNORE INTO economy_daily (uid, date_key) VALUES (?, ?)'
  ).run(uid, dateKey);
  return db
    .prepare('SELECT * FROM economy_daily WHERE uid = ? AND date_key = ?')
    .get(uid, dateKey) as unknown as DailyRow;
}

function findLedger(db: DatabaseSync, uid: string, idempotencyKey: string): LedgerRow | undefined {
  return db
    .prepare('SELECT * FROM economy_ledger WHERE uid = ? AND idempotency_key = ?')
    .get(uid, idempotencyKey) as unknown as LedgerRow | undefined;
}

function insertLedger(
  db: DatabaseSync,
  entry: {
    uid: string;
    idempotencyKey: string;
    source: string;
    coinsDelta: number;
    xpDelta: number;
    balanceAfter: number;
    xpAfter: number;
    meta?: Record<string, unknown> | null;
    dateKey: string;
    now: number;
  }
): void {
  db.prepare(
    `INSERT INTO economy_ledger
       (id, uid, idempotency_key, source, coins_delta, xp_delta, balance_after, xp_after, meta_json, date_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `eco_${crypto.randomUUID()}`,
    entry.uid,
    entry.idempotencyKey,
    entry.source,
    entry.coinsDelta,
    entry.xpDelta,
    entry.balanceAfter,
    entry.xpAfter,
    entry.meta ? JSON.stringify(entry.meta) : null,
    entry.dateKey,
    entry.now
  );
}

function addInventory(
  db: DatabaseSync,
  uid: string,
  itemType: string,
  itemId: string,
  qtyDelta: number,
  equipped?: boolean
): void {
  db.prepare(
    `INSERT INTO economy_inventory (uid, item_type, item_id, qty, equipped)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(uid, item_type, item_id) DO UPDATE SET qty = qty + excluded.qty`
  ).run(uid, itemType, itemId, qtyDelta, equipped ? 1 : 0);
}

/**
 * Create the wallet on first touch: 90 welcome coins (ledger welcome_bonus,
 * NOT counted toward the daily earn cap) + default skin/frame owned+equipped.
 * Safe to call repeatedly; must run inside a transaction or standalone.
 */
export function ensureEconomyWallet(db: DatabaseSync, uid: string, now = Date.now()): WalletRow {
  ensureEconomySchema(db);
  const existing = getWalletRow(db, uid);
  if (existing) return existing;
  return withTxn(db, () => {
    const again = getWalletRow(db, uid);
    if (again) return again;
    db.prepare(
      `INSERT INTO economy_wallets (uid, coins, xp, legacy_imported_at, created_at, updated_at)
       VALUES (?, ?, 0, NULL, ?, ?)`
    ).run(uid, WELCOME_COINS, now, now);
    addInventory(db, uid, 'skin', DEFAULT_SKIN_ID, 1, true);
    addInventory(db, uid, 'frame', DEFAULT_FRAME_ID, 1, true);
    insertLedger(db, {
      uid,
      idempotencyKey: 'welcome',
      source: 'welcome_bonus',
      coinsDelta: WELCOME_COINS,
      xpDelta: 0,
      balanceAfter: WELCOME_COINS,
      xpAfter: 0,
      meta: { welcome: 1 },
      dateKey: bangkokDateKey(now),
      now,
    });
    return getWalletRow(db, uid)!;
  });
}

export function walletDto(wallet: WalletRow) {
  const level = getEconomyLevelInfo(wallet.xp);
  return {
    coins: wallet.coins,
    xp: wallet.xp,
    level: level.level,
    levelTitleTh: level.levelTitleTh,
    xpIntoLevel: level.xpIntoLevel,
    xpForNextLevel: level.xpForNextLevel,
  };
}

export function inventoryDto(db: DatabaseSync, uid: string) {
  const rows = db
    .prepare('SELECT item_type, item_id, qty, equipped FROM economy_inventory WHERE uid = ?')
    .all(uid) as unknown as Array<{
    item_type: string;
    item_id: string;
    qty: number;
    equipped: number;
  }>;
  const owned = (type: string) =>
    rows.filter((r) => r.item_type === type && r.qty > 0).map((r) => r.item_id);
  const equippedOf = (type: string, fallback: string | null) =>
    rows.find((r) => r.item_type === type && r.equipped && r.qty > 0)?.item_id ?? fallback;
  const qtyOf = (type: string, id: string) =>
    Math.max(0, rows.find((r) => r.item_type === type && r.item_id === id)?.qty ?? 0);
  return {
    ownedSkins: owned('skin'),
    equippedSkin: equippedOf('skin', DEFAULT_SKIN_ID) as string,
    ownedFrames: owned('frame'),
    equippedFrame: equippedOf('frame', DEFAULT_FRAME_ID) as string,
    powerups: { fifty: qtyOf('powerup', 'fifty'), extraTime: qtyOf('powerup', 'extraTime') },
    ownedAccessories: owned('accessory'),
    equippedAccessory: equippedOf('accessory', null),
    arenaPowerups: {
      fiftyFifty: qtyOf('arena_powerup', 'fiftyFifty'),
      heartTimeBoost: qtyOf('arena_powerup', 'heartTimeBoost'),
      hintRadar: qtyOf('arena_powerup', 'hintRadar'),
    },
  };
}

/* ============================ badges ============================ */

function pvpStat(db: DatabaseSync, sql: string, binds: Array<string | number>): number {
  try {
    const row = db.prepare(sql).get(...binds) as unknown as { n: number } | undefined;
    return row?.n ?? 0;
  } catch {
    return 0;
  }
}

/** Grant any newly-earned badges; returns the full badge list. */
export function syncEconomyBadges(db: DatabaseSync, uid: string, now = Date.now()): string[] {
  ensureEconomySchema(db);
  const wallet = ensureEconomyWallet(db, uid, now);
  const level = getEconomyLevelInfo(wallet.xp).level;
  const hasStats = tableExists(db, 'pvp_player_stats');
  const hasMatches = tableExists(db, 'pvp_matches') && tableExists(db, 'pvp_match_players');
  const hasAnswers = tableExists(db, 'pvp_match_answers');
  const wins = hasStats
    ? pvpStat(db, 'SELECT COALESCE(wins, 0) AS n FROM pvp_player_stats WHERE uid = ?', [uid])
    : 0;
  const matches = hasMatches
    ? pvpStat(
        db,
        `SELECT COUNT(*) AS n FROM pvp_matches m
         JOIN pvp_match_players p ON p.match_id = m.id
         WHERE p.uid = ? AND p.is_bot = 0 AND m.status = 'finished' AND m.started_at IS NOT NULL`,
        [uid]
      )
    : hasStats
      ? pvpStat(db, 'SELECT COALESCE(matches, 0) AS n FROM pvp_player_stats WHERE uid = ?', [uid])
      : 0;
  const correctTotal = hasAnswers
    ? pvpStat(
        db,
        'SELECT COUNT(*) AS n FROM pvp_match_answers WHERE uid = ? AND correct = 1',
        [uid]
      )
    : 0;

  const earned: string[] = [];
  if (wins >= 1) earned.push('first-win');
  if (wins >= 10) earned.push('wins-10');
  if (matches >= 25) earned.push('matches-25');
  if (level >= 5) earned.push('level-5');
  if (level >= 10) earned.push('level-10');
  if (correctTotal >= 100) earned.push('correct-100');

  for (const badgeId of earned) {
    db.prepare(
      'INSERT OR IGNORE INTO economy_badges (uid, badge_id, granted_at) VALUES (?, ?, ?)'
    ).run(uid, badgeId, now);
  }
  const rows = db
    .prepare('SELECT badge_id FROM economy_badges WHERE uid = ? ORDER BY granted_at, badge_id')
    .all(uid) as unknown as Array<{ badge_id: string }>;
  return rows.map((r) => r.badge_id);
}

/* ============================ grant engine ============================ */

export interface GrantOptions {
  uid: string;
  coins: number;
  xp: number;
  source: string;
  idempotencyKey: string;
  meta?: Record<string, unknown>;
  /** Bangkok date key the grant counts against (default: today). */
  dateKey?: string;
  now?: number;
  /** When false, the grant bypasses daily caps (welcome/legacy only). */
  countTowardDailyCap?: boolean;
  subCaps?: { aiCoins?: number; examCoins?: number; examXp?: number; bombCoins?: number };
  audit?: EconomyAuditFn;
  actorRole?: string | null;
  ipAddress?: string;
}

export interface GrantResult {
  grantedCoins: number;
  grantedXp: number;
  requestedCoins: number;
  requestedXp: number;
  cappedCoins: number;
  cappedXp: number;
  replayed: boolean;
  wallet: ReturnType<typeof walletDto>;
}

/**
 * The single path for earning coins/XP. Applies the global daily caps (and
 * optional AI/exam sub-caps), records the ACTUAL granted amounts in the
 * ledger, and is idempotent per (uid, idempotencyKey): a replay returns the
 * originally granted amounts without touching the wallet again.
 */
export function grantEconomyReward(db: DatabaseSync, opts: GrantOptions): GrantResult {
  ensureEconomySchema(db);
  const now = opts.now ?? Date.now();
  const dateKey = opts.dateKey ?? bangkokDateKey(now);
  const requestedCoins = Math.max(0, Math.floor(opts.coins));
  const requestedXp = Math.max(0, Math.floor(opts.xp));

  const result = withTxn(db, () => {
    const wallet = ensureEconomyWallet(db, opts.uid, now);
    const prior = findLedger(db, opts.uid, opts.idempotencyKey);
    if (prior) {
      return {
        grantedCoins: prior.coins_delta,
        grantedXp: prior.xp_delta,
        requestedCoins,
        requestedXp,
        cappedCoins: 0,
        cappedXp: 0,
        replayed: true,
        wallet: walletDto(getWalletRow(db, opts.uid) ?? wallet),
      };
    }

    const daily = getDailyRow(db, opts.uid, dateKey);
    let grantedCoins = requestedCoins;
    let grantedXp = requestedXp;
    if (opts.countTowardDailyCap !== false) {
      grantedCoins = applyDailyCap(grantedCoins, daily.coins_earned, COIN_DAILY_CAP);
      grantedXp = applyDailyCap(grantedXp, daily.xp_earned, XP_DAILY_CAP);
      if (opts.subCaps?.aiCoins !== undefined) {
        grantedCoins = applyDailyCap(grantedCoins, daily.ai_coins, opts.subCaps.aiCoins);
      }
      if (opts.subCaps?.examCoins !== undefined) {
        grantedCoins = applyDailyCap(grantedCoins, daily.exam_coins, opts.subCaps.examCoins);
      }
      if (opts.subCaps?.examXp !== undefined) {
        grantedXp = applyDailyCap(grantedXp, daily.exam_xp, opts.subCaps.examXp);
      }
      if (opts.subCaps?.bombCoins !== undefined) {
        grantedCoins = applyDailyCap(grantedCoins, daily.bomb_coins, opts.subCaps.bombCoins);
      }
    }

    const nextCoins = wallet.coins + grantedCoins;
    const nextXp = wallet.xp + grantedXp;
    db.prepare('UPDATE economy_wallets SET coins = ?, xp = ?, updated_at = ? WHERE uid = ?').run(
      nextCoins,
      nextXp,
      now,
      opts.uid
    );
    if (opts.countTowardDailyCap !== false) {
      db.prepare(
        `UPDATE economy_daily
         SET coins_earned = coins_earned + ?, xp_earned = xp_earned + ?,
             ai_coins = ai_coins + ?, exam_coins = exam_coins + ?, exam_xp = exam_xp + ?,
             bomb_coins = bomb_coins + ?
         WHERE uid = ? AND date_key = ?`
      ).run(
        grantedCoins,
        grantedXp,
        opts.subCaps?.aiCoins !== undefined ? grantedCoins : 0,
        opts.subCaps?.examCoins !== undefined ? grantedCoins : 0,
        opts.subCaps?.examXp !== undefined ? grantedXp : 0,
        opts.subCaps?.bombCoins !== undefined ? grantedCoins : 0,
        opts.uid,
        dateKey
      );
    }
    insertLedger(db, {
      uid: opts.uid,
      idempotencyKey: opts.idempotencyKey,
      source: opts.source,
      coinsDelta: grantedCoins,
      xpDelta: grantedXp,
      balanceAfter: nextCoins,
      xpAfter: nextXp,
      meta: {
        ...(opts.meta ?? {}),
        ...(grantedCoins < requestedCoins || grantedXp < requestedXp
          ? { requestedCoins, requestedXp, capped: 1 }
          : {}),
      },
      dateKey,
      now,
    });
    return {
      grantedCoins,
      grantedXp,
      requestedCoins,
      requestedXp,
      cappedCoins: requestedCoins - grantedCoins,
      cappedXp: requestedXp - grantedXp,
      replayed: false,
      wallet: walletDto(getWalletRow(db, opts.uid)!),
    };
  });

  if (!result.replayed && (result.cappedCoins > 0 || result.cappedXp > 0) && opts.audit) {
    opts.audit({
      actorUserId: opts.uid,
      actorRole: opts.actorRole ?? null,
      eventType: 'ECONOMY_CAP_HIT',
      status: 'BLOCKED',
      ipAddress: opts.ipAddress ?? 'server',
      detail: `Economy daily cap trimmed grant source=${opts.source} requested=${requestedCoins}c/${requestedXp}xp granted=${result.grantedCoins}c/${result.grantedXp}xp date=${dateKey}`,
    });
  }
  try {
    syncEconomyBadges(db, opts.uid, now);
  } catch {
    /* badges are cosmetic; never fail a grant for them */
  }
  return result;
}

/* ============================ missions ============================ */

export interface MissionProgress {
  matches: number;
  correct: number;
  soloRuns: number;
  pretestPass: number;
  examSubmits: number;
  distinctModes: number;
}

/**
 * Mission progress for one Bangkok day, derived ONLY from server tables:
 * finished PvP/AI matches (>= 5 server answers, did not leave), finished
 * single-player arena runs (boss/blitz/tower/match, >= 4 answered/attempts,
 * flagged < 3), bomb runs (>= 5 attempted, flagged < 3) and modes2 runs
 * (mental/vocab, >= 4 answered,
 * flagged < 3), finished friend
 * challenges, today's Daily Pretest pass and completed exam submits
 * (>= 5 questions). `matches` is the total of all of those activities;
 * `correct` sums server-graded correct answers across the same sources.
 * Missing optional tables (partial test DBs) simply contribute zero.
 */
export function missionProgress(
  db: DatabaseSync,
  uid: string,
  dateKey: string
): MissionProgress {
  const { startMs, endMs } = bangkokDayRangeMs(dateKey);
  const modes = new Set<string>();
  let matches = 0;
  let correct = 0;
  let soloRuns = 0;
  let pretestPass = 0;
  let examSubmits = 0;

  if (
    tableExists(db, 'pvp_matches') &&
    tableExists(db, 'pvp_match_players') &&
    tableExists(db, 'pvp_match_answers')
  ) {
    const pvpMatches = pvpStat(
      db,
      `SELECT COUNT(*) AS n FROM pvp_matches m
       JOIN pvp_match_players p ON p.match_id = m.id
       WHERE p.uid = ? AND p.is_bot = 0 AND p.left_flag = 0
         AND m.status = 'finished' AND m.started_at IS NOT NULL
         AND m.finished_at >= ? AND m.finished_at < ?
         AND (SELECT COUNT(*) FROM pvp_match_answers a WHERE a.match_id = m.id AND a.uid = p.uid) >= 5`,
      [uid, startMs, endMs]
    );
    if (pvpMatches > 0) modes.add('pvp');
    matches += pvpMatches;
    correct += pvpStat(
      db,
      `SELECT COUNT(*) AS n FROM pvp_match_answers
       WHERE uid = ? AND correct = 1 AND answered_at >= ? AND answered_at < ?`,
      [uid, startMs, endMs]
    );
  }

  // Single-player arena runs: summary_json carries server correct/answered;
  // state_json carries flagged/mismatches. Parse in JS (bounded: one day).
  if (tableExists(db, 'arena_runs')) {
    try {
      const rows = db
        .prepare(
          `SELECT mode, summary_json, state_json FROM arena_runs
           WHERE uid = ? AND status = 'finished'
             AND finished_at >= ? AND finished_at < ? LIMIT 500`
        )
        .all(uid, startMs, endMs) as unknown as Array<{
        mode: string;
        summary_json: string | null;
        state_json: string | null;
      }>;
      for (const row of rows) {
        let summary: Record<string, unknown> = {};
        let state: Record<string, unknown> = {};
        try {
          summary = row.summary_json ? (JSON.parse(row.summary_json) as Record<string, unknown>) : {};
        } catch { /* ignore */ }
        try {
          state = row.state_json ? (JSON.parse(row.state_json) as Record<string, unknown>) : {};
        } catch { /* ignore */ }
        const answered = Number(summary.answered ?? 0);
        const flagged = Number(state.flagged ?? 0);
        if (answered < 4 || flagged >= 3) continue;
        soloRuns += 1;
        matches += 1;
        modes.add(row.mode);
        correct += Math.max(0, Math.floor(Number(summary.correct ?? 0)) || 0);
      }
    } catch { /* optional table shape differs: contributes zero */ }
  }

  if (tableExists(db, 'bomb_runs')) {
    const bombRuns = pvpStat(
      db,
      `SELECT COUNT(*) AS n FROM bomb_runs
       WHERE uid = ? AND status = 'finished' AND attempted >= 5 AND flagged_count < 3
         AND finished_at >= ? AND finished_at < ?`,
      [uid, startMs, endMs]
    );
    if (bombRuns > 0) modes.add('bomb');
    soloRuns += bombRuns;
    matches += bombRuns;
    correct += pvpStat(
      db,
      `SELECT COALESCE(SUM(defused), 0) AS n FROM bomb_runs
       WHERE uid = ? AND status = 'finished' AND attempted >= 5 AND flagged_count < 3
         AND finished_at >= ? AND finished_at < ?`,
      [uid, startMs, endMs]
    );
  }

  // Modes2 solo runs (mental/vocab, server/gameModes2.ts). Queried
  // by table name with a tableExists guard: economyRoutes must not import
  // gameModes2 (it imports economyRoutes). A finished run counts when it
  // answered >= 4 and flagged < 3.
  if (tableExists(db, 'game_modes2_runs')) {
    try {
      const rows = db
        .prepare(
          `SELECT mode, COUNT(*) AS runs, COALESCE(SUM(correct), 0) AS correct_sum
           FROM game_modes2_runs
           WHERE uid = ? AND status = 'finished' AND flagged < 3
             AND finished_at >= ? AND finished_at < ?
             AND answered >= 4 AND mode IN ('mental', 'vocab')
           GROUP BY mode`
        )
        .all(uid, startMs, endMs) as unknown as Array<{
        mode: string;
        runs: number;
        correct_sum: number;
      }>;
      for (const row of rows) {
        const runs = Math.max(0, Math.floor(Number(row.runs) || 0));
        if (runs <= 0) continue;
        soloRuns += runs;
        matches += runs;
        modes.add(row.mode);
        correct += Math.max(0, Math.floor(Number(row.correct_sum) || 0));
      }
    } catch { /* optional table shape differs: contributes zero */ }
  }

  // Modes3 solo runs (map/sentence, server/gameModes3.ts): finished,
  // answered >= 4, flagged < 3.
  if (tableExists(db, 'game_modes3_runs')) {
    try {
      const rows = db
        .prepare(
          `SELECT mode, COUNT(*) AS runs, COALESCE(SUM(correct), 0) AS correct_sum
           FROM game_modes3_runs
           WHERE uid = ? AND status = 'finished' AND flagged < 3
             AND finished_at >= ? AND finished_at < ? AND answered >= 4
           GROUP BY mode`
        )
        .all(uid, startMs, endMs) as unknown as Array<{
        mode: string;
        runs: number;
        correct_sum: number;
      }>;
      for (const row of rows) {
        const runs = Math.max(0, Math.floor(Number(row.runs) || 0));
        if (runs <= 0) continue;
        soloRuns += runs;
        matches += runs;
        modes.add(row.mode);
        correct += Math.max(0, Math.floor(Number(row.correct_sum) || 0));
      }
    } catch { /* optional table shape differs: contributes zero */ }
  }

  // Modes4 solo runs (science/listening, server/gameModes4.ts):
  // finished, answered >= 4, flagged < 3.
  if (tableExists(db, 'game_modes4_runs')) {
    try {
      const rows = db
        .prepare(
          `SELECT mode, COUNT(*) AS runs, COALESCE(SUM(correct), 0) AS correct_sum
           FROM game_modes4_runs
           WHERE uid = ? AND status = 'finished' AND flagged < 3
             AND finished_at >= ? AND finished_at < ? AND answered >= 4
             AND mode IN ('science', 'listening')
           GROUP BY mode`
        )
        .all(uid, startMs, endMs) as unknown as Array<{
        mode: string;
        runs: number;
        correct_sum: number;
      }>;
      for (const row of rows) {
        const runs = Math.max(0, Math.floor(Number(row.runs) || 0));
        if (runs <= 0) continue;
        soloRuns += runs;
        matches += runs;
        modes.add(row.mode);
        correct += Math.max(0, Math.floor(Number(row.correct_sum) || 0));
      }
    } catch { /* optional table shape differs: contributes zero */ }
  }

  // Modes5 solo runs (reading/fraction/history/quest, server/gameModes5.ts).
  if (tableExists(db, 'game_modes5_runs')) {
    try {
      const rows = db.prepare(
        `SELECT mode, COUNT(*) AS runs, COALESCE(SUM(correct),0) AS correct_sum
         FROM game_modes5_runs WHERE uid=? AND status='finished' AND flagged<3
           AND finished_at>=? AND finished_at<? AND answered>=4 GROUP BY mode`
      ).all(uid, startMs, endMs) as unknown as Array<{mode:string;runs:number;correct_sum:number}>;
      for (const row of rows) {
        const runs = Math.max(0, Math.floor(Number(row.runs)||0));
        if (!runs) continue;
        soloRuns += runs; matches += runs; modes.add(row.mode);
        correct += Math.max(0, Math.floor(Number(row.correct_sum)||0));
      }
    } catch { /* optional */ }
  }

  // Modes6 solo runs (remedial/chart/geometry/idiom, server/gameModes6.ts).
  if (tableExists(db, 'game_modes6_runs')) {
    try {
      const rows = db.prepare(
        `SELECT mode, COUNT(*) AS runs, COALESCE(SUM(correct),0) AS correct_sum
         FROM game_modes6_runs WHERE uid=? AND status='finished' AND flagged<3
           AND finished_at>=? AND finished_at<? AND answered>=4 GROUP BY mode`
      ).all(uid, startMs, endMs) as unknown as Array<{mode:string;runs:number;correct_sum:number}>;
      for (const row of rows) {
        const runs = Math.max(0, Math.floor(Number(row.runs)||0));
        if (!runs) continue;
        soloRuns += runs; matches += runs; modes.add(row.mode);
        correct += Math.max(0, Math.floor(Number(row.correct_sum)||0));
      }
    } catch { /* optional */ }
  }

  // Modes7 solo runs (remedial/chart/geometry/idiom, server/gameModes7.ts).
  if (tableExists(db, 'game_modes7_runs')) {
    try {
      const rows = db.prepare(
        `SELECT mode, COUNT(*) AS runs, COALESCE(SUM(correct),0) AS correct_sum
         FROM game_modes7_runs WHERE uid=? AND status='finished' AND flagged<3
           AND finished_at>=? AND finished_at<? AND answered>=4 GROUP BY mode`
      ).all(uid, startMs, endMs) as unknown as Array<{mode:string;runs:number;correct_sum:number}>;
      for (const row of rows) {
        const runs = Math.max(0, Math.floor(Number(row.runs)||0));
        if (!runs) continue;
        soloRuns += runs; matches += runs; modes.add(row.mode);
        correct += Math.max(0, Math.floor(Number(row.correct_sum)||0));
      }
    } catch { /* optional */ }
  }

  if (tableExists(db, 'challenge_attempts')) {
    const challenges = pvpStat(
      db,
      `SELECT COUNT(*) AS n FROM challenge_attempts
       WHERE uid = ? AND status = 'finished' AND flagged < 3
         AND finished_at >= ? AND finished_at < ?`,
      [uid, startMs, endMs]
    );
    if (challenges > 0) modes.add('challenge');
    matches += challenges;
    correct += pvpStat(
      db,
      `SELECT COALESCE(SUM(correct), 0) AS n FROM challenge_attempts
       WHERE uid = ? AND status = 'finished' AND flagged < 3
         AND finished_at >= ? AND finished_at < ?`,
      [uid, startMs, endMs]
    );
  }

  if (tableExists(db, 'daily_pretest_status')) {
    const row = db
      .prepare(
        'SELECT best_score, passed_at FROM daily_pretest_status WHERE uid = ? AND date_key = ?'
      )
      .get(uid, dateKey) as unknown as { best_score: number; passed_at: number | null } | undefined;
    if (row?.passed_at) {
      pretestPass = 1;
      matches += 1;
      modes.add('pretest');
      correct += Math.max(0, Math.floor(row.best_score ?? 0));
    }
  }

  if (tableExists(db, 'secure_exam_sessions')) {
    try {
      const startIso = new Date(startMs).toISOString();
      const endIso = new Date(endMs).toISOString();
      const row = db
        .prepare(
          `SELECT COUNT(*) AS n, COALESCE(SUM(score), 0) AS s FROM secure_exam_sessions
           WHERE owner_user_id = ? AND status = 'completed' AND total_questions >= 5
             AND completed_at >= ? AND completed_at < ?`
        )
        .get(uid, startIso, endIso) as unknown as { n: number; s: number } | undefined;
      examSubmits = row?.n ?? 0;
      if (examSubmits > 0) modes.add('exam');
      matches += examSubmits;
      correct += Math.max(0, Math.floor(row?.s ?? 0));
    } catch { /* optional table shape differs: contributes zero */ }
  }

  return { matches, correct, soloRuns, pretestPass, examSubmits, distinctModes: modes.size };
}

export function missionsDto(db: DatabaseSync, uid: string, dateKey: string) {
  const progress = missionProgress(db, uid, dateKey);
  return DAILY_MISSIONS.map((mission) => {
    const raw = progress[mission.metric];
    const claimed = !!findLedger(db, uid, `mission:${dateKey}:${mission.id}`);
    const cappedProgress = Math.min(raw, mission.target);
    return {
      id: mission.id,
      label: mission.label,
      target: mission.target,
      progress: cappedProgress,
      reward: mission.reward,
      claimed,
      claimable: !claimed && raw >= mission.target,
    };
  });
}

/* ============================ PvP / exam / powerup hooks ============================ */

export interface PvpRewardPlayer {
  uid: string;
  isBot: boolean;
  team: string | null;
  correctCount: number;
  currentIndex: number;
  leftFlag: boolean;
  flaggedCount: number;
  rank: number | null;
}

export interface PvpRewardMatch {
  matchId: string;
  mode: '1v1' | 'tournament' | '2v2' | 'ai';
  botLevel: AiBotLevel | null;
  startedAt: number | null;
  finishedAt: number;
  winnerUids: string[];
  winningTeam: 'A' | 'B' | 'draw' | null;
  players: PvpRewardPlayer[];
}

function countPriorWins(
  db: DatabaseSync,
  uid: string,
  dateKey: string,
  source: string,
  metaKey: string,
  metaValue: string
): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM economy_ledger
       WHERE uid = ? AND date_key = ? AND source = ?
         AND json_extract(meta_json, '$.outcome') = 'win'
         AND json_extract(meta_json, '$.eligible') = 1
         AND json_extract(meta_json, '$.${metaKey}') = ?`
    )
    .get(uid, dateKey, source, metaValue) as unknown as { n: number } | undefined;
  return row?.n ?? 0;
}

/**
 * Award every human in a finished server match. Eligibility: match started,
 * answered >= 5 (server answer rows, not the expiry-inflated current_index),
 * did not leave, flagged < 3, duration >= 30s. A 1v1 forfeit winner instead
 * needs answered >= 3 and gets a reduced flat reward (30c/25xp, no correct
 * bonus, duration exempt, same-opponent diminishing still applies).
 * Ineligible players get a zero ledger row so the match can never re-pay.
 */
export function awardPvpMatchRewards(
  db: DatabaseSync,
  match: PvpRewardMatch,
  opts: { audit?: EconomyAuditFn; ipAddress?: string } = {}
): Array<{ uid: string; grantedCoins: number; grantedXp: number; eligible: boolean }> {
  ensureEconomySchema(db);
  const dateKey = bangkokDateKey(match.finishedAt);
  const durationSec = match.startedAt ? (match.finishedAt - match.startedAt) / 1000 : 0;
  const humans = match.players.filter((p) => !p.isBot);
  const results: Array<{ uid: string; grantedCoins: number; grantedXp: number; eligible: boolean }> = [];

  const answeredOf = (uid: string, fallback: number): number => {
    if (!tableExists(db, 'pvp_match_answers')) return fallback;
    return pvpStat(
      db,
      'SELECT COUNT(*) AS n FROM pvp_match_answers WHERE match_id = ? AND uid = ?',
      [match.matchId, uid]
    );
  };

  for (const player of humans) {
    const answered = answeredOf(player.uid, player.currentIndex);
    let outcome: PvpOutcome;
    if (match.mode === '2v2') {
      outcome =
        match.winningTeam === 'draw' || !match.winningTeam
          ? 'draw'
          : player.team === match.winningTeam
            ? 'win'
            : 'loss';
    } else if (match.mode === 'tournament') {
      outcome = player.rank === 1 ? 'win' : player.rank !== null && player.rank <= 3 ? 'draw' : 'loss';
    } else if (match.winnerUids.includes(player.uid)) {
      outcome = match.winnerUids.length === 1 ? 'win' : 'draw';
    } else {
      outcome = 'loss';
    }

    const opponentUid =
      match.mode === '1v1' ? (humans.find((p) => p.uid !== player.uid)?.uid ?? null) : null;
    const isForfeitWinner =
      match.mode === '1v1' &&
      outcome === 'win' &&
      humans.some((p) => p.uid !== player.uid && p.leftFlag);

    let eligible = true;
    let reason = 'ok';
    if (!match.startedAt) {
      eligible = false;
      reason = 'not_started';
    } else if (player.leftFlag) {
      eligible = false;
      reason = 'left';
    } else if (player.flaggedCount >= 3) {
      eligible = false;
      reason = 'flagged';
    } else if (isForfeitWinner) {
      if (answered < 3) {
        eligible = false;
        reason = 'forfeit_winner_answered_lt_3';
      }
    } else if (answered < 5) {
      eligible = false;
      reason = 'answered_lt_5';
    } else if (durationSec < 30) {
      eligible = false;
      reason = 'duration_lt_30s';
    }

    let coins = 0;
    let xp = 0;
    let diminishing = 'none';
    if (eligible) {
      if (isForfeitWinner) {
        coins = 30;
        xp = 25;
        diminishing = 'forfeit_reduced';
      } else {
        const base = computePvpBaseReward({
          mode: match.mode,
          outcome,
          rank: player.rank,
          botLevel: match.botLevel,
          correct: player.correctCount,
        });
        coins = base.coins;
        xp = base.xp;
      }
      if (match.mode === 'ai' && outcome === 'win') {
        const prior = countPriorWins(db, player.uid, dateKey, 'pvp_ai', 'botLevel', match.botLevel ?? 'normal');
        const dim = applyAiWinDiminishing(coins, xp, prior);
        coins = dim.coins;
        xp = dim.xp;
        diminishing = `ai_${dim.tier}_prior${prior}`;
      }
      if (match.mode === '1v1' && outcome === 'win' && opponentUid) {
        const prior = countPriorWins(db, player.uid, dateKey, 'pvp_1v1', 'opponentUid', opponentUid);
        const dim = applySameOpponentDiminishing(coins, xp, prior);
        coins = dim.coins;
        xp = dim.xp;
        diminishing = `${diminishing === 'none' ? '' : `${diminishing}+`}same_opp_${dim.tier}_prior${prior}`;
      }
    }

    // Weekend event: double coins after diminishing; the AI sub-cap and
    // the global daily caps still clamp inside grantEconomyReward.
    const weekendMultiplier = eligible ? weekendCoinMultiplier(db, match.finishedAt) : 1;
    if (weekendMultiplier > 1) coins *= weekendMultiplier;

    const grant = grantEconomyReward(db, {
      uid: player.uid,
      coins,
      xp,
      source: `pvp_${match.mode}`,
      idempotencyKey: `match:${match.matchId}:${player.uid}`,
      dateKey,
      now: match.finishedAt,
      subCaps: match.mode === 'ai' ? { aiCoins: AI_COIN_DAILY_CAP } : undefined,
      audit: opts.audit,
      ipAddress: opts.ipAddress,
      meta: {
        matchId: match.matchId,
        mode: match.mode,
        outcome,
        eligible: eligible ? 1 : 0,
        reason,
        answered,
        correct: player.correctCount,
        rank: player.rank,
        botLevel: match.botLevel,
        opponentUid,
        diminishing,
        weekendMultiplier,
      },
    });
    results.push({
      uid: player.uid,
      grantedCoins: grant.grantedCoins,
      grantedXp: grant.grantedXp,
      eligible,
    });
  }
  return results;
}

/**
 * Exam-submit reward: coins = min(50, score*2), xp = score*5, only when the
 * exam had >= 5 questions; sub-capped at 150 coins / 300 XP per Bangkok day.
 * Idempotent per session. Returns null when the exam is too short.
 */
export function grantExamReward(
  db: DatabaseSync,
  input: { uid: string; sessionId: string; score: number; totalQuestions: number },
  opts: { audit?: EconomyAuditFn; actorRole?: string | null; ipAddress?: string } = {}
): GrantResult | null {
  if (input.totalQuestions < 5) return null;
  const score = Math.max(0, Math.floor(input.score));
  return grantEconomyReward(db, {
    uid: input.uid,
    coins: Math.min(50, score * 2),
    xp: score * 5,
    source: 'exam_submit',
    idempotencyKey: `exam:${input.sessionId}`,
    subCaps: { examCoins: EXAM_COIN_DAILY_CAP, examXp: EXAM_XP_DAILY_CAP },
    audit: opts.audit,
    actorRole: opts.actorRole,
    ipAddress: opts.ipAddress,
    meta: { sessionId: input.sessionId, score, totalQuestions: input.totalQuestions },
  });
}

/**
 * Transactionally consume one match powerup (fifty / extraTime) from server
 * inventory. Idempotent per match+type via the ledger, so a retry after a
 * crash between consume and flag-update does not double-decrement.
 * Returns false when inventory is empty (caller must not apply the powerup).
 */
export function consumeMatchPowerup(
  db: DatabaseSync,
  input: { uid: string; matchId: string; type: 'fifty' | 'extraTime' }
): boolean {
  ensureEconomySchema(db);
  const now = Date.now();
  const key = `powerup:${input.matchId}:${input.uid}:${input.type}`;
  return withTxn(db, () => {
    const wallet = ensureEconomyWallet(db, input.uid, now);
    if (findLedger(db, input.uid, key)) return true; // already consumed for this match
    const row = db
      .prepare(
        "SELECT qty FROM economy_inventory WHERE uid = ? AND item_type = 'powerup' AND item_id = ?"
      )
      .get(input.uid, input.type) as unknown as { qty: number } | undefined;
    if (!row || row.qty <= 0) return false;
    db.prepare(
      "UPDATE economy_inventory SET qty = qty - 1 WHERE uid = ? AND item_type = 'powerup' AND item_id = ? AND qty > 0"
    ).run(input.uid, input.type);
    insertLedger(db, {
      uid: input.uid,
      idempotencyKey: key,
      source: 'powerup_use',
      coinsDelta: 0,
      xpDelta: 0,
      balanceAfter: wallet.coins,
      xpAfter: wallet.xp,
      meta: { matchId: input.matchId, powerup: input.type },
      dateKey: bangkokDateKey(now),
      now,
    });
    return true;
  });
}

/* ============================ chest ============================ */

interface ChestReward {
  id: string;
  labelTh: string;
  detailTh: string;
  coins: number;
  xp: number;
  arenaPowerups?: Partial<Record<'fiftyFifty' | 'heartTimeBoost' | 'hintRadar', number>>;
  accessoryId?: string;
}

/** Server RNG version of the client chest table (xp-boost/affection adapted out). */
function rollChestReward(db: DatabaseSync, uid: string): ChestReward {
  const roll = crypto.randomInt(10000) / 10000;
  if (roll < 0.16) {
    const owned = new Set(inventoryDto(db, uid).ownedAccessories);
    const unowned = ECONOMY_CATALOG.accessories.filter((a) => !owned.has(a.id));
    if (unowned.length > 0) {
      const picked = unowned[crypto.randomInt(unowned.length)];
      return {
        id: `acc-${picked.id}`,
        labelTh: `สมบัติระดับตำนาน! ปลดล็อกอุปกรณ์คู่หู “${picked.id}”`,
        detailTh: 'ใส่ให้คู่หูได้ทันทีในตู้เสื้อผ้า + รับโบนัส 30 XP',
        coins: 0,
        xp: 30,
        accessoryId: picked.id,
      };
    }
    return {
      id: 'epic-powerup-crate',
      labelTh: 'ลังยุทธภัณฑ์ระดับตำนาน!',
      detailTh: 'รับ ตัดช้อยส์ 50:50 ×2 + หัวใจ/เวลา ×2 + 25 เหรียญ + 25 XP',
      coins: 25,
      xp: 25,
      arenaPowerups: { fiftyFifty: 2, heartTimeBoost: 2 },
    };
  }
  if (roll < 0.26) {
    return {
      id: 'jackpot-coins',
      labelTh: 'ถุงทองคำมหาปราชญ์! (+90 เหรียญ)',
      detailTh: 'แจ็คพอตหายาก! รับเหรียญทอง 90 เหรียญ + 30 XP',
      coins: 90,
      xp: 30,
    };
  }
  if (roll < 0.52) {
    return {
      id: 'powerup-pro-pack',
      labelTh: 'ชุดยุทธภัณฑ์พิชิตบอส!',
      detailTh: 'รับ ตัดช้อยส์ 50:50 ×2 + หัวใจ/เวลา ×1 + 20 เหรียญ + 20 XP',
      coins: 20,
      xp: 20,
      arenaPowerups: { fiftyFifty: 2, heartTimeBoost: 1 },
    };
  }
  if (roll < 0.78) {
    return {
      id: 'royal-treat',
      labelTh: 'ชุดขนมปลาทองคำคู่หู!',
      detailTh: 'รับเรดาร์เปิดคำใบ้ ×1 + 25 เหรียญ + 25 XP',
      coins: 25,
      xp: 25,
      arenaPowerups: { hintRadar: 1 },
    };
  }
  return {
    id: 'coins-and-radar',
    labelTh: 'หีบเหรียญและเรดาร์คำใบ้!',
    detailTh: 'รับ 35 เหรียญ + เรดาร์เปิดคำใบ้ ×2 + 15 XP',
    coins: 35,
    xp: 15,
    arenaPowerups: { hintRadar: 2 },
  };
}

function chestDto(db: DatabaseSync, uid: string, dateKey: string) {
  const daily = getDailyRow(db, uid, dateKey);
  const opensToday = daily.chest_opens;
  return {
    opensToday,
    maxOpens: CHEST_MAX_OPENS_PER_DAY,
    // No free chest: every open costs CHEST_COST (max CHEST_MAX_OPENS_PER_DAY/day).
    freeAvailable: false,
    nextCost: opensToday >= CHEST_MAX_OPENS_PER_DAY ? 0 : CHEST_COST,
  };
}

/* ============================ routes ============================ */

const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9:_-]{8,128}$/;

export function registerEconomyRoutes(router: Router, deps: EconomyDeps): void {
  const { db, requireVerifiedUser, logAudit, getClientIp } = deps;
  ensureEconomySchema(db);

  const fail = (
    res: Parameters<RequestHandler>[1],
    status: number,
    error: string,
    code: string,
    extra: Record<string, unknown> = {}
  ) => res.status(status).json({ ok: false, error, code, ...extra });

  /* Per-uid POST rate limiting: 30/min general, 10/min for money-moving routes. */
  const rateBuckets = new Map<string, number[]>();
  const rateLimit = (bucket: 'general' | 'strict', limit: number): RequestHandler => {
    return (req: EconomyRequest, res, next) => {
      const uid = req.verifiedPrincipal?.id ?? 'anonymous';
      const key = `${bucket}:${uid}`;
      const now = Date.now();
      const hits = (rateBuckets.get(key) ?? []).filter((t) => now - t < 60_000);
      hits.push(now);
      rateBuckets.set(key, hits);
      if (rateBuckets.size > 5000) {
        for (const [k, v] of rateBuckets) {
          if (v.every((t) => now - t >= 60_000)) rateBuckets.delete(k);
        }
      }
      if (hits.length > limit) {
        if (hits.length === limit + 1) {
          logAudit({
            actorUserId: uid,
            actorRole: req.verifiedPrincipal?.role ?? null,
            eventType: 'ECONOMY_RATE_LIMITED',
            status: 'BLOCKED',
            ipAddress: getClientIp(req),
            detail: `Economy POST rate limit hit bucket=${bucket} path=${req.path} hits=${hits.length}/min`,
          });
        }
        return fail(res, 429, 'Too many economy requests; slow down', 'RATE_LIMITED');
      }
      return next();
    };
  };
  const generalLimit = rateLimit('general', 30);
  const strictLimit = rateLimit('strict', 10);

  const readIdempotencyKey = (
    req: EconomyRequest,
    res: Parameters<RequestHandler>[1]
  ): string | null => {
    const raw = (req.body as Record<string, unknown> | undefined)?.idempotencyKey;
    if (typeof raw !== 'string' || !IDEMPOTENCY_KEY_RE.test(raw)) {
      fail(res, 400, 'idempotencyKey (8-128 chars) is required', 'IDEMPOTENCY_KEY_REQUIRED');
      return null;
    }
    return raw;
  };

  const auditReplay = (req: EconomyRequest, what: string, key: string) => {
    logAudit({
      actorUserId: req.verifiedPrincipal?.id ?? null,
      actorRole: req.verifiedPrincipal?.role ?? null,
      eventType: 'ECONOMY_REPLAY',
      status: 'BLOCKED',
      ipAddress: getClientIp(req),
      detail: `Economy idempotency replay ${what} key=${key} (no double grant)`,
    });
  };

  const mePayload = (uid: string, now: number) => {
    const wallet = ensureEconomyWallet(db, uid, now);
    const dateKey = bangkokDateKey(now);
    const daily = getDailyRow(db, uid, dateKey);
    return {
      ok: true as const,
      wallet: walletDto(wallet),
      inventory: inventoryDto(db, uid),
      missions: missionsDto(db, uid, dateKey),
      caps: {
        coinsEarnedToday: daily.coins_earned,
        coinDailyCap: COIN_DAILY_CAP,
        xpEarnedToday: daily.xp_earned,
        xpDailyCap: XP_DAILY_CAP,
        bombCoinsEarnedToday: daily.bomb_coins ?? 0,
        bombCoinDailyCap: BOMB_COIN_DAILY_CAP,
        dateKey,
      },
      badges: syncEconomyBadges(db, uid, now),
      legacyImported: wallet.legacy_imported_at !== null,
      chest: chestDto(db, uid, dateKey),
      catalog: {
        skins: ECONOMY_CATALOG.skins.map((i) => ({ ...i })),
        frames: ECONOMY_CATALOG.frames.map((i) => ({ ...i })),
        powerups: ECONOMY_CATALOG.powerups.map((i) => ({ ...i })),
        accessories: ECONOMY_CATALOG.accessories.map((i) => ({ ...i })),
        arenaPowerups: ECONOMY_CATALOG.arenaPowerups.map((i) => ({ ...i })),
      },
    };
  };

  router.get('/economy/me', requireVerifiedUser(), (req: EconomyRequest, res) => {
    return res.json(mePayload(req.verifiedPrincipal!.id, Date.now()));
  });

  router.post(
    '/economy/purchase',
    requireVerifiedUser(),
    strictLimit,
    (req: EconomyRequest, res) => {
      const principal = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      if ('price' in body || 'cost' in body || 'coins' in body) {
        logAudit({
          actorUserId: principal.id,
          actorRole: principal.role ?? null,
          eventType: 'ECONOMY_PRICE_TAMPER_FIELD',
          status: 'BLOCKED',
          ipAddress: getClientIp(req),
          detail: `Purchase carried client price field(s) price=${String(body.price)} cost=${String(body.cost)} coins=${String(body.coins)} item=${String(body.itemType)}/${String(body.itemId)} (ignored, catalog price used)`,
        });
      }
      const key = readIdempotencyKey(req, res);
      if (!key) return;
      const itemType = body.itemType as EconomyItemType;
      const itemId = typeof body.itemId === 'string' ? body.itemId : '';
      const catalogItem = CATALOG_BY_TYPE[itemType]?.find((i) => i.id === itemId);
      if (!catalogItem) return fail(res, 400, 'Unknown item', 'UNKNOWN_ITEM');

      const now = Date.now();
      const ledgerKey = `purchase:${key}`;
      const outcome = withTxn(db, () => {
        const wallet = ensureEconomyWallet(db, principal.id, now);
        const prior = findLedger(db, principal.id, ledgerKey);
        if (prior) {
          const meta = prior.meta_json ? (JSON.parse(prior.meta_json) as Record<string, unknown>) : {};
          if (meta.itemType !== itemType || meta.itemId !== itemId) {
            return { kind: 'conflict' as const };
          }
          return { kind: 'replay' as const };
        }
        const invType = INVENTORY_TYPE[itemType];
        if (UNIQUE_ITEM_TYPES.has(itemType)) {
          const owned = db
            .prepare(
              'SELECT qty FROM economy_inventory WHERE uid = ? AND item_type = ? AND item_id = ?'
            )
            .get(principal.id, invType, itemId) as unknown as { qty: number } | undefined;
          if (owned && owned.qty > 0) return { kind: 'owned' as const };
        }
        if (wallet.coins < catalogItem.price) return { kind: 'insufficient' as const };
        const nextCoins = wallet.coins - catalogItem.price;
        db.prepare(
          'UPDATE economy_wallets SET coins = ?, updated_at = ? WHERE uid = ?'
        ).run(nextCoins, now, principal.id);
        addInventory(db, principal.id, invType, itemId, 1);
        insertLedger(db, {
          uid: principal.id,
          idempotencyKey: ledgerKey,
          source: 'purchase',
          coinsDelta: -catalogItem.price,
          xpDelta: 0,
          balanceAfter: nextCoins,
          xpAfter: wallet.xp,
          meta: { itemType, itemId, price: catalogItem.price },
          dateKey: bangkokDateKey(now),
          now,
        });
        return { kind: 'ok' as const };
      });

      if (outcome.kind === 'conflict') {
        auditReplay(req, 'purchase-conflict', key);
        return fail(res, 409, 'idempotencyKey already used for a different purchase', 'IDEMPOTENCY_CONFLICT');
      }
      if (outcome.kind === 'owned') {
        return fail(res, 409, 'Item already owned', 'ALREADY_OWNED', {
          wallet: walletDto(ensureEconomyWallet(db, principal.id)),
          inventory: inventoryDto(db, principal.id),
        });
      }
      if (outcome.kind === 'insufficient') {
        return fail(res, 409, 'Insufficient coins', 'INSUFFICIENT_COINS', {
          wallet: walletDto(ensureEconomyWallet(db, principal.id)),
          inventory: inventoryDto(db, principal.id),
        });
      }
      if (outcome.kind === 'replay') auditReplay(req, 'purchase', key);
      return res.json({
        ok: true,
        replayed: outcome.kind === 'replay',
        wallet: walletDto(ensureEconomyWallet(db, principal.id)),
        inventory: inventoryDto(db, principal.id),
      });
    }
  );

  router.post('/economy/equip', requireVerifiedUser(), generalLimit, (req: EconomyRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const itemType = body.itemType as EconomyItemType;
    if (itemType !== 'skin' && itemType !== 'frame' && itemType !== 'accessory') {
      return fail(res, 400, 'itemType must be skin, frame or accessory', 'INVALID_ITEM_TYPE');
    }
    const itemId = body.itemId === null ? null : typeof body.itemId === 'string' ? body.itemId : undefined;
    if (itemId === undefined || (itemId === null && itemType !== 'accessory')) {
      return fail(res, 400, 'itemId is required (null only unequips accessory)', 'INVALID_ITEM');
    }
    if (itemId !== null && !CATALOG_BY_TYPE[itemType].some((i) => i.id === itemId)) {
      return fail(res, 400, 'Unknown item', 'UNKNOWN_ITEM');
    }
    const now = Date.now();
    const invType = INVENTORY_TYPE[itemType];
    const outcome = withTxn(db, () => {
      ensureEconomyWallet(db, principal.id, now);
      if (itemId !== null) {
        const owned = db
          .prepare(
            'SELECT qty FROM economy_inventory WHERE uid = ? AND item_type = ? AND item_id = ?'
          )
          .get(principal.id, invType, itemId) as unknown as { qty: number } | undefined;
        if (!owned || owned.qty <= 0) return 'unowned' as const;
      }
      db.prepare(
        'UPDATE economy_inventory SET equipped = 0 WHERE uid = ? AND item_type = ?'
      ).run(principal.id, invType);
      if (itemId !== null) {
        db.prepare(
          'UPDATE economy_inventory SET equipped = 1 WHERE uid = ? AND item_type = ? AND item_id = ?'
        ).run(principal.id, invType, itemId);
      }
      return 'ok' as const;
    });
    if (outcome === 'unowned') {
      return fail(res, 409, 'Item not owned', 'NOT_OWNED', {
        wallet: walletDto(ensureEconomyWallet(db, principal.id)),
        inventory: inventoryDto(db, principal.id),
      });
    }
    return res.json({
      ok: true,
      wallet: walletDto(ensureEconomyWallet(db, principal.id)),
      inventory: inventoryDto(db, principal.id),
    });
  });

  router.post(
    '/economy/missions/:id/claim',
    requireVerifiedUser(),
    strictLimit,
    (req: EconomyRequest, res) => {
      const principal = req.verifiedPrincipal!;
      const key = readIdempotencyKey(req, res);
      if (!key) return;
      const mission = DAILY_MISSIONS.find((m) => m.id === req.params.id);
      if (!mission) return fail(res, 404, 'Unknown mission', 'UNKNOWN_MISSION');
      const now = Date.now();
      const dateKey = bangkokDateKey(now);
      ensureEconomyWallet(db, principal.id, now);

      const prior = findLedger(db, principal.id, `mission:${dateKey}:${mission.id}`);
      if (prior) {
        auditReplay(req, `mission-claim:${mission.id}`, key);
        return res.json({
          ok: true,
          replayed: true,
          reward: prior.coins_delta,
          wallet: walletDto(ensureEconomyWallet(db, principal.id)),
          missions: missionsDto(db, principal.id, dateKey),
        });
      }
      const progress = missionProgress(db, principal.id, dateKey);
      const raw = progress[mission.metric];
      if (raw < mission.target) {
        return fail(res, 409, 'Mission not complete yet', 'MISSION_INCOMPLETE', {
          wallet: walletDto(ensureEconomyWallet(db, principal.id)),
          missions: missionsDto(db, principal.id, dateKey),
        });
      }
      const grant = grantEconomyReward(db, {
        uid: principal.id,
        coins: mission.reward,
        xp: 0,
        source: 'mission_claim',
        idempotencyKey: `mission:${dateKey}:${mission.id}`,
        dateKey,
        now,
        audit: logAudit,
        actorRole: principal.role ?? null,
        ipAddress: getClientIp(req),
        meta: { missionId: mission.id, clientKey: key },
      });
      return res.json({
        ok: true,
        replayed: grant.replayed,
        reward: grant.grantedCoins,
        wallet: grant.wallet,
        missions: missionsDto(db, principal.id, dateKey),
      });
    }
  );

  router.post(
    '/economy/legacy-import',
    requireVerifiedUser(),
    strictLimit,
    (req: EconomyRequest, res) => {
      const principal = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const now = Date.now();
      const clampInt = (raw: unknown, cap: number) =>
        typeof raw === 'number' && Number.isFinite(raw)
          ? Math.max(0, Math.min(cap, Math.floor(raw)))
          : 0;
      const validIds = (raw: unknown, type: EconomyItemType): string[] => {
        if (!Array.isArray(raw)) return [];
        const allowed = new Set(CATALOG_BY_TYPE[type].map((i) => i.id));
        return [...new Set(raw.filter((v): v is string => typeof v === 'string' && allowed.has(v)))];
      };
      const powerupQty = (raw: unknown, id: string) => {
        if (!raw || typeof raw !== 'object') return 0;
        return clampInt((raw as Record<string, unknown>)[id], LEGACY_POWERUP_CAP);
      };

      const importedCoins = clampInt(body.coins, LEGACY_COIN_CAP);
      const importedXp = clampInt(body.xp, LEGACY_XP_CAP);
      const skins = validIds(body.ownedSkins, 'skin');
      const frames = validIds(body.ownedFrames, 'frame');
      const accessories = validIds(body.ownedAccessories, 'accessory');

      const outcome = withTxn(db, () => {
        const wallet = ensureEconomyWallet(db, principal.id, now);
        if (wallet.legacy_imported_at !== null) return 'already' as const;
        const nextCoins = wallet.coins + importedCoins;
        const nextXp = wallet.xp + importedXp;
        db.prepare(
          'UPDATE economy_wallets SET coins = ?, xp = ?, legacy_imported_at = ?, updated_at = ? WHERE uid = ?'
        ).run(nextCoins, nextXp, now, now, principal.id);
        for (const id of skins) addInventory(db, principal.id, 'skin', id, 1);
        for (const id of frames) addInventory(db, principal.id, 'frame', id, 1);
        for (const id of accessories) addInventory(db, principal.id, 'accessory', id, 1);
        for (const id of ['fifty', 'extraTime']) {
          const qty = powerupQty(body.powerups, id);
          if (qty > 0) addInventory(db, principal.id, 'powerup', id, qty);
        }
        for (const id of ['fiftyFifty', 'heartTimeBoost', 'hintRadar']) {
          const qty = powerupQty(body.arenaPowerups, id);
          if (qty > 0) addInventory(db, principal.id, 'arena_powerup', id, qty);
        }
        const equipIfOwned = (type: string, raw: unknown, ownedIds: string[]) => {
          if (typeof raw !== 'string' || !ownedIds.includes(raw)) return;
          db.prepare(
            'UPDATE economy_inventory SET equipped = 0 WHERE uid = ? AND item_type = ?'
          ).run(principal.id, type);
          db.prepare(
            'UPDATE economy_inventory SET equipped = 1 WHERE uid = ? AND item_type = ? AND item_id = ?'
          ).run(principal.id, type, raw);
        };
        equipIfOwned('skin', body.equippedSkin, skins);
        equipIfOwned('frame', body.equippedFrame, frames);
        equipIfOwned('accessory', body.equippedAccessory, accessories);
        insertLedger(db, {
          uid: principal.id,
          idempotencyKey: 'legacy_import',
          source: 'legacy_import',
          coinsDelta: importedCoins,
          xpDelta: importedXp,
          balanceAfter: nextCoins,
          xpAfter: nextXp,
          meta: {
            claimedCoins: typeof body.coins === 'number' ? body.coins : null,
            claimedXp: typeof body.xp === 'number' ? body.xp : null,
            skins: skins.length,
            frames: frames.length,
            accessories: accessories.length,
          },
          dateKey: bangkokDateKey(now),
          now,
        });
        return 'ok' as const;
      });

      if (outcome === 'already') {
        logAudit({
          actorUserId: principal.id,
          actorRole: principal.role ?? null,
          eventType: 'ECONOMY_LEGACY_IMPORT_REPLAY',
          status: 'BLOCKED',
          ipAddress: getClientIp(req),
          detail: 'Legacy import attempted a second time (rejected)',
        });
        return fail(res, 409, 'Legacy profile already imported', 'ALREADY_IMPORTED', {
          wallet: walletDto(ensureEconomyWallet(db, principal.id)),
          inventory: inventoryDto(db, principal.id),
        });
      }
      syncEconomyBadges(db, principal.id, now);
      return res.json({
        ok: true,
        importedCoins,
        importedXp,
        wallet: walletDto(ensureEconomyWallet(db, principal.id)),
        inventory: inventoryDto(db, principal.id),
      });
    }
  );

  router.post(
    '/economy/chest/open',
    requireVerifiedUser(),
    strictLimit,
    (req: EconomyRequest, res) => {
      const principal = req.verifiedPrincipal!;
      const key = readIdempotencyKey(req, res);
      if (!key) return;
      const now = Date.now();
      const dateKey = bangkokDateKey(now);
      const ledgerKey = `chest:${key}`;

      type ChestOutcome =
        | { kind: 'replay'; reward: Record<string, unknown> }
        | { kind: 'quota' }
        | { kind: 'insufficient' }
        | {
            kind: 'ok';
            reward: ChestReward & { coinsAwarded: number; xpAwarded: number };
            capped: boolean;
          };

      const outcome: ChestOutcome = withTxn(db, () => {
        const wallet = ensureEconomyWallet(db, principal.id, now);
        const prior = findLedger(db, principal.id, ledgerKey);
        if (prior) {
          const meta = prior.meta_json
            ? (JSON.parse(prior.meta_json) as Record<string, unknown>)
            : {};
          return { kind: 'replay', reward: (meta.reward as Record<string, unknown>) ?? {} };
        }
        const daily = getDailyRow(db, principal.id, dateKey);
        if (daily.chest_opens >= CHEST_MAX_OPENS_PER_DAY) return { kind: 'quota' };
        const cost = CHEST_COST; // no free first open
        if (wallet.coins < cost) return { kind: 'insufficient' };

        const rolled = rollChestReward(db, principal.id);
        const grantedCoins = applyDailyCap(rolled.coins, daily.coins_earned, COIN_DAILY_CAP);
        const grantedXp = applyDailyCap(rolled.xp, daily.xp_earned, XP_DAILY_CAP);
        const nextCoins = wallet.coins - cost + grantedCoins;
        const nextXp = wallet.xp + grantedXp;
        db.prepare(
          'UPDATE economy_wallets SET coins = ?, xp = ?, updated_at = ? WHERE uid = ?'
        ).run(nextCoins, nextXp, now, principal.id);
        db.prepare(
          `UPDATE economy_daily
           SET chest_opens = chest_opens + 1, coins_earned = coins_earned + ?, xp_earned = xp_earned + ?
           WHERE uid = ? AND date_key = ?`
        ).run(grantedCoins, grantedXp, principal.id, dateKey);
        if (rolled.accessoryId) {
          addInventory(db, principal.id, 'accessory', rolled.accessoryId, 1);
        }
        for (const [id, qty] of Object.entries(rolled.arenaPowerups ?? {})) {
          if (qty) addInventory(db, principal.id, 'arena_powerup', id, qty);
        }
        const reward = { ...rolled, coinsAwarded: grantedCoins, xpAwarded: grantedXp };
        insertLedger(db, {
          uid: principal.id,
          idempotencyKey: ledgerKey,
          source: 'chest_open',
          coinsDelta: grantedCoins - cost,
          xpDelta: grantedXp,
          balanceAfter: nextCoins,
          xpAfter: nextXp,
          meta: {
            cost,
            reward: {
              id: rolled.id,
              labelTh: rolled.labelTh,
              detailTh: rolled.detailTh,
              coinsAwarded: grantedCoins,
              xpAwarded: grantedXp,
            },
          },
          dateKey,
          now,
        });
        return {
          kind: 'ok',
          reward,
          capped: grantedCoins < rolled.coins || grantedXp < rolled.xp,
        };
      });

      if (outcome.kind === 'quota') {
        return fail(res, 409, 'Daily chest quota reached', 'CHEST_QUOTA_REACHED', {
          wallet: walletDto(ensureEconomyWallet(db, principal.id)),
          inventory: inventoryDto(db, principal.id),
          chest: chestDto(db, principal.id, dateKey),
        });
      }
      if (outcome.kind === 'insufficient') {
        return fail(res, 409, 'Insufficient coins', 'INSUFFICIENT_COINS', {
          wallet: walletDto(ensureEconomyWallet(db, principal.id)),
          inventory: inventoryDto(db, principal.id),
          chest: chestDto(db, principal.id, dateKey),
        });
      }
      if (outcome.kind === 'replay') {
        auditReplay(req, 'chest-open', key);
        return res.json({
          ok: true,
          replayed: true,
          reward: outcome.reward,
          wallet: walletDto(ensureEconomyWallet(db, principal.id)),
          inventory: inventoryDto(db, principal.id),
          chest: chestDto(db, principal.id, dateKey),
        });
      }
      if (outcome.capped) {
        logAudit({
          actorUserId: principal.id,
          actorRole: principal.role ?? null,
          eventType: 'ECONOMY_CAP_HIT',
          status: 'BLOCKED',
          ipAddress: getClientIp(req),
          detail: `Chest reward trimmed by daily cap reward=${outcome.reward.id} granted=${outcome.reward.coinsAwarded}c/${outcome.reward.xpAwarded}xp date=${dateKey}`,
        });
      }
      syncEconomyBadges(db, principal.id, now);
      return res.json({
        ok: true,
        reward: {
          id: outcome.reward.id,
          labelTh: outcome.reward.labelTh,
          detailTh: outcome.reward.detailTh,
          coinsAwarded: outcome.reward.coinsAwarded,
          xpAwarded: outcome.reward.xpAwarded,
        },
        wallet: walletDto(ensureEconomyWallet(db, principal.id)),
        inventory: inventoryDto(db, principal.id),
        chest: chestDto(db, principal.id, dateKey),
      });
    }
  );

  router.post(
    '/economy/pet/treat',
    requireVerifiedUser(),
    strictLimit,
    (req: EconomyRequest, res) => {
      const principal = req.verifiedPrincipal!;
      const key = readIdempotencyKey(req, res);
      if (!key) return;
      const now = Date.now();
      const dateKey = bangkokDateKey(now);
      const ledgerKey = `pet:${key}`;

      const outcome = withTxn(db, () => {
        const wallet = ensureEconomyWallet(db, principal.id, now);
        if (findLedger(db, principal.id, ledgerKey)) return 'replay' as const;
        const daily = getDailyRow(db, principal.id, dateKey);
        if (daily.pet_treats >= PET_TREAT_MAX_PER_DAY) return 'quota' as const;
        if (wallet.coins < PET_TREAT_COST) return 'insufficient' as const;
        const grantedXp = applyDailyCap(PET_TREAT_XP, daily.xp_earned, XP_DAILY_CAP);
        const nextCoins = wallet.coins - PET_TREAT_COST;
        const nextXp = wallet.xp + grantedXp;
        db.prepare(
          'UPDATE economy_wallets SET coins = ?, xp = ?, updated_at = ? WHERE uid = ?'
        ).run(nextCoins, nextXp, now, principal.id);
        db.prepare(
          `UPDATE economy_daily SET pet_treats = pet_treats + 1, xp_earned = xp_earned + ?
           WHERE uid = ? AND date_key = ?`
        ).run(grantedXp, principal.id, dateKey);
        insertLedger(db, {
          uid: principal.id,
          idempotencyKey: ledgerKey,
          source: 'pet_treat',
          coinsDelta: -PET_TREAT_COST,
          xpDelta: grantedXp,
          balanceAfter: nextCoins,
          xpAfter: nextXp,
          meta: { cost: PET_TREAT_COST },
          dateKey,
          now,
        });
        return 'ok' as const;
      });

      if (outcome === 'quota') {
        return fail(res, 409, 'Daily pet treat quota reached', 'PET_TREAT_QUOTA_REACHED', {
          wallet: walletDto(ensureEconomyWallet(db, principal.id)),
        });
      }
      if (outcome === 'insufficient') {
        return fail(res, 409, 'Insufficient coins', 'INSUFFICIENT_COINS', {
          wallet: walletDto(ensureEconomyWallet(db, principal.id)),
        });
      }
      if (outcome === 'replay') auditReplay(req, 'pet-treat', key);
      syncEconomyBadges(db, principal.id, now);
      return res.json({
        ok: true,
        replayed: outcome === 'replay',
        wallet: walletDto(ensureEconomyWallet(db, principal.id)),
      });
    }
  );

  router.get('/economy/admin/ledger', requireVerifiedUser(), (req: EconomyRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const role = (principal.role ?? '').toUpperCase();
    if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role ?? null,
        eventType: 'ECONOMY_ADMIN_LEDGER_DENIED',
        status: 'BLOCKED',
        ipAddress: getClientIp(req),
        detail: `Non-admin role ${principal.role ?? '-'} attempted economy ledger read`,
      });
      return fail(res, 403, 'Administrator privileges required', 'FORBIDDEN');
    }
    const uid = typeof req.query.uid === 'string' && req.query.uid ? req.query.uid : null;
    const rawLimit = Number(req.query.limit ?? 50);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(200, Math.floor(rawLimit))) : 50;
    const rows = (
      uid
        ? db
            .prepare(
              'SELECT * FROM economy_ledger WHERE uid = ? ORDER BY created_at DESC, id DESC LIMIT ?'
            )
            .all(uid, limit)
        : db
            .prepare('SELECT * FROM economy_ledger ORDER BY created_at DESC, id DESC LIMIT ?')
            .all(limit)
    ) as unknown as LedgerRow[];
    return res.json({
      ok: true,
      entries: rows.map((r) => ({
        id: r.id,
        uid: r.uid,
        source: r.source,
        coinsDelta: r.coins_delta,
        xpDelta: r.xp_delta,
        balanceAfter: r.balance_after,
        xpAfter: r.xp_after,
        meta: r.meta_json ? JSON.parse(r.meta_json) : null,
        dateKey: r.date_key,
        createdAt: r.created_at,
      })),
    });
  });
}
