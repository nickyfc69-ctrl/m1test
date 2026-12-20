import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Castle,
  CheckCircle2,
  Coins,
  Crown,
  Flame,
  Heart,
  HelpCircle,
  Loader2,
  RotateCcw,
  Scissors,
  ShieldCheck,
  Sparkles,
  Timer,
  XCircle,
} from 'lucide-react';
import { ExplanationModeBox } from '../ExplanationModeBox';
import { QuestionIllustration } from '../QuestionIllustration';
import {
  ArenaRewardRules,
  ArenaRunError,
  ArenaRunQuestion,
  ArenaRunState,
  ArenaRunSummary,
  DEFAULT_ARENA_REWARD_RULES,
  abandonArenaRun,
  answerArenaRun,
  fiftyArenaRun,
  finishArenaRun,
  heartBoostArenaRun,
  hintArenaRun,
  nextArenaRunQuestion,
  pushArenaRun,
  startArenaRun,
} from '../../lib/arenaRunClient';
import { CHOICE_LABELS, GradeLevel, SubjectKey } from '../../types/exam';
import { PowerUpKey, TOWER_FORTRESS_IMAGE_SRC } from '../../lib/gameArenaEngine';
import {
  playBossHit,
  playCoinCollect,
  playCorrectChime,
  playPowerUpSound,
  playTowerFloorUp,
  playVictoryFanfare,
  playMatchStartSound,
  playPlayerDamageSound,
  playStreakSound,
  playWrongBuzz,
} from '../../lib/gameSoundFx';

export type TowerSubjectFilter = 'onet' | 'all' | 'math' | 'science' | 'english' | 'thai';

export interface TowerRunSummary {
  subjectFilter: TowerSubjectFilter;
  floorsCleared: number;
  correctCount: number;
  totalAnswered: number;
  maxCombo: number;
  cashedOut: boolean;
  /** Actual coins granted by the server (already capped). */
  coinsEarned: number;
  /** Actual XP granted by the server (already capped). */
  xpEarned: number;
  /** Server explanation of the reward (caps, eligibility, ...). */
  rewardNoteTh?: string;
}

interface TowerClimbModeProps {
  currentGrade: GradeLevel;
  subjectFilter: TowerSubjectFilter;
  bestTowerFloor: number;
  powerUps: Record<PowerUpKey, number>;
  onConsumePowerUp: (key: PowerUpKey) => boolean;
  onAnswerProgress: (params: { isCorrect: boolean; currentCombo: number; speedCrit: boolean }) => void;
  onFinish: (summary: TowerRunSummary) => void;
  onExit: () => void;
}

interface RevealedTowerAnswer {
  chosenIndex: number;
  correctIndex: number;
  isCorrect: boolean;
  explanation: string;
  speedCrit: boolean;
  flagged: boolean;
  elapsedSec: number;
}

const MAX_HEARTS = 3;
const SUBJECT_KEYS: SubjectKey[] = ['math', 'science', 'english', 'thai', 'social', 'aptitude'];

function getFloorZoneInfo(floor: number): { zoneTh: string; tierLabel: string; isMiniBoss: boolean } {
  const isMiniBoss = floor > 0 && floor % 5 === 0;
  if (floor <= 3) {
    return { zoneTh: 'ชั้นฐานหอคอยนักปราชญ์', tierLabel: 'ระดับพื้นฐาน', isMiniBoss };
  }
  if (floor <= 6) {
    return { zoneTh: 'หอสมุดลอยฟ้า', tierLabel: 'ระดับกลาง', isMiniBoss };
  }
  if (floor <= 9) {
    return { zoneTh: 'หอดูดาวมหาปราชญ์', tierLabel: 'ระดับเข้มข้น', isMiniBoss };
  }
  return { zoneTh: 'ยอดปราสาทสอบเข้า ม.1', tierLabel: 'ระดับเซียน', isMiniBoss };
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export const TowerClimbMode: React.FC<TowerClimbModeProps> = ({
  subjectFilter,
  bestTowerFloor,
  powerUps,
  onConsumePowerUp,
  onAnswerProgress,
  onFinish,
  onExit,
}) => {
  const [phase, setPhase] = useState<'LOADING' | 'PLAYING' | 'MILESTONE_CHOICE' | 'SUMMARY' | 'ERROR'>('LOADING');
  const [runId, setRunId] = useState<string | null>(null);
  const [question, setQuestion] = useState<ArenaRunQuestion | null>(null);
  const [pendingQuestion, setPendingQuestion] = useState<ArenaRunQuestion | null>(null);
  const [runState, setRunState] = useState<ArenaRunState | null>(null);
  const [rewardRules, setRewardRules] = useState<ArenaRewardRules>(DEFAULT_ARENA_REWARD_RULES.tower);
  const [revealed, setRevealed] = useState<RevealedTowerAnswer | null>(null);
  const [gameOver, setGameOver] = useState<boolean>(false);
  const [serverSummary, setServerSummary] = useState<ArenaRunSummary | null>(null);
  const [eliminatedChoices, setEliminatedChoices] = useState<number[]>([]);
  const [fiftyUnsupported, setFiftyUnsupported] = useState<boolean>(false);
  // Displayed item counts: snapshotted on mount (the parent may resync the
  // prop from the server inventory mid-run) and decremented only after the
  // server confirms a power-up was actually consumed.
  const [displayedCounts, setDisplayedCounts] = useState<Record<PowerUpKey, number>>(() => ({
    fiftyFifty: powerUps.fiftyFifty ?? 0,
    heartTimeBoost: powerUps.heartTimeBoost ?? 0,
    hintRadar: powerUps.hintRadar ?? 0,
  }));
  const [hintText, setHintText] = useState<string | null>(null);
  const [hintUsed, setHintUsed] = useState<boolean>(false);
  const [heartUsed, setHeartUsed] = useState<boolean>(false);
  const [powerUpBusy, setPowerUpBusy] = useState<'hint' | 'heart' | null>(null);
  const [powerUpError, setPowerUpError] = useState<string | null>(null);
  const [bannerText, setBannerText] = useState<string>('ปีนหอคอยทีละชั้น ทุกชั้นที่ 5 คือหอสมบัติด่านมินิบอส เลือกรับรางวัลหรือเสี่ยงลุยต่อได้!');
  const [actionError, setActionError] = useState<string | null>(null);
  const [questionElapsedSec, setQuestionElapsedSec] = useState<number>(0);
  const [busy, setBusy] = useState<boolean>(false);
  const [bannerImgFailed, setBannerImgFailed] = useState<boolean>(false);
  const [summary, setSummary] = useState<TowerRunSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showExitConfirm, setShowExitConfirm] = useState<boolean>(false);

  const questionStartMsRef = useRef<number>(Date.now());
  const finishedRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const runIdRef = useRef<string | null>(null);
  const lastMilestoneRef = useRef<number>(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const floor = runState?.floor ?? 1;
  const floorsCleared = runState?.floorsCleared ?? 0;
  const hearts = runState?.hearts ?? MAX_HEARTS;
  const combo = runState?.combo ?? 0;
  const multiplier = runState?.multiplier ?? 1;
  const zoneInfo = useMemo(() => getFloorZoneInfo(floor), [floor]);

  // Display-only estimate; the server decides the real grant at the end.
  const estimatedCoins = Math.min(
    rewardRules.maxCoinsPerRun,
    Math.round(floorsCleared * 4 * multiplier)
  );
  const estimatedXp = Math.min(rewardRules.maxXpPerRun, floorsCleared * 6);

  const loadTowerRun = useCallback(async () => {
    const prevRunId = runIdRef.current;
    const prevFinished = finishedRef.current;
    setPhase('LOADING');
    setBusy(true);
    finishedRef.current = false;
    lastMilestoneRef.current = 0;
    setRevealed(null);
    setPendingQuestion(null);
    setServerSummary(null);
    setGameOver(false);
    setEliminatedChoices([]);
    setFiftyUnsupported(false);
    setHintText(null);
    setHintUsed(false);
    setHeartUsed(false);
    setPowerUpBusy(null);
    setPowerUpError(null);
    setSummary(null);
    setActionError(null);
    setLoadError(null);
    setShowExitConfirm(false);
    setBannerText('ปีนหอคอยทีละชั้น ทุกชั้นที่ 5 คือหอสมบัติด่านมินิบอส เลือกรับรางวัลหรือเสี่ยงลุยต่อได้!');
    questionStartMsRef.current = Date.now();
    setQuestionElapsedSec(0);

    // Abandon a previous unfinished run before starting a new one.
    if (prevRunId && !prevFinished) {
      void abandonArenaRun(prevRunId).catch(() => undefined);
    }

    try {
      const res = await startArenaRun({ mode: 'tower', subject: subjectFilter });
      if (!mountedRef.current) return;
      runIdRef.current = res.runId;
      setRunId(res.runId);
      setQuestion(res.question);
      setRunState(res.state);
      setRewardRules(res.rewardRules);
      if (res.cycleReset) {
        setBannerText('เล่นครบทุกข้อในคลังชุดนี้แล้ว! เริ่มรอบคำถามใหม่โดยไม่ซ้ำข้อที่เพิ่งเล่น');
      }
      playPowerUpSound();
      playMatchStartSound();
      setPhase('PLAYING');
    } catch (err) {
      if (!mountedRef.current) return;
      setLoadError(errorMessage(err, 'เริ่มรอบหอคอยบนเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่'));
      setPhase('ERROR');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, [subjectFilter]);

  useEffect(() => {
    void loadTowerRun();
    // Start exactly one run on mount; replay is via the summary button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live per-question timer (display only; speed crit is judged server-side)
  useEffect(() => {
    if (phase !== 'PLAYING' || revealed || !question) return;
    questionStartMsRef.current = Date.now();
    setQuestionElapsedSec(0);
    const timer = window.setInterval(() => {
      setQuestionElapsedSec(Math.floor((Date.now() - questionStartMsRef.current) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [phase, question, revealed]);

  const showSummary = useCallback(
    (server: ArenaRunSummary, cashedOut: boolean) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      if (cashedOut || server.victory || server.floorsCleared >= 5) {
        playVictoryFanfare();
      }
      const result: TowerRunSummary = {
        subjectFilter,
        floorsCleared: server.floorsCleared,
        correctCount: server.correct,
        totalAnswered: server.answered,
        maxCombo: server.maxCombo,
        cashedOut,
        coinsEarned: server.coinsGranted,
        xpEarned: server.xpGranted,
        rewardNoteTh: server.rewardNoteTh,
      };
      setServerSummary(server);
      setSummary(result);
      setShowExitConfirm(false);
      setPhase('SUMMARY');
      onFinish(result);
    },
    [onFinish, subjectFilter]
  );

  /** Cash out / finish: server computes the actual capped reward. */
  const finishRun = useCallback(
    async (cashedOut: boolean) => {
      if (busy || finishedRef.current) return;
      if (serverSummary) {
        showSummary(serverSummary, cashedOut);
        return;
      }
      if (!runId) return;
      setBusy(true);
      setActionError(null);
      try {
        const { summary: server } = await finishArenaRun(runId, 'tower');
        if (!mountedRef.current) return;
        showSummary(server, cashedOut);
      } catch (err) {
        if (!mountedRef.current) return;
        setActionError(errorMessage(err, 'จบรอบบนเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองอีกครั้ง'));
      } finally {
        if (mountedRef.current) setBusy(false);
      }
    },
    [busy, runId, serverSummary, showSummary]
  );

  const abandonAndExit = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (runId && !finishedRef.current) {
        await abandonArenaRun(runId).catch(() => undefined);
      }
    } finally {
      finishedRef.current = true;
      if (mountedRef.current) setBusy(false);
      onExit();
    }
  }, [busy, onExit, runId]);

  const handleExitClick = () => {
    if (busy) return;
    if (!runState || runState.answered === 0) {
      void abandonAndExit();
      return;
    }
    setShowExitConfirm(true);
  };

  const handleSelectChoice = async (choiceIdx: number) => {
    if (!question || !runId || revealed || busy || powerUpBusy) return;
    if (eliminatedChoices.includes(choiceIdx)) return;
    setBusy(true);
    setActionError(null);
    const elapsedSec = Math.max(1, Math.round((Date.now() - questionStartMsRef.current) / 1000));
    try {
      const res = await answerArenaRun(runId, question.id, choiceIdx, runState ?? undefined);
      if (!mountedRef.current) return;
      setRunState(res.state);
      setPendingQuestion(res.nextQuestion);
      setGameOver(res.gameOver || res.summary !== null);
      if (res.summary) setServerSummary(res.summary);
      setRevealed({
        chosenIndex: choiceIdx,
        correctIndex: res.correctIndex,
        isCorrect: res.correct,
        explanation: res.explanationTh,
        speedCrit: res.speedCrit,
        flagged: res.flagged,
        elapsedSec,
      });
      onAnswerProgress({
        isCorrect: res.correct,
        currentCombo: res.state.combo,
        speedCrit: res.speedCrit,
      });

      if (res.correct) {
        if (res.state.combo > 0 && res.state.combo % 3 === 0) {
          playBossHit(true);
          setBannerText(`คอมโบ x${res.state.combo}! พิชิตชั้นที่ ${res.state.floorsCleared} สำเร็จ`);
        } else if (zoneInfo.isMiniBoss) {
          playTowerFloorUp(true);
          setBannerText(`พิชิตด่านมินิบอสชั้นที่ ${floor} สำเร็จ!`);
        } else {
          playCorrectChime(res.state.combo);
          if (res.state.combo >= 3) playStreakSound(res.state.combo);
          setBannerText(
            res.speedCrit
              ? `ตอบไวสายฟ้า (${elapsedSec} วิ)! พิชิตชั้นที่ ${res.state.floorsCleared} สำเร็จ`
              : `ผ่านชั้นที่ ${res.state.floorsCleared} สำเร็จ!`
          );
        }
      } else {
        playWrongBuzz();
        playPlayerDamageSound();
        setBannerText(
          res.state.hearts <= 0
            ? 'หัวใจหมดแล้ว! อ่านเฉลยข้อนี้แล้วกดดูสรุปรางวัลหอคอยได้เลย'
            : `พลาดไปนิดเดียว! เสียหัวใจ 1 ดวง (เหลือ ${res.state.hearts}/${Math.max(MAX_HEARTS, res.state.hearts)} ดวง)`
        );
      }
    } catch (err) {
      if (!mountedRef.current) return;
      // Keep the question on screen; the player can tap again to retry,
      // or finish the run to resync the summary from the server (409).
      setActionError(errorMessage(err, 'ส่งคำตอบไปเซิร์ฟเวอร์ไม่สำเร็จ กรุณาแตะตัวเลือกอีกครั้ง'));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  /** Show the pending next question and tell the server it is on screen. */
  const advanceToQuestion = useCallback(
    async (next: ArenaRunQuestion) => {
      if (!runId) return;
      setBusy(true);
      setActionError(null);
      try {
        await nextArenaRunQuestion(runId, next.id);
        if (!mountedRef.current) return;
        setQuestion(next);
        setPendingQuestion(null);
        setRevealed(null);
        setEliminatedChoices([]);
        setHintText(null);
        setPowerUpError(null);
        setPhase('PLAYING');
        playTowerFloorUp((runState?.floor ?? 1) % 5 === 0);
      } catch (err) {
        if (!mountedRef.current) return;
        setActionError(
          errorMessage(err, 'โหลดคำถามข้อถัดไปจากเซิร์ฟเวอร์ไม่สำเร็จ กรุณากดปุ่มเดิมอีกครั้ง')
        );
      } finally {
        if (mountedRef.current) setBusy(false);
      }
    },
    [question?.id, runId, runState?.floor]
  );

  const handleAdvanceFloor = async () => {
    if (!revealed || busy) return;
    if (gameOver || hearts <= 0) {
      await finishRun(false);
      return;
    }
    const milestoneDue =
      revealed.isCorrect &&
      floorsCleared > 0 &&
      floorsCleared % 5 === 0 &&
      floorsCleared > lastMilestoneRef.current;
    if (milestoneDue) {
      lastMilestoneRef.current = floorsCleared;
      playCoinCollect();
      setPhase('MILESTONE_CHOICE');
      return;
    }
    if (!pendingQuestion) {
      // No next question from the server: finish and claim the reward.
      await finishRun(true);
      return;
    }
    await advanceToQuestion(pendingQuestion);
  };

  const handlePushLuck = async () => {
    if (!runId || busy) return;
    setBusy(true);
    setActionError(null);
    try {
      const res = await pushArenaRun(runId, runState ?? undefined);
      if (!mountedRef.current) return;
      setRunState(res.state);
      const next = res.nextQuestion ?? pendingQuestion;
      setBannerText(
        `เสี่ยงลุยต่อ! ตัวคูณรางวัลตอนนี้ x${res.state.multiplier} หัวใจ ${res.state.hearts}/${Math.max(MAX_HEARTS, res.state.hearts)} ดวง`
      );
      if (!next) {
        setActionError('เซิร์ฟเวอร์ไม่ได้ส่งคำถามข้อถัดไปมา กรุณากดรับรางวัลลงหอแทน');
        return;
      }
      // advanceToQuestion toggles busy itself; release our lock first.
      setBusy(false);
      await advanceToQuestion(next);
    } catch (err) {
      if (!mountedRef.current) return;
      setActionError(
        errorMessage(err, 'เสี่ยงลุยต่อไม่สำเร็จ กรุณาลองอีกครั้งหรือรับรางวัลลงหอ')
      );
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const decrementDisplayedCount = useCallback((key: PowerUpKey) => {
    setDisplayedCounts((prev) => ({ ...prev, [key]: Math.max(0, (prev[key] ?? 0) - 1) }));
  }, []);

  const handleUseFiftyFifty = async () => {
    if (!question || !runId || revealed || busy || powerUpBusy || fiftyUnsupported) return;
    if (eliminatedChoices.length > 0 || displayedCounts.fiftyFifty <= 0) return;
    setBusy(true);
    setActionError(null);
    try {
      const res = await fiftyArenaRun(runId, question.id);
      if (!mountedRef.current) return;
      // Consume the shop item only after the server actually helped.
      onConsumePowerUp('fiftyFifty');
      decrementDisplayedCount('fiftyFifty');
      setEliminatedChoices(res.eliminatedIndices);
      playPowerUpSound();
      setBannerText('ตัดตัวเลือกผิดออกให้แล้ว เหลือ 2 ตัวเลือกให้ตัดสินใจ!');
    } catch (err) {
      if (!mountedRef.current) return;
      if (err instanceof ArenaRunError && err.status === 400) {
        // Server does not support 50:50 in this mode yet: disable, no charge.
        setFiftyUnsupported(true);
        setBannerText('ไอเทมตัดช้อยส์ 50:50 ยังใช้ในโหมดหอคอยเซิร์ฟเวอร์ไม่ได้ (ไม่หักไอเทม)');
      } else {
        setActionError(errorMessage(err, 'ใช้ไอเทม 50:50 ไม่สำเร็จ กรุณาลองอีกครั้ง'));
      }
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  /**
   * Hint radar (once/run): the server consumes the item only on success.
   * A 409 (this question has no hint / no item / already used) consumes
   * nothing — show its Thai reason and keep the button usable for a later
   * question, unless the server says it was already used this run.
   */
  const handleUseHint = async () => {
    if (!question || !runId || revealed || busy || powerUpBusy || hintUsed) return;
    setPowerUpBusy('hint');
    setPowerUpError(null);
    try {
      const res = await hintArenaRun(runId, question.id);
      if (!mountedRef.current) return;
      onConsumePowerUp('hintRadar');
      decrementDisplayedCount('hintRadar');
      setHintUsed(true);
      setHintText(res.hint);
      playPowerUpSound();
      setBannerText('เรดาร์คำใบ้ทำงานแล้ว! อ่านคำใบ้ด้านล่างแล้วเลือกคำตอบได้เลย');
    } catch (err) {
      if (!mountedRef.current) return;
      const message = errorMessage(err, 'ใช้เรดาร์คำใบ้ไม่สำเร็จ กรุณาลองอีกครั้ง');
      if (err instanceof ArenaRunError && err.status === 409 && message.includes('ไปแล้ว')) {
        setHintUsed(true);
      }
      setPowerUpError(message);
    } finally {
      if (mountedRef.current) setPowerUpBusy(null);
    }
  };

  /**
   * Heart boost (once/run, hearts +1 with no cap): hearts come from the
   * server state in the response, never guessed locally. A 409 consumes
   * nothing — show its Thai reason in the banner.
   */
  const handleUseHeartBoost = async () => {
    if (!runId || busy || powerUpBusy || heartUsed || gameOver || serverSummary) return;
    setPowerUpBusy('heart');
    setPowerUpError(null);
    try {
      const res = await heartBoostArenaRun(runId, runState ?? undefined);
      if (!mountedRef.current) return;
      onConsumePowerUp('heartTimeBoost');
      decrementDisplayedCount('heartTimeBoost');
      setHeartUsed(true);
      setRunState(res.state);
      playPowerUpSound();
      setBannerText(`ฟื้นหัวใจ +1 แล้ว! ตอนนี้มีหัวใจ ${res.state.hearts} ดวง ลุยต่อได้เลย`);
    } catch (err) {
      if (!mountedRef.current) return;
      const message = errorMessage(err, 'ใช้ไอเทมฟื้นหัวใจไม่สำเร็จ กรุณาลองอีกครั้ง');
      if (err instanceof ArenaRunError && err.status === 409 && message.includes('ไปแล้ว')) {
        setHeartUsed(true);
      }
      setPowerUpError(message);
    } finally {
      if (mountedRef.current) setPowerUpBusy(null);
    }
  };

  if (phase === 'ERROR') {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-rose-200 bg-rose-50 p-8 text-center">
        <div className="text-base font-bold text-rose-800">เริ่มรอบหอคอยไม่สำเร็จ</div>
        <p className="mt-2 text-sm text-rose-700">
          {loadError ?? 'เชื่อมต่อเซิร์ฟเวอร์เกมไม่สำเร็จ กรุณาลองใหม่'}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void loadTowerRun()}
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
        <Loader2 className="h-8 w-8 animate-spin text-amber-600" />
        <p className="mt-3 text-sm font-semibold text-slate-800">
          กำลังเปิดประตูหอคอยนักปราชญ์และเตรียมคำถามจากเซิร์ฟเวอร์...
        </p>
      </div>
    );
  }

  if (phase === 'MILESTONE_CHOICE') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="overflow-hidden rounded-2xl border border-amber-300 bg-white shadow-sm">
          <div className="relative h-44 w-full bg-slate-900">
            {!bannerImgFailed && (
              <img
                src={TOWER_FORTRESS_IMAGE_SRC}
                alt="หอคอยนักปราชญ์"
                referrerPolicy="no-referrer"
                onError={() => setBannerImgFailed(true)}
                className="h-full w-full object-cover opacity-80"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/40 to-transparent" />
            <div className="absolute bottom-4 left-5 right-5 text-white">
              <div className="text-xs font-semibold text-amber-300">
                ผ่านด่านมินิบอสชั้นที่ {floorsCleared} สำเร็จ!
              </div>
              <h2 className="mt-0.5 text-xl font-bold sm:text-2xl">
                เลือกรับรางวัลลงหอ หรือเสี่ยงลุยชั้นที่ {floorsCleared + 1} ต่อ?
              </h2>
            </div>
          </div>

          <div className="p-6">
            <div className="grid grid-cols-3 gap-3 rounded-xl bg-amber-50/70 p-4 text-center tabular-nums">
              <div>
                <div className="text-xs text-slate-500">รางวัลประมาณการ</div>
                <div className="mt-1 font-mono text-lg font-bold text-amber-700">
                  ~{estimatedCoins} เหรียญ
                </div>
                <div className="text-[11px] text-slate-500">
                  เซิร์ฟเวอร์ตัดสินตอนจบ สูงสุด {rewardRules.maxCoinsPerRun} เหรียญ /{' '}
                  {rewardRules.maxXpPerRun} XP ต่อรอบ
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">ตัวคูณปัจจุบัน</div>
                <div className="mt-1 font-mono text-lg font-bold text-slate-900">
                  x{multiplier}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">หัวใจคงเหลือ</div>
                <div className="mt-1 font-mono text-lg font-bold text-rose-600">
                  {hearts}/{Math.max(MAX_HEARTS, hearts)}
                </div>
              </div>
            </div>

            {actionError && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                {actionError}
              </div>
            )}

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void finishRun(true)}
                className="flex min-h-[56px] flex-col items-center justify-center rounded-xl border-2 border-emerald-500 bg-emerald-50 px-4 py-3 text-center transition-colors hover:bg-emerald-100 disabled:opacity-50"
              >
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-900">
                  <ShieldCheck className="h-4 w-4" />
                  รับรางวัลลงหอปลอดภัย
                </span>
                <span className="mt-0.5 text-xs text-emerald-700">
                  จบรอบตอนนี้ เซิร์ฟเวอร์คำนวณรางวัลจริงให้ทันที
                </span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePushLuck()}
                className="flex min-h-[56px] flex-col items-center justify-center rounded-xl bg-slate-900 px-4 py-3 text-center text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
              >
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-amber-300">
                  <Crown className="h-4 w-4" />
                  เสี่ยงลุยชั้นที่ {floorsCleared + 1} ต่อ!
                </span>
                <span className="mt-0.5 text-xs text-slate-200">
                  {busy ? 'กำลังเชื่อมต่อเซิร์ฟเวอร์...' : 'ตัวคูณรางวัลเพิ่มขึ้นตามที่เซิร์ฟเวอร์กำหนด'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'SUMMARY' && summary && serverSummary) {
    const isRecord = summary.floorsCleared > bestTowerFloor && summary.floorsCleared > 0;
    const accuracy =
      summary.totalAnswered > 0
        ? Math.round((summary.correctCount / summary.totalAnswered) * 100)
        : 0;
    const capped =
      serverSummary.coinsRequested > serverSummary.coinsGranted ||
      serverSummary.xpRequested > serverSummary.xpGranted;

    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center sm:p-8">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
            <Castle className="h-8 w-8" />
          </div>
          <p className="mt-4 text-xs font-semibold text-amber-700">
            สรุปการผจญภัย · หอคอยนักปราชญ์
          </p>
          <h2 className="mt-1 text-2xl font-bold text-slate-900">
            {summary.cashedOut
              ? `ลงหออย่างผู้ชนะ! พิชิตครบ ${summary.floorsCleared} ชั้น`
              : `สู้ได้ยอดเยี่ยม! พิชิตได้ ${summary.floorsCleared} ชั้น`}
          </h2>
          {isRecord && (
            <p className="mt-1 text-sm font-semibold text-emerald-700">
              ทำลายสถิติหอคอยสูงสุดเดิม ({bestTowerFloor} ชั้น) สำเร็จ!
            </p>
          )}

          <div className="mt-6 grid grid-cols-2 gap-3 border-y border-slate-200 py-5 sm:grid-cols-4">
            <div>
              <div className="text-xs text-slate-500">พิชิตได้</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                {summary.floorsCleared} ชั้น
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">ความแม่นยำ</div>
              <div className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums">
                {accuracy}%
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">คอมโบสูงสุด</div>
              <div className="mt-1 font-mono text-xl font-bold text-orange-600 tabular-nums">
                x{summary.maxCombo}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">รางวัลที่ได้รับจริง</div>
              <div className="mt-1 font-mono text-base font-bold text-amber-700 tabular-nums">
                +{summary.coinsEarned} เหรียญ · +{summary.xpEarned} XP
              </div>
            </div>
          </div>

          {(summary.rewardNoteTh || capped || !serverSummary.eligible) && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm leading-relaxed text-amber-900">
              {summary.rewardNoteTh ? (
                <p>{summary.rewardNoteTh}</p>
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

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => void loadTowerRun()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-4 w-4" />
              ปีนหอคอยอีกครั้ง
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

  const questionSubject = question && SUBJECT_KEYS.includes(question.subject as SubjectKey)
    ? (question.subject as SubjectKey)
    : undefined;

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      {/* Tower Fortress HUD */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 text-white">
        <div className="relative px-4 py-4 sm:px-6">
          {!bannerImgFailed && (
            <img
              src={TOWER_FORTRESS_IMAGE_SRC}
              alt="หอคอยนักปราชญ์"
              referrerPolicy="no-referrer"
              onError={() => setBannerImgFailed(true)}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-25"
            />
          )}
          <div className="relative flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={handleExitClick}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/20 bg-slate-950/60 px-3 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-4 w-4" />
                ออก
              </button>
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-amber-300">
                  <span className="font-bold">
                    {zoneInfo.isMiniBoss ? 'ด่านมินิบอสสมบัติ' : zoneInfo.zoneTh}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{zoneInfo.tierLabel}</span>
                </div>
                <h2 className="text-lg font-bold tabular-nums sm:text-xl">
                  หอคอยชั้นที่ {floor}
                </h2>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm tabular-nums">
              <div className="flex items-center gap-1" aria-label={`หัวใจ ${hearts} จาก ${Math.max(MAX_HEARTS, hearts)}`}>
                {Array.from({ length: Math.max(MAX_HEARTS, hearts) }).map((_, i) => (
                  <Heart
                    key={i}
                    className={`h-4 w-4 ${
                      i < hearts ? 'fill-rose-500 text-rose-500' : 'text-slate-600'
                    }`}
                  />
                ))}
              </div>
              <div
                className="flex items-center gap-1 font-mono font-bold text-amber-300"
                title="ประมาณการ เซิร์ฟเวอร์ตัดสินตอนจบ"
              >
                <Coins className="h-4 w-4" />
                หีบ ~{estimatedCoins}/{rewardRules.maxCoinsPerRun}
              </div>
              <div className="flex items-center gap-1 font-mono font-bold text-orange-300">
                <Flame className="h-4 w-4" />
                x{combo}
              </div>
              <div className="flex items-center gap-1 font-mono text-sky-200">
                <Timer className="h-4 w-4" />
                {questionElapsedSec} วิ
              </div>
            </div>
          </div>

          <p className="relative mt-2.5 text-xs text-slate-200">{bannerText}</p>
          <p className="relative mt-1 text-[11px] text-slate-400 tabular-nums">
            รางวัลในหีบเป็นประมาณการ (~{estimatedCoins} เหรียญ / ~{estimatedXp} XP)
            เซิร์ฟเวอร์ตัดสินตอนจบ สูงสุด {rewardRules.maxCoinsPerRun} เหรียญ /{' '}
            {rewardRules.maxXpPerRun} XP ต่อรอบ
          </p>
        </div>
      </div>

      {showExitConfirm && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-5">
          <div className="text-sm font-bold text-amber-900">ออกจากหอคอยตอนนี้?</div>
          <p className="mt-1 text-sm text-amber-800">
            พิชิตไปแล้ว {floorsCleared} ชั้น เลือกจบรอบเพื่อรับรางวัลตามที่เซิร์ฟเวอร์คำนวณ
            หรือทิ้งรอบนี้โดยไม่รับรางวัล
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => void finishRun(true)}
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
              ปีนต่อ
            </button>
          </div>
          {actionError && <p className="mt-3 text-sm text-rose-700">{actionError}</p>}
        </div>
      )}

      {/* Power-up Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={
              busy ||
              Boolean(powerUpBusy) ||
              Boolean(revealed) ||
              eliminatedChoices.length > 0 ||
              fiftyUnsupported ||
              displayedCounts.fiftyFifty <= 0
            }
            onClick={() => void handleUseFiftyFifty()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-45 whitespace-nowrap"
          >
            <Scissors className="h-3.5 w-3.5 text-sky-600" />
            ตัดช้อยส์ 50:50 ({displayedCounts.fiftyFifty})
          </button>
          <button
            type="button"
            disabled={busy || Boolean(powerUpBusy) || heartUsed || gameOver || Boolean(serverSummary)}
            onClick={() => void handleUseHeartBoost()}
            title={heartUsed ? 'ใช้ไอเทมฟื้นหัวใจในรอบนี้ไปแล้ว' : 'ฟื้นหัวใจ +1 (ใช้ได้ครั้งเดียวต่อรอบ)'}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-45 whitespace-nowrap"
          >
            {powerUpBusy === 'heart' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-rose-600" />
            ) : (
              <Heart className="h-3.5 w-3.5 text-rose-600" />
            )}
            {powerUpBusy === 'heart'
              ? 'กำลังฟื้นหัวใจ…'
              : heartUsed
                ? `ฟื้นหัวใจ +1 (ใช้แล้ว · เหลือ ${displayedCounts.heartTimeBoost})`
                : `ฟื้นหัวใจ +1 (${displayedCounts.heartTimeBoost})`}
          </button>
          <button
            type="button"
            disabled={busy || Boolean(powerUpBusy) || Boolean(revealed) || hintUsed}
            onClick={() => void handleUseHint()}
            title={hintUsed ? 'ใช้เรดาร์คำใบ้ในรอบนี้ไปแล้ว' : 'เปิดคำใบ้ของข้อนี้ (ใช้ได้ครั้งเดียวต่อรอบ)'}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-45 whitespace-nowrap"
          >
            {powerUpBusy === 'hint' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-600" />
            ) : (
              <HelpCircle className="h-3.5 w-3.5 text-amber-600" />
            )}
            {powerUpBusy === 'hint'
              ? 'กำลังเปิดคำใบ้…'
              : hintUsed
                ? `เปิดคำใบ้ (ใช้แล้ว · เหลือ ${displayedCounts.hintRadar})`
                : `เปิดคำใบ้ (${displayedCounts.hintRadar})`}
          </button>
        </div>

        <div className="text-xs font-medium text-slate-500">
          ไอเทมแต่ละชนิดใช้ได้ครั้งเดียวต่อรอบ หักจากกระเป๋าเมื่อใช้สำเร็จเท่านั้น
          {fiftyUnsupported ? ' · 50:50 ใช้ไม่ได้ในรอบนี้' : ''}
        </div>
      </div>

      {powerUpError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
        >
          {powerUpError}
        </div>
      )}

      {hintText && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900"
        >
          <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            <span className="font-bold">คำใบ้: </span>
            {hintText}
          </span>
        </div>
      )}

      {actionError && !showExitConfirm && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <span>{actionError}</span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void finishRun(floorsCleared >= 5)}
            className="min-h-[38px] rounded-lg border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 whitespace-nowrap"
          >
            จบรอบเพื่อซิงก์สรุปผล
          </button>
        </div>
      )}

      {/* Active Question Card */}
      {question && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="font-semibold text-slate-700">
              {question.subjectLabel || question.subject}
            </span>
            <span className="font-mono tabular-nums">
              ชั้นที่ {floor} · ตัวคูณ x{multiplier}
            </span>
          </div>

          <h3 className="mt-3 text-base font-bold leading-relaxed text-slate-900 sm:text-lg">
            {question.questionText}
          </h3>

          {question.illustration_type && question.illustration_type !== 'none' && (
            <div className="mt-3">
              <QuestionIllustration
                type={question.illustration_type}
                data={question.illustration_data ?? undefined}
                compact
              />
            </div>
          )}

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {question.choices.map((choice, idx) => {
              const isEliminated = eliminatedChoices.includes(idx);
              const isChosen = revealed?.chosenIndex === idx;
              const isCorrectChoice = revealed?.correctIndex === idx;
              const labelChar = CHOICE_LABELS[idx] ?? String(idx + 1);

              let btnStyle =
                'border-slate-200 bg-white text-slate-900 hover:border-sky-400 hover:bg-sky-50/40';
              if (revealed) {
                if (isCorrectChoice) {
                  btnStyle = 'border-emerald-500 bg-emerald-50 text-emerald-950';
                } else if (isChosen && !revealed.isCorrect) {
                  btnStyle = 'border-rose-400 bg-rose-50 text-rose-950';
                } else {
                  btnStyle = 'border-slate-200 bg-slate-50 text-slate-400 opacity-70';
                }
              } else if (isEliminated) {
                btnStyle = 'border-slate-200 bg-slate-100 text-slate-400 line-through opacity-50';
              }

              return (
                <button
                  key={idx}
                  type="button"
                  disabled={Boolean(revealed) || isEliminated || busy || Boolean(powerUpBusy)}
                  onClick={() => void handleSelectChoice(idx)}
                  className={`flex min-h-[54px] items-start gap-3 rounded-xl border-2 p-3.5 text-left text-sm font-medium transition-colors ${btnStyle}`}
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 font-mono text-xs font-bold text-slate-700">
                    {labelChar}
                  </span>
                  <span className="flex-1 leading-snug">{choice}</span>
                  {revealed && isCorrectChoice && (
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                  )}
                  {revealed && isChosen && !revealed.isCorrect && (
                    <XCircle className="h-5 w-5 shrink-0 text-rose-600" />
                  )}
                </button>
              );
            })}
          </div>

          {busy && !revealed && (
            <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              กำลังส่งให้เซิร์ฟเวอร์ตรวจ...
            </p>
          )}

          {revealed && (
            <div className="mt-5 space-y-4 border-t border-slate-200 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-bold">
                  {revealed.isCorrect ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-700">
                      <Sparkles className="h-4 w-4" />
                      ถูกต้อง! ({revealed.elapsedSec} วิ)
                      {revealed.speedCrit ? ' · โบนัสตอบไว!' : ''}
                    </span>
                  ) : (
                    <span className="text-rose-700">
                      ยังไม่ถูกนะ ({revealed.elapsedSec} วิ) — ลองดูวิธีคิดด้านล่างแล้วลุยต่อ!
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleAdvanceFloor()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {busy ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      กำลังเชื่อมต่อเซิร์ฟเวอร์...
                    </>
                  ) : gameOver || hearts <= 0 ? (
                    'ดูสรุปรางวัลหอคอย'
                  ) : revealed.isCorrect &&
                    floorsCleared > 0 &&
                    floorsCleared % 5 === 0 &&
                    floorsCleared > lastMilestoneRef.current ? (
                    'เปิดหีบสมบัติมินิบอส!'
                  ) : revealed.isCorrect ? (
                    'ไปชั้นถัดไป'
                  ) : (
                    'แก้ตัวข้อถัดไป'
                  )}
                  {!busy && <ArrowRight className="h-4 w-4" />}
                </button>
              </div>

              {revealed.flagged && (
                <p className="text-xs text-slate-500">
                  เซิร์ฟเวอร์บันทึกคำตอบข้อนี้ไว้เพื่อตรวจสอบความเร็วในการตอบ
                </p>
              )}

              {revealed.explanation && (
                <ExplanationModeBox
                  explanation={revealed.explanation}
                  question={question.questionText}
                  subject={questionSubject}
                  topic={question.subjectLabel || undefined}
                  choices={question.choices}
                  correctIndex={revealed.correctIndex}
                  questionKey={`tower-${question.id}`}
                  compact
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
