import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  CalendarDays,
  Check,
  Coins,
  Copy,
  Crown,
  Flame,
  Keyboard,
  Loader2,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Timer,
  Trophy,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  GameModes2Error,
  LeagueState,
  Modes2Me,
  Modes2Mode,
  Modes2Prompt,
  Modes2Summary,
  WeekendInfo,
  abandonModes2Run,
  answerModes2,
  createLeagueTeam,
  fetchLeague,
  fetchModes2Me,
  fetchWeekendAdmin,
  finishModes2Run,
  joinLeagueTeam,
  leaveLeagueTeam,
  startModes2Run,
  updateWeekendAdmin,
} from '../../lib/gameModes2Client';
import {
  playClickSound,
  playCoinCollect,
  playCorrectChime,
  playLoseSound,
  playMatchStartSound,
  playStreakSound,
  playTickUrgent,
  playTimeoutSound,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';

/**
 * โหมดเกมใหม่: คิดเลขไว / พิมพ์ศัพท์ / ลีกห้องเรียน
 * + แบนเนอร์อีเวนต์เหรียญคูณ 2 สุดสัปดาห์ และการตั้งค่าฝั่งแอดมิน
 * ทุกคะแนน คำตอบที่ถูก และรางวัลตัดสินโดยเซิร์ฟเวอร์เท่านั้น
 */

type Modes2Tab = Modes2Mode | 'league';

interface ModeMeta {
  key: Modes2Mode;
  label: string;
  tagline: string;
  rules: string[];
  accentBtn: string;
  accentSoft: string;
  accentText: string;
}

const MODE_META: Record<Modes2Mode, ModeMeta> = {
  mental: {
    key: 'mental',
    label: 'คิดเลขไว',
    tagline: 'เห็นโจทย์แล้วพิมพ์คำตอบให้เร็วที่สุด ตอบถูกต่อเนื่องยิ่งได้คะแนนเยอะ',
    rules: [
      'โจทย์คิดเลขในใจจะโผล่ทีละข้อ พิมพ์คำตอบแล้วกด Enter หรือปุ่มส่งคำตอบ',
      'ตอบถูกต่อเนื่อง (streak) ยิ่งยาว คะแนนยิ่งพุ่ง ระวังอย่าตอบมั่วรัว ๆ',
      'เล่นจนหมดเวลาที่เซิร์ฟเวอร์กำหนด แล้วรับเหรียญและ XP ตามผลงาน',
    ],
    accentBtn: 'bg-amber-500 hover:bg-amber-600',
    accentSoft: 'bg-amber-50 border-amber-200',
    accentText: 'text-amber-700',
  },
  vocab: {
    key: 'vocab',
    label: 'พิมพ์ศัพท์',
    tagline: 'เห็นความหมายภาษาไทย แล้วพิมพ์คำศัพท์ภาษาอังกฤษให้ถูกต้อง',
    rules: [
      'คำไทยจะโผล่ทีละคำ พิมพ์คำศัพท์ภาษาอังกฤษแล้วกด Enter',
      'มีคำใบ้จำนวนตัวอักษรให้ดู ตอบผิดจะเฉลยคำที่ถูกให้จำไว้',
      'ตอบถูกต่อเนื่องยิ่งได้คะแนนเยอะ เล่นจนหมดเวลาแล้วรับรางวัล',
    ],
    accentBtn: 'bg-sky-600 hover:bg-sky-700',
    accentSoft: 'bg-sky-50 border-sky-200',
    accentText: 'text-sky-700',
  },
};

const REWARD_CAP_NOTE =
  'รางวัลเหรียญจากเกมรวมทุกโหมดไม่เกิน 600 เหรียญ/วัน และ XP ไม่เกิน 900/วัน';

function errorMessage(err: unknown): string {
  if (err instanceof GameModes2Error) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง';
}

function formatCountdown(totalSec: number): string {
  const sec = Math.max(0, Math.ceil(totalSec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${s} วิ`;
}

function ErrorBox({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

function WeekendNote({ weekend }: { weekend: WeekendInfo | null }) {
  if (!weekend) return null;
  if (weekend.active) {
    return (
      <p className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">
        <Sparkles className="h-3.5 w-3.5" />
        สุดสัปดาห์นี้เหรียญคูณ {weekend.multiplier} (อยู่ในเพดาน 600/วัน)
      </p>
    );
  }
  if (weekend.enabled && !weekend.isWeekend) {
    return (
      <p className="text-xs font-medium text-slate-500">
        อีเวนต์เหรียญคูณ 2 เปิดอยู่ จะเริ่มวันเสาร์–อาทิตย์นี้
      </p>
    );
  }
  return null;
}

/* ============================ Weekend banner (hub) ============================ */

export const WeekendEventBanner: React.FC = () => {
  const [weekend, setWeekend] = useState<WeekendInfo | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchModes2Me()
      .then((me) => {
        if (!cancelled) setWeekend(me.weekend);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (!weekend?.active) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">
      <CalendarDays className="h-5 w-5 shrink-0 text-amber-600" />
      <span>
        เหรียญคูณ {weekend.multiplier} สุดสัปดาห์นี้! เล่นเกมวันนี้รับเหรียญสองเท่า
        (อยู่ในเพดาน 600 เหรียญ/วัน)
      </span>
      <Sparkles className="h-4 w-4 shrink-0 text-amber-500" />
    </div>
  );
};

/* ============================ Weekend admin settings ============================ */

export const WeekendAdminSettings: React.FC = () => {
  const [weekend, setWeekend] = useState<WeekendInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setWeekend(await fetchWeekendAdmin());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (enabled: boolean) => {
    if (saving) return;
    setSaving(true);
    setMsg(null);
    setError(null);
    const previous = weekend;
    if (weekend) setWeekend({ ...weekend, enabled });
    try {
      const next = await updateWeekendAdmin(enabled);
      setWeekend(next);
      setMsg(
        enabled
          ? 'เปิดอีเวนต์เหรียญคูณ 2 สุดสัปดาห์แล้ว นักเรียนจะได้เหรียญสองเท่าในวันเสาร์–อาทิตย์ (อยู่ในเพดาน 600/วัน)'
          : 'ปิดอีเวนต์เหรียญคูณ 2 สุดสัปดาห์แล้ว'
      );
    } catch (err) {
      setWeekend(previous);
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6">
      <h2 className="text-base font-semibold text-slate-900">
        อีเวนต์เหรียญคูณ 2 สุดสัปดาห์ (Weekend x2)
      </h2>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">
        เมื่อเปิดใช้งาน นักเรียนที่เล่นเกมในวันเสาร์–อาทิตย์จะได้รับเหรียญเป็นสองเท่า
        โดยยังอยู่ในเพดานเหรียญรวม 600 เหรียญ/วัน และ XP 900/วัน ตามเดิม
      </p>
      {loading ? (
        <p className="mt-4 inline-flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> กำลังโหลดการตั้งค่า...
        </p>
      ) : weekend ? (
        <div className="mt-4 space-y-3">
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={weekend.enabled}
              disabled={saving}
              onChange={(e) => void toggle(e.target.checked)}
              className="h-4 w-4"
            />
            เปิดใช้งานอีเวนต์เหรียญคูณ 2 สุดสัปดาห์
            {saving && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
          </label>
          <div className="flex flex-wrap gap-2 text-xs font-semibold">
            <span
              className={`rounded-full px-2.5 py-1 ${weekend.enabled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}
            >
              {weekend.enabled ? 'เปิดอยู่' : 'ปิดอยู่'}
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">
              {weekend.isWeekend ? 'วันนี้เป็นวันหยุดสุดสัปดาห์' : 'วันนี้เป็นวันธรรมดา'}
            </span>
            <span
              className={`rounded-full px-2.5 py-1 ${weekend.active ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}`}
            >
              {weekend.active
                ? `กำลังคูณเหรียญ x${weekend.multiplier} อยู่ตอนนี้`
                : 'ยังไม่เริ่มคูณเหรียญ'}
            </span>
          </div>
        </div>
      ) : null}
      {msg && <p className="mt-3 text-sm font-medium text-emerald-700">{msg}</p>}
      {error && (
        <div className="mt-3 space-y-2">
          <ErrorBox message={error} />
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <RefreshCw className="h-3.5 w-3.5" /> ลองโหลดใหม่
          </button>
        </div>
      )}
    </div>
  );
};

/* ============================ One game mode ============================ */

interface RunStats {
  score: number;
  streak: number;
  correct: number;
  answered: number;
  maxStreak: number;
}

const EMPTY_STATS: RunStats = {
  score: 0,
  streak: 0,
  correct: 0,
  answered: 0,
  maxStreak: 0,
};

interface Feedback {
  kind: 'correct' | 'wrong' | 'timeout' | 'info';
  text: string;
  correctAnswer: string | null;
}

interface ModeGameProps {
  mode: Modes2Mode;
  weekend: WeekendInfo | null;
  ruleLinesTh: string[];
  onCoinsChanged?: () => void;
}

const ModeGame: React.FC<ModeGameProps> = ({ mode, weekend, ruleLinesTh, onCoinsChanged }) => {
  const meta = MODE_META[mode];
  const [phase, setPhase] = useState<'intro' | 'playing' | 'summary'>('intro');
  const [runId, setRunId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<Modes2Prompt | null>(null);
  const [stats, setStats] = useState<RunStats>(EMPTY_STATS);
  const [input, setInput] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<Modes2Summary | null>(null);
  const [timeLeftSec, setTimeLeftSec] = useState<number | null>(null);

  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const runIdRef = useRef(runId);
  runIdRef.current = runId;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const feedbackRef = useRef(feedback);
  feedbackRef.current = feedback;
  const statsRef = useRef(stats);
  statsRef.current = stats;
  const deadlineRef = useRef<number | null>(null);
  const lastTickSecRef = useRef<number | null>(null);
  const finishingRef = useRef(false);
  const feedbackTimerRef = useRef<number | null>(null);
  const summarySoundRef = useRef<string>('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  const clearFeedbackTimer = useCallback(() => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
  }, []);

  /** นับถอยหลังสัมพัทธ์จาก timeLeftSec ของเซิร์ฟเวอร์ ไม่เทียบเวลาสัมบูรณ์กับนาฬิกาเครื่อง */
  const setCountdown = useCallback((sec: number | null) => {
    if (sec === null || !Number.isFinite(sec)) {
      deadlineRef.current = null;
      setTimeLeftSec(null);
      return;
    }
    const clamped = Math.max(0, sec);
    deadlineRef.current = Date.now() + clamped * 1000;
    lastTickSecRef.current = null;
    setTimeLeftSec(clamped);
  }, []);

  const applyPrompt = useCallback((next: Modes2Prompt) => {
    setPrompt(next);
    setInput('');
    setFeedback(null);
    setStats((prev) => ({
      ...prev,
      score: next.score,
      streak: next.streak,
      correct: next.correct,
      answered: next.answered,
      maxStreak: Math.max(prev.maxStreak, next.streak),
    }));
  }, []);

  const showSummary = useCallback(
    (nextSummary: Modes2Summary | null) => {
      clearFeedbackTimer();
      deadlineRef.current = null;
      setTimeLeftSec(null);
      setFeedback(null);
      const fallback: Modes2Summary = {
        runId: runIdRef.current ?? '',
        mode,
        correct: statsRef.current.correct,
        answered: statsRef.current.answered,
        score: statsRef.current.score,
        maxStreak: statsRef.current.maxStreak,
        coinsGranted: 0,
        xpGranted: 0,
        eligible: true,
        rewardNoteTh: '',
        weekendMultiplier: 1,
        walletCoins: null,
      };
      setSummary(nextSummary ?? fallback);
      setPhase('summary');
    },
    [clearFeedbackTimer, mode]
  );

  const finishRun = useCallback(
    async (opts?: { timedOut?: boolean }) => {
      const currentRunId = runIdRef.current;
      if (!currentRunId || finishingRef.current) return;
      finishingRef.current = true;
      if (opts?.timedOut) playTimeoutSound();
      setBusy(true);
      try {
        const result = await finishModes2Run(mode, currentRunId);
        showSummary(result.summary);
      } catch (err) {
        // จบเกมไม่สำเร็จก็ไม่ค้างหน้าจอ: โชว์สรุปจากสถิติล่าสุดพร้อมข้อความผิดพลาด
        setError(errorMessage(err));
        showSummary(null);
      } finally {
        setBusy(false);
        finishingRef.current = false;
      }
    },
    [mode, showSummary]
  );

  // นาฬิกาหลักของเกม
  useEffect(() => {
    if (phase !== 'playing') return undefined;
    const timer = window.setInterval(() => {
      const deadline = deadlineRef.current;
      if (deadline === null) return;
      const remaining = Math.max(0, (deadline - Date.now()) / 1000);
      setTimeLeftSec(remaining);
      const ceil = Math.ceil(remaining);
      if (remaining > 0 && ceil <= 5 && lastTickSecRef.current !== ceil) {
        lastTickSecRef.current = ceil;
        playTickUrgent();
      }
      if (remaining <= 0 && !finishingRef.current) {
        deadlineRef.current = null;
        void finishRun({ timedOut: true });
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [phase, finishRun]);

  const submitAnswer = useCallback(
    async (
      body: { index: number; answer: string | number }
    ) => {
      const currentRunId = runIdRef.current;
      if (!currentRunId || busyRef.current || feedbackRef.current || finishingRef.current) return;
      setBusy(true);
      setError(null);
      try {
        const result = await answerModes2(mode, currentRunId, body);
        setStats((prev) => ({
          score: result.score,
          streak: result.streak,
          correct: result.correctCount,
          answered: result.answered,
          maxStreak: Math.max(prev.maxStreak, result.streak),
        }));
        if (result.timeLeftSec !== null && !result.finished) {
          setCountdown(result.timeLeftSec);
        }

        let nextFeedback: Feedback;
        if (result.timeout) {
          playTimeoutSound();
          nextFeedback = {
            kind: 'timeout',
            text: 'หมดเวลาในข้อนี้',
            correctAnswer: result.correctAnswer,
          };
        } else if (result.correct) {
          playCorrectChime(Math.max(1, result.streak));
          if (result.streak >= 3) playStreakSound(result.streak);
          nextFeedback = {
            kind: 'correct',
            text:
              result.streak >= 3
                ? `ถูกต้อง! ตอบถูกต่อเนื่อง ${result.streak} ข้อ`
                : 'ถูกต้อง! เก่งมาก',
            correctAnswer: null,
          };
        } else if (result.correct === false) {
          playWrongBuzz();
          nextFeedback = {
            kind: 'wrong',
            text: 'ยังไม่ถูก ลองข้อต่อไปเลย',
            correctAnswer: result.correctAnswer,
          };
        } else {
          nextFeedback = { kind: 'info', text: 'บันทึกคำตอบแล้ว', correctAnswer: null };
        }
        if (result.flagged) {
          nextFeedback = {
            ...nextFeedback,
            text: `${nextFeedback.text} (ระบบตรวจพบการตอบเร็วผิดปกติ ข้อนี้อาจไม่ได้รางวัล)`,
          };
        }
        setFeedback(nextFeedback);

        const delayMs =
          nextFeedback.kind === 'correct'
            ? 850
            : nextFeedback.correctAnswer
              ? 2100
              : 1400;
        clearFeedbackTimer();
        feedbackTimerRef.current = window.setTimeout(() => {
          feedbackTimerRef.current = null;
          if (phaseRef.current !== 'playing') return;
          if (result.finished || !result.nextPrompt) {
            if (result.summary) {
              showSummary(result.summary);
            } else {
              void finishRun();
            }
          } else {
            applyPrompt(result.nextPrompt);
          }
        }, delayMs);
      } catch (err) {
        const code = err instanceof GameModes2Error ? err.code : null;
        if (
          code === 'RUN_FINISHED' ||
          code === 'RUN_EXPIRED' ||
          code === 'ALREADY_FINISHED'
        ) {
          void finishRun();
          return;
        }
        // TOO_EARLY / ตอบซ้ำ / gate block: แสดงข้อความไทยจากเซิร์ฟเวอร์ เล่นต่อข้อเดิมได้
        setError(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [applyPrompt, clearFeedbackTimer, finishRun, mode, setCountdown, showSummary]
  );

  // โฟกัสช่องพิมพ์เมื่อโจทย์ใหม่มา
  useEffect(() => {
    if (phase === 'playing' && prompt && !feedback) {
      inputRef.current?.focus();
    }
  }, [phase, prompt, feedback]);

  // เสียงสรุปผล + แจ้งยอดเหรียญเปลี่ยน
  useEffect(() => {
    if (phase !== 'summary' || !summary) return undefined;
    const key = `${summary.runId}:${summary.score}:${summary.coinsGranted}`;
    if (summarySoundRef.current === key) return undefined;
    summarySoundRef.current = key;
    const won = summary.correct > 0;
    if (won) playVictoryFanfare();
    else playLoseSound();
    let coinTimer: number | null = null;
    if (summary.coinsGranted > 0) {
      coinTimer = window.setTimeout(playCoinCollect, 500);
      onCoinsChanged?.();
    }
    return () => {
      if (coinTimer !== null) window.clearTimeout(coinTimer);
    };
  }, [phase, summary, onCoinsChanged]);

  // ออกจากหน้าโดยยังมีเกมค้าง: ทิ้งเกมฝั่งเซิร์ฟเวอร์แบบเงียบ ๆ
  useEffect(
    () => () => {
      clearFeedbackTimer();
      const currentRunId = runIdRef.current;
      if (currentRunId && phaseRef.current === 'playing') {
        void abandonModes2Run(mode, currentRunId).catch(() => undefined);
      }
    },
    [clearFeedbackTimer, mode]
  );

  const start = async () => {
    if (busy) return;
    playClickSound();
    setBusy(true);
    setError(null);
    setSummary(null);
    summarySoundRef.current = '';
    finishingRef.current = false;
    try {
      const result = await startModes2Run(mode);
      if (!result.prompt) {
        void abandonModes2Run(mode, result.runId).catch(() => undefined);
        throw new GameModes2Error('เซิร์ฟเวอร์ยังไม่ส่งโจทย์มา กรุณาลองเริ่มใหม่อีกครั้ง');
      }
      setRunId(result.runId);
      runIdRef.current = result.runId;
      setStats(EMPTY_STATS);
      statsRef.current = EMPTY_STATS;
      setPhase('playing');
      phaseRef.current = 'playing';
      applyPrompt(result.prompt);
      setCountdown(result.timeLeftSec);
      playMatchStartSound();
    } catch (err) {
      setError(errorMessage(err));
      setPhase('intro');
    } finally {
      setBusy(false);
    }
  };

  const abandon = async () => {
    const currentRunId = runIdRef.current;
    clearFeedbackTimer();
    deadlineRef.current = null;
    setTimeLeftSec(null);
    setFeedback(null);
    setPrompt(null);
    setRunId(null);
    runIdRef.current = null;
    setPhase('intro');
    phaseRef.current = 'intro';
    playClickSound();
    if (currentRunId) {
      try {
        await abandonModes2Run(mode, currentRunId);
      } catch (err) {
        setError(errorMessage(err));
      }
    }
  };

  const submitTextAnswer = (event: React.FormEvent) => {
    event.preventDefault();
    if (!prompt || busy || feedback) return;
    const value = input.trim();
    if (!value) {
      setError(mode === 'mental' ? 'พิมพ์คำตอบก่อนนะ' : 'พิมพ์คำศัพท์ก่อนนะ');
      return;
    }
    if (mode === 'mental') {
      const numeric = Number(value.replace(/,/g, ''));
      if (!Number.isFinite(numeric)) {
        setError('คำตอบต้องเป็นตัวเลข เช่น 42 หรือ -3.5');
        return;
      }
      void submitAnswer({ index: prompt.index, answer: numeric });
    } else {
      void submitAnswer({ index: prompt.index, answer: value });
    }
  };

  /* ---------- intro ---------- */
  if (phase === 'intro') {
    return (
      <div className="space-y-4">
        <div className={`rounded-2xl border p-5 ${meta.accentSoft}`}>
          <h3 className="text-lg font-bold text-slate-900">{meta.label}</h3>
          <p className="mt-1 text-sm text-slate-600">{meta.tagline}</p>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">
            {meta.rules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
          {ruleLinesTh.length > 0 && (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-slate-500">
              {ruleLinesTh.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <WeekendNote weekend={weekend} />
            <span className="text-xs font-medium text-slate-500">{REWARD_CAP_NOTE}</span>
          </div>
          <button
            type="button"
            onClick={() => void start()}
            disabled={busy}
            className={`mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-white transition-colors disabled:opacity-60 ${meta.accentBtn}`}
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            เริ่มเล่น{meta.label}
          </button>
        </div>
        {error && <ErrorBox message={error} />}
      </div>
    );
  }

  /* ---------- summary ---------- */
  if (phase === 'summary' && summary) {
    const accuracy =
      summary.answered > 0 ? Math.round((summary.correct / summary.answered) * 100) : null;
    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 text-center">
          <Trophy className="mx-auto h-10 w-10 text-amber-500" />
          <h3 className="mt-2 text-lg font-bold text-slate-900">
            จบเกม{meta.label}แล้ว!
          </h3>
          <div className="mx-auto mt-4 grid max-w-lg grid-cols-2 gap-3 text-left sm:grid-cols-4">
            <div className="rounded-xl bg-slate-50 p-3">
              <div className="text-xs text-slate-500">คะแนน</div>
              <div className="mt-0.5 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {summary.score.toLocaleString('th-TH')}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <div className="text-xs text-slate-500">ตอบถูก</div>
              <div className="mt-0.5 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {`${summary.correct}/${summary.answered}`}
                {accuracy !== null && (
                  <span className="ml-1 text-xs font-semibold text-slate-500">
                    ({accuracy}%)
                  </span>
                )}
              </div>
            </div>
            <div className="rounded-xl bg-amber-50 p-3">
              <div className="inline-flex items-center gap-1 text-xs text-amber-700">
                <Coins className="h-3.5 w-3.5" /> เหรียญที่ได้
              </div>
              <div className="mt-0.5 font-mono text-lg font-bold text-amber-800 tabular-nums">
                +{summary.coinsGranted.toLocaleString('th-TH')}
              </div>
            </div>
            <div className="rounded-xl bg-sky-50 p-3">
              <div className="inline-flex items-center gap-1 text-xs text-sky-700">
                <Sparkles className="h-3.5 w-3.5" /> XP ที่ได้
              </div>
              <div className="mt-0.5 font-mono text-lg font-bold text-sky-800 tabular-nums">
                +{summary.xpGranted.toLocaleString('th-TH')}
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs font-semibold text-slate-600">
            {summary.maxStreak > 1 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2.5 py-1 text-orange-800">
                <Flame className="h-3.5 w-3.5" /> ถูกต่อเนื่องสูงสุด {summary.maxStreak} ข้อ
              </span>
            )}
            {summary.weekendMultiplier > 1 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-amber-800">
                <Sparkles className="h-3.5 w-3.5" /> รวมเหรียญคูณ{' '}
                {summary.weekendMultiplier} สุดสัปดาห์แล้ว
              </span>
            )}
            {summary.walletCoins !== null && (
              <span className="rounded-full bg-slate-100 px-2.5 py-1">
                เหรียญคงเหลือ {summary.walletCoins.toLocaleString('th-TH')}
              </span>
            )}
            {!summary.eligible && (
              <span className="rounded-full bg-rose-100 px-2.5 py-1 text-rose-800">
                รอบนี้ไม่ได้รับรางวัล
              </span>
            )}
          </div>
          {summary.rewardNoteTh && (
            <p className="mx-auto mt-3 max-w-lg text-sm font-medium text-slate-600">
              {summary.rewardNoteTh}
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void start()}
              disabled={busy}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-white transition-colors disabled:opacity-60 ${meta.accentBtn}`}
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RotateCcw className="h-4 w-4" />
              )}
              เล่นอีกครั้ง
            </button>
            <button
              type="button"
              onClick={() => {
                playClickSound();
                setSummary(null);
                setPrompt(null);
                setRunId(null);
                runIdRef.current = null;
                setPhase('intro');
              }}
              className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-200 bg-slate-50 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              กลับไปหน้ากติกา
            </button>
          </div>
        </div>
        {error && <ErrorBox message={error} />}
      </div>
    );
  }

  /* ---------- playing ---------- */
  const urgent = timeLeftSec !== null && timeLeftSec <= 5.5;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-slate-900 px-3 py-1 text-xs font-bold text-white">
          คะแนน {stats.score.toLocaleString('th-TH')}
        </span>
        <>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
              stats.streak >= 3
                ? 'bg-orange-500 text-white'
                : 'bg-orange-100 text-orange-800'
            }`}
          >
            <Flame className="h-3.5 w-3.5" /> ต่อเนื่อง {stats.streak}
          </span>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
            ถูก {stats.correct}/{stats.answered}
          </span>
        </>
        {timeLeftSec !== null && (
          <span
            className={`ml-auto inline-flex items-center gap-1 rounded-full px-3 py-1 font-mono text-sm font-bold tabular-nums ${
              urgent
                ? 'animate-pulse bg-rose-600 text-white'
                : 'bg-slate-100 text-slate-800'
            }`}
          >
            <Timer className="h-4 w-4" /> {formatCountdown(timeLeftSec)}
          </span>
        )}
      </div>

      {feedback && (
        <div
          className={`flex flex-wrap items-center gap-2 rounded-xl border px-4 py-3 text-sm font-bold ${
            feedback.kind === 'correct'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : feedback.kind === 'info'
                ? 'border-slate-200 bg-slate-50 text-slate-700'
                : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {feedback.kind === 'correct' ? (
            <Check className="h-5 w-5 shrink-0" />
          ) : feedback.kind === 'info' ? (
            <Sparkles className="h-5 w-5 shrink-0" />
          ) : (
            <X className="h-5 w-5 shrink-0" />
          )}
          <span>{feedback.text}</span>
          {feedback.correctAnswer && (
            <span className="rounded-lg bg-white px-2.5 py-1 font-mono text-base font-bold text-slate-900">
              คำตอบที่ถูก: {feedback.correctAnswer}
            </span>
          )}
        </div>
      )}
      {error && <ErrorBox message={error} />}

      {prompt?.kind === 'mental' && (
        <form
          onSubmit={submitTextAnswer}
          className="rounded-2xl border border-slate-200 bg-white p-5 text-center"
        >
          <div className="text-xs font-semibold text-slate-500">ข้อที่ {prompt.index + 1}</div>
          <div className="mt-2 font-mono text-5xl font-bold tracking-wide text-slate-900 sm:text-6xl">
            {prompt.text}
          </div>
          <div className="mx-auto mt-5 flex max-w-sm items-center gap-2">
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value.replace(/[^0-9.\-]/g, ''))}
              inputMode="decimal"
              autoComplete="off"
              placeholder="พิมพ์คำตอบ"
              disabled={busy || Boolean(feedback)}
              className="min-h-[52px] w-full rounded-xl border-2 border-slate-200 px-4 text-center font-mono text-2xl font-bold text-slate-900 outline-none focus:border-amber-400 disabled:bg-slate-50"
            />
            <button
              type="submit"
              disabled={busy || Boolean(feedback)}
              className={`inline-flex min-h-[52px] shrink-0 items-center gap-1.5 rounded-xl px-5 text-sm font-bold text-white transition-colors disabled:opacity-60 ${meta.accentBtn}`}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              ส่ง
            </button>
          </div>
          <p className="mt-2 text-xs text-slate-400">กด Enter เพื่อส่งคำตอบได้เลย</p>
        </form>
      )}

      {prompt?.kind === 'vocab' && (
        <form
          onSubmit={submitTextAnswer}
          className="rounded-2xl border border-slate-200 bg-white p-5 text-center"
        >
          <div className="text-xs font-semibold text-slate-500">คำที่ {prompt.index + 1}</div>
          <div className="mt-2 text-4xl font-bold text-slate-900 sm:text-5xl">{prompt.thai}</div>
          {prompt.wordLength > 0 && (
            <div className="mt-3 space-y-1">
              <div className="font-mono text-2xl tracking-[0.35em] text-slate-400">
                {'_'.repeat(Math.min(24, prompt.wordLength))}
              </div>
              <div className="text-xs font-semibold text-slate-500">
                คำศัพท์ {prompt.wordLength} ตัวอักษร
              </div>
            </div>
          )}
          <div className="mx-auto mt-5 flex max-w-md items-center gap-2">
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value.replace(/[^a-zA-Z' \-]/g, ''))}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="type the English word"
              disabled={busy || Boolean(feedback)}
              className="min-h-[52px] w-full rounded-xl border-2 border-slate-200 px-4 text-center font-mono text-2xl font-bold lowercase text-slate-900 outline-none focus:border-sky-400 disabled:bg-slate-50"
            />
            <button
              type="submit"
              disabled={busy || Boolean(feedback)}
              className={`inline-flex min-h-[52px] shrink-0 items-center gap-1.5 rounded-xl px-5 text-sm font-bold text-white transition-colors disabled:opacity-60 ${meta.accentBtn}`}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              ส่ง
            </button>
          </div>
          <p className="mt-2 text-xs text-slate-400">กด Enter เพื่อส่งคำตอบได้เลย</p>
        </form>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void finishRun()}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60"
        >
          <Trophy className="h-4 w-4 text-amber-300" /> จบเกมตอนนี้ รับรางวัล
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void abandon()}
          className="inline-flex min-h-[42px] items-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60"
        >
          ยกเลิกเกม (ไม่รับรางวัล)
        </button>
        <WeekendNote weekend={weekend} />
      </div>
    </div>
  );
};

/* ============================ League ============================ */

interface LeaguePanelProps {
  userId: string;
  active: boolean;
  initialMyTeam: LeagueState['myTeam'];
  initialTeams: LeagueState['teams'];
  onLeagueChanged?: () => void;
}

const LeaguePanel: React.FC<LeaguePanelProps> = ({
  userId,
  active,
  initialMyTeam,
  initialTeams,
  onLeagueChanged,
}) => {
  const [league, setLeague] = useState<LeagueState>({
    weekKey: '',
    myTeam: initialMyTeam,
    teams: initialTeams,
  });
  const [loading, setLoading] = useState(false);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState('');
  const [teamName, setTeamName] = useState('');
  const [copied, setCopied] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setLeague(await fetchLeague());
      setLoadedOnce(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active && !loadedOnce) void load();
  }, [active, loadedOnce, load]);

  const runAction = async (action: string, fn: () => Promise<string>) => {
    if (busyAction) return;
    setBusyAction(action);
    setError(null);
    setMessage(null);
    try {
      const doneMessage = await fn();
      setMessage(doneMessage);
      await load();
      onLeagueChanged?.();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const copyCode = async (code: string) => {
    playClickSound();
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = code;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const myTeam = league.myTeam;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold text-slate-900">ลีกห้องเรียน</h3>
          <p className="text-sm text-slate-600">
            รวมคะแนนเกมของเพื่อนในห้องเดียวกัน แข่งกันรายสัปดาห์
            {league.weekKey ? ` (สัปดาห์ ${league.weekKey})` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            playClickSound();
            void load();
          }}
          disabled={loading}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          รีเฟรชอันดับ
        </button>
      </div>

      {message && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
          <Check className="h-4 w-4 shrink-0" /> {message}
        </div>
      )}
      {error && <ErrorBox message={error} />}
      {loading && !loadedOnce && (
        <p className="inline-flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> กำลังโหลดข้อมูลลีก...
        </p>
      )}

      {myTeam ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                <Users className="h-3.5 w-3.5" /> ทีมของฉัน
                {myTeam.rank !== null && myTeam.rank > 0 && (
                  <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-white">
                    อันดับ {myTeam.rank}
                  </span>
                )}
              </div>
              <div className="mt-1 text-xl font-bold text-slate-900">{myTeam.name}</div>
              <div className="mt-1 text-sm text-slate-600">
                สมาชิก {myTeam.memberCount} คน · คะแนนสัปดาห์นี้{' '}
                <span className="font-mono font-bold text-slate-900 tabular-nums">
                  {myTeam.weeklyScore.toLocaleString('th-TH')}
                </span>
              </div>
            </div>
            {myTeam.code && (
              <div className="rounded-xl border border-emerald-200 bg-white px-3 py-2">
                <div className="text-[11px] font-semibold text-slate-500">
                  โค้ดชวนเพื่อนเข้าทีม
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-lg font-bold tracking-widest text-slate-900">
                    {myTeam.code}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyCode(myTeam.code)}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'คัดลอกแล้ว' : 'คัดลอก'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {myTeam.members.length > 0 && (
            <div className="mt-4 overflow-hidden rounded-xl border border-emerald-100 bg-white">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-emerald-50 text-left text-xs text-emerald-800">
                    <th className="px-3 py-2 font-bold">อันดับในทีม</th>
                    <th className="px-3 py-2 font-bold">สมาชิก</th>
                    <th className="px-3 py-2 text-right font-bold">คะแนนสัปดาห์นี้</th>
                  </tr>
                </thead>
                <tbody>
                  {myTeam.members.map((member, i) => (
                    <tr
                      key={`${member.uid}-${i}`}
                      className={`border-t border-slate-100 ${
                        member.uid && member.uid === userId ? 'bg-amber-50 font-semibold' : ''
                      }`}
                    >
                      <td className="px-3 py-2">
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          {i === 0 && <Crown className="h-4 w-4 text-amber-500" />}
                          {i + 1}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        {member.name}
                        {member.uid && member.uid === userId && (
                          <span className="ml-1.5 rounded-full bg-amber-200 px-1.5 py-0.5 text-[11px] font-bold text-amber-900">
                            ฉัน
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                        {member.weeklyScore.toLocaleString('th-TH')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-4">
            {confirmLeave ? (
              <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-rose-700">
                <span>ออกจากทีม {myTeam.name} แน่ใจไหม?</span>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void runAction('leave', async () => {
                      await leaveLeagueTeam();
                      setConfirmLeave(false);
                      return 'ออกจากทีมแล้ว';
                    })
                  }
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  {busyAction === 'leave' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <LogOut className="h-3.5 w-3.5" />
                  )}
                  ยืนยันออกจากทีม
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmLeave(false)}
                  className="inline-flex min-h-[40px] items-center rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  ยกเลิก
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  setConfirmLeave(true);
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50"
              >
                <LogOut className="h-3.5 w-3.5" /> ออกจากทีม
              </button>
            )}
          </div>
        </div>
      ) : (
        (loadedOnce || error) && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <form
              className="rounded-2xl border border-slate-200 bg-white p-5"
              onSubmit={(e) => {
                e.preventDefault();
                const code = joinCode.trim().toUpperCase();
                if (!code) {
                  setError('กรอกโค้ดทีมก่อนนะ');
                  return;
                }
                void runAction('join', async () => {
                  const team = await joinLeagueTeam(code);
                  setJoinCode('');
                  playVictoryFanfare();
                  return team ? `เข้าร่วมทีม ${team.name} แล้ว!` : 'เข้าร่วมทีมแล้ว!';
                });
              }}
            >
              <h4 className="inline-flex items-center gap-1.5 text-base font-bold text-slate-900">
                <UserPlus className="h-4 w-4 text-emerald-600" /> เข้าทีมด้วยโค้ด
              </h4>
              <p className="mt-1 text-sm text-slate-600">
                ขอโค้ดทีมจากครูหรือเพื่อนในห้อง แล้วกรอกที่นี่
              </p>
              <div className="mt-3 flex items-center gap-2">
                <input
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  placeholder="เช่น ABC123"
                  className="min-h-[44px] w-full rounded-xl border-2 border-slate-200 px-3 text-center font-mono text-lg font-bold uppercase tracking-widest text-slate-900 outline-none focus:border-emerald-400"
                />
                <button
                  type="submit"
                  disabled={busyAction !== null}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {busyAction === 'join' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <UserPlus className="h-4 w-4" />
                  )}
                  เข้าทีม
                </button>
              </div>
            </form>

            <form
              className="rounded-2xl border border-slate-200 bg-white p-5"
              onSubmit={(e) => {
                e.preventDefault();
                const name = teamName.trim();
                if (!name) {
                  setError('กรอกชื่อทีมก่อนนะ');
                  return;
                }
                void runAction('create', async () => {
                  const team = await createLeagueTeam(name);
                  setTeamName('');
                  playVictoryFanfare();
                  return team
                    ? `สร้างทีม ${team.name} แล้ว${team.code ? ` โค้ดทีมคือ ${team.code}` : ''}`
                    : 'สร้างทีมแล้ว!';
                });
              }}
            >
              <h4 className="inline-flex items-center gap-1.5 text-base font-bold text-slate-900">
                <Plus className="h-4 w-4 text-emerald-600" /> สร้างทีมใหม่
              </h4>
              <p className="mt-1 text-sm text-slate-600">
                เฉพาะครูหรือแอดมินเท่านั้น นักเรียนให้เข้าทีมด้วยโค้ดแทน
              </p>
              <div className="mt-3 flex items-center gap-2">
                <input
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  maxLength={60}
                  placeholder="ชื่อทีม เช่น ป.6/1 ห้องครูสมศรี"
                  className="min-h-[44px] w-full rounded-xl border-2 border-slate-200 px-3 text-sm font-semibold text-slate-900 outline-none focus:border-emerald-400"
                />
                <button
                  type="submit"
                  disabled={busyAction !== null}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {busyAction === 'create' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  สร้างทีม
                </button>
              </div>
            </form>
          </div>
        )
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
          <Trophy className="h-4 w-4 text-amber-500" />
          <h4 className="text-sm font-bold text-slate-900">ตารางอันดับทีมประจำสัปดาห์</h4>
        </div>
        {league.teams.length === 0 ? (
          <p className="px-4 py-5 text-sm text-slate-500">
            {loadedOnce
              ? 'ยังไม่มีทีมในลีกสัปดาห์นี้'
              : 'กำลังโหลดตารางอันดับ...'}
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 text-left text-xs text-slate-500">
                <th className="px-4 py-2 font-bold">อันดับ</th>
                <th className="px-4 py-2 font-bold">ทีม</th>
                <th className="px-4 py-2 text-right font-bold">สมาชิก</th>
                <th className="px-4 py-2 text-right font-bold">คะแนนสัปดาห์นี้</th>
              </tr>
            </thead>
            <tbody>
              {league.teams.map((team, i) => {
                const isMine = Boolean(myTeam && team.id && team.id === myTeam.id);
                return (
                  <tr
                    key={`${team.id}-${i}`}
                    className={`border-t border-slate-100 ${isMine ? 'bg-emerald-50 font-semibold' : ''}`}
                  >
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-1 font-mono font-bold tabular-nums">
                        {(team.rank ?? i + 1) === 1 && (
                          <Crown className="h-4 w-4 text-amber-500" />
                        )}
                        {team.rank ?? i + 1}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      {team.name}
                      {isMine && (
                        <span className="ml-1.5 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[11px] font-bold text-white">
                          ทีมของฉัน
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {team.memberCount}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums">
                      {team.weeklyScore.toLocaleString('th-TH')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

/* ============================ Panel ============================ */

export interface GameModes2PanelProps {
  userId: string;
  studentName: string;
  onCoinsChanged?: () => void;
}

export const GameModes2Panel: React.FC<GameModes2PanelProps> = ({
  userId,
  studentName,
  onCoinsChanged,
}) => {
  const [tab, setTab] = useState<Modes2Tab>('mental');
  const [me, setMe] = useState<Modes2Me | null>(null);
  const [meError, setMeError] = useState<string | null>(null);
  const [meLoading, setMeLoading] = useState(true);

  const loadMe = useCallback(async () => {
    setMeLoading(true);
    setMeError(null);
    try {
      setMe(await fetchModes2Me());
    } catch (err) {
      setMeError(errorMessage(err));
    } finally {
      setMeLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  const weekend = me?.weekend ?? null;
  const tabs: { key: Modes2Tab; label: string; icon: React.ElementType }[] = [
    { key: 'mental', label: 'คิดเลขไว', icon: Calculator },
    { key: 'vocab', label: 'พิมพ์ศัพท์', icon: Keyboard },
    { key: 'league', label: 'ลีกห้องเรียน', icon: Trophy },
  ];

  return (
    <div className="space-y-4">
      {weekend?.active ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">
          <CalendarDays className="h-5 w-5 shrink-0 text-amber-600" />
          <span>
            เหรียญคูณ {weekend.multiplier} สุดสัปดาห์นี้! เล่นโหมดใหม่วันนี้รับเหรียญสองเท่า
            (อยู่ในเพดาน 600 เหรียญ/วัน)
          </span>
          <Sparkles className="h-4 w-4 shrink-0 text-amber-500" />
        </div>
      ) : weekend?.enabled && !weekend.isWeekend ? (
        <p className="text-xs font-medium text-slate-500">
          อีเวนต์เหรียญคูณ 2 เปิดอยู่ จะเริ่มวันเสาร์–อาทิตย์นี้
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
          {tabs.map(({ key, label, icon: Icon }) => {
            const active = tab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  playClickSound();
                  setTab(key);
                }}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => void loadMe()}
          disabled={meLoading}
          aria-label="รีเฟรชข้อมูลโหมดใหม่"
          className="ml-auto inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${meLoading ? 'animate-spin' : ''}`} />
          รีเฟรช
        </button>
      </div>

      {studentName && (
        <p className="sr-only">โหมดเกมใหม่สำหรับ {studentName}</p>
      )}
      {meError && (
        <div className="space-y-2">
          <ErrorBox message={meError} />
          <p className="text-xs text-slate-500">
            ยังลองเริ่มเล่นแต่ละโหมดได้ หากเซิร์ฟเวอร์พร้อม ระบบจะเริ่มเกมให้ทันที
          </p>
        </div>
      )}

      {/* คงทุกโหมดไว้ใน DOM เพื่อไม่ให้เกมที่กำลังเล่นหายเมื่อสลับแท็บ */}
      <div className={tab === 'mental' ? '' : 'hidden'}>
        <ModeGame
          mode="mental"
          weekend={weekend}
          ruleLinesTh={me?.ruleLinesTh ?? []}
          onCoinsChanged={onCoinsChanged}
        />
      </div>
      <div className={tab === 'vocab' ? '' : 'hidden'}>
        <ModeGame
          mode="vocab"
          weekend={weekend}
          ruleLinesTh={me?.ruleLinesTh ?? []}
          onCoinsChanged={onCoinsChanged}
        />
      </div>
      <div className={tab === 'league' ? '' : 'hidden'}>
        <LeaguePanel
          userId={userId}
          active={tab === 'league'}
          initialMyTeam={me?.myTeam ?? null}
          initialTeams={me?.teams ?? []}
          onLeagueChanged={() => void loadMe()}
        />
      </div>
    </div>
  );
};
