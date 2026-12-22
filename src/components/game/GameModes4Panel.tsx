import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  answerModes4,
  abandonModes4Run,
  advanceModes4Run,
  claimGuildMission,
  createGuild,
  fetchGuildMe,
  joinGuild,
  leaveGuild,
  replayListening,
  setGuildAnnouncement,
  startModes4Run,
  GameModes4Error,
  type GuildMe,
  type Modes4AnswerBody,
  type Modes4AnswerResult,
  type Modes4Mode,
  type Modes4Prompt,
  type Modes4Summary,
  type SpotCell,
} from '../../lib/gameModes4Client';
import {
  playClickSound,
  playCoinCollect,
  playCorrectChime,
  playMatchStartSound,
  playStreakSound,
  playTimeoutSound,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';
import {
  isSpeechSynthesisSupported,
  speakEnglishText,
  stopEnglishSpeech,
} from '../../lib/englishSpeech';
import GameSoundToggle from './GameSoundToggle';

/**
 * ห้องทดลองวิทยาศาสตร์ / ฟังเสียงคำศัพท์ / จับผิดภาพจำ / กิลด์
 * ทุกอย่างตัดสินฝั่งเซิร์ฟเวอร์ หน้าจอนี้ส่งเฉพาะคำตอบที่เลือก/พิมพ์/แตะ
 * ตัวจับเวลาเริ่มจาก timeLeftSec / showMs ที่เซิร์ฟเวอร์ส่งมาเท่านั้น
 * ไม่ใช้เวลานาฬิกาของเครื่องตัดสินเส้นตาย
 */

interface Props {
  userId: string;
  studentName: string;
  onCoinsChanged?: () => void;
}

const MODE_LABELS: Record<Modes4Mode, string> = {
  science: '🔬 ห้องทดลองวิทยาศาสตร์',
  listening: '🎧 ฟังเสียงคำศัพท์',
  spot: '👁️ จับผิดภาพจำ',
};

const CHOICE_LABELS = ['ก', 'ข', 'ค', 'ง', 'จ', 'ฉ'];

// ===== spot shapes (SVG, no emoji) =====

// Vivid, mutually distinct fills. CSS named colors were too close
// (pink/red, teal/green/blue) and made changes hard to see.
const SPOT_COLOR_HEX: Record<string, string> = {
  red: '#ef4444',
  blue: '#2563eb',
  green: '#22c55e',
  yellow: '#facc15',
  purple: '#a855f7',
  orange: '#f97316',
  pink: '#ec4899',
  teal: '#14b8a6',
};

function ShapeSvg({ shape, color }: { shape: string; color: string }) {
  const fill = SPOT_COLOR_HEX[color] ?? color ?? '#38bdf8';
  const common = { fill, stroke: 'rgba(255,255,255,0.35)', strokeWidth: 2 };
  return (
    <svg viewBox="0 0 100 100" className="h-full w-full" aria-hidden="true" focusable="false">
      {shape === 'square' ? (
        <rect x={14} y={14} width={72} height={72} rx={8} {...common} />
      ) : shape === 'triangle' ? (
        <polygon points="50,12 90,86 10,86" {...common} />
      ) : shape === 'diamond' ? (
        <polygon points="50,8 90,50 50,92 10,50" {...common} />
      ) : shape === 'star' ? (
        <polygon
          points="50,10 59.4,37.1 88,37.6 65.2,54.9 73.5,82.4 50,66 26.5,82.4 34.8,54.9 12,37.6 40.6,37.1"
          {...common}
        />
      ) : shape === 'heart' ? (
        <path
          d="M50 86 C20 62 10 44 10 30 C10 16 20 8 32 8 C42 8 48 14 50 20 C52 14 58 8 68 8 C80 8 90 16 90 30 C90 44 80 62 50 86 Z"
          {...common}
        />
      ) : shape === 'hexagon' ? (
        <polygon points="50,8 86,29 86,71 50,92 14,71 14,29" {...common} />
      ) : shape === 'cross' ? (
        // กากบาท must render as a plus/cross — previously it fell through
        // to the circle default, so cross->circle changes were invisible.
        <polygon
          points="38,10 62,10 62,38 90,38 90,62 62,62 62,90 38,90 38,62 10,62 10,38 38,38"
          {...common}
        />
      ) : (
        <circle cx={50} cy={50} r={38} {...common} />
      )}
    </svg>
  );
}

function HeartSvg({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 100 100" className="h-5 w-5" aria-hidden="true" focusable="false">
      <path
        d="M50 86 C20 62 10 44 10 30 C10 16 20 8 32 8 C42 8 48 14 50 20 C52 14 58 8 68 8 C80 8 90 16 90 30 C90 44 80 62 50 86 Z"
        fill={filled ? '#f43f5e' : '#334155'}
        stroke={filled ? '#fda4af' : '#475569'}
        strokeWidth={3}
      />
    </svg>
  );
}

/** gridSize may be the side length or the total cell count — derive columns from the grid itself. */
function spotColumns(grid: SpotCell[], gridSize: number): number {
  const n = grid.length;
  if (gridSize > 0 && gridSize * gridSize === n) return gridSize;
  const root = Math.round(Math.sqrt(n));
  if (root * root === n) return root;
  if (gridSize > 0 && n % gridSize === 0) return gridSize;
  return Math.max(1, Math.ceil(Math.sqrt(n)));
}

function spotDifficultyLabel(cols: number): string {
  if (cols <= 3) return 'ง่าย';
  if (cols === 4) return 'ปานกลาง';
  return 'ยาก';
}

/** Static before/after grid for the post-answer reveal. */
function SpotRevealGrid({
  title,
  grid,
  cols,
  changedCellId,
  selectedCellId,
}: {
  title: string;
  grid: SpotCell[];
  cols: number;
  changedCellId: string;
  selectedCellId: string | null;
}) {
  return (
    <div className="min-w-0 flex-1">
      <p className="mb-2 text-center text-sm font-bold">{title}</p>
      <div
        className="mx-auto grid gap-1.5"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, maxWidth: `${cols * 64}px` }}
      >
        {grid.map((cell) => {
          const isChanged = cell.id === changedCellId;
          const isWrongPick = selectedCellId !== null && cell.id === selectedCellId && !isChanged;
          return (
            <div
              key={cell.id}
              className={`aspect-square rounded-lg border bg-slate-800/80 p-1.5 ${
                isChanged
                  ? 'animate-pulse border-amber-300 ring-4 ring-amber-400'
                  : isWrongPick
                    ? 'border-rose-400 ring-4 ring-rose-500/70'
                    : 'border-slate-700'
              }`}
            >
              <ShapeSvg shape={cell.shape} color={cell.color} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ===== main panel =====

export const GameModes4Panel: React.FC<Props> = ({ onCoinsChanged }) => {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  const [mode, setMode] = useState<Modes4Mode | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<Modes4Prompt | null>(null);
  const [timeLeft, setTimeLeft] = useState(0);
  const [memorizeLeftMs, setMemorizeLeftMs] = useState<number | null>(null);
  // 600ms blank flash between memorize and find so the swap is unmistakable.
  const [spotTransition, setSpotTransition] = useState(false);
  const [feedback, setFeedback] = useState<Modes4AnswerResult | null>(null);
  const [summary, setSummary] = useState<Modes4Summary | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [advanceError, setAdvanceError] = useState<string | null>(null);
  const [confirmAbandon, setConfirmAbandon] = useState(false);
  const [maxLives, setMaxLives] = useState(0);

  // listening
  const [spelling, setSpelling] = useState('');
  const [replaysLeft, setReplaysLeft] = useState(0);
  const [hasPlayed, setHasPlayed] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [replayBusy, setReplayBusy] = useState(false);
  // The word lives ONLY in this ref: never rendered before grading.
  const speakWordRef = useRef<string>('');

  const answerTimerRef = useRef<number | null>(null);
  const memorizeTimerRef = useRef<number | null>(null);
  const spotTransitionTimerRef = useRef<number | null>(null);
  const graceTimerRef = useRef<number | null>(null);
  const timeLeftRef = useRef(0);
  const answeringRef = useRef(false);
  const advancingRef = useRef(false);
  const lastAnswerBodyRef = useRef<Modes4AnswerBody | null>(null);
  const stateRef = useRef({ mode, runId, prompt });
  stateRef.current = { mode, runId, prompt };
  const guildRefreshRef = useRef<(() => void) | null>(null);
  const registerGuildRefresh = useCallback((fn: () => void) => { guildRefreshRef.current = fn; }, []);
  // Forward refs so timer callbacks can call the latest submit/advance.
  const submitAnswerRef = useRef<(partial: Omit<Modes4AnswerBody, 'index'>, timedOut?: boolean) => Promise<void>>(
    async () => {}
  );
  const advanceSpotRef = useRef<() => Promise<void>>(async () => {});

  const stopTimers = useCallback(() => {
    if (answerTimerRef.current !== null) window.clearInterval(answerTimerRef.current);
    if (memorizeTimerRef.current !== null) window.clearInterval(memorizeTimerRef.current);
    if (graceTimerRef.current !== null) window.clearTimeout(graceTimerRef.current);
    if (spotTransitionTimerRef.current !== null) window.clearTimeout(spotTransitionTimerRef.current);
    answerTimerRef.current = null;
    memorizeTimerRef.current = null;
    graceTimerRef.current = null;
    spotTransitionTimerRef.current = null;
  }, []);

  useEffect(() => () => {
    stopTimers();
    stopEnglishSpeech();
  }, [stopTimers]);

  const showError = (err: unknown, fallback: string) => {
    // 403 gate errors (pretest / curfew / grade) show the server Thai message verbatim.
    setNotice({ kind: 'error', text: err instanceof Error ? err.message : fallback });
  };

  // ----- timers (seeded from server values, counted down locally) -----

  const startAnswerTimer = useCallback((seconds: number) => {
    if (answerTimerRef.current !== null) window.clearInterval(answerTimerRef.current);
    timeLeftRef.current = Math.max(0, seconds);
    setTimeLeft(Math.ceil(timeLeftRef.current));
    if (timeLeftRef.current <= 0) {
      setSubmitting(true);
      graceTimerRef.current = window.setTimeout(() => {
        graceTimerRef.current = null;
        void submitAnswerRef.current({}, true);
      }, 700);
      return;
    }
    answerTimerRef.current = window.setInterval(() => {
      timeLeftRef.current -= 1;
      setTimeLeft(Math.max(0, Math.ceil(timeLeftRef.current)));
      if (timeLeftRef.current <= 0) {
        if (answerTimerRef.current !== null) window.clearInterval(answerTimerRef.current);
        answerTimerRef.current = null;
        setSubmitting(true); // lock input at zero
        // Small grace so the server clock has also passed the deadline
        // before we submit the empty (timeout) answer.
        graceTimerRef.current = window.setTimeout(() => {
          graceTimerRef.current = null;
          void submitAnswerRef.current({}, true);
        }, 700);
      }
    }, 1000);
  }, []);

  const startMemorizeTimer = useCallback((showMs: number) => {
    if (memorizeTimerRef.current !== null) window.clearInterval(memorizeTimerRef.current);
    let left = Math.max(0, showMs);
    setMemorizeLeftMs(left);
    memorizeTimerRef.current = window.setInterval(() => {
      left -= 50;
      setMemorizeLeftMs(Math.max(0, left));
      if (left <= 0) {
        if (memorizeTimerRef.current !== null) window.clearInterval(memorizeTimerRef.current);
        memorizeTimerRef.current = null;
        // Blank flash first: hide the grid for 600ms with a clear label,
        // then ask the server for the changed grid. Server memorize time
        // has already elapsed, so advance will not hit TOO_EARLY.
        setSpotTransition(true);
        playClickSound();
        spotTransitionTimerRef.current = window.setTimeout(() => {
          spotTransitionTimerRef.current = null;
          void advanceSpotRef.current();
        }, 600);
      }
    }, 50);
  }, []);

  const showPrompt = useCallback((p: Modes4Prompt, isFirstOfRun = false) => {
    stopTimers();
    stopEnglishSpeech();
    setSpeaking(false);
    setPrompt(p);
    setSpotTransition(false);
    setFeedback(null);
    setSubmitting(false);
    setAnswerError(null);
    setAdvanceError(null);
    setConfirmAbandon(false);
    setSpelling('');
    answeringRef.current = false;
    lastAnswerBodyRef.current = null;
    setMaxLives((prev) => (isFirstOfRun ? p.lives : Math.max(prev, p.lives)));

    if (p.listening) {
      speakWordRef.current = p.listening.speakWord ?? '';
      setReplaysLeft(p.listening.replaysLeft ?? 0);
      setHasPlayed(false);
    } else {
      speakWordRef.current = '';
    }

    if (p.spot && p.spot.phase === 'memorize') {
      // Per-question timer starts on the find prompt, reseeded from its
      // own server timeLeftSec — never submit a timeout while memorizing.
      setTimeLeft(Math.ceil(Math.max(0, p.timeLeftSec)));
      startMemorizeTimer(p.spot.showMs);
    } else {
      setMemorizeLeftMs(null);
      startAnswerTimer(p.timeLeftSec);
    }
  }, [startAnswerTimer, startMemorizeTimer, stopTimers]);

  // ----- game flow -----

  const startGame = async (m: Modes4Mode) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    setSummary(null);
    try {
      const res = await startModes4Run(m);
      playMatchStartSound();
      setMode(m);
      setRunId(res.runId);
      showPrompt(res.prompt, true);
    } catch (err) {
      showError(err, 'เริ่มเกมไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const advanceSpot = useCallback(async () => {
    const { runId: rid, prompt: p } = stateRef.current;
    if (!rid || !p || advancingRef.current) return;
    advancingRef.current = true;
    setAdvanceError(null);
    try {
      const res = await advanceModes4Run(rid, p.index);
      playClickSound();
      showPrompt(res.prompt);
    } catch (err) {
      setSpotTransition(false);
      setAdvanceError(err instanceof Error ? err.message : 'ไปขั้นค้นหาไม่สำเร็จ');
    } finally {
      advancingRef.current = false;
    }
  }, [showPrompt]);
  advanceSpotRef.current = advanceSpot;

  const submitAnswer = useCallback(async (partial: Omit<Modes4AnswerBody, 'index'>, timedOut = false) => {
    const { runId: rid, prompt: p } = stateRef.current;
    if (!rid || !p || answeringRef.current) return;
    answeringRef.current = true;
    stopTimers();
    stopEnglishSpeech();
    setSpeaking(false);
    setSubmitting(true);
    setAnswerError(null);
    const body: Modes4AnswerBody = { index: p.index, ...partial };
    lastAnswerBodyRef.current = body;
    try {
      const res = await answerModes4(rid, body);
      if (res.timeout || timedOut) playTimeoutSound();
      else if (res.correct) {
        playCorrectChime(res.streak);
        if (res.streak >= 3) playStreakSound(res.streak);
      } else playWrongBuzz();
      setPrompt((prev) => (prev ? {
        ...prev,
        score: res.score,
        streak: res.streak,
        correct: res.correctCount,
        answered: res.answered,
        lives: res.lives,
      } : prev));
      setFeedback(res);
      setSubmitting(false);
    } catch (err) {
      answeringRef.current = false;
      setSubmitting(false);
      if (err instanceof GameModes4Error && (err.code === 'RUN_NOT_FOUND' || err.code === 'RUN_EXPIRED')) {
        showError(err, 'รอบเกมหมดอายุแล้ว');
        setPrompt(null);
        setMode(null);
        setRunId(null);
        setFeedback(null);
      } else {
        setAnswerError(err instanceof Error ? err.message : 'ส่งคำตอบไม่สำเร็จ');
      }
    }
  }, [stopTimers]);
  submitAnswerRef.current = submitAnswer;

  const retryAnswer = () => {
    const body = lastAnswerBodyRef.current;
    if (!body) return;
    const { index: _index, ...partial } = body;
    void submitAnswer(partial);
  };

  const nextAfterFeedback = () => {
    if (!feedback) return;
    playClickSound();
    if (feedback.finished || !feedback.nextPrompt) {
      const s: Modes4Summary = feedback.summary ?? {
        coinsGranted: 0,
        xpGranted: 0,
        correct: feedback.correctCount,
        answered: feedback.answered,
        totalRounds: prompt?.totalRounds ?? feedback.answered,
        score: feedback.score,
        rewardNoteTh: '',
      };
      setSummary(s);
      setPrompt(null);
      setMode(null);
      setRunId(null);
      setFeedback(null);
      speakWordRef.current = '';
      if (s.coinsGranted > 0) playCoinCollect();
      if (s.answered > 0 && s.correct / s.answered >= 0.7) playVictoryFanfare();
      onCoinsChanged?.();
      guildRefreshRef.current?.(); // guild mission progress may have moved
    } else {
      showPrompt(feedback.nextPrompt);
    }
  };

  const abandonGame = async () => {
    if (!runId) return;
    stopTimers();
    stopEnglishSpeech();
    const rid = runId;
    setPrompt(null);
    setMode(null);
    setRunId(null);
    setFeedback(null);
    setConfirmAbandon(false);
    speakWordRef.current = '';
    try {
      await abandonModes4Run(rid);
      setNotice({ kind: 'info', text: 'ออกจากรอบแล้ว รอบนี้ไม่ได้รับรางวัล' });
    } catch (err) {
      showError(err, 'ออกจากรอบไม่สำเร็จ แต่ปิดหน้าจอเกมให้แล้ว');
    }
  };

  // ----- listening -----

  const speakCurrentWord = useCallback(() => {
    const word = speakWordRef.current;
    if (!word) return;
    if (!isSpeechSynthesisSupported()) {
      setNotice({ kind: 'error', text: 'เบราว์เซอร์นี้ไม่รองรับการอ่านออกเสียง แนะนำ Chrome หรือ Edge' });
      return;
    }
    setHasPlayed(true);
    speakEnglishText(word, {
      accent: 'en-US',
      rate: 0.85,
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
      onError: (reason) => {
        setSpeaking(false);
        setNotice({ kind: 'error', text: reason });
      },
    });
  }, []);

  const handleListen = async () => {
    if (feedback || submitting || replayBusy) return;
    if (!hasPlayed) {
      // First listen is free: the word already arrived with the prompt.
      speakCurrentWord();
      return;
    }
    // Every further listen spends a server-counted replay.
    if (replaysLeft <= 0) {
      setNotice({ kind: 'info', text: 'ใช้สิทธิ์ฟังซ้ำครบแล้ว ตอบจากที่ได้ยินได้เลย' });
      return;
    }
    if (!runId || !prompt) return;
    setReplayBusy(true);
    try {
      const res = await replayListening(runId, prompt.index);
      setReplaysLeft(res.replaysLeft);
      speakWordRef.current = res.speakWord;
      speakCurrentWord();
    } catch (err) {
      showError(err, 'ขอฟังซ้ำไม่สำเร็จ');
    } finally {
      setReplayBusy(false);
    }
  };

  // ----- render helpers -----

  const locked = submitting || !!feedback || !!answerError;
  const spot = prompt?.spot;
  const cols = spot ? spotColumns(spot.grid, spot.gridSize) : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-bold text-white">🔬 ห้องทดลอง · 🎧 ฟังเสียง · 👁️ จับผิดภาพ · 🛡️ กิลด์</h3>
        <GameSoundToggle dark />
      </div>
      {notice && (
        <div
          role="alert"
          className={`rounded-xl px-4 py-2 text-sm font-medium ${
            notice.kind === 'error' ? 'bg-rose-500/15 text-rose-200' : 'bg-sky-500/10 text-sky-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {summary && !prompt && (
        <div className="rounded-2xl border border-emerald-500/40 bg-slate-900 p-5 text-slate-100">
          <h4 className="font-bold">🏁 สรุปผลรอบที่แล้ว</h4>
          <p className="mt-1 text-sm">
            ตอบถูก {summary.correct}/{summary.answered} ข้อ (จาก {summary.totalRounds} รอบ) · คะแนน {summary.score}
          </p>
          <p className="mt-1 text-sm text-amber-200">
            🪙 +{summary.coinsGranted} เหรียญ · ⭐ +{summary.xpGranted} XP
          </p>
          {summary.rewardNoteTh && <p className="mt-1 text-sm text-slate-300">{summary.rewardNoteTh}</p>}
        </div>
      )}

      {/* ===== game area ===== */}
      {prompt && mode ? (
        <div className="rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-bold">{MODE_LABELS[mode]} ข้อ {prompt.index + 1}/{prompt.totalRounds}</span>
            <span>คะแนน {prompt.score} · ถูก {prompt.correct} · สตรีค 🔥{prompt.streak}</span>
            {mode === 'spot' && (
              <span className="inline-flex items-center gap-1" aria-label={`ชีวิตเหลือ ${prompt.lives}`}>
                {Array.from({ length: Math.max(maxLives, prompt.lives) }, (_, i) => (
                  <HeartSvg key={i} filled={i < prompt.lives} />
                ))}
              </span>
            )}
            {!(spot && spot.phase === 'memorize') && (
              <span className={`rounded-lg px-2 py-1 font-bold ${timeLeft <= 5 ? 'bg-rose-600 text-white' : 'bg-slate-800'}`}>
                ⏱️ {timeLeft} วิ
              </span>
            )}
          </div>
          <div className="mb-4 h-2 overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-sky-500 transition-all"
              style={{ width: `${prompt.totalRounds ? (prompt.answered / prompt.totalRounds) * 100 : 0}%` }}
            />
          </div>

          {/* --- science --- */}
          {mode === 'science' && prompt.science && (
            <div>
              <h4 className="text-base font-bold text-emerald-300">{prompt.science.titleTh}</h4>
              <p className="mt-2 rounded-xl bg-slate-800/70 px-4 py-3 text-sm leading-relaxed">
                {prompt.science.scenarioTh}
              </p>
              {prompt.science.variablesTh.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-slate-300">ตัวแปรในการทดลอง:</span>
                  {prompt.science.variablesTh.map((v) => (
                    <span key={v} className="rounded-full border border-emerald-500/50 bg-emerald-500/10 px-3 py-1 text-sm text-emerald-200">
                      {v}
                    </span>
                  ))}
                </div>
              )}
              <p className="mt-4 font-semibold">{prompt.science.questionTh}</p>
              <div className="mt-3 grid gap-2 md:grid-cols-2">
                {prompt.science.choices.map((choice, i) => (
                  <button
                    key={`${i}-${choice}`}
                    disabled={locked}
                    onClick={() => { playClickSound(); void submitAnswer({ choiceIndex: i }); }}
                    className="rounded-xl border border-slate-600 bg-slate-800 px-4 py-3 text-left font-medium transition hover:border-emerald-400 hover:bg-slate-700 disabled:opacity-60"
                  >
                    {CHOICE_LABELS[i] ?? i + 1}. {choice}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* --- listening (speakWord is never rendered before grading) --- */}
          {mode === 'listening' && prompt.listening && (
            <div className="text-center">
              <p className="font-semibold">
                {prompt.listening.answerType === 'meaning'
                  ? 'ฟังคำศัพท์ภาษาอังกฤษ แล้วเลือกความหมายที่ถูกต้อง'
                  : 'ฟังคำศัพท์ภาษาอังกฤษ แล้วพิมพ์สะกดคำที่ได้ยิน'}
              </p>
              <button
                type="button"
                disabled={locked || replayBusy}
                onClick={() => void handleListen()}
                aria-label={hasPlayed ? 'ฟังคำศัพท์อีกครั้ง' : 'ฟังคำศัพท์'}
                className="mx-auto mt-4 flex h-28 w-28 items-center justify-center rounded-full bg-violet-600 text-5xl text-white shadow-lg shadow-violet-900/50 transition hover:bg-violet-500 disabled:opacity-50"
              >
                {speaking ? '🔊' : '▶️'}
              </button>
              <p className="mt-2 text-sm text-slate-300">
                {speaking ? 'กำลังเล่นเสียง…' : hasPlayed ? 'แตะเพื่อฟังอีกครั้ง' : 'แตะปุ่มเพื่อฟังคำศัพท์'}
              </p>
              <button
                type="button"
                disabled={locked || replayBusy || (hasPlayed && replaysLeft <= 0)}
                onClick={() => void handleListen()}
                className="mt-2 rounded-lg bg-slate-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
              >
                🔁 ฟังซ้ำ (เหลือ {replaysLeft} ครั้ง)
              </button>

              {prompt.listening.answerType === 'meaning' ? (
                <div className="mx-auto mt-5 grid max-w-xl gap-2 text-left md:grid-cols-2">
                  {prompt.listening.choices.map((choice, i) => (
                    <button
                      key={`${i}-${choice}`}
                      disabled={locked}
                      onClick={() => { playClickSound(); void submitAnswer({ choiceIndex: i }); }}
                      className="rounded-xl border border-slate-600 bg-slate-800 px-4 py-3 font-medium transition hover:border-violet-400 hover:bg-slate-700 disabled:opacity-60"
                    >
                      {CHOICE_LABELS[i] ?? i + 1}. {choice}
                    </button>
                  ))}
                </div>
              ) : (
                <form
                  className="mx-auto mt-5 flex max-w-md flex-wrap justify-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!spelling.trim() || locked) return;
                    void submitAnswer({ text: spelling.trim() });
                  }}
                >
                  <input
                    value={spelling}
                    onChange={(e) => setSpelling(e.target.value.replace(/[^a-zA-Z' -]/g, '').slice(0, 40))}
                    disabled={locked}
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="พิมพ์คำภาษาอังกฤษที่ได้ยิน…"
                    aria-label="พิมพ์สะกดคำภาษาอังกฤษที่ได้ยิน"
                    className="min-w-[220px] flex-1 rounded-xl border border-slate-600 bg-slate-800 px-4 py-3 text-center text-lg font-semibold tracking-wide text-white placeholder:text-sm placeholder:font-normal placeholder:text-slate-400 disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={locked || !spelling.trim()}
                    className="rounded-xl bg-emerald-600 px-5 py-3 font-bold text-white disabled:opacity-40"
                  >
                    ส่งคำตอบ
                  </button>
                </form>
              )}
            </div>
          )}

          {/* --- spot --- */}
          {mode === 'spot' && spot && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  {spotTransition
                    ? '✨ ภาพเปลี่ยนแล้ว!'
                    : spot.phase === 'memorize'
                      ? '👀 จำภาพนี้ให้ดี!'
                      : '🎯 ภาพเปลี่ยนแล้ว แตะช่องที่เปลี่ยนไปจากภาพที่จำไว้'}
                </p>
                <span className="rounded-full bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-200">
                  ระดับ{spotDifficultyLabel(cols)} · ตาราง {cols}×{Math.ceil(spot.grid.length / cols)}
                </span>
              </div>
              {spot.phase === 'memorize' && (
                <div className="mt-3">
                  <div className="h-3 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full bg-amber-400"
                      style={{
                        width: `${spot.showMs > 0 ? Math.min(100, ((memorizeLeftMs ?? 0) / spot.showMs) * 100) : 0}%`,
                      }}
                    />
                  </div>
                  <p className="mt-1 text-center text-base font-bold text-amber-200">
                    ⏳ เหลือเวลาจำ {Math.ceil((memorizeLeftMs ?? 0) / 1000)} วินาที
                  </p>
                </div>
              )}
              {advanceError && (
                <div className="mt-3 rounded-xl bg-rose-500/15 px-4 py-3 text-sm text-rose-200">
                  <p>{advanceError}</p>
                  <button
                    onClick={() => void advanceSpot()}
                    className="mt-2 rounded-lg bg-sky-600 px-4 py-2 font-semibold text-white"
                  >
                    ลองไปขั้นค้นหาอีกครั้ง
                  </button>
                </div>
              )}
              {spotTransition ? (
                <div
                  className="mx-auto mt-4 flex aspect-square w-full items-center justify-center rounded-2xl border border-amber-400/50 bg-slate-950 text-center"
                  style={{ maxWidth: `${cols * 92}px` }}
                  role="status"
                >
                  <div>
                    <p className="text-4xl">✨</p>
                    <p className="mt-2 px-4 font-bold text-amber-200">
                      ภาพเปลี่ยนแล้ว แตะช่องที่เปลี่ยน
                    </p>
                  </div>
                </div>
              ) : (
              <div
                className="mx-auto mt-4 grid gap-2"
                style={{
                  gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                  maxWidth: `${cols * 92}px`,
                }}
              >
                {spot.grid.map((cell, i) => (
                  <button
                    key={cell.id}
                    type="button"
                    aria-label={`ช่องที่ ${i + 1}`}
                    disabled={spot.phase === 'memorize' || locked}
                    onClick={() => { playClickSound(); void submitAnswer({ cellId: cell.id }); }}
                    className={`aspect-square rounded-xl border p-2 transition ${
                      spot.phase === 'find' && !locked
                        ? 'border-slate-600 bg-slate-800 hover:border-amber-400 hover:bg-slate-700'
                        : 'border-slate-700 bg-slate-800/70'
                    } disabled:cursor-default`}
                  >
                    <ShapeSvg shape={cell.shape} color={cell.color} />
                  </button>
                ))}
              </div>
              )}
            </div>
          )}

          {/* --- answer error / retry --- */}
          {answerError && !feedback && (
            <div className="mt-4 rounded-xl bg-rose-500/15 px-4 py-3 text-sm text-rose-200" role="alert">
              <p>{answerError}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button onClick={retryAnswer} className="rounded-lg bg-sky-600 px-4 py-2 font-semibold text-white">
                  ลองส่งคำตอบอีกครั้ง
                </button>
                <button
                  onClick={() => void abandonGame()}
                  className="rounded-lg bg-slate-700 px-4 py-2 font-semibold text-white"
                >
                  ออกจากรอบ
                </button>
              </div>
            </div>
          )}

          {/* --- feedback / explanation --- */}
          {feedback && (
            <div
              className={`mt-4 rounded-xl px-4 py-3 ${
                feedback.correct ? 'bg-emerald-500/15 text-emerald-100' : 'bg-rose-500/15 text-rose-100'
              }`}
              role="status"
            >
              <p className="font-bold">
                {feedback.timeout
                  ? '⏰ หมดเวลา!'
                  : feedback.correct
                    ? `✅ ถูกต้อง! +${feedback.points} คะแนน`
                    : '❌ ยังไม่ถูก'}
                {feedback.flagged && ' · ระบบตรวจพบการตอบเร็วผิดปกติ ข้อนี้อาจไม่ได้รับคะแนน'}
              </p>
              {mode === 'listening' && speakWordRef.current && (
                <p className="mt-1 text-sm">
                  คำที่ถูกต้อง: <span className="text-base font-bold tracking-wide">{speakWordRef.current}</span>
                </p>
              )}
              {feedback.correctAnswerTh && (
                <p className="mt-1 text-sm">เฉลย: {feedback.correctAnswerTh}</p>
              )}
              {feedback.explanationTh && (
                <p className="mt-1 text-sm leading-relaxed">💡 {feedback.explanationTh}</p>
              )}
              {mode === 'spot' && feedback.spotReveal && (
                <div className="mt-3 rounded-xl bg-slate-900/70 p-3">
                  <p className="mb-2 text-center text-sm font-semibold">
                    เทียบภาพก่อน–หลัง ช่องวงสีเหลืองคือช่องที่เปลี่ยน
                    {feedback.spotReveal.selectedCellId &&
                      feedback.spotReveal.selectedCellId !== feedback.spotReveal.changedCellId &&
                      ' · ช่องวงสีแดงคือช่องที่แตะ'}
                  </p>
                  <div className="flex items-start gap-3">
                    <SpotRevealGrid
                      title="🖼️ ก่อนเปลี่ยน"
                      grid={feedback.spotReveal.beforeGrid}
                      cols={spotColumns(feedback.spotReveal.beforeGrid, feedback.spotReveal.gridSize)}
                      changedCellId={feedback.spotReveal.changedCellId}
                      selectedCellId={feedback.spotReveal.selectedCellId}
                    />
                    <div className="pt-10 text-2xl" aria-hidden="true">➡️</div>
                    <SpotRevealGrid
                      title="✨ หลังเปลี่ยน"
                      grid={feedback.spotReveal.afterGrid}
                      cols={spotColumns(feedback.spotReveal.afterGrid, feedback.spotReveal.gridSize)}
                      changedCellId={feedback.spotReveal.changedCellId}
                      selectedCellId={feedback.spotReveal.selectedCellId}
                    />
                  </div>
                </div>
              )}
              {mode === 'spot' && (
                <p className="mt-1 text-sm">ชีวิตเหลือ {feedback.lives}</p>
              )}
              <button
                onClick={nextAfterFeedback}
                className="mt-3 rounded-lg bg-sky-600 px-5 py-2.5 font-bold text-white"
              >
                {feedback.finished || !feedback.nextPrompt ? 'ดูสรุปผล 🏁' : 'ถัดไป →'}
              </button>
            </div>
          )}

          {!feedback && !answerError && (
            <div className="mt-4">
              {confirmAbandon ? (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-slate-300">ออกจากรอบนี้เลยไหม? รอบนี้จะไม่ได้รับรางวัล</span>
                  <button onClick={() => void abandonGame()} className="rounded-lg bg-rose-600 px-4 py-2 font-semibold text-white">
                    ยืนยันออกจากรอบ
                  </button>
                  <button onClick={() => setConfirmAbandon(false)} className="rounded-lg bg-slate-700 px-4 py-2 font-semibold text-white">
                    เล่นต่อ
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setConfirmAbandon(true)}
                  className="rounded-lg bg-slate-800 px-4 py-2 text-sm text-slate-300"
                >
                  ออกจากรอบโดยไม่รับรางวัล
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100">
            <div className="flex h-24 items-center justify-center text-6xl">🔬</div>
            <h4 className="mt-2 text-base font-bold">ห้องทดลองวิทยาศาสตร์</h4>
            <p className="mt-1 text-sm text-slate-300">
              อ่านสถานการณ์การทดลอง ดูตัวแปร แล้วตอบคำถามเชิงวิทยาศาสตร์
              มีคำอธิบายเฉลยให้เรียนรู้ทุกข้อ
            </p>
            <button
              disabled={busy}
              onClick={() => void startGame('science')}
              className="mt-3 rounded-lg bg-emerald-600 px-5 py-2.5 font-bold text-white disabled:opacity-50"
            >
              {busy ? 'กำลังเริ่ม…' : 'เริ่มทดลอง'}
            </button>
          </div>
          <div className="rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100">
            <div className="flex h-24 items-center justify-center text-6xl">🎧</div>
            <h4 className="mt-2 text-base font-bold">ฟังเสียงคำศัพท์</h4>
            <p className="mt-1 text-sm text-slate-300">
              ฟังคำศัพท์ภาษาอังกฤษจากเสียงพูด แล้วเลือกความหมายหรือพิมพ์สะกดคำ
              ฟังซ้ำได้ตามจำนวนครั้งที่กำหนด
            </p>
            <button
              disabled={busy}
              onClick={() => void startGame('listening')}
              className="mt-3 rounded-lg bg-violet-600 px-5 py-2.5 font-bold text-white disabled:opacity-50"
            >
              {busy ? 'กำลังเริ่ม…' : 'เริ่มฟังเสียง'}
            </button>
          </div>
          <div className="rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100">
            <div className="flex h-24 items-center justify-center text-6xl">👁️</div>
            <h4 className="mt-2 text-base font-bold">จับผิดภาพจำ</h4>
            <p className="mt-1 text-sm text-slate-300">
              จำตารางรูปทรงและสี 6–12 วินาที แล้วแตะช่องที่เปลี่ยนไป
              ตอบผิดเสียชีวิต ระวังให้ดี!
            </p>
            <button
              disabled={busy}
              onClick={() => void startGame('spot')}
              className="mt-3 rounded-lg bg-amber-600 px-5 py-2.5 font-bold text-white disabled:opacity-50"
            >
              {busy ? 'กำลังเริ่ม…' : 'เริ่มจับผิดภาพ'}
            </button>
          </div>
        </div>
      )}

      {/* ===== guild ===== */}
      <GuildSection onCoinsChanged={onCoinsChanged} registerRefresh={registerGuildRefresh} />
    </div>
  );
};

// ===== guild section =====

function GuildSection({
  onCoinsChanged,
  registerRefresh,
}: {
  onCoinsChanged?: () => void;
  registerRefresh: (fn: () => void) => void;
}) {
  const [data, setData] = useState<GuildMe | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [createName, setCreateName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [announcementDraft, setAnnouncementDraft] = useState('');
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [copied, setCopied] = useState(false);
  const draftGuildCodeRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const me = await fetchGuildMe();
      setData(me);
      setLoadError(null);
      if (me.guild && draftGuildCodeRef.current !== me.guild.code) {
        draftGuildCodeRef.current = me.guild.code;
        setAnnouncementDraft(me.guild.announcement ?? '');
      }
      if (!me.guild) draftGuildCodeRef.current = null;
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'โหลดข้อมูลกิลด์ไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    registerRefresh(() => { void refresh(); });
    void refresh();
  }, [refresh, registerRefresh]);

  const runAction = async (
    action: string,
    fn: () => Promise<Record<string, unknown>>,
    successText: string | ((res: Record<string, unknown>) => string),
    after?: (res: Record<string, unknown>) => void
  ) => {
    if (busyAction) return;
    setBusyAction(action);
    setNotice(null);
    try {
      const res = await fn();
      after?.(res);
      setNotice({ kind: 'info', text: typeof successText === 'function' ? successText(res) : successText });
      await refresh();
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'ทำรายการไม่สำเร็จ' });
    } finally {
      setBusyAction(null);
    }
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      playClickSound();
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setNotice({ kind: 'info', text: `คัดลอกอัตโนมัติไม่ได้ รหัสกิลด์คือ ${code}` });
    }
  };

  const guild = data?.guild ?? null;

  return (
    <div className="rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100">
      <h4 className="font-bold">🛡️ กิลด์</h4>
      <p className="mt-1 text-sm text-slate-300">
        รวมทีมกับเพื่อน ทำภารกิจประจำสัปดาห์ร่วมกัน และแข่งคะแนนกับกิลด์อื่น
        เพื่อความปลอดภัย กิลด์ไม่มีช่องแชตอิสระ ใช้ประกาศจากหัวหน้ากิลด์แทน
      </p>

      {notice && (
        <div
          role="alert"
          className={`mt-3 rounded-xl px-4 py-2 text-sm font-medium ${
            notice.kind === 'error' ? 'bg-rose-500/15 text-rose-200' : 'bg-sky-500/10 text-sky-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {loading && !data ? (
        <p className="mt-4 text-sm text-slate-300">กำลังโหลดข้อมูลกิลด์…</p>
      ) : loadError && !data ? (
        <div className="mt-4">
          <p className="text-sm font-semibold text-rose-300">{loadError}</p>
          <button
            onClick={() => { setLoading(true); void refresh(); }}
            className="mt-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white"
          >
            ลองใหม่
          </button>
        </div>
      ) : !guild ? (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-xl bg-slate-800/70 p-4">
            <p className="font-semibold">สร้างกิลด์ใหม่</p>
            <p className="mt-1 text-sm text-slate-300">ตั้งชื่อกิลด์ แล้วชวนเพื่อนเข้าด้วยรหัสกิลด์</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <input
                value={createName}
                onChange={(e) => setCreateName(e.target.value.slice(0, 30))}
                placeholder="ชื่อกิลด์"
                aria-label="ชื่อกิลด์ใหม่"
                className="min-w-[180px] flex-1 rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white"
              />
              <button
                disabled={!!busyAction || !createName.trim()}
                onClick={() => void runAction('create', () => createGuild(createName.trim()), 'สร้างกิลด์แล้ว ยินดีต้อนรับหัวหน้ากิลด์!')}
                className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white disabled:opacity-40"
              >
                {busyAction === 'create' ? 'กำลังสร้าง…' : 'สร้างกิลด์'}
              </button>
            </div>
          </div>
          <div className="rounded-xl bg-slate-800/70 p-4">
            <p className="font-semibold">เข้าร่วมกิลด์ของเพื่อน</p>
            <p className="mt-1 text-sm text-slate-300">กรอกรหัสกิลด์ที่เพื่อนให้มา</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.slice(0, 16))}
                placeholder="รหัสกิลด์"
                aria-label="รหัสกิลด์ที่จะเข้าร่วม"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="min-w-[180px] flex-1 rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm font-semibold tracking-widest text-white"
              />
              <button
                disabled={!!busyAction || !joinCode.trim()}
                onClick={() => void runAction('join', () => joinGuild(joinCode.trim()), 'เข้าร่วมกิลด์แล้ว!')}
                className="rounded-lg bg-sky-600 px-4 py-2 font-semibold text-white disabled:opacity-40"
              >
                {busyAction === 'join' ? 'กำลังเข้าร่วม…' : 'เข้าร่วม'}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-lg font-bold">{guild.name}</span>
            {guild.isLeader && (
              <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-bold text-slate-900">👑 หัวหน้ากิลด์</span>
            )}
            <span className="text-sm text-slate-300">สมาชิก {guild.memberCount} คน</span>
            <span className="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-3 py-1.5 text-sm">
              รหัสกิลด์ <span className="font-bold tracking-widest">{guild.code}</span>
              <button
                onClick={() => void copyCode(guild.code)}
                className="rounded bg-slate-700 px-2 py-0.5 text-xs font-semibold text-white"
              >
                {copied ? 'คัดลอกแล้ว ✓' : 'คัดลอก'}
              </button>
            </span>
          </div>

          {guild.announcement && (
            <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
              📣 <span className="font-semibold">ประกาศจากหัวหน้ากิลด์:</span> {guild.announcement}
            </div>
          )}
          {guild.isLeader && (
            <div className="flex flex-wrap gap-2">
              <input
                value={announcementDraft}
                onChange={(e) => setAnnouncementDraft(e.target.value.slice(0, 200))}
                placeholder="เขียนประกาศถึงสมาชิกกิลด์…"
                aria-label="ประกาศกิลด์"
                className="min-w-[240px] flex-1 rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white"
              />
              <button
                disabled={!!busyAction}
                onClick={() => void runAction(
                  'announcement',
                  () => setGuildAnnouncement(announcementDraft.trim()),
                  'บันทึกประกาศแล้ว'
                )}
                className="rounded-lg bg-amber-600 px-4 py-2 font-semibold text-white disabled:opacity-40"
              >
                {busyAction === 'announcement' ? 'กำลังบันทึก…' : 'บันทึกประกาศ'}
              </button>
            </div>
          )}

          {/* weekly missions */}
          <div>
            <p className="mb-2 font-semibold">🎯 ภารกิจประจำสัปดาห์</p>
            {(data?.missions ?? []).length === 0 ? (
              <p className="text-sm text-slate-400">ยังไม่มีภารกิจในสัปดาห์นี้</p>
            ) : (
              <div className="space-y-2">
                {(data?.missions ?? []).map((mission) => {
                  const pct = mission.target > 0
                    ? Math.min(100, (mission.progress / mission.target) * 100)
                    : 0;
                  return (
                    <div key={mission.id} className="rounded-xl bg-slate-800/70 px-4 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span className="font-medium">{mission.labelTh}</span>
                        <span className="text-slate-300">
                          {mission.progress}/{mission.target} · รางวัล 🪙 {mission.reward} เหรียญ
                        </span>
                      </div>
                      <div className="mt-2 flex items-center gap-3">
                        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-700">
                          <div
                            className={`h-full transition-all ${mission.completed ? 'bg-emerald-500' : 'bg-sky-500'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <button
                          disabled={!!busyAction || !mission.completed || mission.claimed}
                          onClick={() => void runAction(
                            `claim-${mission.id}`,
                            () => claimGuildMission(mission.id),
                            (res) => {
                              const granted = [res.coinsGranted, res.grantedCoins, res.granted, res.reward]
                                .find((v) => typeof v === 'number') as number | undefined;
                              return granted !== undefined
                                ? `รับรางวัลภารกิจแล้ว +${granted} เหรียญ`
                                : 'รับรางวัลภารกิจแล้ว';
                            },
                            () => { playCoinCollect(); onCoinsChanged?.(); }
                          )}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
                        >
                          {mission.claimed
                            ? 'รับแล้ว ✓'
                            : busyAction === `claim-${mission.id}`
                              ? 'กำลังรับ…'
                              : mission.completed
                                ? 'รับรางวัล'
                                : 'ยังไม่ครบ'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {/* members */}
            <div>
              <p className="mb-2 font-semibold">👥 สมาชิกและคะแนนสัปดาห์นี้</p>
              <div className="overflow-hidden rounded-xl border border-slate-700">
                <table className="w-full text-sm">
                  <tbody>
                    {(data?.members ?? []).length === 0 && (
                      <tr><td className="px-3 py-3 text-center text-slate-400">ยังไม่มีข้อมูลสมาชิก</td></tr>
                    )}
                    {[...(data?.members ?? [])]
                      .sort((a, b) => b.weeklyScore - a.weeklyScore)
                      .map((member, i) => (
                        <tr key={`${i}-${member.name}`} className="border-t border-slate-800 first:border-t-0">
                          <td className="px-3 py-2">
                            {member.name}
                            {member.isLeader && <span className="ml-2 text-xs text-amber-300">👑 หัวหน้า</span>}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold">{member.weeklyScore} คะแนน</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* leaderboard */}
            <div>
              <p className="mb-2 font-semibold">🏆 อันดับกิลด์สัปดาห์นี้</p>
              <div className="overflow-hidden rounded-xl border border-slate-700">
                <table className="w-full text-sm">
                  <tbody>
                    {(data?.leaderboard ?? []).length === 0 && (
                      <tr><td className="px-3 py-3 text-center text-slate-400">ยังไม่มีคะแนนกิลด์ในสัปดาห์นี้</td></tr>
                    )}
                    {(data?.leaderboard ?? []).map((entry, i) => (
                      <tr
                        key={`${i}-${entry.name}`}
                        className={`border-t border-slate-800 first:border-t-0 ${
                          entry.name === guild.name ? 'bg-sky-500/10' : ''
                        }`}
                      >
                        <td className="px-3 py-2 font-bold">
                          {i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}
                        </td>
                        <td className="px-3 py-2">
                          {entry.name}
                          <span className="ml-2 text-xs text-slate-400">สมาชิก {entry.memberCount} คน</span>
                        </td>
                        <td className="px-3 py-2 text-right font-semibold">{entry.weeklyScore} คะแนน</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div>
            {confirmLeave ? (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-slate-300">
                  ออกจากกิลด์ “{guild.name}” เลยไหม? คะแนนสัปดาห์นี้ของกิลด์จะไม่รวมคะแนนของคุณอีก
                </span>
                <button
                  disabled={!!busyAction}
                  onClick={() => void runAction('leave', () => leaveGuild(), 'ออกจากกิลด์แล้ว', () => setConfirmLeave(false))}
                  className="rounded-lg bg-rose-600 px-4 py-2 font-semibold text-white disabled:opacity-40"
                >
                  {busyAction === 'leave' ? 'กำลังออก…' : 'ยืนยันออกจากกิลด์'}
                </button>
                <button
                  onClick={() => setConfirmLeave(false)}
                  className="rounded-lg bg-slate-700 px-4 py-2 font-semibold text-white"
                >
                  อยู่ต่อ
                </button>
              </div>
            ) : (
              <button
                onClick={() => setConfirmLeave(true)}
                className="rounded-lg bg-slate-800 px-4 py-2 text-sm text-slate-300"
              >
                ออกจากกิลด์
              </button>
            )}
          </div>
        </div>
      )}

      {/* leaderboard also visible before joining, to pick a guild */}
      {!guild && data && data.leaderboard.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 font-semibold">🏆 อันดับกิลด์สัปดาห์นี้</p>
          <div className="overflow-hidden rounded-xl border border-slate-700">
            <table className="w-full text-sm">
              <tbody>
                {data.leaderboard.map((entry, i) => (
                  <tr key={`${i}-${entry.name}`} className="border-t border-slate-800 first:border-t-0">
                    <td className="px-3 py-2 font-bold">{i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</td>
                    <td className="px-3 py-2">
                      {entry.name}
                      <span className="ml-2 text-xs text-slate-400">สมาชิก {entry.memberCount} คน</span>
                    </td>
                    <td className="px-3 py-2 text-right font-semibold">{entry.weeklyScore} คะแนน</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
