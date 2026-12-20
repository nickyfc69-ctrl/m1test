import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Coins,
  Flame,
  RotateCcw,
  Shield,
  Timer,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { BOMB_DEFUSAL_IMAGE_SRC } from '../../lib/gameArenaEngine';
import { CoinBreakdownItem } from '../../lib/activityMonitorClient';
import { fetchBombStatements, BombStatement } from '../../lib/practiceGameClient';
import { QuestionIllustration } from '../QuestionIllustration';
import {
  playCorrectChime,
  playPowerUpSound,
  playTickUrgent,
  playVictoryFanfare,
  playWrongBuzz,
  playDefuseFailSound,
  playDefuseSuccessSound,
  playMatchStartSound,
  playStreakSound,
  playTimeoutSound,
} from '../../lib/gameSoundFx';

export type { BombDeckKey } from '../../lib/practiceGameClient';
import type { BombDeckKey } from '../../lib/practiceGameClient';

export interface BombDefusalResult {
  deckKey: BombDeckKey;
  deckTitleTh: string;
  defusedCount: number;
  totalAttempted: number;
  maxCombo: number;
  wavesCleared: number;
  speedDefuses: number;
  activeSec: number;
  coinsEarned: number;
  xpEarned: number;
  coinBreakdown: CoinBreakdownItem[];
}

interface BombDefusalGameProps {
  initialDeck: BombDeckKey;
  bestBombScore: number;
  onComplete: (result: BombDefusalResult) => void;
  onExit: () => void;
}

export const BOMB_DECK_META: Array<{
  key: BombDeckKey;
  titleTh: string;
  subtitleTh: string;
}> = [
  {
    key: 'all',
    titleTh: 'รวมมิตร O-NET ป.6',
    subtitleTh: 'คลังข้อสอบหลักครบ 6 วิชา ไม่ซ้ำจนกว่าจะหมดคลัง',
  },
  {
    key: 'math',
    titleTh: 'คณิตศาสตร์ & สูตรเรขาคณิต',
    subtitleTh: 'จากคลังข้อสอบหลัก ไม่ซ้ำจนกว่าจะหมดคลัง',
  },
  {
    key: 'science',
    titleTh: 'วิทยาศาสตร์ ป.6',
    subtitleTh: 'จากคลังข้อสอบหลัก ไม่ซ้ำจนกว่าจะหมดคลัง',
  },
  {
    key: 'lang',
    titleTh: 'ภาษาไทย & ภาษาอังกฤษ',
    subtitleTh: 'ไทย + อังกฤษจากคลังข้อสอบหลัก ไม่ซ้ำจนกว่าจะหมดคลัง',
  },
];


const MAX_SHIELDS = 3;

function getFuseDurationForBomb(bombNumber: number): number {
  // Starts at 12s, scales gradually down to 6.5s for escalating tension
  return Math.max(6.5, Number((12 - Math.floor((bombNumber - 1) / 3) * 0.8).toFixed(1)));
}

const BATCH_SIZE = 30;
const PREFETCH_WHEN_REMAINING = 10;

export const BombDefusalGame: React.FC<BombDefusalGameProps> = ({
  initialDeck,
  bestBombScore,
  onComplete,
  onExit,
}) => {
  const [deckKey, setDeckKey] = useState<BombDeckKey>(initialDeck);
  const [gameState, setGameState] = useState<'LOADING' | 'PLAYING' | 'GAME_OVER' | 'ERROR'>('LOADING');
  const [queue, setQueue] = useState<BombStatement[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cycleNotice, setCycleNotice] = useState<string | null>(null);
  const [poolInfo, setPoolInfo] = useState<{ poolSize: number; seenInCycle: number } | null>(null);
  const [qIdx, setQIdx] = useState(0);
  const [shields, setShields] = useState(MAX_SHIELDS);
  const [defusedCount, setDefusedCount] = useState(0);
  const [attemptedCount, setAttemptedCount] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [speedDefuses, setSpeedDefuses] = useState(0);
  const [wavesCleared, setWavesCleared] = useState(0);
  const [fuseMax, setFuseMax] = useState(12);
  const [fuseLeft, setFuseLeft] = useState(12);
  const [baseCoinsAcc, setBaseCoinsAcc] = useState(0);
  const [speedCoinsAcc, setSpeedCoinsAcc] = useState(0);
  const [comboCoinsAcc, setComboCoinsAcc] = useState(0);
  const [waveCoinsAcc, setWaveCoinsAcc] = useState(0);
  const [xpAcc, setXpAcc] = useState(0);
  const [feedback, setFeedback] = useState<{
    outcome: 'defused' | 'wrong' | 'timeout';
    coinsDelta: number;
    speedBonus: boolean;
    waveJackpot: boolean;
    explanation: string;
  } | null>(null);
  const [finalResult, setFinalResult] = useState<BombDefusalResult | null>(null);
  const [bannerImgFailed, setBannerImgFailed] = useState(false);

  const startedAtMsRef = useRef<number>(Date.now());
  const submittedRef = useRef<boolean>(false);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const fetchingRef = useRef<boolean>(false);
  const runTokenRef = useRef<number>(0);

  const currentDeckMeta = useMemo(
    () => BOMB_DECK_META.find((d) => d.key === deckKey) ?? BOMB_DECK_META[0],
    [deckKey]
  );

  const currentBomb = queue[qIdx] ?? null;

  const loadBatch = useCallback(
    async (targetDeck: BombDeckKey, append: boolean, token: number): Promise<boolean> => {
      if (fetchingRef.current) return false;
      fetchingRef.current = true;
      try {
        const batch = await fetchBombStatements(
          targetDeck,
          BATCH_SIZE,
          Array.from(seenIdsRef.current)
        );
        if (runTokenRef.current !== token) return false;
        const fresh = batch.statements.filter((st) => !seenIdsRef.current.has(st.id));
        fresh.forEach((st) => seenIdsRef.current.add(st.id));
        setPoolInfo({ poolSize: batch.poolSize, seenInCycle: batch.seenInCycle });
        if (batch.cycleReset) {
          setCycleNotice(
            'เล่นครบคลังเด็คนี้แล้ว! เริ่มรอบคลังใหม่ให้ โดยเว้นข้อที่เพิ่งเล่นไม่ให้ซ้ำทันที'
          );
        }
        if (append) {
          setQueue((prev) => [...prev, ...fresh]);
        } else {
          setQueue(fresh);
          setQIdx(0);
        }
        return fresh.length > 0;
      } catch (err) {
        if (runTokenRef.current === token && !append) {
          setLoadError(
            err instanceof Error ? err.message : 'โหลดคำถามจากคลังข้อสอบไม่สำเร็จ'
          );
          setGameState('ERROR');
        }
        return false;
      } finally {
        fetchingRef.current = false;
      }
    },
    []
  );

  const startFreshRun = useCallback(
    (targetDeck: BombDeckKey) => {
      const token = runTokenRef.current + 1;
      runTokenRef.current = token;
      seenIdsRef.current = new Set();
      setDeckKey(targetDeck);
      setQueue([]);
      setQIdx(0);
      setShields(MAX_SHIELDS);
      setDefusedCount(0);
      setAttemptedCount(0);
      setCombo(0);
      setMaxCombo(0);
      setSpeedDefuses(0);
      setWavesCleared(0);
      setFuseMax(12);
      setFuseLeft(12);
      setBaseCoinsAcc(0);
      setSpeedCoinsAcc(0);
      setComboCoinsAcc(0);
      setWaveCoinsAcc(0);
      setXpAcc(0);
      setFeedback(null);
      setFinalResult(null);
      setLoadError(null);
      setCycleNotice(null);
      startedAtMsRef.current = Date.now();
      submittedRef.current = false;
      setGameState('LOADING');
      void loadBatch(targetDeck, false, token).then((ok) => {
        if (runTokenRef.current !== token) return;
        if (ok) {
          playPowerUpSound();
          playMatchStartSound();
          setGameState('PLAYING');
        }
      });
    },
    [loadBatch]
  );

  useEffect(() => {
    startFreshRun(initialDeck);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Prefetch the next batch before the queue runs dry (no repeats: the
  // server excludes everything this user has seen in the deck cycle).
  useEffect(() => {
    if (gameState !== 'PLAYING') return;
    if (queue.length - qIdx <= PREFETCH_WHEN_REMAINING) {
      void loadBatch(deckKey, true, runTokenRef.current);
    }
  }, [gameState, queue.length, qIdx, deckKey, loadBatch]);

  const finishRun = useCallback(
    (snapshot: {
      defused: number;
      attempted: number;
      maxComboVal: number;
      waves: number;
      speeds: number;
      baseCoins: number;
      speedCoins: number;
      comboCoins: number;
      waveCoins: number;
      totalXp: number;
    }) => {
      if (submittedRef.current) return;
      submittedRef.current = true;

      const activeSec = Math.max(5, Math.round((Date.now() - startedAtMsRef.current) / 1000));
      const breakdown: CoinBreakdownItem[] = [];
      if (snapshot.baseCoins > 0) {
        breakdown.push({
          label: `กู้ระเบิดสำเร็จ (${snapshot.defused} ลูก)`,
          coins: snapshot.baseCoins,
        });
      }
      if (snapshot.speedCoins > 0) {
        breakdown.push({
          label: `โบนัสกู้ไวสายฟ้า (${snapshot.speeds} ครั้ง)`,
          coins: snapshot.speedCoins,
        });
      }
      if (snapshot.comboCoins > 0) {
        breakdown.push({
          label: `โบนัสคอมโบต่อเนื่อง (สูงสุด x${snapshot.maxComboVal})`,
          coins: snapshot.comboCoins,
        });
      }
      if (snapshot.waveCoins > 0) {
        breakdown.push({
          label: `แจ็กพอตผ่านเวฟ (${snapshot.waves} เวฟ)`,
          coins: snapshot.waveCoins,
        });
      }
      const totalCoins =
        snapshot.baseCoins + snapshot.speedCoins + snapshot.comboCoins + snapshot.waveCoins;

      const res: BombDefusalResult = {
        deckKey,
        deckTitleTh: currentDeckMeta.titleTh,
        defusedCount: snapshot.defused,
        totalAttempted: snapshot.attempted,
        maxCombo: snapshot.maxComboVal,
        wavesCleared: snapshot.waves,
        speedDefuses: snapshot.speeds,
        activeSec,
        coinsEarned: 0, // โหมดฝึกซ้อม: ไม่ได้เหรียญ/XP
        xpEarned: 0,
        coinBreakdown: [],
      };
      setFinalResult(res);
      setGameState('GAME_OVER');
      if (snapshot.defused >= 5) {
        playVictoryFanfare();
      }
      onComplete(res);
    },
    [currentDeckMeta.titleTh, deckKey, onComplete]
  );

  const handleAnswer = useCallback(
    (pickedTrue: boolean | 'TIMEOUT') => {
      if (gameState !== 'PLAYING' || !currentBomb || feedback) return;

      const isTimeout = pickedTrue === 'TIMEOUT';
      const isCorrect = !isTimeout && pickedTrue === currentBomb.isTrue;
      const nextAttempted = attemptedCount + 1;
      setAttemptedCount(nextAttempted);

      if (isCorrect) {
        const nextDefused = defusedCount + 1;
        const nextCombo = combo + 1;
        const nextMaxCombo = Math.max(maxCombo, nextCombo);
        const isSpeed = fuseLeft >= fuseMax * 0.45;
        const isWaveClear = nextDefused % 5 === 0;

        const baseGain = 8;
        const speedGain = isSpeed ? 6 : 0;
        const comboGain = nextCombo >= 3 ? Math.min(14, nextCombo * 2) : 0;
        const waveGain = isWaveClear ? 30 : 0;
        const xpGain = 12 + (isSpeed ? 5 : 0) + (isWaveClear ? 25 : 0);

        setDefusedCount(nextDefused);
        setCombo(nextCombo);
        setMaxCombo(nextMaxCombo);
        if (isSpeed) setSpeedDefuses((s) => s + 1);
        if (isWaveClear) {
          setWavesCleared((w) => w + 1);
          setShields((sh) => Math.min(MAX_SHIELDS, sh + 1));
        }

        setBaseCoinsAcc((c) => c + baseGain);
        setSpeedCoinsAcc((c) => c + speedGain);
        setComboCoinsAcc((c) => c + comboGain);
        setWaveCoinsAcc((c) => c + waveGain);
        setXpAcc((x) => x + xpGain);

        if (isWaveClear) {
          playDefuseSuccessSound();
        } else {
          playCorrectChime(nextCombo);
          if (nextCombo >= 3) playStreakSound(nextCombo);
        }

        setFeedback({
          outcome: 'defused',
          coinsDelta: baseGain + speedGain + comboGain + waveGain,
          speedBonus: isSpeed,
          waveJackpot: isWaveClear,
          explanation: currentBomb.explanationTh,
        });
      } else {
        const nextShields = Math.max(0, shields - 1);
        setShields(nextShields);
        setCombo(0);
        setXpAcc((x) => x + 2);
        if (isTimeout) playTimeoutSound();
        playDefuseFailSound();
        setFeedback({
          outcome: isTimeout ? 'timeout' : 'wrong',
          coinsDelta: 0,
          speedBonus: false,
          waveJackpot: false,
          explanation: currentBomb.explanationTh,
        });
      }
    },
    [attemptedCount, combo, currentBomb, defusedCount, feedback, fuseLeft, fuseMax, gameState, maxCombo, shields]
  );

  // Smooth 100ms fuse countdown ticker
  useEffect(() => {
    if (gameState !== 'PLAYING' || feedback) return;
    const id = window.setInterval(() => {
      setFuseLeft((prev) => {
        const next = Math.max(0, Number((prev - 0.1).toFixed(1)));
        if (next > 0 && next <= 5.0 && Math.abs(next - Math.round(next)) < 0.01) {
          playTickUrgent();
        }
        if (next <= 0) {
          window.setTimeout(() => handleAnswer('TIMEOUT'), 0);
          return 0;
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [gameState, feedback, handleAnswer]);

  const handleNextBomb = useCallback(() => {
    if (shields <= 0) {
      finishRun({
        defused: defusedCount,
        attempted: attemptedCount,
        maxComboVal: maxCombo,
        waves: wavesCleared,
        speeds: speedDefuses,
        baseCoins: baseCoinsAcc,
        speedCoins: speedCoinsAcc,
        comboCoins: comboCoinsAcc,
        waveCoins: waveCoinsAcc,
        totalXp: xpAcc,
      });
      return;
    }

    const nextIdx = qIdx + 1;
    if (nextIdx >= queue.length) {
      // Queue drained while a prefetch is in flight: wait for fresh,
      // never-seen statements instead of reshuffling old ones.
      setGameState('LOADING');
      void loadBatch(deckKey, true, runTokenRef.current).then((ok) => {
        if (ok) {
          setQIdx(nextIdx);
          setGameState('PLAYING');
        }
      });
    } else {
      setQIdx(nextIdx);
    }
    const nextFuse = getFuseDurationForBomb(attemptedCount + 1);
    setFuseMax(nextFuse);
    setFuseLeft(nextFuse);
    setFeedback(null);
  }, [
    attemptedCount,
    baseCoinsAcc,
    comboCoinsAcc,
    deckKey,
    defusedCount,
    finishRun,
    maxCombo,
    qIdx,
    queue.length,
    loadBatch,
    shields,
    speedCoinsAcc,
    speedDefuses,
    waveCoinsAcc,
    wavesCleared,
    xpAcc,
  ]);

  // Keyboard shortcuts: 1/T/ArrowLeft = TRUE, 2/F/ArrowRight = FALSE, Enter = Next
  useEffect(() => {
    if (gameState !== 'PLAYING') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (!feedback) {
        if (e.key === '1' || e.key === 't' || e.key === 'T' || e.key === 'ArrowLeft') {
          e.preventDefault();
          handleAnswer(true);
        } else if (e.key === '2' || e.key === 'f' || e.key === 'F' || e.key === 'ArrowRight') {
          e.preventDefault();
          handleAnswer(false);
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleNextBomb();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [feedback, gameState, handleAnswer, handleNextBomb]);

  const totalRunCoins = baseCoinsAcc + speedCoinsAcc + comboCoinsAcc + waveCoinsAcc;
  const fusePct = Math.max(0, Math.min(100, (fuseLeft / Math.max(1, fuseMax)) * 100));

  if (gameState === 'LOADING') {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <div className="text-base font-bold text-slate-900">กำลังโหลดคำถามจากคลังข้อสอบหลัก…</div>
        <p className="mt-2 text-sm text-slate-600">
          เซิร์ฟเวอร์เลือกข้อที่ยังไม่เคยเล่นในเด็คนี้ให้ ไม่ซ้ำจนกว่าจะหมดคลัง
        </p>
      </div>
    );
  }

  if (gameState === 'ERROR') {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-rose-200 bg-rose-50 p-8 text-center">
        <div className="text-base font-bold text-rose-800">โหลดคำถามไม่สำเร็จ</div>
        <p className="mt-2 text-sm text-rose-700">{loadError ?? 'กรุณาลองใหม่อีกครั้ง'}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => startFreshRun(deckKey)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
          >
            <RotateCcw className="h-4 w-4" /> ลองโหลดใหม่
          </button>
          <button
            type="button"
            onClick={onExit}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            กลับหน้าลานเกม
          </button>
        </div>
      </div>
    );
  }

  if (gameState === 'GAME_OVER' && finalResult) {
    const accuracy =
      finalResult.totalAttempted > 0
        ? Math.round((finalResult.defusedCount / finalResult.totalAttempted) * 100)
        : 0;

    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
          <div className="text-center">
            <div className="text-xs font-semibold text-amber-700">
              สรุปภารกิจกู้ระเบิดความรู้ · {finalResult.deckTitleTh}
            </div>
            <h2 className="mt-1 text-2xl font-bold text-slate-900">
              กู้ระเบิดสำเร็จ {finalResult.defusedCount} ลูก!
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              สถิติสูงสุดของบัญชีนี้:{' '}
              <span className="font-mono font-bold text-indigo-700 tabular-nums">
                {Math.max(bestBombScore, finalResult.defusedCount)} ลูก
              </span>
            </p>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 border-y border-slate-200 py-4 text-center sm:grid-cols-4">
            <div>
              <div className="text-xs text-slate-500">ความแม่นยำ</div>
              <div className="mt-0.5 font-mono text-lg font-bold text-emerald-700 tabular-nums">
                {accuracy}%
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">คอมโบสูงสุด</div>
              <div className="mt-0.5 font-mono text-lg font-bold text-orange-600 tabular-nums">
                x{finalResult.maxCombo}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">กู้ไวสายฟ้า</div>
              <div className="mt-0.5 font-mono text-lg font-bold text-sky-700 tabular-nums">
                {finalResult.speedDefuses} ครั้ง
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">โหมดฝึกซ้อม</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-amber-700 tabular-nums">
                ไม่ได้เหรียญ/XP
              </div>
            </div>
          </div>


          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => startFreshRun(deckKey)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              เล่นอีกครั้ง
            </button>
            <button
              type="button"
              onClick={onExit}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              กลับหน้าลานเกม
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      {/* Compact Arcade HUD Bar */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-white">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              if (attemptedCount > 0) {
                finishRun({
                  defused: defusedCount,
                  attempted: attemptedCount,
                  maxComboVal: maxCombo,
                  waves: wavesCleared,
                  speeds: speedDefuses,
                  baseCoins: baseCoinsAcc,
                  speedCoins: speedCoinsAcc,
                  comboCoins: comboCoinsAcc,
                  waveCoins: waveCoinsAcc,
                  totalXp: xpAcc,
                });
              } else {
                onExit();
              }
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {attemptedCount > 0 ? 'จบรอบฝึกซ้อม' : 'ออก'}
          </button>

          <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
              <Shield className="h-4 w-4" />
              โล่ป้องกัน {shields}/{MAX_SHIELDS}
            </div>
            <div className="flex items-center gap-1.5 font-semibold text-sky-300">
              <Trophy className="h-4 w-4" />
              กู้สำเร็จ {defusedCount} ลูก
            </div>
            <div className="flex items-center gap-1.5 font-semibold text-orange-300">
              <Flame className="h-4 w-4" />
              คอมโบ x{combo}
            </div>
            <div className="flex items-center gap-1.5 font-mono font-bold text-amber-300">
              <Coins className="h-4 w-4" />
              โหมดฝึกซ้อม · ไม่ได้เหรียญ/XP
            </div>
          </div>
        </div>

        {/* Fuse Countdown Bar */}
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-xs tabular-nums">
            <span className="font-semibold text-slate-200">
              ชนวนระเบิดลูกที่ {attemptedCount + 1} · {currentDeckMeta.titleTh}
            </span>
            <span
              className={`inline-flex items-center gap-1 font-mono font-bold ${
                fuseLeft <= 3 ? 'text-rose-400' : fuseLeft >= fuseMax * 0.45 ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              <Timer className="h-3.5 w-3.5" />
              {fuseLeft.toFixed(1)} วิ {fuseLeft >= fuseMax * 0.45 && !feedback ? '· ช่วงกู้ไวสายฟ้า' : ''}
            </span>
          </div>
          <div className="h-3 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all duration-100 ${
                fuseLeft <= 3 ? 'bg-rose-500' : fuseLeft >= fuseMax * 0.45 ? 'bg-emerald-500' : 'bg-amber-400'
              }`}
              style={{ width: `${fusePct}%` }}
            />
          </div>
        </div>
      </div>

      {cycleNotice && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">
          {cycleNotice}
        </div>
      )}
      {poolInfo && poolInfo.poolSize > 0 && (
        <div className="text-center text-xs text-slate-500">
          คลังเด็คนี้ {poolInfo.poolSize.toLocaleString('th-TH')} ข้อ · เล่นไปแล้วในรอบคลังนี้{' '}
          {Math.min(poolInfo.seenInCycle, poolInfo.poolSize).toLocaleString('th-TH')} ข้อ
          (ไม่ซ้ำจนกว่าจะหมดคลัง)
        </div>
      )}

      {/* Active Bomb Statement Card */}
      {currentBomb && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="grid grid-cols-1 items-stretch md:grid-cols-12">
            <div className="relative bg-slate-900 md:col-span-4">
              {!bannerImgFailed ? (
                <img
                  src={BOMB_DEFUSAL_IMAGE_SRC}
                  alt="เครื่องกู้ระเบิดความรู้"
                  referrerPolicy="no-referrer"
                  onError={() => setBannerImgFailed(true)}
                  className="h-40 w-full object-cover md:h-full"
                />
              ) : (
                <div className="flex h-40 w-full items-center justify-center bg-slate-800 text-amber-300 md:h-full">
                  <Zap className="h-10 w-10" />
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 via-slate-950/50 to-transparent p-3 text-xs text-white">
                <div className="font-semibold text-amber-300">{currentBomb.subjectLabel}</div>
                <div className="text-[11px] text-slate-200">
                  กู้ครบทุก 5 ลูก ฟื้นโล่ +1 · โหมดฝึกซ้อมไม่ได้เหรียญ/XP
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-between p-6 md:col-span-8">
              <div>
                <div className="text-xs font-medium text-slate-500">
                  พิจารณาข้อความนี้ว่า “จริง (TRUE)” หรือ “เท็จ (FALSE)”
                </div>
                <h2 className="mt-2 text-lg font-bold leading-relaxed text-slate-900 sm:text-xl">
                  “{currentBomb.statement}”
                </h2>
                {currentBomb.illustration_type !== 'none' && currentBomb.illustration_data && (
                  <div className="mt-3">
                    <QuestionIllustration
                      type={currentBomb.illustration_type}
                      data={currentBomb.illustration_data}
                      compact
                    />
                  </div>
                )}
              </div>

              {!feedback ? (
                <div className="mt-6 grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => handleAnswer(true)}
                    className="flex min-h-[64px] items-center justify-center gap-2 rounded-xl border-2 border-emerald-600 bg-emerald-600 px-4 py-3 text-base font-bold text-white transition-transform hover:bg-emerald-700 active:scale-[0.98]"
                  >
                    <Check className="h-5 w-5" />
                    จริง (TRUE)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAnswer(false)}
                    className="flex min-h-[64px] items-center justify-center gap-2 rounded-xl border-2 border-rose-600 bg-rose-600 px-4 py-3 text-base font-bold text-white transition-transform hover:bg-rose-700 active:scale-[0.98]"
                  >
                    <X className="h-5 w-5" />
                    เท็จ (FALSE)
                  </button>
                </div>
              ) : (
                <div className="mt-6 space-y-4 border-t border-slate-200 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                      className={`text-base font-bold ${
                        feedback.outcome === 'defused' ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {feedback.outcome === 'defused'
                        ? `กู้ระเบิดสำเร็จ!${
                            feedback.speedBonus ? ' · กู้ไวสายฟ้า!' : ''
                          }${feedback.waveJackpot ? ' · ผ่านเวฟ ฟื้นโล่ +1!' : ''}`
                        : feedback.outcome === 'timeout'
                        ? 'หมดเวลาชนวนระเบิด! เสียโล่ป้องกัน 1 ดวง'
                        : 'ตอบผิด! ระเบิดทำงาน เสียโล่ป้องกัน 1 ดวง'}
                    </div>
                  </div>
                  <p className="rounded-xl bg-slate-50 p-3.5 text-sm leading-relaxed text-slate-700">
                    {feedback.explanation}
                  </p>
                  <button
                    type="button"
                    onClick={handleNextBomb}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800"
                  >
                    {shields <= 0 ? 'ดูสรุปผลคะแนน' : 'ลุยระเบิดลูกถัดไป (กด Enter)'}
                  </button>
                </div>
              )}

              {!feedback && (
                <div className="mt-3 text-center text-[11px] text-slate-400">
                  คีย์ลัด: กดปุ่ม 1 หรือ ← = จริง · กดปุ่ม 2 หรือ → = เท็จ
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
