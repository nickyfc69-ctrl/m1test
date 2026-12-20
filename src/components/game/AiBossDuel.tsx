import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  Bot,
  Coins,
  Crown,
  Frown,
  Handshake,
  Loader2,
  LogOut,
  RotateCcw,
  Swords,
  Trophy,
  Users,
} from 'lucide-react';
import { firebaseAuth } from '../../lib/firebaseClient';
import {
  PVP_SUBJECTS,
  createMatch,
  leaveMatch,
  type PvpMatchState,
  type PvpSubject,
} from '../../lib/pvpQuestions';
import {
  ShopState,
  getEquippedAvatar,
  grantCoins,
  loadShopState,
  recordDailyProgress,
} from '../../lib/gameShop';
import { ServerMatchPlay } from './ServerMatchPlay';
import {
  playClickSound,
  playCoinCollect,
  playLoseSound,
  playDrawSound,
  playVictoryFanfare,
} from '../../lib/gameSoundFx';

/**
 * ดวลบอส AI (AiBossDuel) — server-authoritative
 *
 * แมตช์สร้างบนเซิร์ฟเวอร์ (mode: 'ai', botLevel ตามระดับบอสที่เลือก)
 * คำถาม เฉลย คะแนนผู้เล่น/บอท และผลแพ้ชนะมาจากเซิร์ฟเวอร์ทั้งหมด
 * ไม่มีคำถามหรือการจำลองบอทฝั่ง client อีกต่อไป
 * เหรียญรางวัลเมื่อชนะยังให้ฝั่ง client ตามเดิม (grantCoins ในเครื่อง)
 * เพราะร้านค้า/เหรียญเป็นระบบ local ของเกม
 */

const QUESTION_COUNT = 10;
const SECONDS_PER_QUESTION = 20;
const BASE_SCORE = 100;
const MAX_SPEED_BONUS = 50;

type DifficultyKey = 'easy' | 'normal' | 'hard' | 'expert';

interface DifficultyDef {
  key: DifficultyKey;
  label: string;
  bossEmoji: string;
  bossName: string;
  /** โอกาสตอบถูกโดยประมาณของบอทระดับนี้ (แสดงในหน้าเลือก) */
  accuracy: number;
  /** เหรียญรางวัลเมื่อชนะ */
  rewardCoins: number;
}

const DIFFICULTIES: DifficultyDef[] = [
  { key: 'easy', label: 'ง่าย', bossEmoji: '🐣', bossName: 'ลูกเจี๊ยบฝึกหัด', accuracy: 0.45, rewardCoins: 40 },
  { key: 'normal', label: 'ปกติ', bossEmoji: '🦉', bossName: 'ฮูกนักปราชญ์', accuracy: 0.65, rewardCoins: 60 },
  { key: 'hard', label: 'ยาก', bossEmoji: '🐲', bossName: 'มังกรจักรกล', accuracy: 0.82, rewardCoins: 90 },
  { key: 'expert', label: 'ผู้เชี่ยวชาญ', bossEmoji: '👹', bossName: 'จอมมารข้อสอบ', accuracy: 0.93, rewardCoins: 140 },
];

type Phase = 'setup' | 'loading' | 'playing';

interface BotEvent {
  questionNo: number;
  correct: boolean;
  points: number;
}

export function AiBossDuel({
  studentName,
  onExit,
}: {
  studentName: string;
  onExit: () => void;
}) {
  const [authUser, setAuthUser] = useState<User | null>(firebaseAuth.currentUser);
  useEffect(() => onAuthStateChanged(firebaseAuth, (u) => setAuthUser(u)), []);
  const userId = authUser?.uid ?? 'guest';
  const avatar = useMemo(() => getEquippedAvatar(userId), [userId]);

  const [phase, setPhase] = useState<Phase>('setup');
  const [difficultyKey, setDifficultyKey] = useState<DifficultyKey>('normal');
  const [subjectKey, setSubjectKey] = useState<PvpSubject>(PVP_SUBJECTS[0]?.key ?? 'all');
  const [error, setError] = useState<string | null>(null);
  const [matchId, setMatchId] = useState<string | null>(null);
  const [initialState, setInitialState] = useState<PvpMatchState | null>(null);
  const [shop, setShop] = useState<ShopState>(() => loadShopState(userId));
  const [coinsEarned, setCoinsEarned] = useState(0);
  const [lastBotEvent, setLastBotEvent] = useState<BotEvent | null>(null);

  const settledMatchRef = useRef<string | null>(null);
  const prevBotRef = useRef<{ score: number; currentIndex: number } | null>(null);

  const difficulty = DIFFICULTIES.find((d) => d.key === difficultyKey) ?? DIFFICULTIES[1];
  const maxPossible = QUESTION_COUNT * (BASE_SCORE + MAX_SPEED_BONUS);

  useEffect(() => {
    setShop(loadShopState(userId));
  }, [userId]);

  const startMatch = useCallback(async () => {
    if (!authUser) {
      setError('โหมดดวลบอส AI ต้องเข้าสู่ระบบก่อน กรุณาเข้าสู่ระบบแล้วลองอีกครั้ง');
      return;
    }
    playClickSound();
    setError(null);
    setPhase('loading');
    try {
      const created = await createMatch({
        mode: 'ai',
        subject: subjectKey,
        displayName: studentName?.trim() || 'ผู้เล่น',
        botLevel: difficulty.key,
      });
      settledMatchRef.current = null;
      prevBotRef.current = null;
      setCoinsEarned(0);
      setLastBotEvent(null);
      setShop(loadShopState(userId));
      setInitialState(created.state);
      setMatchId(created.matchId);
      setPhase('playing');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'เริ่มดวลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง'
      );
      setPhase('setup');
    }
  }, [authUser, difficulty.key, studentName, subjectKey, userId]);

  const exitDuel = useCallback(async () => {
    if (matchId && phase === 'playing') {
      await leaveMatch(matchId).catch(() => undefined);
    }
    onExit();
  }, [matchId, phase, onExit]);

  const backToSetup = useCallback(async () => {
    if (matchId) {
      await leaveMatch(matchId).catch(() => undefined);
    }
    setMatchId(null);
    setInitialState(null);
    setShop(loadShopState(userId));
    setPhase('setup');
  }, [matchId, userId]);

  /**
   * ติดตาม state เซิร์ฟเวอร์: แสดงเหตุการณ์บอทตอบจากคะแนน/ข้อที่เปลี่ยน
   * และเมื่อจบแมตช์ให้เหรียญรางวัล (client) + ภารกิจรายวัน ครั้งเดียว
   */
  const handleMatchState = useCallback(
    (matchState: PvpMatchState) => {
      const bot = matchState.players.find((p) => p.isBot);
      if (bot) {
        const prev = prevBotRef.current;
        if (prev && bot.currentIndex > prev.currentIndex) {
          const points = Math.max(0, bot.score - prev.score);
          setLastBotEvent({
            questionNo: bot.currentIndex,
            correct: points > 0,
            points,
          });
        }
        prevBotRef.current = { score: bot.score, currentIndex: bot.currentIndex };
      }
      if (matchState.status !== 'finished') return;
      if (settledMatchRef.current === matchState.matchId) return;
      settledMatchRef.current = matchState.matchId;
      const winnerUids = matchState.result?.winnerUids ?? [];
      const won = winnerUids.includes(matchState.me.uid) && winnerUids.length === 1;
      const draw = winnerUids.length > 1;
      // เหรียญรางวัลยังให้ฝั่ง client ตามเดิม (ร้านค้าเป็นระบบ local)
      const reward = won ? difficulty.rewardCoins : 0;
      if (reward > 0) grantCoins(userId, reward);
      setCoinsEarned(reward);
      try {
        recordDailyProgress(userId, {
          matches: 1,
          correct: matchState.me.correctCount,
        });
      } catch {
        // ภารกิจรายวันบันทึกไม่ได้ ไม่กระทบผลแข่ง
      }
      setShop(loadShopState(userId));
      if (won) {
        playVictoryFanfare();
        window.setTimeout(playCoinCollect, 500);
      } else if (!draw) {
        playLoseSound();
      } else {
        playDrawSound();
      }
    },
    [difficulty.rewardCoins, userId]
  );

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
          onClick={() => void exitDuel()}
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
    questionCount: number,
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
        ตอบถูก {correct} ข้อ · ตอบแล้ว {answered}/{questionCount} ข้อ
      </p>
    </div>
  );

  const scoreBoard = (matchState: PvpMatchState) => {
    const bot = matchState.players.find((p) => p.isBot);
    return (
      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row">
          {scoreCard(
            studentName,
            avatar.emoji,
            avatar.frameClass,
            avatar.gradientClass,
            matchState.me.score,
            matchState.me.correctCount,
            matchState.me.currentIndex,
            matchState.questionCount,
            true
          )}
          <div className="flex items-center justify-center font-black text-slate-400">VS</div>
          {scoreCard(
            bot?.displayName ?? difficulty.bossName,
            difficulty.bossEmoji,
            null,
            'bg-gradient-to-br from-rose-400 to-red-700',
            bot?.score ?? 0,
            bot?.correctCount ?? 0,
            bot?.currentIndex ?? 0,
            matchState.questionCount,
            false
          )}
        </div>
        {lastBotEvent && matchState.status === 'playing' && (
          <p
            key={`${lastBotEvent.questionNo}-${lastBotEvent.points}`}
            className="game-pop text-center text-sm font-semibold text-slate-600"
          >
            {difficulty.bossEmoji} {difficulty.bossName}ตอบข้อที่ {lastBotEvent.questionNo}{' '}
            แล้ว —{' '}
            {lastBotEvent.correct ? (
              <span className="text-rose-600">ถูก! +{lastBotEvent.points} คะแนน</span>
            ) : (
              <span className="text-emerald-600">ผิด! ไม่ได้คะแนน</span>
            )}
          </p>
        )}
      </div>
    );
  };

  if (!authUser) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        {header}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
          <Users className="mx-auto h-10 w-10 text-slate-400" />
          <p className="mt-3 font-semibold text-slate-800">
            โหมดดวลบอส AI ต้องเข้าสู่ระบบก่อน
          </p>
          <p className="mt-1 text-sm text-slate-500">
            กรุณาเข้าสู่ระบบด้วยบัญชีนักเรียน แล้วกลับมาดวลกับบอสได้เลย
          </p>
        </div>
      </div>
    );
  }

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
            onClick={() => void startMatch()}
            className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-base font-bold text-white transition-colors hover:bg-rose-700 disabled:opacity-50"
          >
            {phase === 'loading' ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" /> กำลังสร้างแมตช์บนเซิร์ฟเวอร์…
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

  // phase === 'playing' (รวมหน้าผลเมื่อเซิร์ฟเวอร์สรุปผลแล้ว)
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {header}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          {error}
        </div>
      )}
      {matchId && (
        <ServerMatchPlay
          key={matchId}
          matchId={matchId}
          userId={userId}
          initialState={initialState}
          onState={handleMatchState}
          extras={scoreBoard}
          renderResult={(matchState) => {
            const bot = matchState.players.find((p) => p.isBot);
            const winnerUids = matchState.result?.winnerUids ?? [];
            const won = winnerUids.includes(matchState.me.uid) && winnerUids.length === 1;
            const draw = winnerUids.length > 1;
            return (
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
                    คะแนนของคุณ {matchState.me.score.toLocaleString('th-TH')} : บอส{' '}
                    {(bot?.score ?? 0).toLocaleString('th-TH')} · ตอบถูก{' '}
                    {matchState.me.correctCount}/{matchState.questionCount} ข้อ (บอสถูก{' '}
                    {bot?.correctCount ?? 0} ข้อ)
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
                    onClick={() => void startMatch()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-rose-700"
                  >
                    <RotateCcw className="h-4 w-4" /> แข่งอีกครั้ง
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playClickSound();
                      void backToSetup();
                    }}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    <Crown className="h-4 w-4" /> เปลี่ยนระดับ/วิชา
                  </button>
                  <button
                    type="button"
                    onClick={() => void exitDuel()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#0d406c]"
                  >
                    <LogOut className="h-4 w-4" /> ออกจากโหมดดวล
                  </button>
                </div>
              </div>
            );
          }}
        />
      )}
    </div>
  );
}
