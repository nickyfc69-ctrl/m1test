/**
 * ร้านค้าเกม (Game Shop) — แคตตาล็อกแสดงผล + cache ของเซิร์ฟเวอร์เท่านั้น
 *
 * กระเป๋าเหรียญ/XP/ไอเทม/ภารกิจเป็น server-authoritative (ดู economyClient.ts)
 * ไฟล์นี้เก็บเฉพาะนิยามสินค้า (ชื่อ/อีโมจิ/สี/ราคา fallback สำหรับแสดงผล)
 * และ load/save cache ที่ sync มาจากเซิร์ฟเวอร์ ห้ามให้/หักเหรียญในเครื่องอีก
 * ฟังก์ชันเดิมที่เคยแก้ยอดในเครื่องถูกปิดเป็น no-op คืนเหตุผลภาษาไทย
 */
import { loadArenaProfile } from './gameArenaEngine';
import { getBangkokDateKey } from './dateUtils';

// ---------------------------------------------------------------------------
// แคตตาล็อก
// ---------------------------------------------------------------------------

export interface SkinDef {
  id: string;
  /** อีโมจิตัวละคร */
  emoji: string;
  nameTh: string;
  /** ราคาเหรียญ (0 = ฟรี/เริ่มต้น) */
  price: number;
  /** คลาส Tailwind ไล่สีพื้นหลังวงกลมตัวละคร เช่น 'bg-gradient-to-br from-sky-400 to-blue-600' */
  gradientClass: string;
}

export interface FrameDef {
  id: string;
  nameTh: string;
  price: number;
  /**
   * คลาส Tailwind สำหรับ "วงแหวน" รอบตัวละคร ใช้กับกล่องครอบทรงกลม
   * เช่น <div className={`rounded-full ${frameClass}`}><div className="rounded-full ...">🐱</div></div>
   * (ไล่สี + padding ทำหน้าที่เป็นความหนาของกรอบ)
   */
  frameClass: string;
}

export const DEFAULT_SKIN_ID = 'skin-cat-student';
export const DEFAULT_FRAME_ID = 'frame-basic';

export const SKINS: SkinDef[] = [
  { id: DEFAULT_SKIN_ID, emoji: '🐱', nameTh: 'เหมียวนักเรียน', price: 0, gradientClass: 'bg-gradient-to-br from-sky-400 to-blue-700' },
  { id: 'skin-owl', emoji: '🦉', nameTh: 'ฮูกจอมปราชญ์', price: 60, gradientClass: 'bg-gradient-to-br from-amber-400 to-orange-600' },
  { id: 'skin-fox', emoji: '🦊', nameTh: 'จิ้งจอกไวปัญญา', price: 80, gradientClass: 'bg-gradient-to-br from-orange-400 to-rose-600' },
  { id: 'skin-panda', emoji: '🐼', nameTh: 'แพนด้านักคิด', price: 100, gradientClass: 'bg-gradient-to-br from-slate-400 to-slate-700' },
  { id: 'skin-rabbit', emoji: '🐰', nameTh: 'กระต่ายสปีดไว', price: 120, gradientClass: 'bg-gradient-to-br from-pink-400 to-fuchsia-600' },
  { id: 'skin-turtle', emoji: '🐢', nameTh: 'เต่าน้อยใจเย็น', price: 150, gradientClass: 'bg-gradient-to-br from-emerald-400 to-teal-700' },
  { id: 'skin-lion', emoji: '🦁', nameTh: 'สิงโตจ้าวสนาม', price: 180, gradientClass: 'bg-gradient-to-br from-yellow-400 to-amber-700' },
  { id: 'skin-dragon', emoji: '🐲', nameTh: 'มังกรน้อยไฟแรง', price: 220, gradientClass: 'bg-gradient-to-br from-red-500 to-rose-800' },
  { id: 'skin-unicorn', emoji: '🦄', nameTh: 'ยูนิคอร์นดาวเด่น', price: 280, gradientClass: 'bg-gradient-to-br from-violet-500 via-fuchsia-500 to-pink-500' },
];

export const FRAMES: FrameDef[] = [
  { id: DEFAULT_FRAME_ID, nameTh: 'กรอบพื้นฐาน', price: 0, frameClass: 'bg-gradient-to-br from-slate-300 to-slate-500 p-1' },
  { id: 'frame-ocean', nameTh: 'กรอบมหาสมุทร', price: 50, frameClass: 'bg-gradient-to-br from-cyan-300 via-sky-500 to-blue-700 p-1' },
  { id: 'frame-forest', nameTh: 'กรอบป่าเขียว', price: 70, frameClass: 'bg-gradient-to-br from-lime-300 via-emerald-500 to-green-700 p-1' },
  { id: 'frame-sunset', nameTh: 'กรอบตะวันตกดิน', price: 90, frameClass: 'bg-gradient-to-br from-amber-300 via-orange-500 to-rose-600 p-1' },
  { id: 'frame-royal', nameTh: 'กรอบม่วงราชวงศ์', price: 120, frameClass: 'bg-gradient-to-br from-violet-400 via-purple-600 to-indigo-800 p-1.5' },
  { id: 'frame-gold', nameTh: 'กรอบทองคำ', price: 160, frameClass: 'bg-gradient-to-br from-yellow-200 via-amber-400 to-yellow-600 p-1.5' },
  { id: 'frame-rainbow', nameTh: 'กรอบสายรุ้ง', price: 200, frameClass: 'bg-gradient-to-br from-rose-400 via-amber-300 via-emerald-400 to-sky-500 p-1.5' },
];

export type ShopPowerupId = 'fifty' | 'extraTime';

/** ราคาไอเทมช่วย (เหรียญ/ชิ้น) */
export const POWERUP_PRICES: Record<ShopPowerupId, number> = {
  fifty: 30,
  extraTime: 25,
};

export const POWERUP_DEFS: Record<
  ShopPowerupId,
  { id: ShopPowerupId; nameTh: string; descriptionTh: string; emoji: string }
> = {
  fifty: {
    id: 'fifty',
    nameTh: 'ตัดตัวเลือก 50:50',
    descriptionTh: 'ตัดตัวเลือกที่ผิดออก 2 ข้อ เหลือให้เลือกระหว่างข้อถูกกับข้อผิดอีก 1 ข้อ',
    emoji: '✂️',
  },
  extraTime: {
    id: 'extraTime',
    nameTh: 'เวลาเพิ่ม +10 วินาที',
    descriptionTh: 'เพิ่มเวลาตอบข้อปัจจุบันอีก 10 วินาที',
    emoji: '⏰',
  },
};

// ---------------------------------------------------------------------------
// ภารกิจรายวัน
// ---------------------------------------------------------------------------

export interface DailyMissionDef {
  id: string;
  label: string;
  metric: 'matches' | 'correct';
  target: number;
  /** เหรียญรางวัลเมื่อกดรับ */
  reward: number;
}

export const DAILY_MISSIONS: DailyMissionDef[] = [
  { id: 'play1', label: 'เล่นแมตช์ใดก็ได้ 1 แมตช์', metric: 'matches', target: 1, reward: 30 },
  { id: 'correct10', label: 'ตอบถูก 10 ข้อวันนี้', metric: 'correct', target: 10, reward: 50 },
  { id: 'play3', label: 'เล่นแมตช์ใดก็ได้ 3 แมตช์', metric: 'matches', target: 3, reward: 60 },
];

// ---------------------------------------------------------------------------
// สถานะร้านค้า
// ---------------------------------------------------------------------------

export interface ShopDailyState {
  /** วันที่ Asia/Bangkok รูปแบบ YYYY-MM-DD */
  date: string;
  matches: number;
  correct: number;
  /** id ภารกิจที่รับรางวัลแล้ววันนี้ */
  claimed: string[];
}

export interface ShopState {
  ownedSkins: string[];
  equippedSkin: string;
  ownedFrames: string[];
  equippedFrame: string;
  powerups: Record<ShopPowerupId, number>;
  daily: ShopDailyState;
}

export interface ShopActionResult {
  ok: boolean;
  /** เหตุผลภาษาไทยเมื่อ ok=false */
  reason?: string;
  state: ShopState;
  /** ยอดเหรียญคงเหลือหลังทำรายการ */
  coins: number;
}

function storageKey(userId: string): string {
  return `smart_m1_game_shop_v1_${userId || 'guest'}`;
}

function freshDaily(): ShopDailyState {
  return { date: getBangkokDateKey(), matches: 0, correct: 0, claimed: [] };
}

export function createDefaultShopState(): ShopState {
  return {
    ownedSkins: [DEFAULT_SKIN_ID],
    equippedSkin: DEFAULT_SKIN_ID,
    ownedFrames: [DEFAULT_FRAME_ID],
    equippedFrame: DEFAULT_FRAME_ID,
    powerups: { fifty: 0, extraTime: 0 },
    daily: freshDaily(),
  };
}

function sanitizeOwned(raw: unknown, catalog: { id: string }[], defaultId: string): string[] {
  const valid = new Set(catalog.map((c) => c.id));
  const owned = Array.isArray(raw)
    ? Array.from(new Set(raw.filter((v): v is string => typeof v === 'string' && valid.has(v))))
    : [];
  if (!owned.includes(defaultId)) owned.unshift(defaultId);
  return owned;
}

function sanitizeCount(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
}

/** โหลดสถานะร้านค้า (ซ่อมค่าเสีย/ย้ายรูปแบบเก่าให้ปลอดภัยเสมอ) */
export function loadShopState(userId: string): ShopState {
  const base = createDefaultShopState();
  if (typeof window === 'undefined') return base;
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<ShopState>;

    const ownedSkins = sanitizeOwned(parsed.ownedSkins, SKINS, DEFAULT_SKIN_ID);
    const ownedFrames = sanitizeOwned(parsed.ownedFrames, FRAMES, DEFAULT_FRAME_ID);
    const equippedSkin =
      typeof parsed.equippedSkin === 'string' && ownedSkins.includes(parsed.equippedSkin)
        ? parsed.equippedSkin
        : DEFAULT_SKIN_ID;
    const equippedFrame =
      typeof parsed.equippedFrame === 'string' && ownedFrames.includes(parsed.equippedFrame)
        ? parsed.equippedFrame
        : DEFAULT_FRAME_ID;

    const today = getBangkokDateKey();
    const parsedDaily = parsed.daily;
    const daily: ShopDailyState =
      parsedDaily && parsedDaily.date === today
        ? {
            date: today,
            matches: sanitizeCount(parsedDaily.matches),
            correct: sanitizeCount(parsedDaily.correct),
            claimed: Array.isArray(parsedDaily.claimed)
              ? parsedDaily.claimed.filter(
                  (id): id is string =>
                    typeof id === 'string' && DAILY_MISSIONS.some((m) => m.id === id)
                )
              : [],
          }
        : freshDaily();

    return {
      ownedSkins,
      equippedSkin,
      ownedFrames,
      equippedFrame,
      powerups: {
        fifty: sanitizeCount(parsed.powerups?.fifty),
        extraTime: sanitizeCount(parsed.powerups?.extraTime),
      },
      daily,
    };
  } catch {
    return base;
  }
}

export function saveShopState(userId: string, state: ShopState): ShopState {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(storageKey(userId), JSON.stringify(state));
    } catch {
      // ignore storage quota
    }
  }
  return state;
}

// ---------------------------------------------------------------------------
// เหรียญ (ใช้โปรไฟล์อารีนาเป็นกระเป๋าเดียวกัน)
// ---------------------------------------------------------------------------

export function getCoinBalance(userId: string): number {
  return loadArenaProfile(userId).coins;
}

/** @deprecated เซิร์ฟเวอร์เป็นผู้ให้เหรียญเท่านั้น ฟังก์ชันนี้ไม่แก้ยอดในเครื่อง คืนยอด cache ปัจจุบัน */
export function grantCoins(userId: string, _amount: number): number {
  return getCoinBalance(userId);
}

const SERVER_ONLY_REASON = 'ต้องทำผ่านเซิร์ฟเวอร์ กรุณาเชื่อมต่ออินเทอร์เน็ตแล้วลองอีกครั้ง';

function serverOnlyResult(userId: string): ShopActionResult {
  return { ok: false, reason: SERVER_ONLY_REASON, state: loadShopState(userId), coins: getCoinBalance(userId) };
}

// ---------------------------------------------------------------------------
// ซื้อ / สวมใส่ / ใช้ไอเทม
// ---------------------------------------------------------------------------

/** @deprecated ซื้อผ่าน economyClient.purchaseEconomyItem เท่านั้น */
export function buySkin(userId: string, _skinId: string): ShopActionResult {
  return serverOnlyResult(userId);
}

/** @deprecated ซื้อผ่าน economyClient.purchaseEconomyItem เท่านั้น */
export function buyFrame(userId: string, _frameId: string): ShopActionResult {
  return serverOnlyResult(userId);
}

/** @deprecated ซื้อผ่าน economyClient.purchaseEconomyItem เท่านั้น */
export function buyPowerup(userId: string, _powerupId: ShopPowerupId): ShopActionResult {
  return serverOnlyResult(userId);
}

/** @deprecated สวมใส่ผ่าน economyClient.equipEconomyItem เท่านั้น คืน cache ปัจจุบัน */
export function equipSkin(userId: string, _skinId: string): ShopState {
  return loadShopState(userId);
}

/** @deprecated สวมใส่ผ่าน economyClient.equipEconomyItem เท่านั้น คืน cache ปัจจุบัน */
export function equipFrame(userId: string, _frameId: string): ShopState {
  return loadShopState(userId);
}

/** @deprecated เซิร์ฟเวอร์หักไอเทมเองเมื่อใช้ในแมตช์ ฟังก์ชันนี้ไม่แก้ cache คืน false เสมอ */
export function consumePowerup(_userId: string, _powerupId: ShopPowerupId): boolean {
  return false;
}

export interface EquippedAvatar {
  emoji: string;
  /** คลาสกรอบวงแหวน (ใช้กับกล่องครอบทรงกลม) */
  frameClass: string;
  /** คลาสไล่สีพื้นหลังตัวละคร */
  gradientClass: string;
  /** ชื่อสกินที่สวมอยู่ */
  label: string;
  skinId: string;
  frameId: string;
}

export function getEquippedAvatar(userId: string): EquippedAvatar {
  const state = loadShopState(userId);
  const skin = SKINS.find((s) => s.id === state.equippedSkin) ?? SKINS[0];
  const frame = FRAMES.find((f) => f.id === state.equippedFrame) ?? FRAMES[0];
  return {
    emoji: skin.emoji,
    frameClass: frame.frameClass,
    gradientClass: skin.gradientClass,
    label: skin.nameTh,
    skinId: skin.id,
    frameId: frame.id,
  };
}

// ---------------------------------------------------------------------------
// ความคืบหน้าภารกิจรายวัน
// ---------------------------------------------------------------------------

/** @deprecated เซิร์ฟเวอร์บันทึกความคืบหน้าภารกิจจากแมตช์จริงเอง ไม่บันทึกในเครื่อง */
export function recordDailyProgress(
  userId: string,
  _progress: { matches?: number; correct?: number }
): ShopState {
  return loadShopState(userId);
}

export function getMissionProgress(state: ShopState, mission: DailyMissionDef): number {
  return mission.metric === 'matches' ? state.daily.matches : state.daily.correct;
}

/** @deprecated รับรางวัลผ่าน economyClient.claimEconomyMission เท่านั้น */
export function claimDailyMission(userId: string, _missionId: string): ShopActionResult {
  return serverOnlyResult(userId);
}
