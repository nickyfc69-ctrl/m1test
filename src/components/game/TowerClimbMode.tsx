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
  createSecureExamSession,
  requestPracticeLifeline5050,
  saveSecureExamAnswer,
  submitSecureExamSession,
} from '../../lib/secureExamClient';
import { CHOICE_LABELS, GradeLevel, Question, SubjectKey } from '../../types/exam';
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
  coinsEarned: number;
  xpEarned: number;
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
  explanation?: string;
  speedCrit: boolean;
  elapsedSec: number;
}

const MAX_HEARTS = 3;
const SPEED_CRIT_THRESHOLD_SEC = 10;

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


export const TowerClimbMode: React.FC<TowerClimbModeProps> = ({
  currentGrade,
  subjectFilter,
  bestTowerFloor,
  powerUps,
  onConsumePowerUp,
  onAnswerProgress,
  onFinish,
  onExit,
}) => {
  const [phase, setPhase] = useState<'LOADING' | 'PLAYING' | 'MILESTONE_CHOICE' | 'SUMMARY' | 'ERROR'>('LOADING');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isOfflineRun, setIsOfflineRun] = useState<boolean>(false);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentIdx, setCurrentIdx] = useState<number>(0);
  const [floor, setFloor] = useState<number>(1);
  const [floorsCleared, setFloorsCleared] = useState<number>(0);
  const [hearts, setHearts] = useState<number>(MAX_HEARTS);
  const [combo, setCombo] = useState<number>(0);
  const [maxCombo, setMaxCombo] = useState<number>(0);
  const [correctCount, setCorrectCount] = useState<number>(0);
  const [totalAnswered, setTotalAnswered] = useState<number>(0);
  const [vaultCoins, setVaultCoins] = useState<number>(0);
  const [vaultXp, setVaultXp] = useState<number>(0);
  const [multiplier, setMultiplier] = useState<number>(1);
  const [revealed, setRevealed] = useState<RevealedTowerAnswer | null>(null);
  const [eliminatedChoices, setEliminatedChoices] = useState<number[]>([]);
  const [showHint, setShowHint] = useState<boolean>(false);
  const [bannerText, setBannerText] = useState<string>('ปีนหอคอยทีละชั้น ทุกชั้นที่ 5 คือหอสมบัติด่านมินิบอสรับเหรียญ 2 เท่า!');
  const [questionElapsedSec, setQuestionElapsedSec] = useState<number>(0);
  const [submittingAnswer, setSubmittingAnswer] = useState<boolean>(false);
  const [bannerImgFailed, setBannerImgFailed] = useState<boolean>(false);
  const [summary, setSummary] = useState<TowerRunSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const runStartMsRef = useRef<number>(Date.now());
  const questionStartMsRef = useRef<number>(Date.now());
  const finishedRef = useRef<boolean>(false);

  const currentQuestion = questions[currentIdx] ?? null;
  const zoneInfo = useMemo(() => getFloorZoneInfo(floor), [floor]);

  const fetchTowerWave = useCallback(async (): Promise<{
    nextSessionId: string | null;
    offline: boolean;
    nextQuestions: Question[];
  }> => {
    try {
      const isOnet = subjectFilter === 'onet';
      const subjectParam: SubjectKey | 'all' = isOnet ? 'all' : subjectFilter;
      const res = await createSecureExamSession({
        mode: 'practice',
        title: isOnet ? 'หอคอยนักปราชญ์: O-NET ป.6' : `หอคอยนักปราชญ์: ${subjectFilter}`,
        subject: subjectParam,
        subjects: isOnet ? ['math', 'thai', 'science', 'english'] : undefined,
        gradeLevel: isOnet ? 'P6' : currentGrade,
        sourceTag: isOnet ? 'ONET_P6_BLUEPRINT_80' : undefined,
        count: 25,
        shortfallResolution: 'include_review_repeats',
      });
      const mcqOnly = res.questions.filter(
        (q) => Array.isArray(q.choices) && q.choices.length === 4
      );
      if (mcqOnly.length === 0) {
        throw new Error('ไม่พบข้อสอบปรนัยในชุดนี้');
      }
      return {
        nextSessionId: res.session.id,
        offline: false,
        nextQuestions: mcqOnly,
      };
    } catch (err) {
      // No tiny offline fallback pool (6 items repeated endlessly):
      // surface the error and let the player retry from the main bank.
      throw err instanceof Error
        ? err
        : new Error('โหลดคำถามจากคลังข้อสอบหลักไม่สำเร็จ กรุณาลองใหม่');
    }
  }, [currentGrade, subjectFilter]);

  const loadTowerSession = useCallback(async () => {
    setPhase('LOADING');
    finishedRef.current = false;
    setFloor(1);
    setFloorsCleared(0);
    setHearts(MAX_HEARTS);
    setCombo(0);
    setMaxCombo(0);
    setCorrectCount(0);
    setTotalAnswered(0);
    setVaultCoins(0);
    setVaultXp(0);
    setMultiplier(1);
    setCurrentIdx(0);
    setRevealed(null);
    setEliminatedChoices([]);
    setShowHint(false);
    setSummary(null);
    setBannerText('ปีนหอคอยทีละชั้น ทุกชั้นที่ 5 คือหอสมบัติด่านมินิบอสรับเหรียญ 2 เท่า!');
    runStartMsRef.current = Date.now();
    questionStartMsRef.current = Date.now();
    setQuestionElapsedSec(0);

    try {
      const wave = await fetchTowerWave();
      setSessionId(wave.nextSessionId);
      setIsOfflineRun(wave.offline);
      setQuestions(wave.nextQuestions);
      setLoadError(null);
      playPowerUpSound();
      playMatchStartSound();
      setPhase('PLAYING');
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'โหลดคำถามจากคลังข้อสอบหลักไม่สำเร็จ'
      );
      setPhase('ERROR');
    }
  }, [fetchTowerWave]);

  useEffect(() => {
    void loadTowerSession();
  }, [loadTowerSession]);

  // Live per-question timer for Speed-Crit bonus
  useEffect(() => {
    if (phase !== 'PLAYING' || revealed) return;
    questionStartMsRef.current = Date.now();
    setQuestionElapsedSec(0);
    const timer = window.setInterval(() => {
      setQuestionElapsedSec(Math.floor((Date.now() - questionStartMsRef.current) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [phase, currentIdx, revealed]);

  const completeTowerRun = useCallback(
    async (opts: {
      cashedOut: boolean;
      finalFloorsCleared: number;
      finalCorrect: number;
      finalTotal: number;
      finalMaxCombo: number;
      finalVaultCoins: number;
      finalVaultXp: number;
      finalMultiplier: number;
    }) => {
      if (finishedRef.current) return;
      finishedRef.current = true;

      if (sessionId && !isOfflineRun) {
        const elapsedSec = Math.max(5, Math.round((Date.now() - runStartMsRef.current) / 1000));
        try {
          await submitSecureExamSession(sessionId, { elapsedSec });
        } catch {
          // ignore network submit errors in arcade run
        }
      }

      const coinsEarned = 0; // โหมดฝึกซ้อม
      const xpEarned = 0;

      if (opts.cashedOut || opts.finalFloorsCleared >= 5) {
        playVictoryFanfare();
      }

      const result: TowerRunSummary = {
        subjectFilter,
        floorsCleared: opts.finalFloorsCleared,
        correctCount: opts.finalCorrect,
        totalAnswered: opts.finalTotal,
        maxCombo: opts.finalMaxCombo,
        cashedOut: opts.cashedOut,
        coinsEarned,
        xpEarned,
      };
      setSummary(result);
      setPhase('SUMMARY');
      onFinish(result);
    },
    [isOfflineRun, onFinish, sessionId, subjectFilter]
  );

  const handleSelectChoice = async (choiceIdx: number) => {
    if (!currentQuestion || revealed || submittingAnswer) return;
    if (eliminatedChoices.includes(choiceIdx)) return;
    setSubmittingAnswer(true);

    const elapsedSec = Math.max(1, Math.round((Date.now() - questionStartMsRef.current) / 1000));
    const totalElapsedSec = Math.max(1, Math.round((Date.now() - runStartMsRef.current) / 1000));
    let isCorrect = false;
    let correctIndex = 0;
    let explanation = currentQuestion.explanation ?? '';

    if (sessionId && !isOfflineRun) {
      try {
        const res = await saveSecureExamAnswer(sessionId, {
          questionId: currentQuestion.id,
          selectedIndex: choiceIdx,
          timeSpentSec: elapsedSec,
          elapsedSec: totalElapsedSec,
          currentIndex: currentIdx,
          reveal: true,
        });
        isCorrect = Boolean(res.revealed?.isCorrect);
        correctIndex = res.revealed?.correctIndex ?? choiceIdx;
        explanation = res.revealed?.explanation ?? explanation;
      } catch {
        correctIndex = typeof currentQuestion.correctIndex === 'number' ? currentQuestion.correctIndex : 0;
        isCorrect = choiceIdx === correctIndex;
      }
    } else {
      correctIndex = typeof currentQuestion.correctIndex === 'number' ? currentQuestion.correctIndex : 0;
      isCorrect = choiceIdx === correctIndex;
    }

    const speedCrit = isCorrect && elapsedSec <= SPEED_CRIT_THRESHOLD_SEC;
    const nextTotal = totalAnswered + 1;
    const nextCorrect = isCorrect ? correctCount + 1 : correctCount;
    const nextCombo = isCorrect ? combo + 1 : 0;
    const nextMaxCombo = Math.max(maxCombo, nextCombo);

    setTotalAnswered(nextTotal);
    setCorrectCount(nextCorrect);
    setCombo(nextCombo);
    setMaxCombo(nextMaxCombo);
    setRevealed({
      chosenIndex: choiceIdx,
      correctIndex,
      isCorrect,
      explanation,
      speedCrit,
      elapsedSec,
    });
    setSubmittingAnswer(false);

    onAnswerProgress({ isCorrect, currentCombo: nextCombo, speedCrit });

    if (isCorrect) {
      const baseCoins = zoneInfo.isMiniBoss ? 32 : 14;
      const critCoins = speedCrit ? 6 : 0;
      const floorCoins = baseCoins + critCoins + (nextCombo >= 3 ? 6 : 0);
      const floorXp = zoneInfo.isMiniBoss ? 36 : 18;

      setVaultCoins((prev) => prev + floorCoins);
      setVaultXp((prev) => prev + floorXp);
      setFloorsCleared((prev) => prev + 1);

      if (nextCombo > 0 && nextCombo % 3 === 0) {
        playBossHit(true);
        setBannerText(
          `คอมโบ x${nextCombo}! พิชิตชั้นที่ ${floor} สำเร็จ (+${floorCoins} เหรียญในหีบสมบัติ)`
        );
      } else if (zoneInfo.isMiniBoss) {
        playTowerFloorUp(true);
        setBannerText(
          `พิชิตด่านมินิบอสชั้นที่ ${floor}! รับสมบัติคูณสอง +${floorCoins} เหรียญ!`
        );
      } else {
        playCorrectChime(nextCombo);
        if (nextCombo >= 3) playStreakSound(nextCombo);
        setBannerText(
          speedCrit
            ? `ตอบไวสายฟ้า (${elapsedSec} วิ)! พิชิตชั้นที่ ${floor} (+${floorCoins} เหรียญ)`
            : `ผ่านชั้นที่ ${floor} สำเร็จ! เก็บสะสม +${floorCoins} เหรียญในหีบ`
        );
      }
    } else {
      playPlayerDamageSound();
      const nextHearts = Math.max(0, hearts - 1);
      setHearts(nextHearts);
      setBannerText(
        nextHearts === 0
          ? 'หัวใจหมดแล้ว! อ่านเฉลยข้อนี้แล้วกดดูสรุปรางวัลหอคอยได้เลย'
          : `พลาดไปนิดเดียว! เสียหัวใจ 1 ดวง (เหลือ ${nextHearts}/${MAX_HEARTS} ดวง)`
      );
    }
  };

  const handleAdvanceFloor = async () => {
    if (!revealed) return;

    if (hearts <= 0) {
      await completeTowerRun({
        cashedOut: false,
        finalFloorsCleared: floorsCleared,
        finalCorrect: correctCount,
        finalTotal: totalAnswered,
        finalMaxCombo: maxCombo,
        finalVaultCoins: vaultCoins,
        finalVaultXp: vaultXp,
        finalMultiplier: multiplier,
      });
      return;
    }

    if (revealed.isCorrect && floor % 5 === 0) {
      playCoinCollect();
      setPhase('MILESTONE_CHOICE');
      return;
    }

    const nextFloor = revealed.isCorrect ? floor + 1 : floor;
    const nextIdx = currentIdx + 1;

    setRevealed(null);
    setEliminatedChoices([]);
    setShowHint(false);

    if (nextIdx >= questions.length) {
      try {
        const wave = await fetchTowerWave();
        setSessionId(wave.nextSessionId);
        setIsOfflineRun(wave.offline);
        setQuestions(wave.nextQuestions);
        setCurrentIdx(0);
      } catch {
        setBannerText('โหลดคำถามชุดถัดไปไม่สำเร็จ จบรอบหอคอยรอบนี้ก่อนนะ ลองเล่นใหม่อีกครั้ง');
        await completeTowerRun({
          cashedOut: true,
          finalFloorsCleared: floorsCleared,
          finalCorrect: correctCount,
          finalTotal: totalAnswered,
          finalMaxCombo: maxCombo,
          finalVaultCoins: vaultCoins,
          finalVaultXp: vaultXp,
          finalMultiplier: multiplier,
        });
        return;
      }
    } else {
      setCurrentIdx(nextIdx);
    }

    if (revealed.isCorrect) {
      setFloor(nextFloor);
      playTowerFloorUp(nextFloor % 5 === 0);
    }
  };

  const handlePushLuckNextTier = () => {
    const nextMultiplier = Number((multiplier + 0.25).toFixed(2));
    setMultiplier(nextMultiplier);
    setHearts((prev) => Math.min(MAX_HEARTS, prev + 1));
    setFloor((prev) => prev + 1);
    setCurrentIdx((prev) => (prev + 1 < questions.length ? prev + 1 : 0));
    setRevealed(null);
    setEliminatedChoices([]);
    setShowHint(false);
    setBannerText(`เสี่ยงลุยต่อ! ตัวคูณสมบัติเพิ่มเป็น x${nextMultiplier} และฟื้นหัวใจ +1 ดวง!`);
    playTowerFloorUp(true);
    setPhase('PLAYING');
  };

  const handleUseFiftyFifty = async () => {
    if (!currentQuestion || revealed || eliminatedChoices.length > 0) return;
    if (!onConsumePowerUp('fiftyFifty')) return;
    playPowerUpSound();

    if (sessionId && !isOfflineRun) {
      try {
        const res = await requestPracticeLifeline5050(sessionId, currentQuestion.id);
        setEliminatedChoices(res.eliminatedIndices);
        return;
      } catch {
        // fallback below
      }
    }
    const correctIdx = typeof currentQuestion.correctIndex === 'number' ? currentQuestion.correctIndex : 0;
    const wrongs = currentQuestion.choices
      .map((_, i) => i)
      .filter((i) => i !== correctIdx)
      .sort(() => Math.random() - 0.5)
      .slice(0, 2);
    setEliminatedChoices(wrongs);
  };

  const handleUseHeartBoost = () => {
    if (hearts >= MAX_HEARTS) return;
    if (!onConsumePowerUp('heartTimeBoost')) return;
    playPowerUpSound();
    setHearts((prev) => Math.min(MAX_HEARTS, prev + 1));
    setBannerText('ฟื้นพลังหัวใจ +1 ดวง พร้อมลุยต่อ!');
  };

  const handleUseHintRadar = () => {
    if (showHint || !currentQuestion) return;
    if (!onConsumePowerUp('hintRadar')) return;
    playPowerUpSound();
    setShowHint(true);
  };

  if (phase === 'ERROR') {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-rose-200 bg-rose-50 p-8 text-center">
        <div className="text-base font-bold text-rose-800">โหลดคำถามหอคอยไม่สำเร็จ</div>
        <p className="mt-2 text-sm text-rose-700">
          {loadError ?? 'เชื่อมต่อคลังข้อสอบหลักไม่สำเร็จ กรุณาลองใหม่'}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => void loadTowerSession()}
            className="min-h-[44px] rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
          >
            ลองโหลดใหม่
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
          กำลังเปิดประตูหอคอยนักปราชญ์และเตรียมคลังข้อสอบ...
        </p>
      </div>
    );
  }

  if (phase === 'MILESTONE_CHOICE') {
    const cashOutCoins = Math.round(vaultCoins * multiplier);
    const nextMult = Number((multiplier + 0.25).toFixed(2));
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
                ผ่านด่านมินิบอสชั้นที่ {floor} สำเร็จ!
              </div>
              <h2 className="mt-0.5 text-xl font-bold sm:text-2xl">
                เลือกรับสมบัติลงหอ หรือเสี่ยงลุยชั้นที่ {floor + 1} ต่อ?
              </h2>
            </div>
          </div>

          <div className="p-6">
            <div className="grid grid-cols-3 gap-3 rounded-xl bg-amber-50/70 p-4 text-center tabular-nums">
              <div>
                <div className="text-xs text-slate-500">สมบัติในหีบตอนนี้</div>
                <div className="mt-1 font-mono text-lg font-bold text-amber-700">
                  {cashOutCoins} เหรียญ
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
                  {hearts}/{MAX_HEARTS}
                </div>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() =>
                  void completeTowerRun({
                    cashedOut: true,
                    finalFloorsCleared: floorsCleared,
                    finalCorrect: correctCount,
                    finalTotal: totalAnswered,
                    finalMaxCombo: maxCombo,
                    finalVaultCoins: vaultCoins,
                    finalVaultXp: vaultXp,
                    finalMultiplier: multiplier,
                  })
                }
                className="flex min-h-[56px] flex-col items-center justify-center rounded-xl border-2 border-emerald-500 bg-emerald-50 px-4 py-3 text-center transition-colors hover:bg-emerald-100"
              >
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-900">
                  <ShieldCheck className="h-4 w-4" />
                  รับสมบัติลงหอปลอดภัย
                </span>
                <span className="mt-0.5 text-xs text-emerald-700">
                  การันตีรับเต็ม +{cashOutCoins} เหรียญทันที
                </span>
              </button>

              <button
                type="button"
                onClick={handlePushLuckNextTier}
                className="flex min-h-[56px] flex-col items-center justify-center rounded-xl bg-slate-900 px-4 py-3 text-center text-white transition-colors hover:bg-slate-800"
              >
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-amber-300">
                  <Crown className="h-4 w-4" />
                  เสี่ยงลุยชั้นที่ {floor + 1} ต่อ!
                </span>
                <span className="mt-0.5 text-xs text-slate-200">
                  ตัวคูณเพิ่มเป็น x{nextMult} + ฟื้นหัวใจ +1 ดวง
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'SUMMARY' && summary) {
    const isRecord = summary.floorsCleared > bestTowerFloor && summary.floorsCleared > 0;
    const accuracy =
      summary.totalAnswered > 0
        ? Math.round((summary.correctCount / summary.totalAnswered) * 100)
        : 0;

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
              : `สู้ได้ยอดเยี่ยม! ไปถึงชั้นที่ ${summary.floorsCleared}`}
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
              <div className="text-xs text-slate-500">รางวัลสุทธิ</div>
              <div className="mt-1 font-mono text-sm font-bold text-amber-700 tabular-nums">
                โหมดฝึกซ้อม · ไม่ได้เหรียญ/XP
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void loadTowerSession()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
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
                onClick={onExit}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/20 bg-slate-950/60 px-3 text-xs font-semibold text-white hover:bg-slate-900 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-4 w-4" />
                ออก
              </button>
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-amber-300">
                  <span className="font-bold">
                    {zoneInfo.isMiniBoss ? 'ด่านมินิบอสสมบัติ x2' : zoneInfo.zoneTh}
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
              <div className="flex items-center gap-1" aria-label={`หัวใจ ${hearts} จาก ${MAX_HEARTS}`}>
                {Array.from({ length: MAX_HEARTS }).map((_, i) => (
                  <Heart
                    key={i}
                    className={`h-4 w-4 ${
                      i < hearts ? 'fill-rose-500 text-rose-500' : 'text-slate-600'
                    }`}
                  />
                ))}
              </div>
              <div className="flex items-center gap-1 font-mono font-bold text-amber-300">
                <Coins className="h-4 w-4" />
                หีบ {Math.round(vaultCoins * multiplier)}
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
        </div>
      </div>

      {/* Power-up Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={Boolean(revealed) || eliminatedChoices.length > 0 || (powerUps.fiftyFifty ?? 0) <= 0}
            onClick={() => void handleUseFiftyFifty()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-45 whitespace-nowrap"
          >
            <Scissors className="h-3.5 w-3.5 text-sky-600" />
            ตัดช้อยส์ 50:50 ({powerUps.fiftyFifty ?? 0})
          </button>
          <button
            type="button"
            disabled={hearts >= MAX_HEARTS || (powerUps.heartTimeBoost ?? 0) <= 0}
            onClick={handleUseHeartBoost}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-45 whitespace-nowrap"
          >
            <Heart className="h-3.5 w-3.5 text-rose-600" />
            ฟื้นหัวใจ +1 ({powerUps.heartTimeBoost ?? 0})
          </button>
          <button
            type="button"
            disabled={showHint || (powerUps.hintRadar ?? 0) <= 0}
            onClick={handleUseHintRadar}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-45 whitespace-nowrap"
          >
            <HelpCircle className="h-3.5 w-3.5 text-amber-600" />
            เปิดคำใบ้ ({powerUps.hintRadar ?? 0})
          </button>
        </div>

        <div className="text-xs font-medium text-slate-500 tabular-nums">
          ตอบไว ≤ {SPEED_CRIT_THRESHOLD_SEC} วิ รับโบนัส +6 เหรียญ
        </div>
      </div>

      {/* Active Question Card */}
      {currentQuestion && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="font-semibold text-slate-700">
              {currentQuestion.topic}
              {currentQuestion.subtopic ? ` · ${currentQuestion.subtopic}` : ''}
            </span>
            <span className="font-mono tabular-nums">
              ชั้นที่ {floor} · ตัวคูณ x{multiplier}
            </span>
          </div>

          <h3 className="mt-3 text-base font-bold leading-relaxed text-slate-900 sm:text-lg">
            {currentQuestion.question}
          </h3>

          {currentQuestion.illustration_type && currentQuestion.illustration_type !== 'none' && (
            <div className="mt-3">
              <QuestionIllustration
                type={currentQuestion.illustration_type}
                data={currentQuestion.illustration_data}
                compact
              />
            </div>
          )}

          {showHint && currentQuestion.hint && (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900">
              <span className="font-bold">คำใบ้เรดาร์:</span> {currentQuestion.hint}
            </div>
          )}

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {currentQuestion.choices.map((choice, idx) => {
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
                  disabled={Boolean(revealed) || isEliminated || submittingAnswer}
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
                  onClick={() => void handleAdvanceFloor()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  {hearts <= 0
                    ? 'ดูสรุปรางวัลหอคอย'
                    : revealed.isCorrect && floor % 5 === 0
                    ? 'เปิดหีบสมบัติมินิบอส!'
                    : revealed.isCorrect
                    ? `ขึ้นชั้นที่ ${floor + 1}`
                    : 'แก้ตัวข้อถัดไป'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>

              {revealed.explanation && (
                <ExplanationModeBox
                  explanation={revealed.explanation}
                  question={currentQuestion.question}
                  subject={currentQuestion.subject}
                  topic={currentQuestion.topic}
                  subtopic={currentQuestion.subtopic}
                  hint={currentQuestion.hint}
                  choices={currentQuestion.choices}
                  correctIndex={revealed.correctIndex}
                  questionKey={`tower-${currentQuestion.id}`}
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
