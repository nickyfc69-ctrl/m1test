import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  Check,
  Coins,
  Gift,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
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
  getCoinBalance,
  getEquippedAvatar,
  getMissionProgress,
  loadShopState,
} from '../../lib/gameShop';
import {
  ECONOMY_OFFLINE_MESSAGE,
  EconomyState,
  catalogPrice,
  claimEconomyMission,
  ensureEconomyWithLegacyImport,
  equipEconomyItem,
  isEconomyOfflineError,
  loadCachedEconomy,
  purchaseEconomyItem,
} from '../../lib/economyClient';
import {
  playClickSound,
  playCoinCollect,
  playPurchaseSound,
  playWrongBuzz,
} from '../../lib/gameSoundFx';
import GameSoundToggle from './GameSoundToggle';

/**
 * ร้านค้าเกมแบบ server-authoritative: ซื้อ/สวมใส่/รับรางวัลภารกิจผ่าน API เท่านั้น
 * ค่าในเครื่องเป็น display cache ล่าสุดจากเซิร์ฟเวอร์ ออฟไลน์ซื้อ/รับรางวัลไม่ได้
 */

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
  const [economy, setEconomy] = useState<EconomyState | null>(() => loadCachedEconomy(userId));
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<ShopTab>('skins');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const refreshSeqRef = useRef(0);

  useEffect(() => {
    const unsub = onAuthStateChanged(firebaseAuth, (user) => {
      setUserId(user?.uid ?? 'guest');
    });
    return unsub;
  }, []);

  const applyEconomy = useCallback(
    (state: EconomyState) => {
      setEconomy(state);
      setShop(loadShopState(userId));
      setCoins(state.wallet.coins);
      setOffline(false);
    },
    [userId]
  );

  const refreshEconomy = useCallback(async () => {
    if (userId === 'guest' || !firebaseAuth.currentUser) {
      setOffline(true);
      setEconomy(loadCachedEconomy(userId));
      setShop(loadShopState(userId));
      setCoins(getCoinBalance(userId));
      return;
    }
    const seq = ++refreshSeqRef.current;
    try {
      const result = await ensureEconomyWithLegacyImport(userId);
      if (seq !== refreshSeqRef.current) return;
      applyEconomy(result.state);
      if (result.importedLegacy) {
        setFeedback({
          kind: 'success',
          text: 'นำเข้าข้อมูลเดิมในเครื่องเข้าเซิร์ฟเวอร์แล้ว (เหรียญนำเข้าสูงสุด 500 เหรียญตามกติกาเซิร์ฟเวอร์)',
        });
      } else if (result.importError) {
        setFeedback({ kind: 'error', text: result.importError });
      }
    } catch {
      if (seq !== refreshSeqRef.current) return;
      setOffline(true);
      setEconomy(loadCachedEconomy(userId));
      setShop(loadShopState(userId));
      setCoins(getCoinBalance(userId));
    }
  }, [userId, applyEconomy]);

  useEffect(() => {
    void refreshEconomy();
  }, [refreshEconomy]);

  const avatar = useMemo(() => getEquippedAvatar(userId), [userId, shop]);

  const runAction = async (
    busyKey: string,
    action: () => Promise<EconomyState>,
    successText: string | ((state: EconomyState) => string)
  ) => {
    if (offline || busy) return;
    setBusy(busyKey);
    try {
      const state = await action();
      applyEconomy(state);
      playPurchaseSound();
      setFeedback({
        kind: 'success',
        text: typeof successText === 'function' ? successText(state) : successText,
      });
    } catch (err) {
      playWrongBuzz();
      if (isEconomyOfflineError(err)) setOffline(true);
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'ทำรายการไม่สำเร็จ กรุณาลองอีกครั้ง',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleBuySkin = (skinId: string, nameTh: string) =>
    void runAction(
      `skin-${skinId}`,
      () => purchaseEconomyItem(userId, 'skin', skinId),
      `ซื้อสกิน “${nameTh}” เรียบร้อยแล้ว! กดสวมใส่ได้เลย`
    );

  const handleBuyFrame = (frameId: string, nameTh: string) =>
    void runAction(
      `frame-${frameId}`,
      () => purchaseEconomyItem(userId, 'frame', frameId),
      `ซื้อกรอบ “${nameTh}” เรียบร้อยแล้ว! กดสวมใส่ได้เลย`
    );

  const handleBuyPowerup = (powerupId: ShopPowerupId) =>
    void runAction(
      `powerup-${powerupId}`,
      () => purchaseEconomyItem(userId, 'powerup', powerupId),
      (state) =>
        `ซื้อ “${POWERUP_DEFS[powerupId].nameTh}” แล้ว ตอนนี้มี ${state.inventory.powerups[powerupId]} ชิ้น`
    );

  const handleEquip = (itemType: 'skin' | 'frame', itemId: string, nameTh: string) =>
    void runAction(
      `equip-${itemType}-${itemId}`,
      () => equipEconomyItem(userId, itemType, itemId),
      `สวมใส่ “${nameTh}” เรียบร้อยแล้ว!`
    );

  const handleClaim = (missionId: string, reward: number) => {
    if (offline || busy) return;
    setBusy(`mission-${missionId}`);
    void (async () => {
      try {
        const { state, reward: granted } = await claimEconomyMission(userId, missionId);
        applyEconomy(state);
        playCoinCollect();
        const coinsGranted = granted.coinsAwarded > 0 ? granted.coinsAwarded : reward;
        setFeedback({
          kind: 'success',
          text: `รับรางวัลภารกิจ +${coinsGranted} เหรียญเรียบร้อยแล้ว!`,
        });
      } catch (err) {
        playWrongBuzz();
        if (isEconomyOfflineError(err)) setOffline(true);
        setFeedback({
          kind: 'error',
          text: err instanceof Error ? err.message : 'รับรางวัลไม่สำเร็จ กรุณาลองอีกครั้ง',
        });
      } finally {
        setBusy(null);
      }
    })();
  };


  const skinPrice = (id: string, fallback: number) =>
    catalogPrice(economy, ['skins', 'skin'], id) ?? fallback;
  const framePrice = (id: string, fallback: number) =>
    catalogPrice(economy, ['frames', 'frame'], id) ?? fallback;
  const powerupPrice = (id: ShopPowerupId) =>
    catalogPrice(economy, ['powerups', 'powerup'], id) ?? POWERUP_PRICES[id];

  const priceButton = (price: number, busyKey: string, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      disabled={offline || busy !== null || coins < price}
      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#0d406c] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
    >
      {busy === busyKey ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : coins < price ? (
        <Lock className="h-3.5 w-3.5" />
      ) : (
        <Coins className="h-3.5 w-3.5" />
      )}
      {price} เหรียญ
    </button>
  );

  const equippedBadge = (
    <span className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-emerald-100 px-3 py-2 text-xs font-bold text-emerald-700">
      <Check className="h-3.5 w-3.5" /> กำลังใช้อยู่
    </span>
  );

  const equipButton = (busyKey: string, onClick: () => void) => (
    <button
      type="button"
      disabled={offline || busy !== null}
      onClick={() => {
        playClickSound();
        onClick();
      }}
      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#0F4C81] bg-white px-3 py-2 text-xs font-bold text-[#0F4C81] transition-colors hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {busy === busyKey ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <Sparkles className="h-3.5 w-3.5" />
      )}{' '}
      สวมใส่
    </button>
  );

  // ภารกิจจากเซิร์ฟเวอร์เป็นหลัก ถ้าไม่มี (ออฟไลน์/ไม่มี cache) ใช้แคตตาล็อกเดิมแสดงอย่างเดียว
  const missions =
    economy && economy.missions.length > 0
      ? economy.missions.map((m) => ({
          id: m.id,
          label: m.label,
          target: m.target,
          progress: Math.min(m.progress, m.target),
          reward: m.reward,
          claimed: m.claimed,
          claimable: m.claimable,
        }))
      : DAILY_MISSIONS.map((m) => {
          const progress = Math.min(getMissionProgress(shop, m), m.target);
          const claimed = shop.daily.claimed.includes(m.id);
          return {
            id: m.id,
            label: m.label,
            target: m.target,
            progress,
            reward: m.reward,
            claimed,
            claimable: !claimed && progress >= m.target,
          };
        });

  const caps = economy?.caps;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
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
              {caps && (
                <p className="mt-1 text-[11px] font-medium text-slate-400 tabular-nums">
                  เหรียญวันนี้ {caps.coinsEarnedToday}/{caps.coinDailyCap} · XP วันนี้{' '}
                  {caps.xpEarnedToday}/{caps.xpDailyCap}
                  {caps.coinsEarnedToday >= caps.coinDailyCap
                    ? ' · เหรียญวันนี้ครบเพดานแล้ว กลับมาสะสมใหม่พรุ่งนี้'
                    : ''}
                  {caps.xpEarnedToday >= caps.xpDailyCap
                    ? ' · XP วันนี้ครบเพดานแล้ว'
                    : ''}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void refreshEconomy()}
              aria-label="รีเฟรชยอดจากเซิร์ฟเวอร์"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700"
            >
              <RefreshCw className="h-4 w-4" /> รีเฟรชยอด
            </button>
            <GameSoundToggle />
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

      {offline && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800"
        >
          {ECONOMY_OFFLINE_MESSAGE}
        </div>
      )}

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
            const price = skinPrice(skin.id, skin.price);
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
                    ? equipButton(`equip-skin-${skin.id}`, () =>
                        handleEquip('skin', skin.id, skin.nameTh)
                      )
                    : priceButton(price, `skin-${skin.id}`, () =>
                        handleBuySkin(skin.id, skin.nameTh)
                      )}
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
            const price = framePrice(frame.id, frame.price);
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
                    ? equipButton(`equip-frame-${frame.id}`, () =>
                        handleEquip('frame', frame.id, frame.nameTh)
                      )
                    : priceButton(price, `frame-${frame.id}`, () =>
                        handleBuyFrame(frame.id, frame.nameTh)
                      )}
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
                <p className="text-xs text-slate-400">
                  ใช้ในแมตช์เซิร์ฟเวอร์ เซิร์ฟเวอร์จะหักไอเทมให้เองเมื่อใช้สำเร็จ
                </p>
                {priceButton(powerupPrice(id), `powerup-${id}`, () => handleBuyPowerup(id))}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'missions' && (
        <div className="space-y-3">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-600">
            <Target className="h-4 w-4 text-[#0F4C81]" />
            ภารกิจของวันนี้จากเซิร์ฟเวอร์ ทำครบแล้วกดรับเหรียญได้เลย (รีเซ็ตทุกวันเวลาไทย)
          </p>
          {caps && (
            <p className="text-xs font-medium text-slate-500 tabular-nums">
              เพดานรางวัลวันนี้: เหรียญ {caps.coinsEarnedToday}/{caps.coinDailyCap} · XP{' '}
              {caps.xpEarnedToday}/{caps.xpDailyCap}
            </p>
          )}
          {missions.map((mission) => {
            const done = mission.progress >= mission.target;
            const pct = Math.round((mission.progress / mission.target) * 100);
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
                    ความคืบหน้า {mission.progress}/{mission.target}
                  </p>
                  {mission.claimed ? (
                    <span className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-500">
                      <Check className="h-3.5 w-3.5" /> รับรางวัลแล้ว
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={offline || busy !== null || !mission.claimable}
                      onClick={() => handleClaim(mission.id, mission.reward)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-amber-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                    >
                      {busy === `mission-${mission.id}` ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Gift className="h-3.5 w-3.5" />
                      )}{' '}
                      รับรางวัล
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
