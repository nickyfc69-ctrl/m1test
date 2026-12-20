import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Clock,
  Coins,
  Crown,
  Frown,
  Handshake,
  Loader2,
  LogOut,
  Play,
  RotateCcw,
  Scissors,
  Swords,
  Timer,
  Trophy,
} from 'lucide-react';
import { firebaseAuth } from '../../lib/firebaseClient';
import {
  PVP_SUBJECTS,
  PvpQuestion,
  PvpSubject,
  fetchPvpQuestions,
} from '../../lib/pvpQuestions';
import {
  ShopState,
  consumePowerup,
  getEquippedAvatar,
  grantCoins,
  loadShopState,
  recordDailyProgress,
} from '../../lib/gameShop';
import {
  playClickSound,
  playCoinCollect,
  playCorrectChime,
  playLoseSound,
  playPowerUpSound,
  playTickUrgent,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';
import { CHOICE_LABELS } from '../../types/exam';

/**
 * ดวลบอส AI (AiBossDuel) — แข่งตอบคำถาม 10 ข้อ ข้อละ 20 วินาที กับบอทบอส
 * บอทจำลองการตอบรายข้อ: สุ่มเวลาตอบตามระดับความยาก และสุ่มถูก/ผิดตาม
 * ความแม่นยำของระดับนั้น คะแนนบอทจึงอัปเดตสดระหว่างแข่งเหมือนดวลจริง
 * คะแนน: ตอบถูก 100 คะแนน + โบนัสความเร็วสูงสุด 50 คะแนน
 * ชนะได้รับเหรียญตามระดับ ใช้ไอเทมช่วยจากร้านค้าเกมได้
 */

const QUESTION_COUNT = 10;
const SECONDS_PER_QUESTION = 20;
const BASE_SCORE = 100;
const MAX_SPEED_BONUS = 50;
const REVEAL_MS = 1800;

type DifficultyKey = 'easy' | 'normal' | 'hard' | 'expert';

interface DifficultyDef {
  key: DifficultyKey;
  label: string;
  bossEmoji: string;
  bossName: string;
  /** โอกาสตอบถูกของบอท (0–1) */
  accuracy: number;
  /** ช่วงเวลาที่บอทใช้ตอบแต่ละข้อ (วินาที) */
  minDelaySec: number;
  maxDelaySec: number;
  /** เหรียญรางวัลเมื่อชนะ */
  rewardCoins: number;
}

const DIFFICULTIES: DifficultyDef[] = [
  { key: 'easy', label: 'ง่าย', bossEmoji: '🐣', bossName: 'ลูกเจี๊ยบฝึกหัด', accuracy: 0.45, minDelaySec: 6, maxDelaySec: 13, rewardCoins: 40 },
  { key: 'normal', label: 'ปกติ', bossEmoji: '🦉', bossName: 'ฮูกนักปราชญ์', accuracy: 0.65, minDelaySec: 5, maxDelaySec: 11, rewardCoins: 60 },
  { key: 'hard', label: 'ยาก', bossEmoji: '🐲', bossName: 'มังกรจักรกล', accuracy: 0.82, minDelaySec: 3.5, maxDelaySec: 9, rewardCoins: 90 },
  { key: 'expert', label: 'ผู้เชี่ยวชาญ', bossEmoji: '👹', bossName: 'จอมมารข้อสอบ', accuracy: 0.93, minDelaySec: 2.5, maxDelaySec: 7, rewardCoins: 140 },
];

type Phase = 'setup' | 'loading' | 'playing' | 'waitingBot' | 'finished';

interface BotEvent {
  questionNo: number;
  correct: boolean;
  points: number;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function AiBossDuel({
  studentName,
  onExit,
}: {
  studentName: string;
  onExit: () => void;
}) {
  const userId = firebaseAuth.currentUser?.uid ?? 'guest';
  const avatar = useMemo(() => getEquippedAvatar(userId), [userId]);

  const [phase, setPhase] = useState<Phase>('setup');
  const [difficultyKey, setDifficultyKey] = useState<DifficultyKey>('normal');
  const [subjectKey, setSubjectKey] = useState<PvpSubject>(PVP_SUBJECTS[0]?.key ?? 'all');
  const [error, setError] = useState<string | null>(null);

  const [questions, setQuestions] = useState<PvpQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const [timeLeft, setTimeLeft] = useState(SECONDS_PER_QUESTION);
  const [eliminated, setEliminated] = useState<number[]>([]);
  const [usedFifty, setUsedFifty] = useState(false);
  const [usedExtraTime, setUsedExtraTime] = useState(false);
  const [shop, setShop] = useState<ShopState>(() => loadShopState(userId));

  const [myScore, setMyScore] = useState(0);
  const [myCorrect, setMyCorrect] = useState(0);
  const [botScore, setBotScore] = useState(0);
  const [botAnswered, setBotAnswered] = useState(0);
  const [botCorrect, setBotCorrect] = useState(0);
  const [lastBotEvent, setLastBotEvent] = useState<BotEvent | null>(null);
  const [coinsEarned, setCoinsEarned] = useState(0);

  const difficulty = DIFFICULTIES.find((d) => d.key === difficultyKey) ?? DIFFICULTIES[1];
  const question = questions[currentIndex];
  const revealed = selected !== null || timedOut;
  const maxPossible = Math.max(1, questions.length) * (BASE_SCORE + MAX_SPEED_BONUS);

  const endsAtRef = useRef(0);
  const timersRef = useRef<number[]>([]);
  const settledRef = useRef(false);
  const myScoreRef = useRef(0);
  const myCorrectRef = useRef(0);
  const botScoreRef = useRef(0);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const later = useCallback((fn: () => void, ms: number) => {
    const t = window.setTimeout(fn, ms);
    timersRef.current.push(t);
    return t;
  }, []);

  /** จำลองคำตอบของบอทสำหรับข้อหนึ่ง ๆ คะแนนจะ lands ตามเวลาที่สุ่มได้ */
  const scheduleBotAnswer = useCallback(
    (questionNo: number, def: DifficultyDef) => {
      const delaySec =
        def.minDelaySec + Math.random() * (def.maxDelaySec - def.minDelaySec);
      const correct = Math.random() < def.accuracy;
      const points = correct
        ? BASE_SCORE +
          Math.round(MAX_SPEED_BONUS * Math.max(0, 1 - delaySec / SECONDS_PER_QUESTION))
        : 0;
      later(() => {
        botScoreRef.current += points;
        setBotScore(botScoreRef.current);
        setBotAnswered((n) => n + 1);
        if (correct) setBotCorrect((n) => n + 1);
        setLastBotEvent({ questionNo, correct, points });
      }, delaySec * 1000);
    },
    [later]
  );

  const finishMatch = useCallback(() => {
    if (settledRef.current) return;
    settledRef.current = true;
    const won = myScoreRef.current > botScoreRef.current;
    const reward = won ? difficulty.rewardCoins : 0;
    if (reward > 0) grantCoins(userId, reward);
    setCoinsEarned(reward);
    recordDailyProgress(userId, { matches: 1, correct: myCorrectRef.current });
    setShop(loadShopState(userId));
    setPhase('finished');
    if (won) {
      playVictoryFanfare();
      later(playCoinCollect, 500);
    } else if (myScoreRef.current < botScoreRef.current) {
      playLoseSound();
    } else {
      playClickSound();
    }
  }, [difficulty.rewardCoins, later, userId]);

  // เมื่อผู้เล่นตอบครบแล้วแต่บอทยังตอบไม่ครบ ให้รอคะแนนบอท lands ครบก่อนสรุปผล
  useEffect(() => {
    if (phase === 'waitingBot' && questions.length > 0 && botAnswered >= questions.length) {
      finishMatch();
    }
  }, [phase, botAnswered, questions.length, finishMatch]);

  const advance = useCallback(
    (fromIndex: number, total: number) => {
      if (fromIndex + 1 >= total) {
        setPhase('waitingBot');
        return;
      }
      setCurrentIndex(fromIndex + 1);
      setSelected(null);
      setTimedOut(false);
      setEliminated([]);
      setUsedFifty(false);
      setUsedExtraTime(false);
      setTimeLeft(SECONDS_PER_QUESTION);
      endsAtRef.current = Date.now() + SECONDS_PER_QUESTION * 1000;
      scheduleBotAnswer(fromIndex + 2, difficulty);
    },
    [difficulty, scheduleBotAnswer]
  );

  // นาฬิกานับถอยหลังรายข้อ
  useEffect(() => {
    if (phase !== 'playing' || revealed) return;
    const tick = window.setInterval(() => {
      const remain = Math.max(0, (endsAtRef.current - Date.now()) / 1000);
      setTimeLeft(remain);
      if (remain <= 5 && remain > 0 && Math.abs(remain - Math.round(remain)) < 0.06) {
        playTickUrgent();
      }
      if (remain <= 0) {
        window.clearInterval(tick);
        setTimedOut(true);
        playWrongBuzz();
        later(() => advance(currentIndex, questions.length), REVEAL_MS);
      }
    }, 100);
    return () => window.clearInterval(tick);
  }, [phase, revealed, currentIndex, questions.length, advance, later]);

  const startMatch = useCallback(async () => {
    clearTimers();
    setError(null);
    setPhase('loading');
    try {
      const { questions: fetched } = await fetchPvpQuestions(subjectKey, QUESTION_COUNT);
      if (!fetched || fetched.length === 0) {
        setError('โหลดคำถามไม่สำเร็จ ลองเลือกวิชาอื่นหรือกดเริ่มใหม่อีกครั้ง');
        setPhase('setup');
        return;
      }
      settledRef.current = false;
      myScoreRef.current = 0;
      myCorrectRef.current = 0;
      botScoreRef.current = 0;
      setQuestions(fetched);
      setCurrentIndex(0);
      setSelected(null);
      setTimedOut(false);
      setEliminated([]);
      setUsedFifty(false);
      setUsedExtraTime(false);
      setMyScore(0);
      setMyCorrect(0);
      setBotScore(0);
      setBotAnswered(0);
      setBotCorrect(0);
      setLastBotEvent(null);
      setCoinsEarned(0);
      setShop(loadShopState(userId));
      setTimeLeft(SECONDS_PER_QUESTION);
      endsAtRef.current = Date.now() + SECONDS_PER_QUESTION * 1000;
      setPhase('playing');
      scheduleBotAnswer(1, difficulty);
    } catch {
      setError('โหลดคำถามไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      setPhase('setup');
    }
  }, [clearTimers, difficulty, scheduleBotAnswer, subjectKey, userId]);

  const answer = (choiceIndex: number) => {
    if (phase !== 'playing' || revealed || !question) return;
    if (eliminated.includes(choiceIndex)) return;
    const remain = Math.max(0, (endsAtRef.current - Date.now()) / 1000);
    setSelected(choiceIndex);
    if (choiceIndex === question.correctIndex) {
      const points =
        BASE_SCORE +
        Math.round(MAX_SPEED_BONUS * Math.min(1, remain / SECONDS_PER_QUESTION));
      myScoreRef.current += points;
      myCorrectRef.current += 1;
      setMyScore(myScoreRef.current);
      setMyCorrect(myCorrectRef.current);
      playCorrectChime(Math.min(6, myCorrectRef.current));
    } else {
      playWrongBuzz();
    }
    later(() => advance(currentIndex, questions.length), REVEAL_MS);
  };

  const useFifty = () => {
    if (phase !== 'playing' || revealed || usedFifty || !question) return;
    if (!consumePowerup(userId, 'fifty')) return;
    const wrong = shuffle(
      question.choices.map((_, i) => i).filter((i) => i !== question.correctIndex)
    );
    setEliminated(wrong.slice(0, 2));
    setUsedFifty(true);
    setShop(loadShopState(userId));
    playPowerUpSound();
  };

  const useExtraTime = () => {
    if (phase !== 'playing' || revealed || usedExtraTime) return;
    if (!consumePowerup(userId, 'extraTime')) return;
    endsAtRef.current += 10_000;
    setTimeLeft((t) => t + 10);
    setUsedExtraTime(true);
    setShop(loadShopState(userId));
    playPowerUpSound();
  };

  const header = (
    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-slate-100 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-500/15 text-rose-300">
            <Bot className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold leading-tight">ดวลบอส AI</h2>
            <p className="text-xs text-slate-400">
              {studentName} ปะทะ {difficulty.bossName} · {QUESTION_COUNT} ข้อ ข้อละ{' '}
              {SECONDS_PER_QUESTION} วินาที
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onExit}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700"
        >
          <LogOut className="h-4 w-4" /> ออกจากโหมดดวล
        </button>
      </div>
    </div>
  );

  const scoreCard = (
    label: string,
    emoji: string,
    frameClass: string | null,
    gradientClass: string,
    score: number,
    correct: number,
    answered: number,
    isMe: boolean
  ) => (
    <div
      className={`flex-1 rounded-2xl border p-4 ${
        isMe ? 'border-sky-200 bg-sky-50' : 'border-rose-200 bg-rose-50'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 font-bold text-slate-900">
          {frameClass ? (
            <span className={`shrink-0 rounded-full ${frameClass}`}>
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-full text-xl ${gradientClass}`}
              >
                {emoji}
              </span>
            </span>
          ) : (
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xl ${gradientClass}`}
            >
              {emoji}
            </span>
          )}
          <span className="truncate">
            {label}
            {isMe && <span className="ml-1 text-xs font-semibold text-sky-700">(คุณ)</span>}
          </span>
        </span>
        <span
          key={score}
          className="game-count-up font-mono text-lg font-bold tabular-nums text-slate-900"
        >
          {score.toLocaleString('th-TH')}
        </span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-white">
        <div
          className={`h-full rounded-full transition-all ${isMe ? 'bg-sky-500' : 'bg-rose-500'}`}
          style={{ width: `${Math.min(100, (score / maxPossible) * 100)}%` }}
        />
      </div>
      <p className="mt-1.5 text-xs text-slate-500">
        ตอบถูก {correct} ข้อ · ตอบแล้ว {answered}/{questions.length || QUESTION_COUNT} ข้อ
      </p>
    </div>
  );

  const scoreBoard = (
    <div className="flex flex-col gap-3 sm:flex-row">
      {scoreCard(
        studentName,
        avatar.emoji,
        avatar.frameClass,
        avatar.gradientClass,
        myScore,
        myCorrect,
        revealed || phase === 'waitingBot' || phase === 'finished'
          ? currentIndex + 1
          : currentIndex,
        true
      )}
      <div className="flex items-center justify-center font-black text-slate-400">VS</div>
      {scoreCard(
        difficulty.bossName,
        difficulty.bossEmoji,
        null,
        'bg-gradient-to-br from-rose-400 to-red-700',
        botScore,
        botCorrect,
        botAnswered,
        false
      )}
    </div>
  );

  if (phase === 'setup' || phase === 'loading') {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        {header}
        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
            {error}
          </div>
        )}
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="font-bold text-slate-900">เลือกระดับบอส</h3>
          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {DIFFICULTIES.map((d) => (
              <button
                key={d.key}
                type="button"
                onClick={() => {
                  playClickSound();
                  setDifficultyKey(d.key);
                }}
                className={`flex flex-col items-center gap-1 rounded-2xl border p-4 text-center transition-colors ${
                  difficultyKey === d.key
                    ? 'border-[#0F4C81] bg-sky-50 ring-2 ring-sky-100'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <span className="text-4xl">{d.bossEmoji}</span>
                <span className="text-sm font-bold text-slate-900">
                  {d.label} · {d.bossName}
                </span>
                <span className="text-xs text-slate-500">
                  ตอบถูกประมาณ {Math.round(d.accuracy * 100)}%
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-600">
                  <Coins className="h-3.5 w-3.5" /> ชนะได้ {d.rewardCoins} เหรียญ
                </span>
              </button>
            ))}
          </div>

          <h3 className="mt-5 font-bold text-slate-900">เลือกวิชา</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {PVP_SUBJECTS.map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={() => {
                  playClickSound();
                  setSubjectKey(s.key);
                }}
                className={`min-h-[40px] rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
                  subjectKey === s.key
                    ? 'bg-[#0F4C81] text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <p className="mt-4 text-sm text-slate-500">
            ตอบถูกได้ {BASE_SCORE} คะแนน + โบนัสความเร็วสูงสุด {MAX_SPEED_BONUS} คะแนน
            ใช้ไอเทมช่วยจากร้านค้าได้ระหว่างแข่ง (50:50 มี {shop.powerups.fifty} ชิ้น · เวลาเพิ่มมี{' '}
            {shop.powerups.extraTime} ชิ้น)
          </p>
          <button
            type="button"
            disabled={phase === 'loading'}
            onClick={startMatch}
            className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-base font-bold text-white transition-colors hover:bg-rose-700 disabled:opacity-50"
          >
            {phase === 'loading' ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" /> กำลังโหลดคำถาม…
              </>
            ) : (
              <>
                <Swords className="h-5 w-5" /> เริ่มดวลกับ{difficulty.bossName}
              </>
            )}
          </button>
        </div>
      </div>
    );
  }

  if (phase === 'finished') {
    const won = myScore > botScore;
    const draw = myScore === botScore;
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        {header}
        <div
          className={`rounded-2xl border border-slate-200 bg-white p-6 text-center ${
            won ? 'game-confetti' : ''
          }`}
        >
          <div className="game-pop">
            {won ? (
              <Trophy className="mx-auto h-14 w-14 text-amber-500" />
            ) : draw ? (
              <Handshake className="mx-auto h-14 w-14 text-sky-500" />
            ) : (
              <Frown className="mx-auto h-14 w-14 text-slate-400" />
            )}
            <h3 className="mt-3 text-2xl font-black text-slate-900">
              {won
                ? `ชนะ${difficulty.bossName}แล้ว! 🎉`
                : draw
                  ? 'เสมอแบบสูสีสุด ๆ!'
                  : `${difficulty.bossName}ชนะไปก่อน รอบหน้าเอาใหม่นะ!`}
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              คะแนนของคุณ {myScore.toLocaleString('th-TH')} : บอส{' '}
              {botScore.toLocaleString('th-TH')} · ตอบถูก {myCorrect}/{questions.length} ข้อ
              (บอสถูก {botCorrect} ข้อ)
            </p>
            {coinsEarned > 0 && (
              <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-sm font-bold text-amber-700">
                <Coins className="h-4 w-4" /> ได้รับ +{coinsEarned} เหรียญ
              </p>
            )}
          </div>
          <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
            <button
              type="button"
              onClick={startMatch}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-rose-700"
            >
              <RotateCcw className="h-4 w-4" /> แข่งอีกครั้ง
            </button>
            <button
              type="button"
              onClick={() => {
                playClickSound();
                setPhase('setup');
              }}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50"
            >
              <Crown className="h-4 w-4" /> เปลี่ยนระดับ/วิชา
            </button>
            <button
              type="button"
              onClick={onExit}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#0d406c]"
            >
              <LogOut className="h-4 w-4" /> ออกจากโหมดดวล
            </button>
          </div>
        </div>
        {scoreBoard}
      </div>
    );
  }

  // playing / waitingBot
  const timePct = Math.min(100, (timeLeft / SECONDS_PER_QUESTION) * 100);
  const subjectLabel =
    PVP_SUBJECTS.find((s) => s.key === question?.subject)?.label ?? question?.subject ?? '';

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {header}
      {scoreBoard}

      {lastBotEvent && (
        <p key={`${lastBotEvent.questionNo}-${botAnswered}`} className="game-pop text-center text-sm font-semibold text-slate-600">
          {difficulty.bossEmoji} {difficulty.bossName}ตอบข้อที่ {lastBotEvent.questionNo} แล้ว —{' '}
          {lastBotEvent.correct ? (
            <span className="text-rose-600">ถูก! +{lastBotEvent.points} คะแนน</span>
          ) : (
            <span className="text-emerald-600">ผิด! ไม่ได้คะแนน</span>
          )}
        </p>
      )}

      {phase === 'waitingBot' ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
          <Loader2 className="mx-auto h-10 w-10 animate-spin text-[#0F4C81]" />
          <p className="mt-3 font-semibold text-slate-800">
            คุณตอบครบแล้ว! รอ{difficulty.bossName}ตอบให้ครบ…
          </p>
          <p className="mt-1 text-sm text-slate-500">
            บอสตอบแล้ว {botAnswered}/{questions.length} ข้อ
          </p>
        </div>
      ) : question ? (
        <div
          className={`rounded-2xl border border-slate-200 bg-white p-5 ${
            revealed && selected !== null && selected !== question.correctIndex
              ? 'game-shake'
              : ''
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold text-slate-500">
              ข้อที่ {currentIndex + 1}/{questions.length}
              {subjectLabel ? ` · ${subjectLabel}` : ''}
            </p>
            <p
              className={`inline-flex items-center gap-1.5 font-mono text-base font-bold tabular-nums ${
                timeLeft <= 5 && !revealed ? 'text-rose-600' : 'text-slate-700'
              }`}
            >
              <Clock className="h-4 w-4" /> {Math.ceil(timeLeft)} วิ
            </p>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all duration-100 ${
                timeLeft <= 5 ? 'bg-rose-500' : 'bg-[#0F4C81]'
              }`}
              style={{ width: `${timePct}%` }}
            />
          </div>

          <p className="mt-4 text-lg font-bold leading-relaxed text-slate-900">
            {question.question}
          </p>

          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {question.choices.map((choice, i) => {
              const isEliminated = eliminated.includes(i);
              const isCorrect = i === question.correctIndex;
              const isSelected = i === selected;
              let cls =
                'border-slate-200 bg-white text-slate-800 hover:border-[#0F4C81] hover:bg-sky-50';
              if (revealed && isCorrect) cls = 'border-emerald-400 bg-emerald-50 text-emerald-800';
              else if (revealed && isSelected) cls = 'border-rose-400 bg-rose-50 text-rose-800';
              else if (isEliminated) cls = 'border-slate-100 bg-slate-50 text-slate-300 line-through';
              return (
                <button
                  key={i}
                  type="button"
                  disabled={revealed || isEliminated}
                  onClick={() => answer(i)}
                  className={`flex min-h-[52px] items-center gap-2.5 rounded-xl border px-4 py-3 text-left text-sm font-semibold transition-colors disabled:cursor-default ${cls} ${
                    revealed && isCorrect ? 'game-pop' : ''
                  }`}
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-black text-slate-600">
                    {CHOICE_LABELS[i] ?? i + 1}
                  </span>
                  <span>{choice}</span>
                </button>
              );
            })}
          </div>

          {revealed && (
            <div
              className={`game-pop mt-4 rounded-xl border px-4 py-3 text-sm font-medium ${
                selected === question.correctIndex
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-rose-200 bg-rose-50 text-rose-700'
              }`}
            >
              {timedOut
                ? 'หมดเวลา! '
                : selected === question.correctIndex
                  ? 'ถูกต้อง! เก่งมาก 🎉 '
                  : 'ยังไม่ถูกนะ '}
              คำตอบที่ถูกคือ {CHOICE_LABELS[question.correctIndex] ?? ''}.{' '}
              {question.choices[question.correctIndex]}
              {question.explanation ? (
                <span className="mt-1 block text-slate-600">{question.explanation}</span>
              ) : null}
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={revealed || usedFifty || shop.powerups.fifty <= 0}
              onClick={useFifty}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-bold text-violet-700 transition-colors hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Scissors className="h-4 w-4" /> 50:50 (มี {shop.powerups.fifty})
            </button>
            <button
              type="button"
              disabled={revealed || usedExtraTime || shop.powerups.extraTime <= 0}
              onClick={useExtraTime}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-700 transition-colors hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Timer className="h-4 w-4" /> เวลา +10 วิ (มี {shop.powerups.extraTime})
            </button>
            {(shop.powerups.fifty <= 0 || shop.powerups.extraTime <= 0) && (
              <span className="inline-flex items-center text-xs text-slate-400">
                ไอเทมหมดแล้ว แวะซื้อได้ที่ร้านค้าเกม
              </span>
            )}
            <span className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-slate-400">
              <Play className="h-3.5 w-3.5" /> ตอบเร็วได้โบนัสสูงสุด +{MAX_SPEED_BONUS}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
