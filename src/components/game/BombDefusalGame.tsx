import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Coins,
  Flame,
  LogOut,
  RotateCcw,
  Shield,
  Timer,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { BOMB_DEFUSAL_IMAGE_SRC } from '../../lib/gameArenaEngine';
import { CoinBreakdownItem } from '../../lib/activityMonitorClient';
import {
  abandonBombRun,
  answerBombRun,
  BombAnswerValue,
  BombRunError,
  BombRunStatement,
  BombRunSummary,
  BombRewardRules,
  DEFAULT_BOMB_REWARD_RULES,
  finishBombRun,
  nextBombRun,
  startBombRun,
} from '../../lib/practiceGameClient';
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
  /** เหรียญ/XP ที่เซิร์ฟเวอร์ให้จริงในรอบนี้ (หลังเพดานรางวัล) */
  coinsEarned: number;
  xpEarned: number;
  coinBreakdown: CoinBreakdownItem[];
  runId?: string;
  rewardNoteTh?: string;
  eligible?: boolean;
  coinsRequested?: number;
  xpRequested?: number;
  walletCoins?: number;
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

type BusyKind = 'start' | 'answer' | 'next' | 'finish' | 'abandon' | null;

type RetryAction =
  | { kind: 'answer'; questionId: string; answer: BombAnswerValue }
  | { kind: 'next'; questionId: string }
  | { kind: 'finish' }
  | { kind: 'abandon-exit' };

interface ActionError {
  message: string;
  status: number | null;
  retry: RetryAction;
}

interface Feedback {
  outcome: 'defused' | 'wrong' | 'timeout';
  flagged: boolean;
  speedBonus: boolean;
  waveJackpot: boolean;
  gameOver: boolean;
  explanation: string;
}

export const BombDefusalGame: React.FC<BombDefusalGameProps> = ({
  initialDeck,
  bestBombScore,
  onComplete,
  onExit,
}) => {
  const [deckKey, setDeckKey] = useState<BombDeckKey>(initialDeck);
  const [gameState, setGameState] = useState<'LOADING' | 'PLAYING' | 'GAME_OVER' | 'ERROR'>('LOADING');
  const [currentBomb, setCurrentBomb] = useState<BombRunStatement | null>(null);
  const [pendingBomb, setPendingBomb] = useState<BombRunStatement | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ActionError | null>(null);
  const [cycleNotice, setCycleNotice] = useState<string | null>(null);
  const [poolInfo, setPoolInfo] = useState<{ poolSize: number; seenInCycle: number } | null>(null);
  const [rewardRules, setRewardRules] = useState<BombRewardRules>(DEFAULT_BOMB_REWARD_RULES);
  const [shields, setShields] = useState(MAX_SHIELDS);
  const [defusedCount, setDefusedCount] = useState(0);
  const [attemptedCount, setAttemptedCount] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [speedDefuses, setSpeedDefuses] = useState(0);
  const [wavesCleared, setWavesCleared] = useState(0);
  const [fuseMax, setFuseMax] = useState(12);
  const [fuseLeft, setFuseLeft] = useState(12);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [summary, setSummary] = useState<BombRunSummary | null>(null);
  const [finalResult, setFinalResult] = useState<BombDefusalResult | null>(null);
  const [busy, setBusy] = useState<BusyKind>('start');
  const [confirmExit, setConfirmExit] = useState(false);
  const [bannerImgFailed, setBannerImgFailed] = useState(false);

  const runIdRef = useRef<string | null>(null);
  const activeRunRef = useRef<boolean>(false);
  const summaryRef = useRef<BombRunSummary | null>(null);
  const submittedRef = useRef<boolean>(false);
  const runTokenRef = useRef<number>(0);
  const busyRef = useRef<BusyKind>('start');
  const feedbackRef = useRef<Feedback | null>(null);
  const mountedRef = useRef<boolean>(true);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;

  const setBusyBoth = useCallback((next: BusyKind) => {
    busyRef.current = next;
    setBusy(next);
  }, []);

  const setFeedbackBoth = useCallback((next: Feedback | null) => {
    feedbackRef.current = next;
    setFeedback(next);
  }, []);

  const currentDeckMeta = useMemo(
    () => BOMB_DECK_META.find((d) => d.key === deckKey) ?? BOMB_DECK_META[0],
    [deckKey]
  );

  const toActionError = useCallback((err: unknown, retry: RetryAction): ActionError => {
    if (err instanceof BombRunError) {
      return { message: err.message, status: err.status, retry };
    }
    return {
      message: err instanceof Error ? err.message : 'เชื่อมต่อเซิร์ฟเวอร์เกมไม่สำเร็จ กรุณาลองใหม่',
      status: null,
      retry,
    };
  }, []);

  /** แสดงสรุปจากเซิร์ฟเวอร์และรายงานผลจริงให้หน้าลานเกมครั้งเดียว */
  const showSummary = useCallback((sum: BombRunSummary) => {
    summaryRef.current = sum;
    setSummary(sum);
    activeRunRef.current = false;
    const deckMeta = BOMB_DECK_META.find((d) => d.key === sum.deck) ?? BOMB_DECK_META[0];
    const res: BombDefusalResult = {
      deckKey: sum.deck,
      deckTitleTh: deckMeta.titleTh,
      defusedCount: sum.defused,
      totalAttempted: sum.attempted,
      maxCombo: sum.maxCombo,
      wavesCleared: sum.wavesCleared,
      speedDefuses: sum.speedDefuses,
      activeSec: Math.max(0, Math.round(sum.durationSec)),
      coinsEarned: sum.coinsGranted,
      xpEarned: sum.xpGranted,
      coinBreakdown: [
        {
          label:
            sum.rewardNoteTh ||
            `รางวัลกู้ระเบิดจากเซิร์ฟเวอร์ (กู้สำเร็จ ${sum.defused} ลูก)`,
          coins: sum.coinsGranted,
        },
      ],
      runId: sum.runId,
      rewardNoteTh: sum.rewardNoteTh,
      eligible: sum.eligible,
      coinsRequested: sum.coinsRequested,
      xpRequested: sum.xpRequested,
      walletCoins:
        sum.wallet && typeof sum.wallet.coins === 'number' ? sum.wallet.coins : undefined,
    };
    setFinalResult(res);
    setConfirmExit(false);
    setActionError(null);
    setGameState('GAME_OVER');
    if (!submittedRef.current) {
      submittedRef.current = true;
      if (sum.defused >= 5) playVictoryFanfare();
      onCompleteRef.current(res);
    }
  }, []);

  const startFreshRun = useCallback(
    (targetDeck: BombDeckKey) => {
      const token = runTokenRef.current + 1;
      runTokenRef.current = token;
      // รอบเดิมที่ยังค้างอยู่ (เปลี่ยนเด็คกลางรอบ) ให้ยกเลิกบนเซิร์ฟเวอร์ก่อน
      if (activeRunRef.current && runIdRef.current) {
        void abandonBombRun(runIdRef.current).catch(() => undefined);
      }
      runIdRef.current = null;
      activeRunRef.current = false;
      summaryRef.current = null;
      submittedRef.current = false;
      setDeckKey(targetDeck);
      setCurrentBomb(null);
      setPendingBomb(null);
      setShields(MAX_SHIELDS);
      setDefusedCount(0);
      setAttemptedCount(0);
      setCombo(0);
      setMaxCombo(0);
      setSpeedDefuses(0);
      setWavesCleared(0);
      setFuseMax(12);
      setFuseLeft(12);
      setFeedbackBoth(null);
      setSummary(null);
      setFinalResult(null);
      setLoadError(null);
      setActionError(null);
      setCycleNotice(null);
      setConfirmExit(false);
      setBusyBoth('start');
      setGameState('LOADING');
      void startBombRun(targetDeck)
        .then((run) => {
          if (runTokenRef.current !== token || !mountedRef.current) {
            // ออกจากหน้านี้ไประหว่างเริ่มรอบ: ยกเลิกรอบที่เพิ่งสร้างทิ้ง
            void abandonBombRun(run.runId).catch(() => undefined);
            return;
          }
          runIdRef.current = run.runId;
          activeRunRef.current = true;
          setRewardRules(run.rewardRules);
          setCurrentBomb(run.statement);
          setShields(run.shields);
          setCombo(run.combo);
          setDefusedCount(run.defused);
          setAttemptedCount(run.attempted);
          setFuseMax(run.fuseSec);
          setFuseLeft(run.fuseSec);
          setPoolInfo({ poolSize: run.poolSize, seenInCycle: run.seenInCycle });
          if (run.cycleReset) {
            setCycleNotice(
              'เล่นครบคลังเด็คนี้แล้ว! เริ่มรอบคลังใหม่ให้ โดยเว้นข้อที่เพิ่งเล่นไม่ให้ซ้ำทันที'
            );
          }
          setBusyBoth(null);
          playPowerUpSound();
          playMatchStartSound();
          setGameState('PLAYING');
        })
        .catch((err: unknown) => {
          if (runTokenRef.current !== token || !mountedRef.current) return;
          setBusyBoth(null);
          setLoadError(
            err instanceof Error ? err.message : 'เริ่มรอบกู้ระเบิดบนเซิร์ฟเวอร์ไม่สำเร็จ'
          );
          setGameState('ERROR');
        });
    },
    [setBusyBoth, setFeedbackBoth]
  );

  // เริ่มรอบเซิร์ฟเวอร์เมื่อเข้าหน้าและเมื่อเด็คเปลี่ยน
  useEffect(() => {
    mountedRef.current = true;
    startFreshRun(initialDeck);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDeck]);

  // ออกจากหน้านี้โดยรอบยังค้าง: ยกเลิกรอบแบบไม่รับรางวัล (best-effort)
  useEffect(() => {
    return () => {
      mountedRef.current = false;
      if (activeRunRef.current && runIdRef.current && !summaryRef.current) {
        void abandonBombRun(runIdRef.current).catch(() => undefined);
        activeRunRef.current = false;
      }
    };
  }, []);

  const handleAnswer = useCallback(
    async (picked: boolean | 'timeout') => {
      const runId = runIdRef.current;
      if (
        !runId ||
        !currentBomb ||
        feedbackRef.current ||
        busyRef.current ||
        actionError ||
        summaryRef.current
      ) {
        return;
      }
      const questionId = currentBomb.id;
      const prevSpeed = speedDefuses;
      const prevWaves = wavesCleared;
      setConfirmExit(false);
      setBusyBoth('answer');
      try {
        const verdict = await answerBombRun(runId, questionId, picked);
        if (!mountedRef.current || runIdRef.current !== runId) return;
        setShields(verdict.shields);
        setCombo(verdict.combo);
        setMaxCombo(verdict.maxCombo);
        setDefusedCount(verdict.defused);
        setAttemptedCount(verdict.attempted);
        setSpeedDefuses(verdict.speedDefuses);
        setWavesCleared(verdict.wavesCleared);
        setPoolInfo({ poolSize: verdict.poolSize, seenInCycle: verdict.seenInCycle });
        if (verdict.cycleReset) {
          setCycleNotice(
            'เล่นครบคลังเด็คนี้แล้ว! เริ่มรอบคลังใหม่ให้ โดยเว้นข้อที่เพิ่งเล่นไม่ให้ซ้ำทันที'
          );
        }
        setPendingBomb(verdict.nextStatement);
        if (verdict.summary) {
          summaryRef.current = verdict.summary;
          setSummary(verdict.summary);
          activeRunRef.current = false;
        }
        const speedBonus = verdict.speedDefuses > prevSpeed;
        const waveJackpot = verdict.wavesCleared > prevWaves;
        if (verdict.outcome === 'defused') {
          if (waveJackpot) {
            playDefuseSuccessSound();
          } else {
            playCorrectChime(Math.max(1, verdict.combo));
            if (verdict.combo >= 3) playStreakSound(verdict.combo);
          }
        } else {
          if (verdict.outcome === 'timeout') playTimeoutSound();
          playWrongBuzz();
          playDefuseFailSound();
        }
        setFeedbackBoth({
          outcome: verdict.outcome,
          flagged: verdict.flagged,
          speedBonus,
          waveJackpot,
          gameOver: verdict.gameOver,
          explanation: verdict.explanationTh,
        });
      } catch (err) {
        if (!mountedRef.current || runIdRef.current !== runId) return;
        // รอบยังอยู่บนเซิร์ฟเวอร์ กดลองส่งคำตอบเดิมซ้ำได้ ชนวนหยุดแสดงระหว่างรอ
        setActionError(
          toActionError(err, { kind: 'answer', questionId, answer: picked })
        );
      } finally {
        if (mountedRef.current && runIdRef.current === runId) setBusyBoth(null);
      }
    },
    [
      actionError,
      currentBomb,
      setBusyBoth,
      setFeedbackBoth,
      speedDefuses,
      toActionError,
      wavesCleared,
    ]
  );

  const handleAnswerRef = useRef(handleAnswer);
  handleAnswerRef.current = handleAnswer;

  // ชนวนฝั่งจอเป็นเพียงภาพแสดงผล เซิร์ฟเวอร์เป็นผู้ตัดสินเวลา
  // หยุดเดินระหว่างรอคำตัดสิน/รอส่งซ้ำ เพื่อไม่ให้ตัวเลขวิ่งหนีผู้เล่น
  useEffect(() => {
    if (gameState !== 'PLAYING' || !currentBomb || feedback || busy || actionError) return;
    const id = window.setInterval(() => {
      setFuseLeft((prev) => {
        const next = Math.max(0, Number((prev - 0.1).toFixed(1)));
        if (next > 0 && next <= 5.0 && Math.abs(next - Math.round(next)) < 0.01) {
          playTickUrgent();
        }
        if (next <= 0) {
          window.setTimeout(() => void handleAnswerRef.current('timeout'), 0);
          return 0;
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [gameState, currentBomb, feedback, busy, actionError]);

  const handleFinish = useCallback(async () => {
    if (summaryRef.current) {
      showSummary(summaryRef.current);
      return;
    }
    const runId = runIdRef.current;
    if (!runId || busyRef.current) return;
    setConfirmExit(false);
    setBusyBoth('finish');
    try {
      const { summary: sum } = await finishBombRun(runId);
      if (!mountedRef.current || runIdRef.current !== runId) return;
      showSummary(sum);
    } catch (err) {
      if (!mountedRef.current || runIdRef.current !== runId) return;
      setActionError(toActionError(err, { kind: 'finish' }));
    } finally {
      if (mountedRef.current && runIdRef.current === runId) setBusyBoth(null);
    }
  }, [setBusyBoth, showSummary, toActionError]);

  const handleAbandonAndExit = useCallback(async () => {
    const runId = runIdRef.current;
    if (!runId || !activeRunRef.current || summaryRef.current) {
      onExitRef.current();
      return;
    }
    if (busyRef.current) return;
    setConfirmExit(false);
    setBusyBoth('abandon');
    try {
      await abandonBombRun(runId);
      activeRunRef.current = false;
      if (mountedRef.current) onExitRef.current();
    } catch (err) {
      if (!mountedRef.current || runIdRef.current !== runId) return;
      setActionError(toActionError(err, { kind: 'abandon-exit' }));
    } finally {
      if (mountedRef.current && runIdRef.current === runId) setBusyBoth(null);
    }
  }, [setBusyBoth, toActionError]);

  const handleNextBomb = useCallback(async () => {
    if (busyRef.current || actionError) return;
    if (feedback?.gameOver || summaryRef.current) {
      if (summaryRef.current) {
        showSummary(summaryRef.current);
      } else {
        // เกมจบแต่ยังไม่มีสรุป: ขอสรุปจากเซิร์ฟเวอร์ผ่าน finish
        void handleFinish();
      }
      return;
    }
    const runId = runIdRef.current;
    if (!runId) return;
    if (!pendingBomb) {
      // ไม่มีข้อถัดไป (คลังหมด/เซิร์ฟเวอร์ไม่ส่งต่อ) จบรอบรับสรุปเลย
      void handleFinish();
      return;
    }
    const nextStatement = pendingBomb;
    setBusyBoth('next');
    try {
      const { fuseSec } = await nextBombRun(runId, nextStatement.id);
      if (!mountedRef.current || runIdRef.current !== runId) return;
      setCurrentBomb(nextStatement);
      setPendingBomb(null);
      setFuseMax(fuseSec);
      setFuseLeft(fuseSec);
      setFeedbackBoth(null);
    } catch (err) {
      if (!mountedRef.current || runIdRef.current !== runId) return;
      setActionError(
        toActionError(err, { kind: 'next', questionId: nextStatement.id })
      );
    } finally {
      if (mountedRef.current && runIdRef.current === runId) setBusyBoth(null);
    }
  }, [
    actionError,
    feedback,
    handleFinish,
    pendingBomb,
    setBusyBoth,
    setFeedbackBoth,
    showSummary,
    toActionError,
  ]);

  const handleNextBombRef = useRef(handleNextBomb);
  handleNextBombRef.current = handleNextBomb;

  const handleRetry = useCallback(() => {
    if (!actionError || busyRef.current) return;
    const retry = actionError.retry;
    setActionError(null);
    if (retry.kind === 'answer') {
      // ส่งคำตอบเดิมซ้ำ: actionError เพิ่งถูกล้าง แต่ state ยังไม่ทันอัปเดต
      // จึงเรียกผ่าน setTimeout ให้ guard ใน handleAnswer เห็นค่าใหม่
      window.setTimeout(() => void handleAnswerRef.current(retry.answer), 0);
    } else if (retry.kind === 'next') {
      window.setTimeout(() => void handleNextBombRef.current(), 0);
    } else if (retry.kind === 'finish') {
      void handleFinish();
    } else {
      void handleAbandonAndExit();
    }
  }, [actionError, handleAbandonAndExit, handleFinish]);

  const handleExitRequest = useCallback(() => {
    if (busyRef.current) return;
    if (summaryRef.current) {
      showSummary(summaryRef.current);
      return;
    }
    if (attemptedCount > 0) {
      setConfirmExit(true);
    } else {
      void handleAbandonAndExit();
    }
  }, [attemptedCount, handleAbandonAndExit, showSummary]);

  // Keyboard shortcuts: 1/T/ArrowLeft = TRUE, 2/F/ArrowRight = FALSE, Enter = Next
  useEffect(() => {
    if (gameState !== 'PLAYING') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (confirmExit) {
        if (e.key === 'Escape') setConfirmExit(false);
        return;
      }
      if (busy || actionError) return;
      if (!feedback) {
        if (e.key === '1' || e.key === 't' || e.key === 'T' || e.key === 'ArrowLeft') {
          e.preventDefault();
          void handleAnswer(true);
        } else if (e.key === '2' || e.key === 'f' || e.key === 'F' || e.key === 'ArrowRight') {
          e.preventDefault();
          void handleAnswer(false);
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        void handleNextBomb();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actionError, busy, confirmExit, feedback, gameState, handleAnswer, handleNextBomb]);

  const fusePct = Math.max(0, Math.min(100, (fuseLeft / Math.max(1, fuseMax)) * 100));
  const speedZone = fuseLeft >= fuseMax * 0.45;

  if (gameState === 'LOADING') {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <div className="text-base font-bold text-slate-900">กำลังเริ่มรอบกู้ระเบิดบนเซิร์ฟเวอร์…</div>
        <p className="mt-2 text-sm text-slate-600">
          เซิร์ฟเวอร์เลือกข้อที่ยังไม่เคยเล่นในเด็คนี้ให้ ไม่ซ้ำจนกว่าจะหมดคลัง
          รางวัลสูงสุด {rewardRules.maxCoinsPerRun} เหรียญ และ {rewardRules.maxXpPerRun} XP ต่อรอบ
        </p>
      </div>
    );
  }

  if (gameState === 'ERROR') {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-rose-200 bg-rose-50 p-8 text-center">
        <div className="text-base font-bold text-rose-800">เริ่มรอบกู้ระเบิดไม่สำเร็จ</div>
        <p className="mt-2 text-sm text-rose-700">{loadError ?? 'กรุณาลองใหม่อีกครั้ง'}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => startFreshRun(deckKey)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
          >
            <RotateCcw className="h-4 w-4" /> ลองเริ่มรอบใหม่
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

  if (gameState === 'GAME_OVER' && finalResult && summary) {
    const accuracy =
      summary.attempted > 0
        ? Math.round((summary.defused / summary.attempted) * 100)
        : 0;
    const capped =
      summary.coinsRequested > summary.coinsGranted ||
      summary.xpRequested > summary.xpGranted;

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
              <div className="text-xs text-slate-500">ผ่านเวฟ</div>
              <div className="mt-0.5 font-mono text-lg font-bold text-amber-700 tabular-nums">
                {finalResult.wavesCleared} เวฟ
              </div>
            </div>
          </div>

          <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-center">
            <div className="text-xs font-semibold text-amber-800">รางวัลจากเซิร์ฟเวอร์รอบนี้</div>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 font-mono text-xl font-bold tabular-nums">
              <span className="inline-flex items-center gap-1.5 text-amber-700">
                <Coins className="h-5 w-5" />+{summary.coinsGranted} เหรียญ
              </span>
              <span className="inline-flex items-center gap-1.5 text-indigo-700">
                <Zap className="h-5 w-5" />+{summary.xpGranted} XP
              </span>
            </div>
            {summary.rewardNoteTh && (
              <p className="mt-2 text-sm leading-relaxed text-amber-900">{summary.rewardNoteTh}</p>
            )}
            {capped && (
              <p className="mt-1 text-xs text-amber-800">
                คะแนนรอบนี้คิดเป็น {summary.coinsRequested} เหรียญ / {summary.xpRequested} XP
                แต่ได้รับตามเพดานรางวัล (สูงสุด {rewardRules.maxCoinsPerRun} เหรียญ และ{' '}
                {rewardRules.maxXpPerRun} XP ต่อรอบ เหรียญโหมดนี้สูงสุด{' '}
                {rewardRules.bombCoinDailyCap} เหรียญต่อวัน)
              </p>
            )}
            {!summary.eligible && !summary.rewardNoteTh && (
              <p className="mt-1 text-xs text-amber-800">
                รอบนี้ยังไม่ถึงเกณฑ์รับรางวัล (กู้สำเร็จอย่างน้อย {rewardRules.minDefused} ลูก)
              </p>
            )}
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
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExitRequest}
              disabled={busy !== null}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              ออก
            </button>
            {attemptedCount > 0 && !summary && (
              <button
                type="button"
                onClick={() => void handleFinish()}
                disabled={busy !== null}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-500 bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Coins className="h-3.5 w-3.5" />
                {busy === 'finish' ? 'กำลังสรุปรางวัล…' : 'จบรอบและรับรางวัล'}
              </button>
            )}
          </div>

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
              รางวัลสูงสุด {rewardRules.maxCoinsPerRun} เหรียญ/รอบ · XP สูงสุด{' '}
              {rewardRules.maxXpPerRun}
            </div>
          </div>
        </div>

        {/* Fuse Countdown Bar */}
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-xs tabular-nums">
            <span className="font-semibold text-slate-200">
              ชนวนระเบิดลูกที่ {attemptedCount + (feedback ? 0 : 1)} · {currentDeckMeta.titleTh}
            </span>
            <span
              className={`inline-flex items-center gap-1 font-mono font-bold ${
                fuseLeft <= 3 ? 'text-rose-400' : speedZone ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              <Timer className="h-3.5 w-3.5" />
              {busy === 'answer'
                ? 'กำลังรอเซิร์ฟเวอร์ตัดสิน…'
                : `${fuseLeft.toFixed(1)} วิ${speedZone && !feedback ? ' · ช่วงกู้ไวสายฟ้า' : ''}`}
            </span>
          </div>
          <div className="h-3 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all duration-100 ${
                fuseLeft <= 3 ? 'bg-rose-500' : speedZone ? 'bg-emerald-500' : 'bg-amber-400'
              }`}
              style={{ width: `${fusePct}%` }}
            />
          </div>
        </div>
      </div>

      {confirmExit && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="ยืนยันการออกจากรอบกู้ระเบิด"
          className="rounded-2xl border border-amber-300 bg-amber-50 p-5"
        >
          <div className="text-base font-bold text-amber-900">ออกจากรอบกู้ระเบิด?</div>
          <p className="mt-1 text-sm leading-relaxed text-amber-900">
            ตอนนี้กู้สำเร็จ {defusedCount} ลูก จาก {attemptedCount} ลูก
            {defusedCount >= rewardRules.minDefused
              ? ' ถึงเกณฑ์รับรางวัลแล้ว กดจบรอบเพื่อรับเหรียญ/XP ตามที่เซิร์ฟเวอร์คำนวณ'
              : ` ยังไม่ถึงเกณฑ์รับรางวัล (ต้องกู้สำเร็จอย่างน้อย ${rewardRules.minDefused} ลูก)`}
            {!feedback && ' ชนวนลูกปัจจุบันยังเดินอยู่ระหว่างเลือก'}
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void handleFinish()}
              disabled={busy !== null}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Coins className="h-4 w-4" />
              จบรอบและรับรางวัล
            </button>
            <button
              type="button"
              onClick={() => void handleAbandonAndExit()}
              disabled={busy !== null}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-rose-300 bg-white px-5 py-2.5 text-sm font-bold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <LogOut className="h-4 w-4" />
              ออกโดยไม่รับรางวัล
            </button>
            <button
              type="button"
              onClick={() => setConfirmExit(false)}
              disabled={busy !== null}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              เล่นต่อ
            </button>
          </div>
        </div>
      )}

      {actionError && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 p-5">
          <div className="text-base font-bold text-rose-800">เชื่อมต่อเซิร์ฟเวอร์เกมไม่สำเร็จ</div>
          <p className="mt-1 text-sm leading-relaxed text-rose-700">{actionError.message}</p>
          <p className="mt-1 text-xs text-rose-600">
            รอบของคุณยังอยู่บนเซิร์ฟเวอร์ ไม่ต้องเริ่มใหม่
            {actionError.status === 409
              ? ' หากลองซ้ำแล้วยังไม่ผ่าน ให้กดจบรอบเพื่อซิงก์สรุปผลจากเซิร์ฟเวอร์'
              : ' กดลองอีกครั้งเพื่อส่งรายการเดิมซ้ำ'}
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleRetry}
              disabled={busy !== null}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" />
              ลองอีกครั้ง
            </button>
            {actionError.retry.kind !== 'finish' && attemptedCount > 0 && !summary && (
              <button
                type="button"
                onClick={() => {
                  setActionError(null);
                  void handleFinish();
                }}
                disabled={busy !== null}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-amber-400 bg-white px-5 py-2.5 text-sm font-bold text-amber-800 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Coins className="h-4 w-4" />
                จบรอบและซิงก์สรุปผล
              </button>
            )}
            {actionError.retry.kind === 'abandon-exit' && (
              <button
                type="button"
                onClick={onExit}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                ออกเลยโดยไม่รอเซิร์ฟเวอร์
              </button>
            )}
          </div>
        </div>
      )}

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
                  กู้ครบทุก 5 ลูก ฟื้นโล่ +1 · กู้อย่างน้อย {rewardRules.minDefused} ลูกจึงได้รางวัล
                  · เหรียญโหมดนี้สูงสุด {rewardRules.bombCoinDailyCap} เหรียญ/วัน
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
                    onClick={() => void handleAnswer(true)}
                    disabled={busy !== null || actionError !== null}
                    className="flex min-h-[64px] items-center justify-center gap-2 rounded-xl border-2 border-emerald-600 bg-emerald-600 px-4 py-3 text-base font-bold text-white transition-transform hover:bg-emerald-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Check className="h-5 w-5" />
                    จริง (TRUE)
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAnswer(false)}
                    disabled={busy !== null || actionError !== null}
                    className="flex min-h-[64px] items-center justify-center gap-2 rounded-xl border-2 border-rose-600 bg-rose-600 px-4 py-3 text-base font-bold text-white transition-transform hover:bg-rose-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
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
                  {feedback.flagged && (
                    <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-900">
                      เซิร์ฟเวอร์ตรวจพบการตอบเร็วผิดปกติ ข้อนี้จึงไม่ถูกนับเป็นกู้สำเร็จ
                    </p>
                  )}
                  <p className="rounded-xl bg-slate-50 p-3.5 text-sm leading-relaxed text-slate-700">
                    {feedback.explanation}
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleNextBomb()}
                    disabled={busy !== null || actionError !== null}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy === 'next'
                      ? 'กำลังจุดชนวนลูกถัดไป…'
                      : feedback.gameOver || shields <= 0
                        ? 'ดูสรุปผลและรางวัล'
                        : 'ลุยระเบิดลูกถัดไป (กด Enter)'}
                  </button>
                  {!feedback.gameOver && !summary && attemptedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleFinish()}
                      disabled={busy !== null || actionError !== null}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-amber-400 bg-amber-50 px-5 py-2.5 text-sm font-bold text-amber-900 transition-colors hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Coins className="h-4 w-4" />
                      {busy === 'finish' ? 'กำลังสรุปรางวัล…' : 'จบรอบและรับรางวัลเลย'}
                    </button>
                  )}
                </div>
              )}

              {!feedback && (
                <div className="mt-3 text-center text-[11px] text-slate-400">
                  {busy === 'answer'
                    ? 'ส่งคำตอบให้เซิร์ฟเวอร์ตัดสินแล้ว รอสักครู่…'
                    : 'คีย์ลัด: กดปุ่ม 1 หรือ ← = จริง · กดปุ่ม 2 หรือ → = เท็จ'}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
