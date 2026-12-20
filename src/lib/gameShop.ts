/**
 * ร้านค้าเกม (Game Shop) — สกินตัวละคร / กรอบรูป / ไอเทมช่วย / ภารกิจรายวัน
 *
 * เหรียญใช้ร่วมกับโปรไฟล์อารีนา (gameArenaEngine): เริ่ม 90 เหรียญ
 * ตอบถูกได้ราว +8–12 เหรียญ/ข้อ ราคาจึงตั้งให้ซื้อไอเทมช่วยได้ตั้งแต่ต้น
 * ส่วนสกิน/กรอบระดับสูงต้องสะสมจากการเล่นหลายแมตช์
 *
 * สถานะร้านค้าเก็บแยกใน localStorage คีย์ smart_m1_game_shop_v1_{userId}
 * โหลดแบบปลอดภัย: ค่าที่เสีย/ไม่รู้จักจะถูกแทนด้วยค่าเริ่มต้นเสมอ
 */
import { loadArenaProfile, saveArenaProfile } from './gameArenaEngine';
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

/** เพิ่มเหรียญเข้าโปรไฟล์อารีนา คืนยอดคงเหลือใหม่ */
export function grantCoins(userId: string, amount: number): number {
  const profile = loadArenaProfile(userId);
  const coins = Math.max(0, profile.coins + Math.floor(amount));
  saveArenaProfile(userId, { ...profile, coins });
  return coins;
}

function spendCoins(userId: string, amount: number): { ok: boolean; coins: number } {
  const profile = loadArenaProfile(userId);
  if (profile.coins < amount) return { ok: false, coins: profile.coins };
  const coins = profile.coins - amount;
  saveArenaProfile(userId, { ...profile, coins });
  return { ok: true, coins };
}

// ---------------------------------------------------------------------------
// ซื้อ / สวมใส่ / ใช้ไอเทม
// ---------------------------------------------------------------------------

export function buySkin(userId: string, skinId: string): ShopActionResult {
  const state = loadShopState(userId);
  const skin = SKINS.find((s) => s.id === skinId);
  if (!skin) return { ok: false, reason: 'ไม่พบสกินนี้ในร้านค้า', state, coins: getCoinBalance(userId) };
  if (state.ownedSkins.includes(skinId)) {
    return { ok: false, reason: 'มีสกินนี้อยู่แล้ว', state, coins: getCoinBalance(userId) };
  }
  const paid = spendCoins(userId, skin.price);
  if (!paid.ok) {
    return {
      ok: false,
      reason: `เหรียญไม่พอ ต้องใช้ ${skin.price} เหรียญ (มีอยู่ ${paid.coins} เหรียญ)`,
      state,
      coins: paid.coins,
    };
  }
  const next: ShopState = {
    ...state,
    ownedSkins: [...state.ownedSkins, skinId],
    equippedSkin: skinId,
  };
  saveShopState(userId, next);
  return { ok: true, state: next, coins: paid.coins };
}

export function buyFrame(userId: string, frameId: string): ShopActionResult {
  const state = loadShopState(userId);
  const frame = FRAMES.find((f) => f.id === frameId);
  if (!frame) return { ok: false, reason: 'ไม่พบกรอบรูปนี้ในร้านค้า', state, coins: getCoinBalance(userId) };
  if (state.ownedFrames.includes(frameId)) {
    return { ok: false, reason: 'มีกรอบรูปนี้อยู่แล้ว', state, coins: getCoinBalance(userId) };
  }
  const paid = spendCoins(userId, frame.price);
  if (!paid.ok) {
    return {
      ok: false,
      reason: `เหรียญไม่พอ ต้องใช้ ${frame.price} เหรียญ (มีอยู่ ${paid.coins} เหรียญ)`,
      state,
      coins: paid.coins,
    };
  }
  const next: ShopState = {
    ...state,
    ownedFrames: [...state.ownedFrames, frameId],
    equippedFrame: frameId,
  };
  saveShopState(userId, next);
  return { ok: true, state: next, coins: paid.coins };
}

export function buyPowerup(userId: string, powerupId: ShopPowerupId): ShopActionResult {
  const state = loadShopState(userId);
  const price = POWERUP_PRICES[powerupId];
  if (price === undefined) {
    return { ok: false, reason: 'ไม่พบไอเทมนี้ในร้านค้า', state, coins: getCoinBalance(userId) };
  }
  const paid = spendCoins(userId, price);
  if (!paid.ok) {
    return {
      ok: false,
      reason: `เหรียญไม่พอ ต้องใช้ ${price} เหรียญ (มีอยู่ ${paid.coins} เหรียญ)`,
      state,
      coins: paid.coins,
    };
  }
  const next: ShopState = {
    ...state,
    powerups: { ...state.powerups, [powerupId]: state.powerups[powerupId] + 1 },
  };
  saveShopState(userId, next);
  return { ok: true, state: next, coins: paid.coins };
}

/** สวมสกินที่มีอยู่แล้ว (ถ้ายังไม่มี จะไม่เปลี่ยนอะไร) คืนสถานะล่าสุด */
export function equipSkin(userId: string, skinId: string): ShopState {
  const state = loadShopState(userId);
  if (!state.ownedSkins.includes(skinId)) return state;
  const next = { ...state, equippedSkin: skinId };
  return saveShopState(userId, next);
}

/** สวมกรอบรูปที่มีอยู่แล้ว (ถ้ายังไม่มี จะไม่เปลี่ยนอะไร) คืนสถานะล่าสุด */
export function equipFrame(userId: string, frameId: string): ShopState {
  const state = loadShopState(userId);
  if (!state.ownedFrames.includes(frameId)) return state;
  const next = { ...state, equippedFrame: frameId };
  return saveShopState(userId, next);
}

/** ใช้ไอเทมช่วย 1 ชิ้น คืน true เมื่อหักสำเร็จ (มีของพอ) */
export function consumePowerup(userId: string, powerupId: ShopPowerupId): boolean {
  const state = loadShopState(userId);
  if (state.powerups[powerupId] <= 0) return false;
  saveShopState(userId, {
    ...state,
    powerups: { ...state.powerups, [powerupId]: state.powerups[powerupId] - 1 },
  });
  return true;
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

/** บันทึกความคืบหน้าวันนี้ (รีเซ็ตอัตโนมัติเมื่อขึ้นวันใหม่เวลาไทย) คืนสถานะล่าสุด */
export function recordDailyProgress(
  userId: string,
  progress: { matches?: number; correct?: number }
): ShopState {
  const state = loadShopState(userId); // load จะรีเซ็ต daily ให้แล้วถ้าเป็นวันใหม่
  const next: ShopState = {
    ...state,
    daily: {
      ...state.daily,
      matches: state.daily.matches + Math.max(0, Math.floor(progress.matches ?? 0)),
      correct: state.daily.correct + Math.max(0, Math.floor(progress.correct ?? 0)),
    },
  };
  return saveShopState(userId, next);
}

export function getMissionProgress(state: ShopState, mission: DailyMissionDef): number {
  return mission.metric === 'matches' ? state.daily.matches : state.daily.correct;
}

/** รับรางวัลภารกิจรายวัน (รับได้ครั้งเดียวต่อวัน) เหรียญเข้ากระเป๋าอารีนา */
export function claimDailyMission(userId: string, missionId: string): ShopActionResult {
  const state = loadShopState(userId);
  const mission = DAILY_MISSIONS.find((m) => m.id === missionId);
  if (!mission) {
    return { ok: false, reason: 'ไม่พบภารกิจนี้', state, coins: getCoinBalance(userId) };
  }
  if (state.daily.claimed.includes(missionId)) {
    return { ok: false, reason: 'รับรางวัลภารกิจนี้ไปแล้ววันนี้', state, coins: getCoinBalance(userId) };
  }
  if (getMissionProgress(state, mission) < mission.target) {
    return { ok: false, reason: 'ยังทำภารกิจไม่ครบ', state, coins: getCoinBalance(userId) };
  }
  const next: ShopState = {
    ...state,
    daily: { ...state.daily, claimed: [...state.daily.claimed, missionId] },
  };
  saveShopState(userId, next);
  const coins = grantCoins(userId, mission.reward);
  return { ok: true, state: next, coins };
}
