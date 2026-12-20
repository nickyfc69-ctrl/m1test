import { firebaseAuth } from './firebaseClient';
import {
  PET_ACCESSORIES,
  loadArenaProfile,
  saveArenaProfile,
} from './gameArenaEngine';
import type { PetAccessoryId, PowerUpKey } from './gameArenaEngine';
import {
  DEFAULT_FRAME_ID,
  DEFAULT_SKIN_ID,
  loadShopState,
  saveShopState,
} from './gameShop';
import type { ShopPowerupId } from './gameShop';

/**
 * Server-authoritative economy client
 *
 * เหรียญ / XP / ไอเทม / ภารกิจ / หีบสมบัติ ทั้งหมดตัดสินบนเซิร์ฟเวอร์เท่านั้น
 * localStorage เก็บ "สำเนาแสดงผลล่าสุดจากเซิร์ฟเวอร์" (display cache) เท่านั้น
 * แก้ค่าในเครื่องไม่ทำให้ยอดจริงเปลี่ยน และซื้อ/รับรางวัลออฟไลน์ไม่ได้
 */

export const ECONOMY_OFFLINE_MESSAGE =
  'ออฟไลน์: แสดงยอดล่าสุดจากเซิร์ฟเวอร์ ซื้อ/รับรางวัลไม่ได้';
export const ECONOMY_SERVER_ONLY_MESSAGE =
  'ต้องทำผ่านเซิร์ฟเวอร์ กรุณาเชื่อมต่ออินเทอร์เน็ตแล้วลองอีกครั้ง';

export interface EconomyWallet {
  coins: number;
  xp: number;
  level: number;
  levelTitleTh: string;
  xpIntoLevel: number;
  xpForNextLevel: number;
}

export interface EconomyInventory {
  ownedSkins: string[];
  equippedSkin: string;
  ownedFrames: string[];
  equippedFrame: string;
  powerups: Record<ShopPowerupId, number>;
  ownedAccessories: string[];
  equippedAccessory: string | null;
  arenaPowerups: Record<PowerUpKey, number>;
}

export interface EconomyMission {
  id: string;
  label: string;
  target: number;
  progress: number;
  reward: number;
  claimed: boolean;
  claimable: boolean;
}

export interface EconomyCaps {
  coinsEarnedToday: number;
  coinDailyCap: number;
  xpEarnedToday: number;
  xpDailyCap: number;
  dateKey: string;
}

export interface EconomyChestInfo {
  opensToday: number;
  maxOpens: number;
  freeAvailable: boolean;
  nextCost: number;
}

export interface EconomyState {
  wallet: EconomyWallet;
  inventory: EconomyInventory;
  missions: EconomyMission[];
  caps: EconomyCaps;
  badges: string[];
  legacyImported: boolean;
  chest: EconomyChestInfo;
  /** ราคาจากเซิร์ฟเวอร์ (โครงสร้างยืดหยุ่น ใช้แสดงผลเท่านั้น) */
  catalog: Record<string, unknown> | null;
}

export interface EconomyReward {
  titleTh: string;
  detailTh: string;
  rarity: 'common' | 'rare' | 'epic';
  coinsAwarded: number;
  xpAwarded: number;
  costPaid: number;
  usedFreeDaily: boolean;
  accessoryAwarded?: string;
  powerUpAwarded?: Record<string, number>;
}

export type EconomyItemType =
  | 'skin'
  | 'frame'
  | 'powerup'
  | 'accessory'
  | 'arenaPowerup';
export type EconomyEquipType = 'skin' | 'frame' | 'accessory';

export class EconomyError extends Error {
  code: string;
  status: number;
  constructor(message: string, code = 'ECONOMY_ERROR', status = 0) {
    super(message);
    this.name = 'EconomyError';
    this.code = code;
    this.status = status;
  }
}

export function isEconomyOfflineError(err: unknown): boolean {
  return err instanceof EconomyError && err.code === 'OFFLINE';
}

export function newIdempotencyKey(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // fall through
  }
  return `eco-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

/* ============================ normalize (ทนต่อ wrapper ต่างรูปแบบ) ============================ */

type Raw = Record<string, unknown>;

function asRecord(v: unknown): Raw | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : null;
}
function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : fallback;
}
function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}
function strArray(v: unknown): string[] {
  return Array.isArray(v)
    ? Array.from(new Set(v.filter((x): x is string => typeof x === 'string')))
    : [];
}

/** หา state ใน response: ตัวมันเอง หรือ .state / .economy / .me */
function findStateRecord(raw: unknown): Raw | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  if (asRecord(rec.wallet) || asRecord(rec.inventory)) return rec;
  for (const key of ['state', 'economy', 'me', 'data']) {
    const nested = asRecord(rec[key]);
    if (nested && (asRecord(nested.wallet) || asRecord(nested.inventory))) return nested;
  }
  return null;
}

export function normalizeEconomyState(raw: unknown): EconomyState | null {
  const rec = findStateRecord(raw);
  if (!rec) return null;
  const wallet = asRecord(rec.wallet) ?? {};
  const inv = asRecord(rec.inventory) ?? {};
  const powerups = asRecord(inv.powerups) ?? {};
  const arenaPowerups = asRecord(inv.arenaPowerups) ?? {};
  const caps = asRecord(rec.caps) ?? {};
  const chest = asRecord(rec.chest) ?? {};
  const missionsRaw = Array.isArray(rec.missions) ? rec.missions : [];
  return {
    wallet: (() => {
      // เลเวลคำนวณจาก XP เซิร์ฟเวอร์เสมอ ไม่เชื่อค่า level ในแคช/ข้อมูลเก่า
      // (แคชเก่าอาจมี Lv.99 ทั้งที่ XP=0)
      const xp = Math.max(0, num(wallet.xp));
      return {
        coins: Math.max(0, num(wallet.coins)),
        xp,
        level: Math.floor(xp / 150) + 1,
        levelTitleTh: str(wallet.levelTitleTh),
        xpIntoLevel: xp % 150,
        xpForNextLevel: 150,
      };
    })(),
    inventory: {
      ownedSkins: strArray(inv.ownedSkins),
      equippedSkin: str(inv.equippedSkin, DEFAULT_SKIN_ID) || DEFAULT_SKIN_ID,
      ownedFrames: strArray(inv.ownedFrames),
      equippedFrame: str(inv.equippedFrame, DEFAULT_FRAME_ID) || DEFAULT_FRAME_ID,
      powerups: {
        fifty: Math.max(0, num(powerups.fifty)),
        extraTime: Math.max(0, num(powerups.extraTime)),
      },
      ownedAccessories: strArray(inv.ownedAccessories),
      equippedAccessory:
        typeof inv.equippedAccessory === 'string' ? inv.equippedAccessory : null,
      arenaPowerups: {
        fiftyFifty: Math.max(0, num(arenaPowerups.fiftyFifty)),
        heartTimeBoost: Math.max(0, num(arenaPowerups.heartTimeBoost)),
        hintRadar: Math.max(0, num(arenaPowerups.hintRadar)),
      },
    },
    missions: missionsRaw
      .map((m) => asRecord(m))
      .filter((m): m is Raw => m !== null && typeof m.id === 'string')
      .map((m) => ({
        id: m.id as string,
        label: str(m.label, m.id as string),
        target: Math.max(1, num(m.target, 1)),
        progress: Math.max(0, num(m.progress)),
        reward: Math.max(0, num(m.reward)),
        claimed: m.claimed === true,
        claimable: m.claimable === true,
      })),
    caps: {
      coinsEarnedToday: Math.max(0, num(caps.coinsEarnedToday)),
      coinDailyCap: Math.max(0, num(caps.coinDailyCap, 600)),
      xpEarnedToday: Math.max(0, num(caps.xpEarnedToday)),
      xpDailyCap: Math.max(0, num(caps.xpDailyCap, 900)),
      dateKey: str(caps.dateKey),
    },
    badges: strArray(rec.badges),
    legacyImported: rec.legacyImported === true,
    chest: {
      opensToday: Math.max(0, num(chest.opensToday)),
      maxOpens: Math.max(0, num(chest.maxOpens, 3)),
      freeAvailable: chest.freeAvailable === true,
      nextCost: Math.max(0, num(chest.nextCost)),
    },
    catalog: asRecord(rec.catalog),
  };
}

function normalizeReward(raw: unknown): EconomyReward {
  const rec = asRecord(raw) ?? {};
  const reward = asRecord(rec.reward) ?? rec;
  const rarityRaw = str(reward.rarity);
  return {
    titleTh: str(reward.titleTh) || str(rec.message) || 'ได้รับรางวัลจากเซิร์ฟเวอร์แล้ว!',
    detailTh: str(reward.detailTh) || str(reward.detail),
    rarity: rarityRaw === 'epic' || rarityRaw === 'rare' ? rarityRaw : 'common',
    coinsAwarded: Math.max(
      0,
      num(reward.coinsAwarded, num(reward.rewardCoins, num(rec.coinsAwarded)))
    ),
    xpAwarded: Math.max(0, num(reward.xpAwarded, num(reward.rewardXp, num(rec.xpAwarded)))),
    costPaid: Math.max(0, num(reward.costPaid, num(rec.costPaid))),
    usedFreeDaily: reward.usedFreeDaily === true || rec.usedFreeDaily === true,
    accessoryAwarded:
      typeof reward.accessoryAwarded === 'string' ? reward.accessoryAwarded : undefined,
    powerUpAwarded: asRecord(reward.powerUpAwarded)
      ? Object.fromEntries(
          Object.entries(asRecord(reward.powerUpAwarded) as Raw).map(([k, v]) => [k, num(v)])
        )
      : undefined,
  };
}

/** ราคาจาก catalog เซิร์ฟเวอร์ ถ้ามี (รองรับ array {id,price} และ map id->price/{price}) */
export function catalogPrice(
  state: EconomyState | null,
  sections: string[],
  itemId: string
): number | null {
  const catalog = state?.catalog;
  if (!catalog) return null;
  for (const section of sections) {
    const sec = catalog[section];
    if (Array.isArray(sec)) {
      for (const entry of sec) {
        const rec = asRecord(entry);
        if (rec && rec.id === itemId) {
          const price = rec.price ?? rec.costCoins ?? rec.cost;
          if (typeof price === 'number' && Number.isFinite(price)) return Math.floor(price);
        }
      }
    } else {
      const rec = asRecord(sec);
      if (rec && itemId in rec) {
        const v = rec[itemId];
        if (typeof v === 'number' && Number.isFinite(v)) return Math.floor(v);
        const inner = asRecord(v);
        const price = inner?.price ?? inner?.costCoins ?? inner?.cost;
        if (typeof price === 'number' && Number.isFinite(price)) return Math.floor(price);
      }
    }
  }
  // catalog แบบแบน: { petTreat: 25, chestNextCost: 80 }
  const flat = catalog[itemId];
  if (typeof flat === 'number' && Number.isFinite(flat)) return Math.floor(flat);
  return null;
}

/* ============================ display cache + sync เข้าโปรไฟล์/ร้านค้าเดิม ============================ */

function cacheKey(userId: string): string {
  return `smart_m1_economy_cache_v1_${userId || 'guest'}`;
}

function resolveUserId(userId?: string): string {
  return userId || firebaseAuth.currentUser?.uid || 'guest';
}

export function loadCachedEconomy(userId?: string): EconomyState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(cacheKey(resolveUserId(userId)));
    if (!raw) return null;
    return normalizeEconomyState(JSON.parse(raw));
  } catch {
    return null;
  }
}

/**
 * เขียนค่าจากเซิร์ฟเวอร์ลง cache แสดงผลเดิม (arena profile + shop state)
 * เพื่อให้หน้าจอเดิมแสดงยอดเซิร์ฟเวอร์ ค่าเหล่านี้ไม่ใช่แหล่งความจริง
 */
export function syncEconomyToLocalCaches(userId: string, state: EconomyState): void {
  const uid = resolveUserId(userId);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(cacheKey(uid), JSON.stringify(state));
    } catch {
      // ignore quota
    }
  }
  const validAccessories = new Set<string>(PET_ACCESSORIES.map((a) => a.id));
  const ownedAccessories = state.inventory.ownedAccessories.filter((id) =>
    validAccessories.has(id)
  ) as PetAccessoryId[];
  const equippedAccessory =
    state.inventory.equippedAccessory &&
    validAccessories.has(state.inventory.equippedAccessory)
      ? (state.inventory.equippedAccessory as PetAccessoryId)
      : null;

  const profile = loadArenaProfile(uid);
  saveArenaProfile(uid, {
    ...profile,
    coins: state.wallet.coins,
    xp: state.wallet.xp,
    ownedAccessories,
    equippedAccessory,
    powerUps: { ...state.inventory.arenaPowerups },
    unlockedBadges: Array.from(new Set([...profile.unlockedBadges, ...state.badges])),
    lastDailyChestDate:
      state.chest.opensToday > 0 && state.caps.dateKey
        ? state.caps.dateKey
        : profile.lastDailyChestDate,
    dailyChestOpensToday: state.chest.opensToday,
    dailyQuests: profile.dailyQuests.map((q) => ({ ...q, rewardCoins: 0, rewardXp: 0 })),
  });

  const shop = loadShopState(uid);
  saveShopState(uid, {
    ...shop,
    ownedSkins: state.inventory.ownedSkins.length
      ? state.inventory.ownedSkins
      : shop.ownedSkins,
    equippedSkin: state.inventory.equippedSkin,
    ownedFrames: state.inventory.ownedFrames.length
      ? state.inventory.ownedFrames
      : shop.ownedFrames,
    equippedFrame: state.inventory.equippedFrame,
    powerups: { ...state.inventory.powerups },
    daily: {
      ...shop.daily,
      date: state.caps.dateKey || shop.daily.date,
      claimed: state.missions.filter((m) => m.claimed).map((m) => m.id),
    },
  });
}

/* ============================ fetch ============================ */

interface ApiErrorBody {
  ok?: boolean;
  error?: string | { message?: string; code?: string };
  code?: string;
  message?: string;
}

async function economyApi<T = Raw>(
  path: string,
  init: { method: 'GET' | 'POST'; body?: unknown }
): Promise<T> {
  const user = firebaseAuth.currentUser;
  if (!user) {
    throw new EconomyError(
      'ต้องเข้าสู่ระบบก่อนจึงจะใช้กระเป๋าเหรียญบนเซิร์ฟเวอร์ได้',
      'NOT_SIGNED_IN',
      401
    );
  }
  let idToken: string;
  try {
    idToken = await user.getIdToken();
  } catch {
    throw new EconomyError(
      'ยืนยันตัวตนไม่สำเร็จ กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง',
      'AUTH_FAILED',
      401
    );
  }
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method,
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SmartM1Client',
        Authorization: `Bearer ${idToken}`,
      },
      credentials: 'include',
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
  } catch {
    throw new EconomyError(ECONOMY_OFFLINE_MESSAGE, 'OFFLINE', 0);
  }
  const data = (await res.json().catch(() => null)) as (ApiErrorBody & Raw) | null;
  if (!res.ok || !data || data.ok === false) {
    const rawError =
      typeof data?.error === 'string' ? data.error : data?.error?.message || data?.message || '';
    const code =
      data?.code ||
      (typeof data?.error === 'object' ? data.error?.code : undefined) ||
      (res.status === 401 || res.status === 403
        ? 'UNAUTHORIZED'
        : res.status === 429
          ? 'RATE_LIMITED'
          : 'ECONOMY_ERROR');
    const message =
      rawError.trim() ||
      (res.status === 401 || res.status === 403
        ? 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง'
        : res.status === 429
          ? 'ทำรายการถี่เกินไป กรุณารอสักครู่แล้วลองใหม่'
          : 'เซิร์ฟเวอร์กระเป๋าเหรียญตอบกลับไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    throw new EconomyError(message, code, res.status);
  }
  return data as T;
}

/** response อาจมี state มาด้วย ถ้าไม่มีให้ดึง /me ใหม่เพื่อแสดงค่าจริงเสมอ */
async function stateFromResponse(userId: string, raw: unknown): Promise<EconomyState> {
  const parsed = normalizeEconomyState(raw);
  if (parsed) {
    syncEconomyToLocalCaches(userId, parsed);
    return parsed;
  }
  return fetchEconomyMe(userId);
}

export async function fetchEconomyMe(userId?: string): Promise<EconomyState> {
  const uid = resolveUserId(userId);
  const data = await economyApi('/api/economy/me', { method: 'GET' });
  const state = normalizeEconomyState(data);
  if (!state) {
    throw new EconomyError(
      'เซิร์ฟเวอร์ส่งข้อมูลกระเป๋าเหรียญมาไม่ครบ กรุณาลองใหม่อีกครั้ง',
      'BAD_RESPONSE'
    );
  }
  syncEconomyToLocalCaches(uid, state);
  return state;
}

export async function purchaseEconomyItem(
  userId: string,
  itemType: EconomyItemType,
  itemId: string
): Promise<EconomyState> {
  const data = await economyApi('/api/economy/purchase', {
    method: 'POST',
    body: { itemType, itemId, idempotencyKey: newIdempotencyKey() },
  });
  return stateFromResponse(userId, data);
}

export async function equipEconomyItem(
  userId: string,
  itemType: EconomyEquipType,
  itemId: string | null
): Promise<EconomyState> {
  const data = await economyApi('/api/economy/equip', {
    method: 'POST',
    body: { itemType, itemId },
  });
  return stateFromResponse(userId, data);
}

export async function claimEconomyMission(
  userId: string,
  missionId: string
): Promise<{ state: EconomyState; reward: EconomyReward }> {
  const data = await economyApi(
    `/api/economy/missions/${encodeURIComponent(missionId)}/claim`,
    { method: 'POST', body: { idempotencyKey: newIdempotencyKey() } }
  );
  return { state: await stateFromResponse(userId, data), reward: normalizeReward(data) };
}

export async function openEconomyChest(
  userId: string
): Promise<{ state: EconomyState; reward: EconomyReward }> {
  const data = await economyApi('/api/economy/chest/open', {
    method: 'POST',
    body: { idempotencyKey: newIdempotencyKey() },
  });
  return { state: await stateFromResponse(userId, data), reward: normalizeReward(data) };
}

export async function treatEconomyPet(
  userId: string
): Promise<{ state: EconomyState; reward: EconomyReward }> {
  const data = await economyApi('/api/economy/pet/treat', {
    method: 'POST',
    body: { idempotencyKey: newIdempotencyKey() },
  });
  return { state: await stateFromResponse(userId, data), reward: normalizeReward(data) };
}

/* ============================ legacy import (ครั้งเดียว) ============================ */

export interface LegacySnapshot {
  coins: number;
  xp: number;
  ownedSkins: string[];
  ownedFrames: string[];
  powerups: Record<ShopPowerupId, number>;
  ownedAccessories: string[];
  equippedSkin: string;
  equippedFrame: string;
  equippedAccessory: string | null;
  arenaPowerups: Record<PowerUpKey, number>;
  meaningful: boolean;
}

/** อ่านข้อมูลเดิมในเครื่อง ต้องเรียกก่อน sync ค่าเซิร์ฟเวอร์ทับ cache */
export function readLegacySnapshot(userId: string): LegacySnapshot {
  const profile = loadArenaProfile(userId);
  const shop = loadShopState(userId);
  const arenaPowerups = { ...profile.powerUps };
  const meaningful =
    profile.coins !== 90 ||
    profile.xp > 0 ||
    shop.ownedSkins.some((id) => id !== DEFAULT_SKIN_ID) ||
    shop.ownedFrames.some((id) => id !== DEFAULT_FRAME_ID) ||
    shop.powerups.fifty > 0 ||
    shop.powerups.extraTime > 0 ||
    profile.ownedAccessories.length > 0 ||
    arenaPowerups.fiftyFifty !== 2 ||
    arenaPowerups.heartTimeBoost !== 2 ||
    arenaPowerups.hintRadar !== 3;
  return {
    coins: profile.coins,
    xp: profile.xp,
    ownedSkins: shop.ownedSkins,
    ownedFrames: shop.ownedFrames,
    powerups: { ...shop.powerups },
    ownedAccessories: [...profile.ownedAccessories],
    equippedSkin: shop.equippedSkin,
    equippedFrame: shop.equippedFrame,
    equippedAccessory: profile.equippedAccessory,
    arenaPowerups,
    meaningful,
  };
}

export interface EnsureEconomyResult {
  state: EconomyState;
  /** true เมื่อเพิ่งนำเข้าข้อมูลเดิมในเครื่องรอบนี้ */
  importedLegacy: boolean;
  importError?: string;
}

/**
 * ดึงยอดจากเซิร์ฟเวอร์ และถ้ายังไม่เคยนำเข้าข้อมูลเดิม + เครื่องมีข้อมูลเดิมที่มีความหมาย
 * ให้นำเข้าครั้งเดียว (เซิร์ฟเวอร์จำกัดยอดเอง เช่น เหรียญสูงสุด 500)
 */
export async function ensureEconomyWithLegacyImport(
  userId: string
): Promise<EnsureEconomyResult> {
  const legacy = readLegacySnapshot(userId); // ก่อน sync ทับ
  // ถ้าเคย sync จากเซิร์ฟเวอร์แล้ว ค่าในเครื่องคือยอดเซิร์ฟเวอร์ ไม่ใช่ข้อมูลเดิม
  // ห้ามนำเข้าซ้ำ (กันยอดที่ได้จากแมตช์ถูก import เป็น legacy)
  const hadServerCache = loadCachedEconomy(userId) !== null;
  const state = await fetchEconomyMe(userId);
  if (state.legacyImported || hadServerCache || !legacy.meaningful) {
    return { state, importedLegacy: false };
  }
  try {
    const { meaningful: _meaningful, ...payload } = legacy;
    const data = await economyApi('/api/economy/legacy-import', {
      method: 'POST',
      body: payload,
    });
    return { state: await stateFromResponse(userId, data), importedLegacy: true };
  } catch (err) {
    return {
      state,
      importedLegacy: false,
      importError:
        err instanceof Error ? err.message : 'นำเข้าข้อมูลเดิมในเครื่องไม่สำเร็จ',
    };
  }
}
