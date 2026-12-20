import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  Check,
  Coins,
  Gift,
  Lock,
  LogOut,
  ShoppingBag,
  Sparkles,
  Target,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { firebaseAuth } from '../../lib/firebaseClient';
import {
  DAILY_MISSIONS,
  FRAMES,
  POWERUP_DEFS,
  POWERUP_PRICES,
  SKINS,
  ShopPowerupId,
  ShopState,
  buyFrame,
  buyPowerup,
  buySkin,
  claimDailyMission,
  equipFrame,
  equipSkin,
  getCoinBalance,
  getEquippedAvatar,
  getMissionProgress,
  loadShopState,
} from '../../lib/gameShop';
import {
  isGameSoundEnabled,
  playClickSound,
  playCoinCollect,
  playWrongBuzz,
  setGameSoundEnabled,
} from '../../lib/gameSoundFx';

type ShopTab = 'skins' | 'frames' | 'powerups' | 'missions';

const TABS: { key: ShopTab; label: string }[] = [
  { key: 'skins', label: 'สกินตัวละคร' },
  { key: 'frames', label: 'กรอบรูป' },
  { key: 'powerups', label: 'ไอเทมช่วย' },
  { key: 'missions', label: 'ภารกิจรายวัน' },
];

interface Feedback {
  kind: 'success' | 'error';
  text: string;
}

export function ShopPanel({
  studentName,
  onExit,
}: {
  studentName: string;
  onExit: () => void;
}) {
  const [userId, setUserId] = useState<string>(() => firebaseAuth.currentUser?.uid ?? 'guest');
  const [shop, setShop] = useState<ShopState>(() => loadShopState(userId));
  const [coins, setCoins] = useState<number>(() => getCoinBalance(userId));
  const [tab, setTab] = useState<ShopTab>('skins');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [soundOn, setSoundOn] = useState<boolean>(() => isGameSoundEnabled());

  // ถ้า Firebase auth โหลดเสร็จหลังเปิดหน้า ให้สลับไปใช้ข้อมูลของผู้ใช้จริง
  useEffect(() => {
    const unsub = onAuthStateChanged(firebaseAuth, (user) => {
      setUserId(user?.uid ?? 'guest');
    });
    return unsub;
  }, []);

  useEffect(() => {
    setShop(loadShopState(userId));
    setCoins(getCoinBalance(userId));
  }, [userId]);

  const avatar = useMemo(() => getEquippedAvatar(userId), [userId, shop]);

  const showFeedback = (next: Feedback) => setFeedback(next);

  const handleBuySkin = (skinId: string, nameTh: string) => {
    const result = buySkin(userId, skinId);
    setShop(result.state);
    setCoins(result.coins);
    if (result.ok) {
      playCoinCollect();
      showFeedback({ kind: 'success', text: `ซื้อและสวมสกิน “${nameTh}” เรียบร้อยแล้ว!` });
    } else {
      playWrongBuzz();
      showFeedback({ kind: 'error', text: result.reason ?? 'ซื้อไม่สำเร็จ' });
    }
  };

  const handleBuyFrame = (frameId: string, nameTh: string) => {
    const result = buyFrame(userId, frameId);
    setShop(result.state);
    setCoins(result.coins);
    if (result.ok) {
      playCoinCollect();
      showFeedback({ kind: 'success', text: `ซื้อและสวมกรอบ “${nameTh}” เรียบร้อยแล้ว!` });
    } else {
      playWrongBuzz();
      showFeedback({ kind: 'error', text: result.reason ?? 'ซื้อไม่สำเร็จ' });
    }
  };

  const handleBuyPowerup = (powerupId: ShopPowerupId) => {
    const result = buyPowerup(userId, powerupId);
    setShop(result.state);
    setCoins(result.coins);
    if (result.ok) {
      playCoinCollect();
      showFeedback({
        kind: 'success',
        text: `ซื้อ “${POWERUP_DEFS[powerupId].nameTh}” แล้ว ตอนนี้มี ${result.state.powerups[powerupId]} ชิ้น`,
      });
    } else {
      playWrongBuzz();
      showFeedback({ kind: 'error', text: result.reason ?? 'ซื้อไม่สำเร็จ' });
    }
  };

  const handleClaim = (missionId: string, reward: number) => {
    const result = claimDailyMission(userId, missionId);
    setShop(result.state);
    setCoins(result.coins);
    if (result.ok) {
      playCoinCollect();
      showFeedback({ kind: 'success', text: `รับรางวัลภารกิจ +${reward} เหรียญเรียบร้อยแล้ว!` });
    } else {
      playWrongBuzz();
      showFeedback({ kind: 'error', text: result.reason ?? 'รับรางวัลไม่สำเร็จ' });
    }
  };

  const toggleSound = () => {
    const next = !soundOn;
    setGameSoundEnabled(next);
    setSoundOn(next);
    if (next) playClickSound();
  };

  const priceButton = (price: number, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      disabled={coins < price}
      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#0d406c] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
    >
      {coins < price ? <Lock className="h-3.5 w-3.5" /> : <Coins className="h-3.5 w-3.5" />}
      {price} เหรียญ
    </button>
  );

  const equippedBadge = (
    <span className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-emerald-100 px-3 py-2 text-xs font-bold text-emerald-700">
      <Check className="h-3.5 w-3.5" /> กำลังใช้อยู่
    </span>
  );

  const equipButton = (onClick: () => void) => (
    <button
      type="button"
      onClick={() => {
        playClickSound();
        onClick();
      }}
      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#0F4C81] bg-white px-3 py-2 text-xs font-bold text-[#0F4C81] transition-colors hover:bg-sky-50"
    >
      <Sparkles className="h-3.5 w-3.5" /> สวมใส่
    </button>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* หัวร้านค้า */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-slate-100 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className={`rounded-full ${avatar.frameClass}`}>
              <div
                className={`flex h-14 w-14 items-center justify-center rounded-full text-3xl ${avatar.gradientClass}`}
                aria-label={avatar.label}
              >
                {avatar.emoji}
              </div>
            </div>
            <div>
              <h2 className="flex items-center gap-2 text-lg font-bold leading-tight">
                <ShoppingBag className="h-5 w-5 text-amber-300" /> ร้านค้าเกม
              </h2>
              <p className="text-xs text-slate-400">
                {studentName} · สกินปัจจุบัน: {avatar.label}
              </p>
              <p className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-amber-400/15 px-2.5 py-0.5 text-sm font-bold text-amber-300">
                <Coins className="h-4 w-4" />
                <span key={coins} className="game-count-up tabular-nums">
                  {coins.toLocaleString('th-TH')}
                </span>{' '}
                เหรียญ
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleSound}
              aria-label={soundOn ? 'ปิดเสียงเกม' : 'เปิดเสียงเกม'}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700"
            >
              {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              {soundOn ? 'เสียงเปิด' : 'เสียงปิด'}
            </button>
            <button
              type="button"
              onClick={onExit}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700"
            >
              <LogOut className="h-4 w-4" /> ออกจากร้านค้า
            </button>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`game-pop rounded-xl border px-4 py-3 text-sm font-medium ${
            feedback.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : 'border-rose-200 bg-rose-50 text-rose-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* แท็บหมวดสินค้า */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="หมวดร้านค้า">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => {
              playClickSound();
              setTab(t.key);
            }}
            className={`min-h-[40px] rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
              tab === t.key
                ? 'bg-[#0F4C81] text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'skins' && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {SKINS.map((skin) => {
            const owned = shop.ownedSkins.includes(skin.id);
            const equipped = shop.equippedSkin === skin.id;
            return (
              <div
                key={skin.id}
                className={`flex flex-col items-center gap-2 rounded-2xl border bg-white p-4 text-center ${
                  equipped ? 'border-emerald-300 ring-2 ring-emerald-100' : 'border-slate-200'
                }`}
              >
                <div
                  className={`flex h-16 w-16 items-center justify-center rounded-full text-4xl ${skin.gradientClass}`}
                >
                  {skin.emoji}
                </div>
                <p className="text-sm font-bold text-slate-900">{skin.nameTh}</p>
                {equipped
                  ? equippedBadge
                  : owned
                    ? equipButton(() => setShop(equipSkin(userId, skin.id)))
                    : priceButton(skin.price, () => handleBuySkin(skin.id, skin.nameTh))}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'frames' && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {FRAMES.map((frame) => {
            const owned = shop.ownedFrames.includes(frame.id);
            const equipped = shop.equippedFrame === frame.id;
            return (
              <div
                key={frame.id}
                className={`flex flex-col items-center gap-2 rounded-2xl border bg-white p-4 text-center ${
                  equipped ? 'border-emerald-300 ring-2 ring-emerald-100' : 'border-slate-200'
                }`}
              >
                <div className={`rounded-full ${frame.frameClass}`}>
                  <div
                    className={`flex h-16 w-16 items-center justify-center rounded-full text-4xl ${avatar.gradientClass}`}
                  >
                    {avatar.emoji}
                  </div>
                </div>
                <p className="text-sm font-bold text-slate-900">{frame.nameTh}</p>
                {equipped
                  ? equippedBadge
                  : owned
                    ? equipButton(() => setShop(equipFrame(userId, frame.id)))
                    : priceButton(frame.price, () => handleBuyFrame(frame.id, frame.nameTh))}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'powerups' && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {(Object.keys(POWERUP_DEFS) as ShopPowerupId[]).map((id) => {
            const def = POWERUP_DEFS[id];
            return (
              <div
                key={id}
                className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold text-slate-900">
                    <span className="mr-1.5 text-xl">{def.emoji}</span>
                    {def.nameTh}
                  </p>
                  <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-bold text-sky-700">
                    มีอยู่ {shop.powerups[id]} ชิ้น
                  </span>
                </div>
                <p className="flex-1 text-sm text-slate-500">{def.descriptionTh}</p>
                {priceButton(POWERUP_PRICES[id], () => handleBuyPowerup(id))}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'missions' && (
        <div className="space-y-3">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-600">
            <Target className="h-4 w-4 text-[#0F4C81]" />
            ภารกิจของวันนี้ ทำครบแล้วกดรับเหรียญได้เลย (รีเซ็ตทุกวันเวลาไทย)
          </p>
          {DAILY_MISSIONS.map((mission) => {
            const progress = Math.min(getMissionProgress(shop, mission), mission.target);
            const done = progress >= mission.target;
            const claimed = shop.daily.claimed.includes(mission.id);
            const pct = Math.round((progress / mission.target) * 100);
            return (
              <div key={mission.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-slate-900">{mission.label}</p>
                  <span className="inline-flex items-center gap-1 text-sm font-bold text-amber-600">
                    <Coins className="h-4 w-4" /> +{mission.reward} เหรียญ
                  </span>
                </div>
                <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all ${done ? 'bg-emerald-500' : 'bg-sky-500'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-slate-500 tabular-nums">
                    ความคืบหน้า {progress}/{mission.target}
                  </p>
                  {claimed ? (
                    <span className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-500">
                      <Check className="h-3.5 w-3.5" /> รับรางวัลแล้ว
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={!done}
                      onClick={() => handleClaim(mission.id, mission.reward)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-amber-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                    >
                      <Gift className="h-3.5 w-3.5" /> รับรางวัล
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
