import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  Check,
  Clock,
  Coins,
  Copy,
  Crown,
  Gift,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  Swords,
  Target,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  ChallengeQuestion,
  ExpansionChallenge,
  GameExpansionMe,
  answerChallenge,
  claimWeeklyReward,
  createChallenge,
  fetchChallenge,
  fetchGameExpansionMe,
  isExpansionNotDeployedError,
  joinChallenge,
  startChallenge,
} from '../../lib/gameExpansionClient';
import { claimEconomyMission } from '../../lib/economyClient';
import {
  playClickSound,
  playCoinCollect,
  playCorrectChime,
  playDrawSound,
  playLoseSound,
  playMatchStartSound,
  playOpponentJoinedSound,
  playTickUrgent,
  playTimeoutSound,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';
import { QuestionIllustration } from '../QuestionIllustration';
import { CHOICE_LABELS, SUBJECTS } from '../../types/exam';

/**
 * ส่วนขยายเกม: ภารกิจรายวัน / เหรียญตรา / อันดับรายสัปดาห์ / ท้าทายเพื่อน
 * ทุกยอด คะแนน และผลตัดสินมาจากเซิร์ฟเวอร์เท่านั้น
 * (claim ภารกิจใช้ economy mission claim endpoint เดิม)
 */

const SUBJECT_OPTIONS: { key: string; label: string }[] = [
  { key: 'all', label: 'รวมทุกวิชา' },
  ...SUBJECTS.map((s) => ({ key: s.key, label: s.nameTh })),
];

function subjectLabel(subject: string): string {
  if (!subject || subject === 'all') return 'รวมทุกวิชา';
  if (subject === 'onet') return 'แนวข้อสอบ O-NET';
  return SUBJECTS.find((s) => s.key === subject)?.nameTh ?? subject;
}

function statusLabel(status: string): string {
  switch (status) {
    case 'waiting':
    case 'open':
    case 'pending':
    case 'created':
      return 'รอเพื่อนเข้าร่วม';
    case 'waiting_opponent':
    case 'awaiting_opponent':
    case 'my_finished':
    case 'finished_by_me':
      return 'เล่นจบแล้ว รอเพื่อน';
    case 'joined':
    case 'ready':
      return 'พร้อมเล่น';
    case 'playing':
    case 'in_progress':
    case 'active':
      return 'กำลังเล่น';
    case 'finished':
    case 'completed':
    case 'done':
      return 'จบแล้ว';
    case 'expired':
      return 'หมดอายุ';
    case 'cancelled':
    case 'canceled':
      return 'ยกเลิกแล้ว';
    default:
      return status || 'ไม่ทราบสถานะ';
  }
}

function isChallengeClosed(c: ExpansionChallenge): boolean {
  return ['finished', 'completed', 'done', 'expired', 'cancelled', 'canceled'].includes(c.status);
}

function resultLabel(c: ExpansionChallenge): string | null {
  if (['win', 'won', 'victory'].includes(c.result)) return 'ชนะ';
  if (['lose', 'loss', 'lost', 'defeat'].includes(c.result)) return 'แพ้';
  if (['draw', 'tie'].includes(c.result)) return 'เสมอ';
  if (c.myFinished && !c.opponentFinished && c.opponentScore === null) return 'รอเพื่อนเล่นจบ';
  return null;
}

function formatDateTh(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('th-TH', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface Feedback {
  kind: 'success' | 'error';
  text: string;
}

interface PlayState {
  code: string;
  question: ChallengeQuestion;
  score: number;
  deadlineAt: number | null;
  timeLeftSec: number | null;
  selected: number | null;
  verdict: { correct: boolean; correctIndex: number | null; explanation: string } | null;
  finishedScore: number | null;
  finalChallenge: ExpansionChallenge | null;
  timedOut: boolean;
}

export function GameExpansionPanel({
  userId,
  studentName,
  onCoinsChanged,
}: {
  userId: string;
  studentName?: string;
  /** เรียกหลังรับเหรียญสำเร็จ เพื่อให้ยอดเหรียญหัวลานเกมรีเฟรชจากเซิร์ฟเวอร์ */
  onCoinsChanged?: () => void;
}) {
  const [me, setMe] = useState<GameExpansionMe | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notDeployed, setNotDeployed] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [subject, setSubject] = useState('all');
  const [joinCode, setJoinCode] = useState('');
  const [createdCode, setCreatedCode] = useState<ExpansionChallenge | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [play, setPlay] = useState<PlayState | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const loadSeqRef = useRef(0);
  const playRef = useRef<PlayState | null>(null);
  playRef.current = play;
  const answerBusyRef = useRef(false);
  const advanceTimerRef = useRef<number | null>(null);

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const data = await fetchGameExpansionMe();
      if (seq !== loadSeqRef.current) return;
      setMe(data);
      setLoadError(null);
      setNotDeployed(false);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setLoadError(err instanceof Error ? err.message : 'โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่');
      setNotDeployed(isExpansionNotDeployedError(err));
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, userId]);

  useEffect(
    () => () => {
      if (advanceTimerRef.current !== null) window.clearTimeout(advanceTimerRef.current);
    },
    []
  );

  /* ตัวจับเวลารอบท้าทาย: นับถอยหลังจาก deadline ที่เซิร์ฟเวอร์ให้ตอนเริ่มรอบ
     (ถ้าคำตอบแต่ละข้อส่ง timeLeftSec มาด้วย จะรีเซ็ต deadline ตามเซิร์ฟเวอร์) */
  useEffect(() => {
    if (!play || play.deadlineAt === null || play.finishedScore !== null) return;
    const timer = window.setInterval(() => {
      const current = playRef.current;
      if (!current || current.deadlineAt === null || current.finishedScore !== null) return;
      const left = Math.max(0, Math.ceil((current.deadlineAt - Date.now()) / 1000));
      setNowMs(Date.now());
      if (left <= 10 && left > 0) playTickUrgent();
      if (left <= 0 && !current.timedOut && !answerBusyRef.current) {
        playTimeoutSound();
        setPlay((cur) => (cur ? { ...cur, timedOut: true, timeLeftSec: 0 } : cur));
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [play?.code, play?.deadlineAt, play?.finishedScore]); // eslint-disable-line react-hooks/exhaustive-deps

  const showError = (err: unknown, fallback: string) => {
    playWrongBuzz();
    setFeedback({ kind: 'error', text: err instanceof Error ? err.message : fallback });
  };

  const handleClaimMission = async (missionId: string, rewardLabel: string) => {
    if (busy) return;
    playClickSound();
    setBusy(`mission-${missionId}`);
    try {
      const { reward } = await claimEconomyMission(userId, missionId);
      playCoinCollect();
      const coins = reward.coinsAwarded > 0 ? `${reward.coinsAwarded} เหรียญ` : rewardLabel;
      setFeedback({
        kind: 'success',
        text: coins ? `รับรางวัลภารกิจ +${coins} เรียบร้อยแล้ว!` : 'รับรางวัลภารกิจเรียบร้อยแล้ว!',
      });
      onCoinsChanged?.();
      await load();
    } catch (err) {
      showError(err, 'รับรางวัลภารกิจไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
      setBusy(null);
    }
  };

  const handleClaimWeekly = async () => {
    if (busy) return;
    playClickSound();
    setBusy('weekly-claim');
    try {
      const result = await claimWeeklyReward();
      playCoinCollect();
      setFeedback({
        kind: 'success',
        text:
          result.message ||
          (result.rewardLabel
            ? `รับรางวัลอันดับรายสัปดาห์ +${result.rewardLabel} เรียบร้อยแล้ว!`
            : 'รับรางวัลอันดับรายสัปดาห์เรียบร้อยแล้ว!'),
      });
      onCoinsChanged?.();
      await load();
    } catch (err) {
      showError(err, 'รับรางวัลรายสัปดาห์ไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
      setBusy(null);
    }
  };

  const copyCode = async (code: string) => {
    playClickSound();
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = code;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedCode(code);
    window.setTimeout(() => setCopiedCode((cur) => (cur === code ? null : cur)), 2000);
  };

  const upsertChallenge = useCallback((challenge: ExpansionChallenge) => {
    setMe((cur) => {
      if (!cur) return cur;
      const rest = cur.challenges.filter((c) => c.code !== challenge.code);
      return { ...cur, challenges: [challenge, ...rest] };
    });
  }, []);

  const handleCreate = async () => {
    if (busy) return;
    playClickSound();
    setBusy('create');
    try {
      const challenge = await createChallenge(subject);
      setCreatedCode(challenge);
      upsertChallenge(challenge);
      playOpponentJoinedSound();
      setFeedback({
        kind: 'success',
        text: `สร้างห้องท้าทายแล้ว! ส่งรหัส ${challenge.code} ให้เพื่อน แล้วกดเล่นได้เลย`,
      });
      void load();
    } catch (err) {
      showError(err, 'สร้างห้องท้าทายไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
      setBusy(null);
    }
  };

  const handleJoin = async () => {
    const code = joinCode.trim().toUpperCase();
    if (!code || busy) return;
    playClickSound();
    setBusy('join');
    try {
      const challenge = await joinChallenge(code);
      upsertChallenge(challenge);
      setJoinCode('');
      playOpponentJoinedSound();
      setFeedback({
        kind: 'success',
        text: `เข้าร่วมห้อง ${challenge.code} แล้ว! กด “เล่น” ในรายการด้านล่างได้เลย`,
      });
      void load();
    } catch (err) {
      showError(err, 'เข้าร่วมห้องไม่สำเร็จ ตรวจรหัสแล้วลองอีกครั้ง');
    } finally {
      setBusy(null);
    }
  };

  const handleRefreshChallenge = async (code: string) => {
    if (busy) return;
    playClickSound();
    setBusy(`refresh-${code}`);
    try {
      const challenge = await fetchChallenge(code);
      upsertChallenge(challenge);
      setPlay((cur) =>
        cur && cur.code === code && cur.finishedScore !== null
          ? { ...cur, finalChallenge: challenge }
          : cur
      );
    } catch (err) {
      showError(err, 'เช็กสถานะห้องไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
      setBusy(null);
    }
  };

  const handleStart = async (code: string) => {
    if (busy) return;
    playClickSound();
    setBusy(`start-${code}`);
    try {
      const result = await startChallenge(code);
      playMatchStartSound();
      setNowMs(Date.now());
      setFeedback(null);
      setPlay({
        code,
        question: result.question,
        score: result.challenge?.myScore ?? 0,
        deadlineAt:
          result.timeLeftSec !== null ? Date.now() + result.timeLeftSec * 1000 : null,
        timeLeftSec: result.timeLeftSec,
        selected: null,
        verdict: null,
        finishedScore: null,
        finalChallenge: result.challenge,
        timedOut: false,
      });
    } catch (err) {
      showError(err, 'เริ่มรอบท้าทายไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
      setBusy(null);
    }
  };

  const finishPlay = useCallback(
    async (code: string, score: number, known: ExpansionChallenge | null) => {
      let finalChallenge = known;
      try {
        finalChallenge = await fetchChallenge(code);
        upsertChallenge(finalChallenge);
      } catch {
        /* ใช้ข้อมูลที่มีอยู่ แสดงผลคะแนนของเราก่อน */
      }
      setPlay((cur) =>
        cur && cur.code === code
          ? { ...cur, finishedScore: score, finalChallenge, verdict: null, selected: null }
          : cur
      );
      const opponent = finalChallenge?.opponentScore ?? null;
      if (
        finalChallenge &&
        (['win', 'won', 'victory'].includes(finalChallenge.result) ||
          (opponent !== null && score > opponent))
      ) {
        playVictoryFanfare();
      } else if (
        finalChallenge &&
        (['draw', 'tie'].includes(finalChallenge.result) ||
          (opponent !== null && score === opponent))
      ) {
        playDrawSound();
      } else if (opponent !== null || ['lose', 'loss', 'lost'].includes(finalChallenge?.result ?? '')) {
        playLoseSound();
      } else {
        playVictoryFanfare();
      }
      onCoinsChanged?.();
      void load();
    },
    [load, onCoinsChanged, upsertChallenge]
  );

  const handleAnswer = async (choice: number) => {
    const current = playRef.current;
    if (!current || current.verdict || current.finishedScore !== null || current.timedOut) return;
    if (answerBusyRef.current) return;
    answerBusyRef.current = true;
    playClickSound();
    setPlay({ ...current, selected: choice });
    try {
      const result = await answerChallenge(current.code, current.question.index, choice);
      if (result.correct) playCorrectChime();
      else playWrongBuzz();
      setPlay((cur) =>
        cur
          ? {
              ...cur,
              score: result.score,
              selected: choice,
              verdict: {
                correct: result.correct,
                correctIndex: result.correctIndex,
                explanation: result.explanation,
              },
            }
          : cur
      );
      advanceTimerRef.current = window.setTimeout(() => {
        answerBusyRef.current = false;
        if (result.finished || !result.nextQuestion) {
          void finishPlay(current.code, result.score, result.challenge);
        } else {
          const next = result.nextQuestion;
          setNowMs(Date.now());
          setPlay((cur) =>
            cur
              ? {
                  ...cur,
                  question: next,
                  score: result.score,
                  selected: null,
                  verdict: null,
                  deadlineAt:
                    result.timeLeftSec !== null
                      ? Date.now() + result.timeLeftSec * 1000
                      : cur.deadlineAt,
                  timeLeftSec: result.timeLeftSec ?? cur.timeLeftSec,
                }
              : cur
          );
        }
      }, 1100);
    } catch (err) {
      answerBusyRef.current = false;
      setPlay((cur) => (cur ? { ...cur, selected: null } : cur));
      showError(err, 'ส่งคำตอบไม่สำเร็จ กรุณากดตอบอีกครั้ง');
    }
  };

  /* ============================ render ============================ */

  if (loading && !me) {
    return (
      <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white p-8 text-slate-500">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
        <p className="text-sm font-semibold">กำลังโหลดภารกิจ เหรียญตรา และอันดับจากเซิร์ฟเวอร์…</p>
      </div>
    );
  }

  if (loadError && !me) {
    return (
      <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
        <Trophy className="h-8 w-8 text-amber-600" />
        <p className="max-w-md text-sm font-semibold text-amber-900">{loadError}</p>
        {notDeployed && (
          <p className="max-w-md text-xs text-amber-700">
            โหมดอื่นในลานเกมยังเล่นได้ตามปกติ ส่วนนี้จะใช้ได้เมื่อเซิร์ฟเวอร์อัปเดตเสร็จ
          </p>
        )}
        <button
          type="button"
          onClick={() => {
            playClickSound();
            void load();
          }}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800"
        >
          <RefreshCw className="h-3.5 w-3.5" /> ลองโหลดใหม่อีกครั้ง
        </button>
      </div>
    );
  }

  if (!me) return null;
  const weekly = me.weekly;
  const previous = weekly.previous;
  const playTimeLeft =
    play && play.deadlineAt !== null
      ? Math.max(0, Math.ceil((play.deadlineAt - nowMs) / 1000))
      : play?.timeLeftSec ?? null;

  const sectionTitle = (icon: React.ReactNode, title: string, subtitle?: string) => (
    <div className="mb-3 flex items-start gap-2.5">
      <span className="mt-0.5 text-indigo-600">{icon}</span>
      <div>
        <h3 className="text-base font-bold text-slate-900">{title}</h3>
        {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold text-slate-900">
            ภารกิจ เหรียญตรา อันดับ & ท้าทายเพื่อน
          </h3>
          <p className="text-xs text-slate-500">
            {studentName ? `${studentName} · ` : ''}ทุกยอดและคะแนนตัดสินบนเซิร์ฟเวอร์
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => {
            playClickSound();
            void load();
          }}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> รีเฟรชข้อมูล
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-sm font-semibold ${
            feedback.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {feedback.text}
        </div>
      )}
      {loadError && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">
          {loadError}{' '}
          <button type="button" className="underline" onClick={() => void load()}>
            ลองใหม่
          </button>
        </div>
      )}

      {/* ===== ท้าทายเพื่อน: รอบที่กำลังเล่น ===== */}
      {play && (
        <section className="rounded-2xl border-2 border-indigo-200 bg-white p-5">
          {sectionTitle(
            <Swords className="h-5 w-5" />,
            `ท้าทายเพื่อน · ห้อง ${play.code}`,
            play.finishedScore !== null ? 'จบรอบของคุณแล้ว' : 'ตอบทีละข้อ คะแนนตัดสินบนเซิร์ฟเวอร์'
          )}
          {play.finishedScore !== null ? (
            <div className="space-y-3 text-center">
              <Trophy className="mx-auto h-10 w-10 text-amber-500" />
              <p className="text-lg font-bold text-slate-900">
                คะแนนของคุณ {play.finishedScore} แต้ม
                {play.finalChallenge?.opponentScore !== null &&
                play.finalChallenge?.opponentScore !== undefined
                  ? ` · เพื่อน ${play.finalChallenge.opponentScore} แต้ม`
                  : ''}
              </p>
              <p className="text-sm font-semibold text-slate-600">
                {play.finalChallenge && resultLabel(play.finalChallenge)
                  ? `ผลการแข่งขัน: ${resultLabel(play.finalChallenge)}`
                  : 'รอเพื่อนเล่นจบ แล้วกดเช็กผลอีกครั้ง'}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void handleRefreshChallenge(play.code)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  {busy === `refresh-${play.code}` ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}{' '}
                  เช็กผลล่าสุด
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playClickSound();
                    setPlay(null);
                  }}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  <Check className="h-3.5 w-3.5" /> กลับไปรายการท้าทาย
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-600">
                <span>
                  ข้อ {Math.min(play.question.index + 1, play.question.total)} /{' '}
                  {play.question.total}
                </span>
                <span className="tabular-nums">คะแนน {play.score} แต้ม</span>
                {playTimeLeft !== null && (
                  <span
                    className={`inline-flex items-center gap-1 tabular-nums ${
                      playTimeLeft <= 10 ? 'text-rose-600' : 'text-slate-600'
                    }`}
                  >
                    <Clock className="h-3.5 w-3.5" /> เหลือ {playTimeLeft} วินาที
                  </span>
                )}
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-indigo-500 transition-all"
                  style={{
                    width: `${Math.min(100, ((play.question.index + 1) / play.question.total) * 100)}%`,
                  }}
                />
              </div>
              <p className="whitespace-pre-wrap text-base font-semibold leading-relaxed text-slate-900">
                {play.question.stem}
              </p>
              <QuestionIllustration
                type={play.question.illustrationType}
                data={play.question.illustrationData ?? undefined}
                compact
              />
              {play.timedOut && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">
                  หมดเวลาในรอบนี้แล้ว กดเช็กสถานะห้องเพื่อดูผลจากเซิร์ฟเวอร์
                </div>
              )}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {play.question.choices.map((choice, idx) => {
                  const isSelected = play.selected === idx;
                  const isCorrectChoice =
                    play.verdict !== null && play.verdict.correctIndex === idx;
                  const cls = isCorrectChoice
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                    : isSelected && play.verdict
                      ? play.verdict.correct
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                        : 'border-rose-500 bg-rose-50 text-rose-900'
                      : isSelected
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-900'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-indigo-300 hover:bg-indigo-50';
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={play.verdict !== null || play.timedOut}
                      onClick={() => void handleAnswer(idx)}
                      className={`min-h-[48px] rounded-xl border-2 px-4 py-3 text-left text-sm font-semibold transition-colors disabled:cursor-not-allowed ${cls}`}
                    >
                      <span className="mr-2 font-bold">{CHOICE_LABELS[idx] ?? idx + 1}.</span>
                      {choice}
                    </button>
                  );
                })}
              </div>
              {play.verdict && (
                <div
                  role="status"
                  className={`rounded-xl border px-4 py-3 text-sm font-semibold ${
                    play.verdict.correct
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-rose-200 bg-rose-50 text-rose-800'
                  }`}
                >
                  {play.verdict.correct ? 'ถูกต้อง! เก่งมาก' : 'ยังไม่ถูก ลุยข้อต่อไปเลย'}
                  {play.verdict.explanation ? ` · ${play.verdict.explanation}` : ''}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {play.timedOut && (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void handleRefreshChallenge(play.code)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> เช็กสถานะห้อง
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    playClickSound();
                    setPlay(null);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  ออกจากรอบชั่วคราว
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ===== ภารกิจรายวัน ===== */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        {sectionTitle(
          <Target className="h-5 w-5" />,
          'ภารกิจรายวัน',
          'ทำครบแล้วกดรับเหรียญรางวัลจากเซิร์ฟเวอร์'
        )}
        {me.missions.length === 0 ? (
          <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
            วันนี้ยังไม่มีภารกิจรายวัน ลองรีเฟรชอีกครั้งภายหลัง
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {me.missions.map((mission) => {
              const pct = Math.min(100, Math.round((mission.progress / mission.target) * 100));
              return (
                <div key={mission.id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900">{mission.label}</p>
                      {mission.desc && <p className="mt-0.5 text-xs text-slate-500">{mission.desc}</p>}
                    </div>
                    {mission.rewardLabel && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-1 text-[11px] font-bold text-amber-800">
                        <Coins className="h-3 w-3" /> {mission.rewardLabel}
                      </span>
                    )}
                  </div>
                  <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full transition-all ${
                        mission.claimed ? 'bg-emerald-500' : 'bg-indigo-500'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-500 tabular-nums">
                      {Math.min(mission.progress, mission.target)} / {mission.target} ({pct}%)
                    </span>
                    {mission.claimed ? (
                      <span className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-700">
                        <Check className="h-3.5 w-3.5" /> รับรางวัลแล้ว
                      </span>
                    ) : mission.claimable ? (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void handleClaimMission(mission.id, mission.rewardLabel)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-amber-600 disabled:opacity-50"
                      >
                        {busy === `mission-${mission.id}` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Gift className="h-3.5 w-3.5" />
                        )}{' '}
                        รับรางวัล
                      </button>
                    ) : (
                      <span className="text-xs font-semibold text-slate-400">ยังทำไม่ครบ</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ===== เหรียญตรา ===== */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        {sectionTitle(
          <Award className="h-5 w-5" />,
          'เหรียญตรา',
          `ปลดล็อกแล้ว ${me.badges.filter((b) => b.earned).length} / ${me.badges.length} เหรียญ`
        )}
        {me.badges.length === 0 ? (
          <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
            ยังไม่มีเหรียญตราให้สะสมในตอนนี้
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {me.badges.map((badge) => (
              <div
                key={badge.id}
                className={`rounded-xl border p-4 text-center ${
                  badge.earned
                    ? 'border-amber-300 bg-amber-50'
                    : 'border-slate-200 bg-slate-50 opacity-70'
                }`}
              >
                <span
                  className={`mx-auto flex h-12 w-12 items-center justify-center rounded-full ${
                    badge.earned ? 'bg-amber-400 text-white' : 'bg-slate-200 text-slate-400'
                  }`}
                >
                  {badge.earned ? <Award className="h-6 w-6" /> : <Lock className="h-5 w-5" />}
                </span>
                <p className="mt-2 text-sm font-bold text-slate-900">{badge.label}</p>
                {badge.desc && <p className="mt-0.5 text-xs text-slate-500">{badge.desc}</p>}
                {badge.rewardLabel && (
                  <p className="mt-1 text-[11px] font-bold text-amber-700">
                    รางวัล {badge.rewardLabel}
                  </p>
                )}
                <p className="mt-1 text-[11px] font-semibold text-slate-400">
                  {badge.earned
                    ? badge.earnedAt
                      ? `ได้รับเมื่อ ${formatDateTh(badge.earnedAt)}`
                      : 'ปลดล็อกแล้ว'
                    : 'ยังไม่ปลดล็อก'}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ===== อันดับรายสัปดาห์ ===== */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        {sectionTitle(
          <Crown className="h-5 w-5" />,
          'อันดับรายสัปดาห์',
          weekly.weekKey ? `สัปดาห์ ${weekly.weekKey}` : 'คะแนนรวมสัปดาห์นี้จากเซิร์ฟเวอร์'
        )}
        <div className="mb-3 grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-indigo-50 p-4 text-center">
            <p className="text-xs font-semibold text-indigo-500">อันดับของคุณ</p>
            <p className="mt-1 text-2xl font-bold text-indigo-900 tabular-nums">
              {weekly.myRank !== null ? `#${weekly.myRank}` : 'ยังไม่มีอันดับ'}
            </p>
          </div>
          <div className="rounded-xl bg-amber-50 p-4 text-center">
            <p className="text-xs font-semibold text-amber-600">คะแนนสัปดาห์นี้</p>
            <p className="mt-1 text-2xl font-bold text-amber-900 tabular-nums">
              {weekly.myScore.toLocaleString('th-TH')} แต้ม
            </p>
          </div>
        </div>
        {previous && (previous.claimable || previous.claimed) && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
            <p className="text-sm font-semibold text-amber-900">
              สัปดาห์ก่อน{previous.weekKey ? ` (${previous.weekKey})` : ''}
              {previous.myRank !== null ? ` คุณอยู่อันดับ #${previous.myRank}` : ''}
              {previous.rewardLabel ? ` · รางวัล ${previous.rewardLabel}` : ''}
            </p>
            {previous.claimed ? (
              <span className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-700">
                <Check className="h-3.5 w-3.5" /> รับรางวัลแล้ว
              </span>
            ) : (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleClaimWeekly()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-amber-600 disabled:opacity-50"
              >
                {busy === 'weekly-claim' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Coins className="h-3.5 w-3.5" />
                )}{' '}
                รับรางวัลสัปดาห์ก่อน
              </button>
            )}
          </div>
        )}
        {weekly.top.length === 0 ? (
          <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
            สัปดาห์นี้ยังไม่มีใครติดอันดับ เล่นเกมเพื่อเก็บคะแนนเป็นคนแรกเลย!
          </p>
        ) : (
          <ol className="divide-y divide-slate-100">
            {weekly.top.map((entry) => {
              const isMe = entry.uid !== '' && entry.uid === userId;
              return (
                <li
                  key={`${entry.rank}-${entry.uid || entry.name}`}
                  className={`flex items-center gap-3 px-2 py-2.5 ${
                    isMe ? 'rounded-lg bg-indigo-50 font-bold' : ''
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${
                      entry.rank === 1
                        ? 'bg-amber-400 text-white'
                        : entry.rank === 2
                          ? 'bg-slate-300 text-slate-700'
                          : entry.rank === 3
                            ? 'bg-amber-700 text-white'
                            : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {entry.rank}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm text-slate-800">
                    {entry.name}
                    {isMe ? ' (คุณ)' : ''}
                  </span>
                  <span className="text-sm font-bold text-slate-900 tabular-nums">
                    {entry.score.toLocaleString('th-TH')} แต้ม
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* ===== ท้าทายเพื่อน ===== */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        {sectionTitle(
          <Users className="h-5 w-5" />,
          'ท้าทายเพื่อน',
          'สร้างห้องแล้วส่งรหัสให้เพื่อน หรือใส่รหัสของเพื่อนเพื่อเข้าร่วม ตอบ 10 ข้อเทียบคะแนนกัน'
        )}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 p-4">
            <p className="mb-2 text-sm font-bold text-slate-900">สร้างห้องท้าทายใหม่</p>
            <div className="flex flex-wrap gap-1.5">
              {SUBJECT_OPTIONS.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  onClick={() => {
                    playClickSound();
                    setSubject(option.key);
                  }}
                  className={`min-h-[36px] rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
                    subject === option.key
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleCreate()}
              className="mt-3 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
            >
              {busy === 'create' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Swords className="h-3.5 w-3.5" />
              )}{' '}
              สร้างห้อง ({subjectLabel(subject)})
            </button>
            {createdCode && (
              <div className="mt-3 rounded-xl bg-indigo-50 px-4 py-3 text-center">
                <p className="text-xs font-semibold text-indigo-500">
                  รหัสห้องของคุณ
                  {createdCode.expiresAt
                    ? ` · หมดอายุ ${formatDateTh(createdCode.expiresAt)}`
                    : ''}
                </p>
                <p className="mt-1 font-mono text-2xl font-bold tracking-widest text-indigo-900">
                  {createdCode.code}
                </p>
                <button
                  type="button"
                  onClick={() => void copyCode(createdCode.code)}
                  className="mt-2 inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                >
                  {copiedCode === createdCode.code ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}{' '}
                  {copiedCode === createdCode.code ? 'คัดลอกแล้ว!' : 'คัดลอกรหัสส่งให้เพื่อน'}
                </button>
              </div>
            )}
          </div>
          <div className="rounded-xl border border-slate-200 p-4">
            <p className="mb-2 text-sm font-bold text-slate-900">เข้าร่วมห้องของเพื่อน</p>
            <label className="text-xs font-semibold text-slate-500" htmlFor="challenge-join-code">
              รหัสห้องที่เพื่อนส่งให้
            </label>
            <input
              id="challenge-join-code"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 16))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleJoin();
              }}
              placeholder="เช่น AB12CD"
              autoComplete="off"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-base font-bold uppercase tracking-widest text-slate-900 outline-none focus:border-indigo-500"
            />
            <button
              type="button"
              disabled={busy !== null || joinCode.trim().length === 0}
              onClick={() => void handleJoin()}
              className="mt-3 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy === 'join' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <UserPlus className="h-3.5 w-3.5" />
              )}{' '}
              เข้าร่วมห้อง
            </button>
          </div>
        </div>

        <h4 className="mb-2 mt-5 text-sm font-bold text-slate-900">ห้องท้าทายของคุณ</h4>
        {me.challenges.length === 0 ? (
          <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
            ยังไม่มีห้องท้าทาย สร้างห้องแรกแล้วชวนเพื่อนมาแข่งกันเลย!
          </p>
        ) : (
          <div className="space-y-2">
            {me.challenges.map((challenge) => {
              const result = resultLabel(challenge);
              const canPlay = !isChallengeClosed(challenge) && !challenge.myFinished;
              return (
                <div
                  key={challenge.code}
                  className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-slate-900">
                      <span className="font-mono tracking-widest">{challenge.code}</span>
                      <span className="ml-2 text-xs font-semibold text-slate-500">
                        {subjectLabel(challenge.subject)} · {statusLabel(challenge.status)}
                      </span>
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                      คะแนนคุณ {challenge.myScore ?? '—'} · เพื่อน
                      {challenge.opponentName ? ` (${challenge.opponentName})` : ''}{' '}
                      {challenge.opponentScore ?? '—'}
                      {result ? ` · ผล: ${result}` : ''}
                      {challenge.expiresAt
                        ? ` · หมดอายุ ${formatDateTh(challenge.expiresAt)}`
                        : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-1.5">
                    <button
                      type="button"
                      aria-label={`คัดลอกรหัสห้อง ${challenge.code}`}
                      onClick={() => void copyCode(challenge.code)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                    >
                      {copiedCode === challenge.code ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void handleRefreshChallenge(challenge.code)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {busy === `refresh-${challenge.code}` ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}{' '}
                      เช็กสถานะ
                    </button>
                    {canPlay && (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void handleStart(challenge.code)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        {busy === `start-${challenge.code}` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}{' '}
                        {challenge.myScore !== null ? 'เล่นต่อ' : 'เล่น'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
