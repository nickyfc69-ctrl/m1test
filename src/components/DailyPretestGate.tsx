import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Flame,
  Loader2,
  Lock,
  RotateCcw,
  Trophy,
  XCircle,
} from 'lucide-react';
import {
  DailyPretestQuestion,
  DailyPretestStatus,
  DailyPretestSubmitResult,
  curfewTimeLabel,
  fetchDailyPretestStatus,
  gateTimeLabel,
  unlockCurfew,
  startDailyPretest,
  submitDailyPretest,
} from '../lib/dailyPretestClient';
import { QuestionIllustration } from './QuestionIllustration';
import type { ReasoningChoiceRecord } from '../types/exam';
import {
  buildReasoningOptions,
  isReasoningChoiceEligible,
  resolveReasoningCorrect,
  summarizeReasoningOutcomes,
} from '../lib/reasoningChoice';
import type { ReasoningOption, ReasoningQuestionLike } from '../lib/reasoningChoice';
import { ReasoningChoicePanel, ReasoningSummaryStrip } from './ReasoningChoicePanel';
import { MathText } from './MathText';
import { playClickSound, playCorrectChime, playWrongBuzz } from '../lib/gameSoundFx';

function pretestQuestionLike(q: DailyPretestQuestion): ReasoningQuestionLike {
  return { subject: q.subject, question: q.questionText };
}

/** Poll today's Daily Pretest status (students only; null when exempt/unknown). */
export function useDailyPretestStatus(enabled: boolean): {
  status: DailyPretestStatus | null;
  refresh: () => void;
} {
  const [status, setStatus] = useState<DailyPretestStatus | null>(null);
  const refresh = useCallback(() => {
    if (!enabled) return;
    fetchDailyPretestStatus()
      .then(setStatus)
      .catch(() => undefined);
  }, [enabled]);
  useEffect(() => {
    refresh();
    if (!enabled) return;
    const interval = window.setInterval(refresh, 60_000);
    return () => window.clearInterval(interval);
  }, [enabled, refresh]);
  return { status, refresh };
}

function statusText(status: DailyPretestStatus): string {
  if (status.passed) return `ผ่านแล้ววันนี้ (${status.bestScore}/${status.settings.questionCount})`;
  if (status.attempts > 0) {
    return `ยังไม่ผ่าน (ดีที่สุด ${status.bestScore}/${status.settings.questionCount} · ทำไปแล้ว ${status.attempts} ครั้ง)`;
  }
  return 'ยังไม่ได้ทำวันนี้';
}

/** Dashboard card + pre-gate banner. Hidden for exempt roles / when passed. */
export const DailyPretestBanner: React.FC<{
  status: DailyPretestStatus | null;
  onGoPretest: () => void;
}> = ({ status, onGoPretest }) => {
  if (!status || status.exempt) return null;
  const curfew = status.curfew;
  if (curfew?.blocked) {
    return (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-900">
        <div className="flex items-center gap-3">
          <Lock className="h-5 w-5 shrink-0 text-rose-600" />
          <div>
            <div className="font-bold">
              วันจันทร์–ศุกร์หลัง {curfewTimeLabel(curfew)} น. ห้ามเล่น/ใช้งาน
            </div>
            <div className="text-rose-700">
              ถ้าจะใช้ต่อต้องขอรหัสปลดล็อกจากผู้ปกครองหรือแอดมิน (Daily Pretest ยังทำได้)
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onGoPretest}
          className="min-h-[44px] shrink-0 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-rose-700"
        >
          ใส่รหัสปลดล็อก / ทำ Daily Pretest
        </button>
      </div>
    );
  }
  if (curfew?.warning && !curfew.unlockedTonight) {
    return (
      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
        <span className="font-semibold">
          ใกล้ถึงเวลาเคอร์ฟิววันธรรมดา {curfewTimeLabel(curfew)} น. แล้ว
        </span>
        <span className="text-amber-700">
          หลังเวลานี้เกมและข้อสอบจะล็อก ต้องขอรหัสปลดล็อกจากผู้ปกครองหรือแอดมิน
        </span>
      </div>
    );
  }
  if (!status.settings.enabled) return null;
  const gate = gateTimeLabel(status.settings);
  if (status.passed) {
    return (
      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
        <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
        <span className="font-semibold">Daily Pretest วันนี้: {statusText(status)}</span>
        <span className="text-emerald-700">ทำข้อสอบอื่นและเล่นเกมได้ตามปกติ</span>
      </div>
    );
  }
  const locked = status.blocked;
  return (
    <div
      className={`mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm ${
        locked
          ? 'border-rose-300 bg-rose-50 text-rose-900'
          : 'border-amber-300 bg-amber-50 text-amber-900'
      }`}
    >
      <div className="flex items-center gap-3">
        {locked ? (
          <Lock className="h-5 w-5 shrink-0 text-rose-600" />
        ) : (
          <Flame className="h-5 w-5 shrink-0 text-amber-600" />
        )}
        <div>
          <div className="font-bold">
            {locked
              ? `ถึงเวลาทำ Daily Pretest ประจำวันแล้ว (${gate} น.)`
              : `ทำ Daily Pretest วันนี้ก่อน ${gate} น.`}
          </div>
          <div className={locked ? 'text-rose-700' : 'text-amber-700'}>
            {statusText(status)} · {status.settings.questionCount} ข้อ ผ่านที่{' '}
            {status.settings.passCount} ข้อ
            {locked
              ? ' · ต้องผ่านก่อนจึงจะทำข้ออื่นหรือเล่นเกมได้'
              : ' · ผ่านก่อนเวลาได้โบนัสเหรียญ/XP'}
          </div>
        </div>
      </div>
      <button
        type="button"
        onClick={onGoPretest}
        className={`min-h-[44px] shrink-0 rounded-xl px-5 py-2.5 text-sm font-bold text-white ${
          locked ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-amber-700'
        }`}
      >
        ทำ Daily Pretest เลย
      </button>
    </div>
  );
};

/** Locked screen shown instead of gated modules (pretest gate or curfew). */
export const DailyPretestLockedScreen: React.FC<{
  status: DailyPretestStatus;
  onGoPretest: () => void;
  onUnlocked?: () => void;
}> = ({ status, onGoPretest, onUnlocked }) => {
  const curfew = status.curfew;
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  if (curfew?.blocked) {
    const submitCode = async () => {
      if (!code.trim() || busy) return;
      setBusy(true);
      setMsg(null);
      try {
        await unlockCurfew(code.trim());
        setMsg('ปลดล็อกแล้ว ใช้ได้ถึงเที่ยงคืนวันนี้');
        onUnlocked?.();
      } catch (err) {
        setMsg(err instanceof Error ? err.message : 'ปลดล็อกไม่สำเร็จ');
      } finally {
        setBusy(false);
      }
    };
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-rose-200 bg-rose-50 p-8 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
          <Lock className="h-8 w-8" />
        </div>
        <h2 className="mt-4 text-xl font-bold text-rose-900">
          วันจันทร์–ศุกร์หลัง {curfewTimeLabel(curfew)} น. ห้ามเล่น/ใช้งาน
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-rose-700">
          {curfew.codeAvailable
            ? 'ถ้าจะใช้ต่อ กรุณาขอรหัสปลดล็อกจากผู้ปกครองหรือแอดมิน แล้วกรอกที่นี่ ปลดล็อกได้ถึงเที่ยงคืนวันนี้'
            : 'ยังไม่มีรหัสปลดล็อกในระบบ กรุณาติดต่อผู้ปกครองหรือแอดมินเพื่อตั้งรหัสก่อน'}{' '}
          Daily Pretest ยังทำได้ตามปกติ
        </p>
        <div className="mx-auto mt-5 flex max-w-sm flex-wrap justify-center gap-2">
          <input
            type="password"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submitCode();
            }}
            placeholder="รหัสปลดล็อก"
            className="min-h-[44px] flex-1 rounded-xl border border-rose-300 bg-white px-4 py-2.5 text-sm"
          />
          <button
            type="button"
            disabled={busy || !code.trim()}
            onClick={() => void submitCode()}
            className="min-h-[44px] rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50"
          >
            {busy ? 'กำลังตรวจ...' : 'ปลดล็อก'}
          </button>
        </div>
        {msg && <p className="mt-3 text-sm font-semibold text-rose-800">{msg}</p>}
        <button
          type="button"
          onClick={onGoPretest}
          className="mt-4 min-h-[44px] rounded-xl border border-rose-300 bg-white px-5 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-100"
        >
          ทำ Daily Pretest
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-rose-200 bg-rose-50 p-8 text-center">
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
        <Lock className="h-8 w-8" />
      </div>
      <h2 className="mt-4 text-xl font-bold text-rose-900">
        ถึงเวลาทำ Daily Pretest ประจำวันแล้ว ({gateTimeLabel(status.settings)} น.)
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-rose-700">
        {statusText(status)} กรุณาทำ Daily Pretest {status.settings.questionCount} ข้อ
        ให้ได้ {status.settings.passCount} ข้อขึ้นไปก่อน จึงจะทำข้อสอบอื่นหรือเล่นเกมได้
        บทเรียนและการอ่านยังเข้าได้ตามปกติ
      </p>
      <button
        type="button"
        onClick={onGoPretest}
        className="mt-5 min-h-[44px] rounded-xl bg-rose-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-rose-700"
      >
        ทำ Daily Pretest เลย
      </button>
    </div>
  );
};

type Phase = 'IDLE' | 'LOADING' | 'PLAYING' | 'SUBMITTING' | 'RESULT' | 'ERROR';

/** Full Daily Pretest runner: 20 mixed questions, server-graded. */
export const DailyPretestRunner: React.FC<{ onStatusChange?: () => void }> = ({
  onStatusChange,
}) => {
  const [phase, setPhase] = useState<Phase>('IDLE');
  const [status, setStatus] = useState<DailyPretestStatus | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<DailyPretestQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  // Reasoning-choice picks per question (method before seeing the answer;
  // stored without any correctness flag, summary derived after submit)
  const [reasoningChoices, setReasoningChoices] = useState<
    Record<string, ReasoningChoiceRecord>
  >({});
  const [result, setResult] = useState<DailyPretestSubmitResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchDailyPretestStatus()
      .then(setStatus)
      .catch(() => undefined);
  }, []);

  const start = useCallback(async () => {
    setPhase('LOADING');
    setError(null);
    setResult(null);
    setAnswers({});
    setReasoningChoices({});
    try {
      const res = await startDailyPretest();
      setSessionId(res.sessionId);
      setQuestions(res.questions);
      setStatus(res.status);
      setPhase('PLAYING');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เริ่ม Daily Pretest ไม่สำเร็จ');
      setPhase('ERROR');
    }
  }, []);

  const submit = useCallback(async () => {
    if (!sessionId) return;
    setPhase('SUBMITTING');
    setError(null);
    try {
      const res = await submitDailyPretest(sessionId, answers);
      setResult(res);
      setStatus(res.status);
      setPhase('RESULT');
      if (res.passed) playCorrectChime(1);
      else playWrongBuzz();
      onStatusChange?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ส่งคำตอบไม่สำเร็จ');
      setPhase('PLAYING');
    }
  }, [answers, onStatusChange, sessionId]);

  const answeredCount = Object.keys(answers).length;
  // Answered reasoning-eligible questions still missing a method pick.
  // The set cannot be submitted (so answers cannot be seen) until every
  // eligible question has a method chosen.
  const reasoningPendingCount = questions.filter(
    (q) =>
      answers[q.id] !== undefined &&
      isReasoningChoiceEligible('daily_pretest', pretestQuestionLike(q)) &&
      !reasoningChoices[q.id]
  ).length;

  const handleSelectReasoning = (questionId: string, option: ReasoningOption) => {
    playClickSound();
    setReasoningChoices((prev) => ({
      ...prev,
      [questionId]: {
        optionId: option.id,
        templateId: option.templateId,
        chosenAt: new Date().toISOString(),
      },
    }));
  };

  if (phase === 'LOADING') {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center rounded-2xl border border-slate-200 bg-white p-12 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
        <p className="mt-3 text-sm font-semibold text-slate-800">กำลังจัดชุด Daily Pretest...</p>
      </div>
    );
  }

  if (phase === 'PLAYING' || phase === 'SUBMITTING') {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">
              Daily Pretest ประจำวัน · {questions.length} ข้อ
            </h2>
            <span className="text-sm font-semibold text-slate-600 tabular-nums">
              ตอบแล้ว {answeredCount}/{questions.length}
            </span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-indigo-600 transition-all"
              style={{ width: `${questions.length ? (answeredCount / questions.length) * 100 : 0}%` }}
            />
          </div>
          {error && <p className="mt-2 text-sm font-semibold text-rose-700">{error}</p>}
        </div>

        {questions.map((q, qi) => (
          <div key={q.id} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="text-xs font-semibold text-indigo-700">
              ข้อ {qi + 1} · {q.subjectLabel}
            </div>
            <p className="mt-1 text-sm font-semibold leading-relaxed text-slate-900 sm:text-base">
              {q.questionText}
            </p>
            {q.illustration_type && q.illustration_type !== 'none' && (
              <div className="mt-3">
                <QuestionIllustration
                  type={q.illustration_type}
                  data={q.illustration_data ?? undefined}
                />
              </div>
            )}
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {q.choices.map((choice, ci) => {
                const selected = answers[q.id] === ci;
                // Answer locks once the reasoning method is picked.
                const lockedByReasoning = Boolean(reasoningChoices[q.id]);
                return (
                  <button
                    key={ci}
                    type="button"
                    disabled={phase === 'SUBMITTING' || lockedByReasoning}
                    onClick={() => {
                      playClickSound();
                      setAnswers((prev) => ({ ...prev, [q.id]: ci }));
                    }}
                    className={`min-h-[44px] rounded-xl border-2 px-3 py-2 text-left text-sm font-semibold transition-colors disabled:cursor-not-allowed ${
                      selected
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-indigo-300'
                    }`}
                  >
                    {['ก', 'ข', 'ค', 'ง', 'จ'][ci] ?? ci + 1}. {choice}
                  </button>
                );
              })}
            </div>
            {answers[q.id] !== undefined &&
              isReasoningChoiceEligible('daily_pretest', pretestQuestionLike(q)) && (
                <div className="mt-3">
                  <ReasoningChoicePanel
                    compact
                    options={buildReasoningOptions(
                      pretestQuestionLike(q),
                      `${sessionId ?? 'daily'}:${q.id}`
                    )}
                    selectedOptionId={reasoningChoices[q.id]?.optionId ?? null}
                    onSelect={(option) => handleSelectReasoning(q.id, option)}
                    disabled={phase === 'SUBMITTING'}
                    note="ข้อไหนคือวิธีคิดที่ตรงกับที่คุณใช้ตอบข้อนี้? เลือกวิธีคิดแล้วคำตอบข้อนี้จะล็อก (เปลี่ยนคำตอบไม่ได้) เฉลยจะแสดงหลังส่งชุดเท่านั้น — ไม่หักคะแนน"
                  />
                </div>
              )}
          </div>
        ))}

        <button
          type="button"
          disabled={
            phase === 'SUBMITTING' ||
            answeredCount < questions.length ||
            reasoningPendingCount > 0
          }
          onClick={() => void submit()}
          className="min-h-[48px] w-full rounded-xl bg-slate-900 px-5 py-3 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {phase === 'SUBMITTING'
            ? 'กำลังตรวจคำตอบ...'
            : answeredCount < questions.length
              ? `ตอบให้ครบก่อนส่ง (เหลือ ${questions.length - answeredCount} ข้อ)`
              : reasoningPendingCount > 0
                ? `เลือกวิธีคิดให้ครบก่อนส่ง (เหลือ ${reasoningPendingCount} ข้อ)`
                : 'ส่งคำตอบ Daily Pretest'}
        </button>
      </div>
    );
  }

  if (phase === 'RESULT' && result) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <div
          className={`rounded-2xl border p-6 text-center sm:p-8 ${
            result.passed ? 'border-emerald-200 bg-emerald-50' : 'border-rose-200 bg-rose-50'
          }`}
        >
          <div
            className={`mx-auto flex h-16 w-16 items-center justify-center rounded-2xl ${
              result.passed ? 'bg-emerald-100 text-emerald-600' : 'bg-rose-100 text-rose-600'
            }`}
          >
            {result.passed ? <Trophy className="h-8 w-8" /> : <AlertTriangle className="h-8 w-8" />}
          </div>
          <h2 className="mt-4 text-2xl font-bold text-slate-900 tabular-nums">
            {result.passed ? 'ผ่าน Daily Pretest แล้ว!' : 'ยังไม่ผ่าน Daily Pretest'}
          </h2>
          <p className="mt-1 text-sm text-slate-700 tabular-nums">
            ได้ {result.score}/{result.questionCount} ข้อ (ผ่านที่ {result.passCount} ข้อ)
          </p>
          {result.reward && (result.reward.coinsGranted > 0 || result.reward.xpGranted > 0) && (
            <p className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-amber-700 tabular-nums">
              <Coins className="h-4 w-4" />+{result.reward.coinsGranted} เหรียญ · +
              {result.reward.xpGranted} XP
              {result.reward.onTimeBonus ? ' (รวมโบนัสผ่านก่อนเวลา)' : ''}
            </p>
          )}
          <p className="mt-2 text-sm text-slate-600">
            {result.passed
              ? 'ปลดล็อกแล้ว ทำข้อสอบอื่นและเล่นเกมได้ตามปกติวันนี้'
              : 'ทำชุดใหม่ทั้ง 20 ข้อได้เลย ชุดใหม่จะไม่ซ้ำชุดเดิม'}
          </p>
          {!result.passed && (
            <button
              type="button"
              onClick={() => void start()}
              className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-rose-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-rose-700"
            >
              <RotateCcw className="h-4 w-4" />
              ทำชุดใหม่ทั้ง {result.questionCount} ข้อ
            </button>
          )}
        </div>

        {(() => {
          const byId = new Map(questions.map((q) => [q.id, q]));
          const items = result.review.flatMap((item) => {
            const q = byId.get(item.id);
            const record = reasoningChoices[item.id];
            if (!q || !record) return [];
            const reasoningCorrect = resolveReasoningCorrect(
              pretestQuestionLike(q),
              `${sessionId ?? 'daily'}:${item.id}`,
              record
            );
            if (reasoningCorrect === null) return [];
            return [{ answerCorrect: item.correct, reasoningCorrect }];
          });
          return items.length > 0 ? (
            <ReasoningSummaryStrip {...summarizeReasoningOutcomes(items)} />
          ) : null;
        })()}

        <div className="space-y-3">
          {result.review.map((item, i) => (
            <div key={item.id} className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-start gap-2">
                {item.correct ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                ) : (
                  <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
                )}
                <div>
                  <div className="text-xs font-semibold text-indigo-700">
                    ข้อ {i + 1} · {item.subjectLabel}
                  </div>
                  <p className="text-sm font-semibold text-slate-900">
                    <MathText text={item.questionText} />
                  </p>
                  <p className="mt-1 text-sm text-slate-700">
                    คำตอบที่ถูก:{' '}
                    <MathText text={item.choices[item.correctIndex] ?? '-'} />
                    {!item.correct && item.selectedIndex !== null ? (
                      <>
                        {' · คุณตอบ: '}
                        <MathText text={item.choices[item.selectedIndex] ?? '-'} />
                      </>
                    ) : (
                      ''
                    )}
                  </p>
                  {item.explanationTh && (
                    <p className="mt-1 text-sm leading-relaxed text-slate-600">
                      <MathText text={item.explanationTh} />
                    </p>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Passed today: no redo invite and no stale set — just the passed state.
  // (Upstream rev.05 adapted: a passed Daily must not invite another run.)
  if (status?.passed) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center sm:p-8">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-600">
          <CheckCircle2 className="h-8 w-8" />
        </div>
        <h2 className="mt-4 text-xl font-bold text-slate-900">
          ผ่าน Daily Pretest วันนี้แล้ว
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          {statusText(status)} · ทำข้อสอบอื่นและเล่นเกมได้ตามปกติ
          พรุ่งนี้ชุดใหม่จะเปิดให้ทำอีกครั้ง
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 text-center sm:p-8">
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
        <Flame className="h-8 w-8" />
      </div>
      <h2 className="mt-4 text-xl font-bold text-slate-900">Daily Pretest ประจำวัน</h2>
      {status ? (
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          {statusText(status)} · {status.settings.questionCount} ข้อคละวิชา
          (คณิต 4 อังกฤษ 4 วิทย์ 3 ไทย 3 สังคม 3 ความถนัด 3) ผ่านที่ {status.settings.passCount}{' '}
          ข้อ หลัง {gateTimeLabel(status.settings)} น. ต้องผ่านก่อนจึงจะทำข้ออื่นหรือเล่นเกมได้
          ผ่านก่อนเวลาได้โบนัสเหรียญ/XP
        </p>
      ) : (
        <p className="mt-2 text-sm text-slate-600">20 ข้อคละวิชา ผ่านที่ 14 ข้อ</p>
      )}
      {error && <p className="mt-3 text-sm font-semibold text-rose-700">{error}</p>}
      <button
        type="button"
        onClick={() => void start()}
        className="mt-5 min-h-[48px] rounded-xl bg-slate-900 px-6 py-3 text-sm font-bold text-white hover:bg-slate-800"
      >
        {status && status.attempts > 0 && !status.passed
          ? 'ทำ Daily Pretest ชุดใหม่'
          : 'เริ่มทำ Daily Pretest'}
      </button>
    </div>
  );
};

/** Admin settings: enable/disable, gate time, question count, pass count. */
export const DailyPretestAdminSettings: React.FC = () => {
  const [form, setForm] = useState<{
    enabled: boolean;
    gateTime: string;
    questionCount: number;
    passCount: number;
  } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { firebaseAuth } = await import('../lib/firebaseClient');
        const { getCachedIdToken } = await import('../lib/idTokenCache');
        const user = firebaseAuth.currentUser;
        if (!user) return;
        const token = await getCachedIdToken(user);
        const res = await fetch('/api/admin/daily-pretest/settings', {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        });
        const data = (await res.json().catch(() => null)) as {
          settings?: { enabled: boolean; gateHour: number; gateMinute: number; questionCount: number; passCount: number };
        } | null;
        if (!cancelled && data?.settings) {
          setForm({
            enabled: data.settings.enabled,
            gateTime: `${String(data.settings.gateHour).padStart(2, '0')}:${String(data.settings.gateMinute).padStart(2, '0')}`,
            questionCount: data.settings.questionCount,
            passCount: data.settings.passCount,
          });
        }
      } catch {
        /* settings panel is best-effort */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setMsg(null);
    try {
      const { firebaseAuth } = await import('../lib/firebaseClient');
      const { getCachedIdToken } = await import('../lib/idTokenCache');
      const user = firebaseAuth.currentUser;
      if (!user) throw new Error('กรุณาเข้าสู่ระบบก่อน');
      const token = await getCachedIdToken(user);
      const [gateHour, gateMinute] = form.gateTime.split(':').map(Number);
      const res = await fetch('/api/admin/daily-pretest/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        credentials: 'include',
        body: JSON.stringify({
          enabled: form.enabled,
          gateHour,
          gateMinute,
          questionCount: form.questionCount,
          passCount: form.passCount,
        }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) throw new Error(data?.error ?? 'บันทึกไม่สำเร็จ');
      setMsg('บันทึกการตั้งค่า Daily Pretest แล้ว');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6">
      <h2 className="text-base font-semibold text-slate-900">Daily Pretest ประจำวัน (Gate)</h2>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">
        หลังเวลา gate นักเรียนต้องทำ Daily Pretest ให้ผ่านก่อนจึงจะทำข้อสอบอื่นหรือเล่นเกมได้
        (แอดมิน/ผู้ปกครองยกเว้น บทเรียนยังเข้าได้) ค่าเริ่มต้น 18:00 น. · 20 ข้อ · ผ่าน 14 ข้อ
      </p>
      {!form ? (
        <p className="mt-4 text-sm text-slate-500">กำลังโหลดการตั้งค่า...</p>
      ) : (
        <div className="mt-4 flex flex-wrap items-end gap-4">
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
              className="h-4 w-4"
            />
            เปิดใช้งาน gate
          </label>
          <label className="text-sm font-semibold text-slate-800">
            เวลา gate
            <input
              type="time"
              value={form.gateTime}
              onChange={(e) => setForm({ ...form, gateTime: e.target.value })}
              className="mt-1 block min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </label>
          <label className="text-sm font-semibold text-slate-800">
            จำนวนข้อ
            <input
              type="number"
              min={1}
              max={50}
              value={form.questionCount}
              onChange={(e) => setForm({ ...form, questionCount: Number(e.target.value) })}
              className="mt-1 block min-h-[40px] w-24 rounded-lg border border-slate-300 px-3 py-1.5 text-sm tabular-nums"
            />
          </label>
          <label className="text-sm font-semibold text-slate-800">
            ผ่านที่ (ข้อ)
            <input
              type="number"
              min={1}
              max={50}
              value={form.passCount}
              onChange={(e) => setForm({ ...form, passCount: Number(e.target.value) })}
              className="mt-1 block min-h-[40px] w-24 rounded-lg border border-slate-300 px-3 py-1.5 text-sm tabular-nums"
            />
          </label>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="min-h-[42px] rounded-lg bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {saving ? 'กำลังบันทึก...' : 'บันทึก'}
          </button>
        </div>
      )}
      {msg && <p className="mt-3 text-sm font-semibold text-slate-700">{msg}</p>}
    </div>
  );
};

async function authedFetch(path: string, init?: RequestInit): Promise<Response> {
  const { firebaseAuth } = await import('../lib/firebaseClient');
  const { getCachedIdToken } = await import('../lib/idTokenCache');
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error('กรุณาเข้าสู่ระบบก่อน');
  const token = await getCachedIdToken(user);
  return fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
    credentials: 'include',
  });
}

/** Admin curfew settings: on/off, time, global unlock code (write-only). */
export const CurfewAdminSettings: React.FC = () => {
  const [form, setForm] = useState<{
    enabled: boolean;
    time: string;
    adminCodeSet: boolean;
    code: string;
  } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    authedFetch('/api/admin/curfew/settings')
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data?.settings) {
          setForm({
            enabled: data.settings.enabled,
            time: `${String(data.settings.hour).padStart(2, '0')}:${String(data.settings.minute).padStart(2, '0')}`,
            adminCodeSet: data.settings.adminCodeSet,
            code: '',
          });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async (clearCode = false) => {
    if (!form) return;
    setSaving(true);
    setMsg(null);
    try {
      const [hour, minute] = form.time.split(':').map(Number);
      const res = await authedFetch('/api/admin/curfew/settings', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: form.enabled,
          hour,
          minute,
          ...(clearCode ? { code: '' } : form.code ? { code: form.code } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        settings?: { adminCodeSet: boolean };
      } | null;
      if (!res.ok || !data?.ok) throw new Error(data?.error ?? 'บันทึกไม่สำเร็จ');
      setForm({ ...form, code: '', adminCodeSet: Boolean(data.settings?.adminCodeSet) });
      setMsg('บันทึกการตั้งค่าเคอร์ฟิวแล้ว');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6">
      <h2 className="text-base font-semibold text-slate-900">
        เคอร์ฟิววันธรรมดา จันทร์–ศุกร์ (Curfew)
      </h2>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">
        หลังเวลาเคอร์ฟิว นักเรียนเล่นเกม/ทำข้อสอบไม่ได้ ต้องขอรหัสปลดล็อกจากผู้ปกครองหรือแอดมิน
        ปลดล็อกได้ถึงเที่ยงคืน เสาร์–อาทิตย์ไม่มีเคอร์ฟิว Daily Pretest ยังทำได้
      </p>
      {!form ? (
        <p className="mt-4 text-sm text-slate-500">กำลังโหลดการตั้งค่า...</p>
      ) : (
        <div className="mt-4 flex flex-wrap items-end gap-4">
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
              className="h-4 w-4"
            />
            เปิดใช้งานเคอร์ฟิว
          </label>
          <label className="text-sm font-semibold text-slate-800">
            เวลาเริ่มล็อก
            <input
              type="time"
              value={form.time}
              onChange={(e) => setForm({ ...form, time: e.target.value })}
              className="mt-1 block min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </label>
          <label className="text-sm font-semibold text-slate-800">
            รหัสปลดล็อกแอดมิน {form.adminCodeSet ? '(ตั้งไว้แล้ว)' : '(ยังไม่ได้ตั้ง)'}
            <input
              type="password"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              placeholder={form.adminCodeSet ? 'เว้นว่าง = ใช้รหัสเดิม' : 'ตั้งรหัสอย่างน้อย 4 ตัว'}
              className="mt-1 block min-h-[40px] w-52 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </label>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="min-h-[42px] rounded-lg bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {saving ? 'กำลังบันทึก...' : 'บันทึก'}
          </button>
          {form.adminCodeSet && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void save(true)}
              className="min-h-[42px] rounded-lg border border-rose-300 bg-white px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
            >
              ลบรหัสแอดมิน
            </button>
          )}
        </div>
      )}
      {msg && <p className="mt-3 text-sm font-semibold text-slate-700">{msg}</p>}
    </div>
  );
};

/** Parent panel: set own unlock code per linked child / unlock tonight. */
export const CurfewParentPanel: React.FC = () => {
  const [children, setChildren] = useState<
    { studentId: string; codeSet: boolean; unlockedTonight: boolean }[]
  >([]);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = useCallback(() => {
    authedFetch('/api/curfew/children')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data?.children)) setChildren(data.children);
      })
      .catch(() => undefined);
  }, []);
  useEffect(refresh, [refresh]);

  if (children.length === 0) return null;

  const act = async (studentId: string, fn: () => Promise<Response>, okMsg: string) => {
    setBusyId(studentId);
    setMsg(null);
    try {
      const res = await fn();
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) throw new Error(data?.error ?? 'ทำรายการไม่สำเร็จ');
      setMsg(okMsg);
      refresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'ทำรายการไม่สำเร็จ');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="text-base font-bold text-slate-900">
        เคอร์ฟิววันธรรมดา จันทร์–ศุกร์หลัง 20:00 น.
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-slate-600">
        ตั้งรหัสปลดล็อกของคุณเองให้ลูกกรอก หรือกดปลดล็อกให้คืนนี้ได้เลย (ถึงเที่ยงคืน)
      </p>
      <div className="mt-4 space-y-3">
        {children.map((child) => (
          <div
            key={child.studentId}
            className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"
          >
            <span className="text-sm font-semibold text-slate-800">
              นักเรียน {child.studentId.slice(0, 8)}…
            </span>
            <span className="text-xs text-slate-500">
              {child.codeSet ? 'ตั้งรหัสแล้ว' : 'ยังไม่ได้ตั้งรหัส'} ·{' '}
              {child.unlockedTonight ? 'ปลดล็อกคืนนี้แล้ว' : 'ยังไม่ปลดล็อกคืนนี้'}
            </span>
            <input
              type="password"
              value={codes[child.studentId] ?? ''}
              onChange={(e) => setCodes({ ...codes, [child.studentId]: e.target.value })}
              placeholder="รหัสปลดล็อกใหม่ (อย่างน้อย 4 ตัว)"
              className="min-h-[40px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
            <button
              type="button"
              disabled={busyId === child.studentId || !(codes[child.studentId] ?? '').trim()}
              onClick={() =>
                void act(
                  child.studentId,
                  () =>
                    authedFetch(`/api/curfew/children/${encodeURIComponent(child.studentId)}/code`, {
                      method: 'PUT',
                      body: JSON.stringify({ code: codes[child.studentId] }),
                    }),
                  'ตั้งรหัสปลดล็อกให้ลูกแล้ว'
                )
              }
              className="min-h-[40px] rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              ตั้งรหัส
            </button>
            <button
              type="button"
              disabled={busyId === child.studentId || child.unlockedTonight}
              onClick={() =>
                void act(
                  child.studentId,
                  () =>
                    authedFetch(
                      `/api/curfew/children/${encodeURIComponent(child.studentId)}/unlock-tonight`,
                      { method: 'POST', body: '{}' }
                    ),
                  'ปลดล็อกให้ลูกคืนนี้แล้ว'
                )
              }
              className="min-h-[40px] rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              ปลดล็อกคืนนี้
            </button>
          </div>
        ))}
      </div>
      {msg && <p className="mt-3 text-sm font-semibold text-slate-700">{msg}</p>}
    </div>
  );
};
