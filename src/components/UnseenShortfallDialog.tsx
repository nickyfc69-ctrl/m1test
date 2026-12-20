import React, { useEffect } from 'react';
import { AlertTriangle, RefreshCw, Sparkles } from 'lucide-react';
import { UnseenShortfallProposal } from '../types/exam';

interface UnseenShortfallDialogProps {
  open: boolean;
  proposal: UnseenShortfallProposal | null;
  examTitle: string;
  isLoading?: boolean;
  onChooseUnseenOnly: () => void;
  onChooseIncludeRepeats: () => void;
  onCancel: () => void;
}

/**
 * WP-03: Explicit user confirmation dialog when unseen eligible questions are fewer than requested.
 * Strictly follows SPEC.md (P2-ATTEMPT):
 * - NEVER silently repeats seen questions or silently changes question count.
 * - Clearly separates Standard Exam policy (recommend unseen-only) vs Practice policy (offer review repeats).
 * - Handles both partial shortfall (0 < unseen < requested) and zero unseen (unseen === 0).
 */
export const UnseenShortfallDialog: React.FC<UnseenShortfallDialogProps> = ({
  open,
  proposal,
  examTitle,
  isLoading = false,
  onChooseUnseenOnly,
  onChooseIncludeRepeats,
  onCancel,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoading) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isLoading, onCancel]);

  if (!open || !proposal) return null;

  const isZeroUnseen = proposal.unseenAvailable === 0;
  const maxWithRepeats = Math.min(proposal.requested, proposal.totalEligible);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unseen-shortfall-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isLoading) onCancel();
      }}
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <h3
              id="unseen-shortfall-dialog-title"
              className="text-base font-semibold text-slate-900"
            >
              {isZeroUnseen
                ? 'ไม่มีข้อสอบใหม่คงเหลือในเงื่อนไขนี้'
                : 'ข้อสอบใหม่ที่ผ่านเกณฑ์มีไม่ครบตามจำนวนที่ขอ'}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">{examTitle}</p>
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-700 space-y-1.5">
          <div className="flex items-center justify-between">
            <span>จำนวนข้อสอบที่ขอ:</span>
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {proposal.requested} ข้อ
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>ข้อสอบใหม่ที่ยังไม่เคยทำ (ผ่านเกณฑ์ QC):</span>
            <span
              className={`font-mono font-semibold tabular-nums ${
                isZeroUnseen ? 'text-red-700' : 'text-[#0F4C81]'
              }`}
            >
              {proposal.unseenAvailable} ข้อ
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>ข้อสอบที่เปิดใช้งานทั้งหมดในเงื่อนไขนี้:</span>
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {proposal.totalEligible} ข้อ
            </span>
          </div>
          <div className="border-t border-slate-200 pt-2 text-[11px] text-slate-600">
            กติกาการกระจายชุดข้อสอบ: {proposal.distributionRule}
          </div>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-slate-600">
          {proposal.isSecureExam ? (
            isZeroUnseen ? (
              <>
                โหมดสอบมาตรฐานจะไม่นำข้อสอบเดิมมาปลอมเป็นข้อสอบใหม่โดยไม่แจ้งล่วงหน้า
                คุณสามารถยกเลิกเพื่อเปลี่ยนวิชา/ระดับความยาก หรือเลือกทำเป็นชุดทบทวนข้อเดิมโดยระบบจะระบุไว้ชัดเจน
              </>
            ) : (
              <>
                โหมดสอบมาตรฐานแนะนำให้ทำเฉพาะข้อสอบใหม่ ({proposal.unseenAvailable} ข้อ)
                เพื่อรักษาความเที่ยงตรงของคะแนนสอบ (ระบบจะปรับเวลาตามสัดส่วนให้อัตโนมัติ)
                หรือไม่เช่นนั้นสามารถเลือกเติมข้อทบทวนเดิมโดยระบุสถานะไว้ชัดเจน
              </>
            )
          ) : isZeroUnseen ? (
            <>
              คุณฝึกทำข้อสอบใหม่ที่ผ่านเกณฑ์ในเงื่อนไขนี้ครบหมดแล้ว ระบบไม่ลดเกณฑ์คุณภาพข้อสอบ
              แนะนำให้ทำเป็นชุดทบทวนข้อเดิม หรือเปลี่ยนวิชา/ระดับความยากเพื่อเจอโจทย์ใหม่
            </>
          ) : (
            <>
              โหมดฝึกทำจะไม่นำข้อเดิมมาแทรกโดยไม่แจ้งล่วงหน้า คุณสามารถเลือกฝึกเฉพาะข้อสอบใหม่ (
              {proposal.unseenAvailable} ข้อ) หรือรวมข้อสอบใหม่คู่กับข้อทบทวนเดิมได้
            </>
          )}
        </p>

        <div className="mt-5 flex flex-col gap-2">
          {/* Standard Exam recommends unseen-only first when available */}
          {proposal.canUseUnseenOnly && (
            <button
              type="button"
              disabled={isLoading}
              onClick={onChooseUnseenOnly}
              className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-50 ${
                proposal.isSecureExam
                  ? 'bg-[#0F4C81] text-white hover:bg-[#0B3A63]'
                  : 'border border-[#0F4C81] bg-sky-50 text-[#0F4C81] hover:bg-sky-100'
              }`}
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              <span>
                ทำเฉพาะข้อสอบใหม่ที่มี ({proposal.unseenAvailable} ข้อ · ไม่มีข้อซ้ำ)
              </span>
            </button>
          )}

          {proposal.canIncludeRepeats && (
            <button
              type="button"
              disabled={isLoading}
              onClick={onChooseIncludeRepeats}
              className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-50 ${
                !proposal.isSecureExam || isZeroUnseen
                  ? 'bg-[#0F4C81] text-white hover:bg-[#0B3A63]'
                  : 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
              }`}
            >
              <RefreshCw className="h-4 w-4 shrink-0" />
              <span>
                {isZeroUnseen
                  ? `ทำชุดทบทวนข้อเดิม (${maxWithRepeats} ข้อ · ระบุชัดว่าไม่ใช่ข้อใหม่)`
                  : `ใช้ข้อใหม่ ${proposal.unseenAvailable} ข้อ + ทบทวนข้อเดิม ${proposal.repeatedNeeded} ข้อ (รวม ${maxWithRepeats} ข้อ)`}
              </span>
            </button>
          )}

          <button
            type="button"
            disabled={isLoading}
            onClick={onCancel}
            className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            ยกเลิก (เปลี่ยนวิชา / ระดับความยาก / จำนวนข้อ)
          </button>
        </div>
      </div>
    </div>
  );
};
