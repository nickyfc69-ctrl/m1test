import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Coins,
  Flame,
  Layers,
  Loader2,
  RotateCcw,
  Sparkles,
  Timer,
  Trophy,
} from 'lucide-react';
import { MATCH_DECKS, MatchDeckId } from '../../lib/gameArenaEngine';
import {
  ArenaRewardRules,
  ArenaRunCard,
  ArenaRunSummary,
  DEFAULT_ARENA_REWARD_RULES,
  MatchAttemptResponse,
  abandonArenaRun,
  finishArenaRun,
  isRunNotFoundError,
  matchAttemptsArenaRun,
  startArenaRun,
  syncMatchArenaRun,
  warmArenaConnection,
} from '../../lib/arenaRunClient';
import {
  playCardFlip,
  playMatchCombo,
  playTickUrgent,
  playVictoryFanfare,
  playMatchStartSound,
  playStreakSound,
  playTimeoutSound,
  playWrongBuzz,
} from '../../lib/gameSoundFx';

export interface MatchBlitzResult {
  deckId: MatchDeckId;
  deckTitleTh: string;
  score: number;
  pairsMatched: number;
  wavesCleared: number;
  maxCombo: number;
  /** Actual coins granted by the server (already capped). */
  coinsEarned: number;
  /** Actual XP granted by the server (already capped). */
  xpEarned: number;
  /** Server explanation of the reward (caps, eligibility, ...). */
  rewardNoteTh?: string;
}

interface MatchBlitzGameProps {
  initialDeckId: MatchDeckId;
  bestMatchScore: number;
  onComplete: (result: MatchBlitzResult) => void;
  onExit: () => void;
}

type Phase = 'LOADING' | 'PLAYING' | 'SUMMARY' | 'ERROR';

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export const MatchBlitzGame: React.FC<MatchBlitzGameProps> = ({
  initialDeckId,
  bestMatchScore,
  onComplete,
  onExit,
}) => {
  const [deckId, setDeckId] = useState<MatchDeckId>(initialDeckId);
  const deck = useMemo(
    () => MATCH_DECKS.find((d) => d.id === deckId) ?? MATCH_DECKS[0],
    [deckId]
  );

  const [phase, setPhase] = useState<Phase>('LOADING');
  const [runId, setRunId] = useState<string | null>(null);
  const [cards, setCards] = useState<ArenaRunCard[]>([]);
  const [nextCards, setNextCards] = useState<ArenaRunCard[]>([]);
  const [poolSize, setPoolSize] = useState<number>(0);
  const [seenInCycle, setSeenInCycle] = useState<number>(0);
  const [pendingCardIds, setPendingCardIds] = useState<string[]>([]);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [wrongCardIds, setWrongCardIds] = useState<string[]>([]);
  const [flashSuccessIds, setFlashSuccessIds] = useState<string[]>([]);
  const [deadlineAt, setDeadlineAt] = useState<number | null>(null);
  const [timeLeft, setTimeLeft] = useState<number>(0);
  const [score, setScore] = useState<number>(0);
  const [combo, setCombo] = useState<number>(0);
  const [maxCombo, setMaxCombo] = useState<number>(0);
  const [pairsMatched, setPairsMatched] = useState<number>(0);
  const [wavesCleared, setWavesCleared] = useState<number>(0);
  const [rewardRules, setRewardRules] = useState<ArenaRewardRules>(
    DEFAULT_ARENA_REWARD_RULES.match
  );
  const [bannerNote, setBannerNote] = useState<string>(
    'แตะการ์ดโจทย์ 1 ใบ แล้วแตะการ์ดคำตอบที่คู่กันให้ไวที่สุด!'
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [showExitConfirm, setShowExitConfirm] = useState<boolean>(false);
  const [finalResult, setFinalResult] = useState<MatchBlitzResult | null>(null);
  const [serverSummary, setServerSummary] = useState<ArenaRunSummary | null>(null);

  const finishedRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const runIdRef = useRef<string | null>(null);
  const deadlineRef = useRef<number | null>(null);
  const lastTickSecRef = useRef<number>(-1);
  const startGenerationRef = useRef<number>(0);
  const lastExpiryFinishRef = useRef<number>(0);
  const wrongTimerRef = useRef<number | null>(null);
  const attemptQueueRef = useRef<Promise<void>>(Promise.resolve());
  const batchRef = useRef<
    { first: ArenaRunCard; second: ArenaRunCard; clientAttemptAt: number }[]
  >([]);
  const batchTimerRef = useRef<number | null>(null);
  const autoRestartRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });
  const lastActivityRef = useRef<number>(Date.now());
  const recoverRef = useRef<() => void>(() => undefined);
  const flushBatchRef = useRef<() => void>(() => undefined);
  const [runLost, setRunLost] = useState<boolean>(false);
  const pendingCountRef = useRef<number>(0);
  const flashTimerRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (wrongTimerRef.current !== null) window.clearTimeout(wrongTimerRef.current);
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  const applyClock = useCallback((nextDeadlineAt: number | null, timeLeftSec: number | null) => {
    // Prefer the server's relative timeLeftSec over its absolute deadline:
    // a device clock ahead of the server would otherwise make the board
    // expire (and vanish into the summary) the instant it appears.
    // The server still judges every attempt against its own deadline.
    const deadline =
      timeLeftSec !== null && timeLeftSec > 0
        ? Date.now() + timeLeftSec * 1000
        : nextDeadlineAt;
    deadlineRef.current = deadline;
    setDeadlineAt(deadline);
    if (deadline !== null) {
      setTimeLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    } else if (timeLeftSec !== null) {
      setTimeLeft(Math.max(0, Math.ceil(timeLeftSec)));
    }
    lastTickSecRef.current = -1;
  }, []);

  const showSummary = useCallback(
    (server: ArenaRunSummary, forDeckId: MatchDeckId) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      const forDeck = MATCH_DECKS.find((d) => d.id === forDeckId) ?? MATCH_DECKS[0];
      if (server.pairsMatched >= 4) {
        playVictoryFanfare();
      }
      const res: MatchBlitzResult = {
        deckId: forDeck.id,
        deckTitleTh: forDeck.titleTh,
        score: server.score,
        pairsMatched: server.pairsMatched,
        wavesCleared: server.wavesCleared,
        maxCombo: server.maxCombo,
        coinsEarned: server.coinsGranted,
        xpEarned: server.xpGranted,
        rewardNoteTh: server.rewardNoteTh,
      };
      setServerSummary(server);
      setFinalResult(res);
      setShowExitConfirm(false);
      setPhase('SUMMARY');
      onComplete(res);
    },
    [onComplete]
  );

  /** Finish on the server and claim whatever reward it grants. */
  const finishRun = useCallback(async () => {
    if (busy || finishedRef.current || !runIdRef.current) return;
    setBusy(true);
    setActionError(null);
    try {
      // Let queued optimistic attempts land first so the summary counts them.
      flushBatchRef.current();
      await attemptQueueRef.current.catch(() => undefined);
      if (finishedRef.current) return;
      const { summary } = await finishArenaRun(runIdRef.current, 'match');
      if (!mountedRef.current) return;
      showSummary(summary, deckId);
    } catch (err) {
      if (!mountedRef.current) return;
      if (isRunNotFoundError(err)) {
        // Run vanished server-side (deploy replaced the instance):
        // start a fresh run instead of looping on finish-sync.
        recoverRef.current();
        return;
      }
      setActionError(errorMessage(err, 'จบรอบบนเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองอีกครั้ง'));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, [busy, deckId, showSummary]);

  const startRun = useCallback(
    async (targetDeckId: MatchDeckId, notice?: string) => {
      const generation = ++startGenerationRef.current;
      const prevRunId = runIdRef.current;
      const prevFinished = finishedRef.current;
      setPhase('LOADING');
      setBusy(true);
      finishedRef.current = false;
      setSelectedCardId(null);
      setPendingCardIds([]);
      batchRef.current = [];
      if (batchTimerRef.current !== null) {
        window.clearTimeout(batchTimerRef.current);
        batchTimerRef.current = null;
      }
      pendingCountRef.current = 0;
      setWrongCardIds([]);
      setFlashSuccessIds([]);
      setScore(0);
      setCombo(0);
      setMaxCombo(0);
      setPairsMatched(0);
      setWavesCleared(0);
      setFinalResult(null);
      setServerSummary(null);
      setActionError(null);
      setLoadError(null);
      setShowExitConfirm(false);
      setBannerNote('แตะการ์ดโจทย์ 1 ใบ แล้วแตะการ์ดคำตอบที่คู่กันให้ไวที่สุด!');

      if (prevRunId && !prevFinished) {
        void abandonArenaRun(prevRunId).catch(() => undefined);
      }

      try {
        const res = await startArenaRun({ mode: 'match', deckId: targetDeckId });
        // A newer start (double mount / deck switch) superseded this one:
        // never let the stale response replace or close the live board.
        if (!mountedRef.current || generation !== startGenerationRef.current) return;
        if (!res.cards || res.cards.length === 0) {
          throw new Error('เซิร์ฟเวอร์แจกการ์ดไม่สำเร็จ กรุณากดลองเริ่มใหม่');
        }
        runIdRef.current = res.runId;
        setRunId(res.runId);
        setCards(res.cards ?? []);
        setNextCards(res.nextCards ?? []);
        setPoolSize(res.poolSize);
        setSeenInCycle(res.seenInCycle);
        setScore(res.state.score);
        setCombo(res.state.combo);
        setMaxCombo(res.state.maxCombo);
        setPairsMatched(res.state.pairsMatched);
        setWavesCleared(res.state.wavesCleared);
        setRewardRules(res.rewardRules);
        applyClock(res.state.deadlineAt, res.state.timeLeftSec);
        if (notice) {
          setBannerNote(notice);
        } else if (res.cycleReset) {
          setBannerNote('เล่นครบทุกคู่ในเด็คนี้แล้ว! เริ่มรอบใหม่โดยเว้นคู่ที่เพิ่งเล่น');
        }
        setRunLost(false);
        lastActivityRef.current = Date.now();
        playMatchStartSound();
        setPhase('PLAYING');
      } catch (err) {
        if (!mountedRef.current || generation !== startGenerationRef.current) return;
        setLoadError(errorMessage(err, 'เริ่มรอบจับคู่บนเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่'));
        setPhase('ERROR');
      } finally {
        if (mountedRef.current && generation === startGenerationRef.current) setBusy(false);
      }
    },
    [applyClock]
  );

  useEffect(() => {
    warmArenaConnection();
    void startRun(initialDeckId);
    // Start exactly one run on mount; deck switches go through startRun.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Countdown display driven by the server deadline; expiry finishes the run.
  useEffect(() => {
    if (phase !== 'PLAYING') return;
    const interval = window.setInterval(() => {
      const deadline = deadlineRef.current;
      if (deadline === null) return;
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setTimeLeft(left);
      if (left <= 5 && left > 0 && lastTickSecRef.current !== left) {
        lastTickSecRef.current = left;
        playTickUrgent();
      }
      if (left <= 0) {
        // Keep ticking so a failed finish retries instead of leaving a
        // dead board; finishRun itself is busy/finished-guarded.
        if (lastTickSecRef.current !== 0) {
          lastTickSecRef.current = 0;
          playTimeoutSound();
        }
        if (Date.now() - lastExpiryFinishRef.current >= 3000) {
          lastExpiryFinishRef.current = Date.now();
          void finishRun();
        }
      }
    }, 250);
    return () => window.clearInterval(interval);
  }, [phase, deadlineAt, finishRun]);

  const abandonAndExit = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (runIdRef.current && !finishedRef.current) {
        await abandonArenaRun(runIdRef.current).catch(() => undefined);
      }
    } finally {
      finishedRef.current = true;
      if (mountedRef.current) setBusy(false);
      onExit();
    }
  }, [busy, onExit]);

  const handleExitClick = () => {
    if (busy) return;
    if (pairsMatched >= 4) {
      // Enough pairs to claim a reward: let the player choose.
      setShowExitConfirm(true);
      return;
    }
    void abandonAndExit();
  };

  /**
   * The server lost this run (deploy replaced the instance/disk).
   * Seamlessly start a fresh run on the same deck with a notice instead
   * of dead-ending on an error; bounded so a persistently broken server
   * cannot loop restarts forever.
   */
  const recoverLostRun = useCallback(() => {
    const now = Date.now();
    const auto = autoRestartRef.current;
    if (auto.count >= 3 || now - auto.lastAt < 5000) {
      setRunLost(true);
      setActionError(
        'เซิร์ฟเวอร์หารอบเกมนี้ไม่พบ (อาจเพิ่งอัปเดตระบบ) กดเริ่มรอบใหม่เพื่อเล่นต่อ'
      );
      return;
    }
    auto.count += 1;
    auto.lastAt = now;
    setActionError(null);
    void startRun(
      deckId,
      'เซิร์ฟเวอร์เพิ่งอัปเดตระบบ รอบเดิมหายไป เริ่มรอบใหม่ให้อัตโนมัติแล้ว เล่นต่อได้เลย!'
    );
  }, [deckId, startRun]);
  recoverRef.current = recoverLostRun;

  // Keep the connection warm while playing so a flip never pays a
  // cold-connection cost after a thinking pause.
  useEffect(() => {
    if (phase !== 'PLAYING') return;
    const interval = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current >= 25_000) {
        lastActivityRef.current = Date.now();
        void fetch('/api/health', { method: 'GET', credentials: 'include' }).catch(
          () => undefined
        );
      }
    }, 15_000);
    return () => window.clearInterval(interval);
  }, [phase]);

  const applyVerdict = useCallback(
    (
      res: MatchAttemptResponse,
      firstCard: ArenaRunCard,
      secondCard: ArenaRunCard
    ) => {
      setScore((prevScore) => {
        const gained = res.score - prevScore;
        if (res.matched && !res.waveCleared) {
          setBannerNote(
            res.combo >= 3
              ? `คอมโบสายฟ้า x${res.combo}!${gained > 0 ? ` +${gained} คะแนน` : ''}`
              : `จับคู่ถูกต้อง!${gained > 0 ? ` +${gained} คะแนน` : ''}`
          );
        }
        return res.score;
      });
      setCombo(res.combo);
      setMaxCombo(res.maxCombo);
      setPairsMatched(res.pairsMatched);
      setWavesCleared(res.wavesCleared);
      if (res.poolSize > 0) setPoolSize(res.poolSize);
      setSeenInCycle(res.seenInCycle);
      applyClock(res.deadlineAt, res.timeLeftSec);
      if (res.nextCards) setNextCards(res.nextCards);

      if (res.waveCleared) {
        // Swap to the server's current wave (the one preloaded as
        // nextCards) immediately; no fetch needed.
        setCards(res.cards ?? []);
        playVictoryFanfare();
        setBannerNote(
          res.cycleReset
            ? 'เล่นครบทุกคู่ในเด็คนี้แล้ว! เริ่มรอบใหม่โดยเว้นคู่ที่เพิ่งเล่น'
            : 'เคลียร์กระดานสำเร็จ! กระดานถัดไปโหลดไว้ล่วงหน้าแล้ว +เวลาให้แล้ว'
        );
      } else if (res.cards) {
        const matchedById = new Map(res.cards.map((c) => [c.cardId, c.matched]));
        setCards((prev) =>
          prev.map((c) =>
            matchedById.has(c.cardId) ? { ...c, matched: matchedById.get(c.cardId)! } : c
          )
        );
      } else if (res.matched) {
        // Slim verdict (no board payload): mark the pair locally.
        setCards((prev) =>
          prev.map((c) =>
            c.cardId === firstCard.cardId || c.cardId === secondCard.cardId
              ? { ...c, matched: true }
              : c
          )
        );
      }

      if (res.matched) {
        playMatchCombo(res.combo);
        if (res.combo >= 3) playStreakSound(res.combo);
        setFlashSuccessIds([firstCard.cardId, secondCard.cardId]);
        if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
        flashTimerRef.current = window.setTimeout(() => setFlashSuccessIds([]), 340);
      } else {
        playWrongBuzz();
        setWrongCardIds([firstCard.cardId, secondCard.cardId]);
        setBannerNote('ยังไม่ตรงคู่นะ! ลองอ่านคำอีกครั้ง (เวลาลดตามกติกาเซิร์ฟเวอร์)');
        if (wrongTimerRef.current !== null) window.clearTimeout(wrongTimerRef.current);
        wrongTimerRef.current = window.setTimeout(() => setWrongCardIds([]), 340);
      }
      if (res.flagged) {
        setBannerNote('เซิร์ฟเวอร์บันทึกการจับคู่ครั้งนี้ไว้เพื่อตรวจสอบความเร็ว');
      }
      if (res.gameOver) {
        if (res.summary) {
          showSummary(res.summary, deckId);
        } else {
          void finishRun();
        }
      }
    },
    [applyClock, deckId, finishRun, showSummary]
  );

  /**
   * Optimistic flips, batched: tapping never waits on the network. Pairs
   * tapped within a short window are judged in ONE request (one auth
   * check, one DB save) instead of a serialized round-trip per pair —
   * that queue was the main perceived lag. Score/time/board reconcile
   * from each verdict in tap order.
   */
  const flushBatch = useCallback(() => {
    if (batchTimerRef.current !== null) {
      window.clearTimeout(batchTimerRef.current);
      batchTimerRef.current = null;
    }
    const batch = batchRef.current;
    if (batch.length === 0) return;
    batchRef.current = [];
    const forRunId = runIdRef.current;
    const generation = startGenerationRef.current;
    if (!forRunId) return;
    lastActivityRef.current = Date.now();
    const task = async () => {
      try {
        const verdicts = await matchAttemptsArenaRun(
          forRunId,
          batch.map((b) => ({
            cardA: b.first.cardId,
            cardB: b.second.cardId,
            clientAttemptAt: b.clientAttemptAt,
          }))
        );
        if (!mountedRef.current || generation !== startGenerationRef.current) return;
        verdicts.forEach((verdict, i) => {
          if (verdict) applyVerdict(verdict, batch[i].first, batch[i].second);
        });
      } catch (err) {
        if (!mountedRef.current || generation !== startGenerationRef.current) return;
        if (isRunNotFoundError(err)) {
          recoverLostRun();
          return;
        }
        // Response may have been lost after the server processed it:
        // resync authoritative state instead of leaving the board stuck.
        try {
          const sync = await syncMatchArenaRun(forRunId);
          if (!mountedRef.current || generation !== startGenerationRef.current) return;
          setScore(sync.score);
          setCombo(sync.combo);
          setMaxCombo(sync.maxCombo);
          setPairsMatched(sync.pairsMatched);
          setWavesCleared(sync.wavesCleared);
          if (sync.poolSize > 0) setPoolSize(sync.poolSize);
          setSeenInCycle(sync.seenInCycle);
          applyClock(sync.deadlineAt, sync.timeLeftSec);
          if (sync.cards) setCards(sync.cards);
          if (sync.nextCards) setNextCards(sync.nextCards);
          setActionError(null);
          setBannerNote('ซิงก์สถานะจากเซิร์ฟเวอร์แล้ว เล่นต่อได้เลย');
          if (sync.gameOver && sync.summary) showSummary(sync.summary, deckId);
        } catch (syncErr) {
          if (!mountedRef.current) return;
          if (isRunNotFoundError(syncErr)) {
            recoverLostRun();
            return;
          }
          setActionError(
            errorMessage(err, 'ซิงก์การจับคู่กับเซิร์ฟเวอร์ไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ต')
          );
        }
      } finally {
        pendingCountRef.current = Math.max(0, pendingCountRef.current - batch.length);
        if (mountedRef.current) {
          const doneIds = new Set(batch.flatMap((b) => [b.first.cardId, b.second.cardId]));
          setPendingCardIds((prev) => prev.filter((id) => !doneIds.has(id)));
        }
      }
    };
    attemptQueueRef.current = attemptQueueRef.current.then(task, task);
  }, [applyClock, applyVerdict, deckId, recoverLostRun, showSummary]);
  flushBatchRef.current = flushBatch;

  const enqueueAttempt = useCallback(
    (firstCard: ArenaRunCard, secondCard: ArenaRunCard) => {
      batchRef.current.push({ first: firstCard, second: secondCard, clientAttemptAt: Date.now() });
      pendingCountRef.current += 1;
      setPendingCardIds((prev) => [...prev, firstCard.cardId, secondCard.cardId]);
      lastActivityRef.current = Date.now();
      if (batchRef.current.length >= 4) {
        flushBatch();
      } else if (batchTimerRef.current === null) {
        batchTimerRef.current = window.setTimeout(() => flushBatch(), 90);
      }
    },
    [flushBatch]
  );

  const handleCardTap = (card: ArenaRunCard) => {
    if (phase !== 'PLAYING' || card.matched || pendingCardIds.includes(card.cardId)) return;
    if (!runId) return;
    if (selectedCardId === card.cardId) {
      setSelectedCardId(null);
      return;
    }
    playCardFlip();
    if (!selectedCardId) {
      setSelectedCardId(card.cardId);
      return;
    }
    const firstCard = cards.find((c) => c.cardId === selectedCardId);
    if (!firstCard || firstCard.matched || firstCard.side === card.side) {
      setSelectedCardId(card.cardId);
      return;
    }
    // Instant local feedback; server verdict reconciles in background.
    setSelectedCardId(null);
    setActionError(null);
    enqueueAttempt(firstCard, card);
  };

  if (phase === 'ERROR') {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-rose-200 bg-rose-50 p-8 text-center">
        <div className="text-base font-bold text-rose-800">เริ่มรอบจับคู่สายฟ้าไม่สำเร็จ</div>
        <p className="mt-2 text-sm text-rose-700">
          {loadError ?? 'เชื่อมต่อเซิร์ฟเวอร์เกมไม่สำเร็จ กรุณาลองใหม่'}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void startRun(deckId)}
            className="min-h-[44px] rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            ลองเริ่มใหม่
          </button>
          <button
            type="button"
            onClick={onExit}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            กลับหน้าลานเกม
          </button>
        </div>
      </div>
    );
  }

  if (phase === 'LOADING') {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-12 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
        <p className="mt-3 text-sm font-semibold text-slate-800">
          กำลังแจกการ์ดจับคู่จากเซิร์ฟเวอร์...
        </p>
      </div>
    );
  }

  if (phase === 'SUMMARY' && finalResult && serverSummary) {
    const isNewRecord = finalResult.score > bestMatchScore && finalResult.score > 0;
    const capped =
      serverSummary.coinsRequested > serverSummary.coinsGranted ||
      serverSummary.xpRequested > serverSummary.xpGranted;
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center sm:p-8">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
            <Trophy className="h-8 w-8" />
          </div>
          <p className="mt-4 text-xs font-semibold text-indigo-700">
            สรุปผลจับคู่สายฟ้า · {finalResult.deckTitleTh}
          </p>
          <h2 className="mt-1 text-2xl font-bold text-slate-900">
            {isNewRecord ? 'ทำลายสถิติใหม่สำเร็จ!' : 'ฝึกความไวสมองได้ยอดเยี่ยมมาก!'}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            จับคู่ได้ทั้งหมด {finalResult.pairsMatched} คู่ (เคลียร์ครบ {finalResult.wavesCleared} กระดาน)
          </p>

          <div className="mt-6 grid grid-cols-2 gap-3 border-y border-slate-200 py-5 sm:grid-cols-4">
            <div>
              <div className="text-xs text-slate-500">คะแนนรวม</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                {finalResult.score}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">จับคู่ถูก</div>
              <div className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums">
                {finalResult.pairsMatched} คู่
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">คอมโบสูงสุด</div>
              <div className="mt-1 font-mono text-xl font-bold text-orange-600 tabular-nums">
                x{finalResult.maxCombo}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">รางวัลที่ได้รับจริง</div>
              <div className="mt-1 font-mono text-base font-bold text-amber-700 tabular-nums">
                +{finalResult.coinsEarned} เหรียญ · +{finalResult.xpEarned} XP
              </div>
            </div>
          </div>

          {(finalResult.rewardNoteTh || capped || !serverSummary.eligible) && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm leading-relaxed text-amber-900">
              {finalResult.rewardNoteTh ? (
                <p>{finalResult.rewardNoteTh}</p>
              ) : !serverSummary.eligible ? (
                <p>รอบนี้ยังไม่เข้าเงื่อนไขรับรางวัลตามกติกาของเซิร์ฟเวอร์</p>
              ) : null}
              {capped && (
                <p className="mt-1 text-xs text-amber-800 tabular-nums">
                  คะแนนรอบนี้คิดเป็น {serverSummary.coinsRequested} เหรียญ /{' '}
                  {serverSummary.xpRequested} XP แต่ได้รับจริงตามเพดานรางวัลของเซิร์ฟเวอร์
                </p>
              )}
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {MATCH_DECKS.map((d) => (
              <button
                key={d.id}
                type="button"
                disabled={busy}
                onClick={() => {
                  setDeckId(d.id);
                  void startRun(d.id);
                }}
                className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap ${
                  d.id === deckId
                    ? 'bg-indigo-600 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {d.titleTh}
              </button>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => void startRun(deckId)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-4 w-4" />
              เล่นอีกครั้ง
            </button>
            <button
              type="button"
              onClick={onExit}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              กลับหน้าลานเกม
            </button>
          </div>
        </div>
      </div>
    );
  }

  const remainingPairs = Math.ceil(cards.filter((c) => !c.matched).length / 2);
  const totalPairs = Math.ceil(cards.length / 2);

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* Top Unobtrusive HUD */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={handleExitClick}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
            ออก
          </button>
          <div className="min-w-0">
            <div className={`text-xs font-semibold ${deck.badgeColorClass}`}>
              จับคู่สายฟ้า · กระดานที่ {wavesCleared + 1}
            </div>
            <h2 className="truncate text-sm font-bold text-slate-900 sm:text-base">
              {deck.titleTh}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm tabular-nums">
          <div
            className={`flex items-center gap-1.5 font-mono text-base font-bold ${
              timeLeft <= 10 ? 'text-rose-600' : 'text-slate-900'
            }`}
          >
            <Timer className="h-4 w-4" />
            {timeLeft} วิ
          </div>
          <div className="flex items-center gap-1 font-mono font-bold text-indigo-700">
            <Sparkles className="h-4 w-4" />
            {score} คะแนน
          </div>
          <div className="flex items-center gap-1 font-mono font-bold text-orange-600">
            <Flame className="h-4 w-4" />
            x{combo}
          </div>
          <div className="hidden items-center gap-1 font-mono text-xs font-semibold text-slate-600 sm:flex">
            <Layers className="h-3.5 w-3.5" />
            เหลือ {remainingPairs}/{totalPairs} คู่
          </div>
        </div>
      </div>

      {showExitConfirm && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-5">
          <div className="text-sm font-bold text-amber-900">ออกจากรอบจับคู่ตอนนี้?</div>
          <p className="mt-1 text-sm text-amber-800">
            จับคู่ไปแล้ว {pairsMatched} คู่ เลือกจบรอบเพื่อรับรางวัลตามที่เซิร์ฟเวอร์คำนวณ
            (สูงสุด {rewardRules.maxCoinsPerRun} เหรียญ / {rewardRules.maxXpPerRun} XP ต่อรอบ)
            หรือทิ้งรอบนี้โดยไม่รับรางวัล
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => void finishRun()}
              className="min-h-[44px] rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              จบรอบและรับรางวัล
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void abandonAndExit()}
              className="min-h-[44px] rounded-xl border border-rose-300 bg-white px-5 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
            >
              ทิ้งรอบ ไม่รับรางวัล
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setShowExitConfirm(false)}
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              เล่นต่อ
            </button>
          </div>
        </div>
      )}

      {actionError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <span>{actionError}</span>
          <button
            type="button"
            disabled={busy}
            onClick={() => (runLost ? void startRun(deckId) : void finishRun())}
            className="min-h-[38px] rounded-lg border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 whitespace-nowrap"
          >
            {runLost ? 'เริ่มรอบใหม่' : 'จบรอบเพื่อซิงก์สรุปผล'}
          </button>
        </div>
      )}

      {/* Felt Academy Card Table (60-30-10 color budget: deep velvet navy surface + crisp white cards) */}
      <div className="rounded-2xl border border-slate-800 bg-[#0F2744] p-4 shadow-sm sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-100">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-amber-300" />
            <span>{bannerNote}</span>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] text-sky-200/90 tabular-nums">
            <Coins className="h-3.5 w-3.5 text-amber-300" />
            รางวัลสูงสุด {rewardRules.maxCoinsPerRun} เหรียญ / {rewardRules.maxXpPerRun} XP ต่อรอบ
            · เซิร์ฟเวอร์ตัดสินตอนจบ
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {cards.map((card) => {
            const isSelected = selectedCardId === card.cardId;
            const isWrong = wrongCardIds.includes(card.cardId);
            const isSuccessFlash = flashSuccessIds.includes(card.cardId);
            const isPending = pendingCardIds.includes(card.cardId);

            if (card.matched && !isSuccessFlash) {
              return (
                <div
                  key={card.cardId}
                  aria-hidden="true"
                  className="min-h-[88px] rounded-xl border border-dashed border-sky-800/60 bg-[#0B1E36]/40"
                />
              );
            }

            return (
              <button
                key={card.cardId}
                type="button"
                disabled={card.matched || isPending}
                aria-pressed={isSelected}
                onClick={() => handleCardTap(card)}
                className={`group relative flex min-h-[88px] flex-col justify-between rounded-xl border-2 p-3 text-left transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-amber-300 disabled:cursor-wait ${
                  isPending
                    ? 'animate-pulse border-amber-400 bg-amber-50 text-slate-950'
                    : isSuccessFlash
                    ? 'scale-95 border-emerald-400 bg-emerald-50 text-emerald-950'
                    : isWrong
                    ? 'border-rose-500 bg-rose-50 text-rose-950'
                    : isSelected
                    ? '-translate-y-0.5 border-amber-400 bg-amber-50 text-slate-950 shadow-md'
                    : 'border-slate-200 bg-white text-slate-900 hover:-translate-y-0.5 hover:border-sky-300'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[11px] font-semibold">
                  <span
                    className={
                      card.side === 'left' ? 'text-indigo-700' : 'text-emerald-700'
                    }
                  >
                    {card.side === 'left' ? 'A · คำถาม/ศัพท์' : 'B · คำตอบ/ความหมาย'}
                  </span>
                  <span className="text-slate-400">{card.categoryTag}</span>
                </div>
                <div className="mt-2 text-sm font-bold leading-snug text-slate-900 sm:text-[15px]">
                  {card.text}
                </div>
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-sky-200">
          {poolSize > 0 && (
            <span className="tabular-nums">
              คลังเด็คนี้ {poolSize} คู่ · เล่นแล้ว {Math.min(seenInCycle, poolSize)}/{poolSize} คู่
              ไม่ซ้ำจนกว่าจะครบคลัง
            </span>
          )}
          {pendingCardIds.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              กำลังซิงก์กับเซิร์ฟเวอร์เบื้องหลัง เล่นต่อได้เลย
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
