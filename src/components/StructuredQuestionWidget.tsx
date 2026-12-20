import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, CheckCircle2, Link2, ListOrdered, MessageSquareText, Layers } from 'lucide-react';
import { Question } from '../types/exam';
import {
  buildSanitizedStructuredPrompt,
  hasStructuredAnswerValue,
} from '../lib/ruleAnswerGrader';

interface StructuredQuestionWidgetProps {
  question: Question;
  savedStructuredAnswer: Record<string, unknown> | null | undefined;
  disabled?: boolean;
  showInstantFeedback?: boolean;
  revealedIsCorrect?: boolean | null;
  onActivity?: () => void;
  onSubmitStructured: (structuredAnswer: Record<string, unknown>) => void;
}

function areArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export const StructuredQuestionWidget: React.FC<StructuredQuestionWidgetProps> = ({
  question,
  savedStructuredAnswer,
  disabled = false,
  showInstantFeedback = false,
  revealedIsCorrect = null,
  onActivity,
  onSubmitStructured,
}) => {
  const prompt = useMemo(
    () => question.structuredPrompt ?? buildSanitizedStructuredPrompt(question),
    [question]
  );

  // Local draft states hydrated from savedStructuredAnswer (Refresh Recovery safe)
  const [stepsDraft, setStepsDraft] = useState<Record<string, string>>({});
  const [pairsDraft, setPairsDraft] = useState<Record<string, string>>({});
  const [orderDraft, setOrderDraft] = useState<string[]>([]);
  const [answerTextDraft, setAnswerTextDraft] = useState<string>('');
  const [reasonIdDraft, setReasonIdDraft] = useState<string>('');

  const savedFingerprint = useMemo(
    () => JSON.stringify(savedStructuredAnswer ?? null),
    [savedStructuredAnswer]
  );

  useEffect(() => {
    const saved = savedStructuredAnswer ?? null;

    if (prompt?.kind === 'step_fill') {
      const savedSteps =
        saved && saved.steps && typeof saved.steps === 'object' && !Array.isArray(saved.steps)
          ? (saved.steps as Record<string, unknown>)
          : {};
      const next: Record<string, string> = {};
      for (const s of prompt.steps) {
        const val = savedSteps[s.key];
        next[s.key] = typeof val === 'string' ? val : '';
      }
      setStepsDraft(next);
      return;
    }

    if (prompt?.kind === 'matching') {
      const savedPairs =
        saved && saved.pairs && typeof saved.pairs === 'object' && !Array.isArray(saved.pairs)
          ? (saved.pairs as Record<string, unknown>)
          : {};
      const next: Record<string, string> = {};
      for (const left of prompt.leftItems) {
        const val = savedPairs[left.id];
        next[left.id] = typeof val === 'string' ? val : '';
      }
      setPairsDraft(next);
      return;
    }

    if (prompt?.kind === 'ordering') {
      const validIds = prompt.items.map((i) => i.id);
      const validSet = new Set(validIds);
      const savedOrder =
        saved && Array.isArray(saved.order)
          ? saved.order.map((v) => String(v)).filter((id) => validSet.has(id))
          : [];
      const dedupedSaved = Array.from(new Set(savedOrder));
      const missing = validIds.filter((id) => !dedupedSaved.includes(id));
      setOrderDraft(dedupedSaved.length > 0 ? [...dedupedSaved, ...missing] : validIds);
      return;
    }

    if (prompt?.kind === 'answer_reason') {
      setAnswerTextDraft(typeof saved?.answerText === 'string' ? saved.answerText : '');
      setReasonIdDraft(typeof saved?.reasonId === 'string' ? saved.reasonId : '');
    }
  }, [question.id, prompt, savedFingerprint]);

  if (!prompt) {
    return null;
  }

  const isSaved = hasStructuredAnswerValue(savedStructuredAnswer);

  const feedbackBannerClass = showInstantFeedback
    ? revealedIsCorrect
      ? 'border-emerald-300 bg-emerald-50/70'
      : 'border-red-300 bg-red-50/70'
    : 'border-slate-200 bg-slate-50/60';

  // 1. STEP FILL WIDGET
  if (prompt.kind === 'step_fill') {
    const filledCount = prompt.steps.filter((s) => (stepsDraft[s.key] ?? '').trim().length > 0).length;
    const totalSteps = prompt.steps.length;
    const canSubmit = !disabled && filledCount > 0;

    const handleSubmitSteps = () => {
      if (!canSubmit) return;
      onActivity?.();
      const cleaned: Record<string, string> = {};
      for (const s of prompt.steps) {
        cleaned[s.key] = (stepsDraft[s.key] ?? '').trim();
      }
      onSubmitStructured({ steps: cleaned });
    };

    return (
      <div className={`mt-6 space-y-4 rounded-xl border p-4 sm:p-5 ${feedbackBannerClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800">
            <Layers className="h-4 w-4 text-[#0F4C81]" />
            <span>เติมคำตอบทีละขั้นตอน (รองรับเลขไทย ๐-๙)</span>
          </div>
          <span className="font-mono text-xs text-slate-600 tabular-nums">
            กรอกแล้ว {filledCount}/{totalSteps} ขั้น
          </span>
        </div>

        <div className="space-y-3">
          {prompt.steps.map((step, idx) => (
            <div
              key={step.key}
              className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:gap-3"
            >
              <div className="flex items-center gap-2 sm:min-w-[160px]">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 font-mono text-xs font-semibold text-slate-700">
                  {idx + 1}
                </span>
                <label
                  htmlFor={`step-${question.id}-${step.key}`}
                  className="text-sm font-medium text-slate-800"
                >
                  {step.label}
                </label>
              </div>
              <input
                id={`step-${question.id}-${step.key}`}
                type="text"
                inputMode={step.inputMode ?? 'text'}
                disabled={disabled}
                value={stepsDraft[step.key] ?? ''}
                onChange={(e) => {
                  onActivity?.();
                  const value = e.target.value;
                  setStepsDraft((prev) => ({ ...prev, [step.key]: value }));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && idx === totalSteps - 1) {
                    e.preventDefault();
                    handleSubmitSteps();
                  }
                }}
                placeholder={step.placeholder ?? 'พิมพ์คำตอบขั้นตอนนี้...'}
                className="min-h-[44px] flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-base text-slate-900 outline-none focus:border-[#0F4C81] disabled:bg-slate-100"
              />
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="text-xs text-slate-500">
            {isSaved ? (
              <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                บันทึกคำตอบครบขั้นตอนแล้ว (แก้ไขและกดบันทึกซ้ำได้)
              </span>
            ) : (
              <span>กรอกทุกขั้นตอนให้ครบ แล้วกดบันทึกคำตอบ</span>
            )}
          </div>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={handleSubmitSteps}
            className="min-h-[48px] w-full rounded-xl bg-[#0F4C81] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0B3A63] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
          >
            บันทึกคำตอบ
          </button>
        </div>
      </div>
    );
  }

  // 2. MATCHING WIDGET
  if (prompt.kind === 'matching') {
    const pairedCount = prompt.leftItems.filter((l) => (pairsDraft[l.id] ?? '').trim().length > 0).length;
    const totalPairs = prompt.leftItems.length;
    const usedRightIds = new Set(
      Object.values(pairsDraft).filter((v) => typeof v === 'string' && v.trim().length > 0)
    );
    const canSubmit = !disabled && pairedCount > 0;

    const handleSubmitPairs = () => {
      if (!canSubmit) return;
      onActivity?.();
      const cleaned: Record<string, string> = {};
      for (const left of prompt.leftItems) {
        const val = (pairsDraft[left.id] ?? '').trim();
        if (val) cleaned[left.id] = val;
      }
      onSubmitStructured({ pairs: cleaned });
    };

    return (
      <div className={`mt-6 space-y-4 rounded-xl border p-4 sm:p-5 ${feedbackBannerClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800">
            <Link2 className="h-4 w-4 text-[#0F4C81]" />
            <span>จับคู่รายการทางซ้ายกับคำตอบที่สอดคล้องกัน</span>
          </div>
          <span className="font-mono text-xs text-slate-600 tabular-nums">
            จับคู่แล้ว {pairedCount}/{totalPairs} คู่
          </span>
        </div>

        <div className="space-y-3">
          {prompt.leftItems.map((left, idx) => {
            const selectedRight = pairsDraft[left.id] ?? '';
            return (
              <div
                key={left.id}
                className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
              >
                <div className="flex items-center gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 font-mono text-xs font-semibold text-slate-700">
                    {idx + 1}
                  </span>
                  <label
                    htmlFor={`match-${question.id}-${left.id}`}
                    className="text-sm font-medium text-slate-900"
                  >
                    {left.label}
                  </label>
                </div>

                <select
                  id={`match-${question.id}-${left.id}`}
                  disabled={disabled}
                  value={selectedRight}
                  onChange={(e) => {
                    onActivity?.();
                    const nextVal = e.target.value;
                    setPairsDraft((prev) => ({ ...prev, [left.id]: nextVal }));
                  }}
                  className={`min-h-[44px] w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-[#0F4C81] disabled:bg-slate-100 sm:w-64 ${
                    selectedRight
                      ? 'border-[#0F4C81] bg-sky-50/50 font-medium text-slate-900'
                      : 'border-slate-300 bg-white text-slate-600'
                  }`}
                >
                  <option value="">-- เลือกคู่ที่ตรงกัน --</option>
                  {prompt.rightItems.map((right) => {
                    const usedElsewhere = usedRightIds.has(right.id) && selectedRight !== right.id;
                    return (
                      <option key={right.id} value={right.id}>
                        {right.label}
                        {usedElsewhere ? ' (ถูกเลือกแล้วในข้ออื่น)' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="text-xs text-slate-500">
            {isSaved ? (
              <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                บันทึกการจับคู่แล้ว
              </span>
            ) : (
              <span>เลือกคู่ให้ครบทุกรายการ แล้วกดบันทึกคำตอบ</span>
            )}
          </div>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={handleSubmitPairs}
            className="min-h-[48px] w-full rounded-xl bg-[#0F4C81] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0B3A63] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
          >
            บันทึกคำตอบ
          </button>
        </div>
      </div>
    );
  }

  // 3. ORDERING WIDGET
  if (prompt.kind === 'ordering') {
    const labelById = new Map(prompt.items.map((item) => [item.id, item.label]));
    const savedOrder =
      savedStructuredAnswer && Array.isArray(savedStructuredAnswer.order)
        ? savedStructuredAnswer.order.map((v) => String(v))
        : [];
    const matchesSavedOrder = savedOrder.length > 0 && areArraysEqual(orderDraft, savedOrder);

    const moveItem = (index: number, delta: -1 | 1) => {
      if (disabled) return;
      const target = index + delta;
      if (target < 0 || target >= orderDraft.length) return;
      onActivity?.();
      setOrderDraft((prev) => {
        const next = [...prev];
        const tmp = next[index];
        next[index] = next[target];
        next[target] = tmp;
        return next;
      });
    };

    const handleSubmitOrder = () => {
      if (disabled || orderDraft.length === 0) return;
      onActivity?.();
      onSubmitStructured({ order: [...orderDraft] });
    };

    return (
      <div className={`mt-6 space-y-4 rounded-xl border p-4 sm:p-5 ${feedbackBannerClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800">
            <ListOrdered className="h-4 w-4 text-[#0F4C81]" />
            <span>
              {prompt.directionLabel ?? 'กดปุ่มขึ้น/ลง เพื่อจัดลำดับให้ถูกต้อง (ลำดับที่ 1 อยู่ด้านบนสุด)'}
            </span>
          </div>
          <span className="font-mono text-xs text-slate-600 tabular-nums">
            ทั้งหมด {orderDraft.length} รายการ
          </span>
        </div>

        <div className="space-y-2.5" role="list" aria-label="รายการสำหรับจัดลำดับ">
          {orderDraft.map((id, idx) => (
            <div
              key={id}
              role="listitem"
              className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5"
            >
              <div className="flex items-center gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#0F4C81] font-mono text-xs font-semibold text-white tabular-nums">
                  {idx + 1}
                </span>
                <span className="text-sm font-medium text-slate-900 sm:text-base">
                  {labelById.get(id) ?? id}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={disabled || idx === 0}
                  onClick={() => moveItem(idx, -1)}
                  aria-label={`เลื่อนรายการที่ ${idx + 1} ขึ้น`}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={disabled || idx === orderDraft.length - 1}
                  onClick={() => moveItem(idx, 1)}
                  aria-label={`เลื่อนรายการที่ ${idx + 1} ลง`}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ArrowDown className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="text-xs text-slate-500">
            {matchesSavedOrder ? (
              <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                บันทึกลำดับปัจจุบันแล้ว
              </span>
            ) : (
              <span>จัดลำดับให้เรียบร้อย แล้วกดปุ่มบันทึกคำตอบ</span>
            )}
          </div>
          <button
            type="button"
            disabled={disabled || orderDraft.length === 0}
            onClick={handleSubmitOrder}
            className="min-h-[48px] w-full rounded-xl bg-[#0F4C81] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0B3A63] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
          >
            บันทึกคำตอบ
          </button>
        </div>
      </div>
    );
  }

  // 4. ANSWER + REASON WIDGET (Strictly no mid-question reveal between Part 1 and Part 2)
  const trimmedAnswer = answerTextDraft.trim();
  const hasAnswerPart = trimmedAnswer.length > 0;
  const hasReasonPart = reasonIdDraft.trim().length > 0;
  const canSubmitReason = !disabled && (hasAnswerPart || hasReasonPart);

  const handleSubmitAnswerReason = () => {
    if (!canSubmitReason) return;
    onActivity?.();
    onSubmitStructured({
      answerText: trimmedAnswer,
      reasonId: reasonIdDraft.trim(),
    });
  };

  return (
    <div className={`mt-6 space-y-5 rounded-xl border p-4 sm:p-5 ${feedbackBannerClass}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800">
          <MessageSquareText className="h-4 w-4 text-[#0F4C81]" />
          <span>ตอบคำถามพร้อมระบุเหตุผลประกอบ (ตรวจพร้อมกันหลังกดบันทึก)</span>
        </div>
        <span className="text-xs font-medium text-slate-600">
          {hasAnswerPart && hasReasonPart ? 'กรอกครบทั้ง 2 ส่วนแล้ว' : 'ต้องระบุทั้งคำตอบและเหตุผล'}
        </span>
      </div>

      {/* Part 1: Answer input */}
      <div className="space-y-2">
        <label
          htmlFor={`ar-answer-${question.id}`}
          className="block text-xs font-semibold text-slate-700"
        >
          {prompt.answerLabel ?? 'ส่วนที่ 1: คำตอบของคุณ'}
        </label>
        <input
          id={`ar-answer-${question.id}`}
          type="text"
          inputMode={prompt.answerInputMode ?? 'text'}
          disabled={disabled}
          value={answerTextDraft}
          onChange={(e) => {
            onActivity?.();
            setAnswerTextDraft(e.target.value);
          }}
          placeholder={prompt.answerPlaceholder ?? 'พิมพ์คำตอบของคุณ...'}
          className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-4 py-2 text-base text-slate-900 outline-none focus:border-[#0F4C81] disabled:bg-slate-100"
        />
      </div>

      {/* Part 2: Structured reason selector */}
      <div className="space-y-2">
        <div className="text-xs font-semibold text-slate-700">
          {prompt.reasonLabel ?? 'ส่วนที่ 2: เลือกเหตุผลที่รองรับคำตอบ'}
        </div>
        <div className="space-y-2" role="radiogroup" aria-label="เหตุผลประกอบคำตอบ">
          {prompt.reasonOptions.map((option, idx) => {
            const isSelected = reasonIdDraft === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={disabled}
                onClick={() => {
                  onActivity?.();
                  setReasonIdDraft(option.id);
                }}
                className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-4 py-2.5 text-left text-sm transition-colors ${
                  isSelected
                    ? 'border-[#0F4C81] bg-sky-50/80 font-medium text-slate-950'
                    : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold ${
                    isSelected
                      ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                      : 'border-slate-300 bg-white text-slate-500'
                  }`}
                >
                  {idx + 1}
                </span>
                <span className="leading-snug">{option.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="text-xs text-slate-500">
          {isSaved ? (
            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              บันทึกคำตอบและเหตุผลแล้ว
            </span>
          ) : !hasAnswerPart || !hasReasonPart ? (
            <span className="text-amber-700">
              แนะนำให้กรอกทั้งคำตอบและเลือกเหตุผลให้ครบก่อนกดบันทึก
            </span>
          ) : (
            <span>พร้อมส่งตรวจคำตอบพร้อมเหตุผล</span>
          )}
        </div>
        <button
          type="button"
          disabled={!canSubmitReason}
          onClick={handleSubmitAnswerReason}
          className="min-h-[48px] w-full rounded-xl bg-[#0F4C81] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0B3A63] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
        >
          บันทึกคำตอบ
        </button>
      </div>
    </div>
  );
};
