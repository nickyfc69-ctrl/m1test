import React from 'react';
import { Brain, CheckCircle2 } from 'lucide-react';
import type { ReasoningOption } from '../lib/reasoningChoice';

/**
 * "เลือกวิธีคิดก่อนดูเฉลย" panel — shared by practice mode (ExamRunner)
 * and Daily Pretest (DailyPretestGate). Never shows which method is
 * correct; correctness is only surfaced after the answer reveal.
 */
export const ReasoningChoicePanel: React.FC<{
  options: ReasoningOption[];
  selectedOptionId: string | null;
  onSelect: (option: ReasoningOption) => void;
  disabled?: boolean;
  /** Extra note under the title, e.g. lock warning in Daily Pretest. */
  note?: string;
  compact?: boolean;
}> = ({ options, selectedOptionId, onSelect, disabled = false, note, compact = false }) => {
  if (options.length === 0) return null;
  const picked = Boolean(selectedOptionId);
  return (
    <div
      className={`rounded-xl border border-violet-200 bg-violet-50/70 ${compact ? 'p-3' : 'p-4'}`}
      role="group"
      aria-label="เลือกวิธีคิดก่อนดูเฉลย"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Brain className="h-4 w-4 shrink-0 text-violet-700" />
        <span className="text-sm font-bold text-violet-950">เลือกวิธีคิดก่อนดูเฉลย</span>
        {picked && (
          <span className="inline-flex items-center gap-1 rounded bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-900">
            <CheckCircle2 className="h-3 w-3" />
            บันทึกวิธีคิดแล้ว
          </span>
        )}
      </div>
      <p className="mt-1 text-xs leading-relaxed text-violet-800">
        {note ??
          'ข้อไหนคือวิธีคิดที่ตรงกับที่คุณใช้ตอบข้อนี้? เลือกก่อนแล้วเฉลยจึงจะแสดง — ช่วยแยก “รู้จริง” ออกจาก “เดาถูก” ไม่หักคะแนน'}
      </p>
      <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
        {options.map((opt) => {
          const active = selectedOptionId === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => onSelect(opt)}
              className={`min-h-[44px] rounded-xl border px-3 py-2 text-left text-sm leading-snug transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                active
                  ? 'border-violet-600 bg-white font-semibold text-violet-950 ring-1 ring-violet-600'
                  : 'border-violet-200 bg-white/80 text-slate-800 hover:border-violet-400 hover:bg-white'
              }`}
            >
              {opt.text}
            </button>
          );
        })}
      </div>
    </div>
  );
};

/** Summary strip: รู้จริง / เดาถูก / ผิด + วิธีคิดถูก (shown after reveal). */
export const ReasoningSummaryStrip: React.FC<{
  total: number;
  known: number;
  guessed: number;
  wrong: number;
  methodCorrect: number;
}> = ({ total, known, guessed, wrong, methodCorrect }) => {
  if (total <= 0) return null;
  return (
    <div className="rounded-xl border border-violet-200 bg-violet-50/70 p-4">
      <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-violet-950">
        <Brain className="h-4 w-4 text-violet-700" />
        สรุปวิธีคิดก่อนดูเฉลย ({total} ข้อ)
        <span className="text-xs font-semibold text-violet-800">
          วิธีคิดถูก {methodCorrect}/{total} ข้อ
        </span>
      </div>
      <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg border border-emerald-200 bg-white px-2 py-2">
          <div className="font-mono text-lg font-bold text-emerald-700 tabular-nums">{known}</div>
          <div className="text-[11px] font-semibold text-slate-600">รู้จริง</div>
        </div>
        <div className="rounded-lg border border-amber-200 bg-white px-2 py-2">
          <div className="font-mono text-lg font-bold text-amber-700 tabular-nums">{guessed}</div>
          <div className="text-[11px] font-semibold text-slate-600">เดาถูก</div>
        </div>
        <div className="rounded-lg border border-red-200 bg-white px-2 py-2">
          <div className="font-mono text-lg font-bold text-red-700 tabular-nums">{wrong}</div>
          <div className="text-[11px] font-semibold text-slate-600">ผิด</div>
        </div>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-violet-800">
        “เดาถูก” คือข้อที่ตอบถูกแต่วิธีคิดยังไม่ตรง — เป็นข้อที่ควรทบทวนก่อนสอบจริงมากที่สุด
      </p>
    </div>
  );
};
