import React, { useEffect, useMemo, useState } from 'react';
import {
  ListOrdered,
  BookOpenText,
  Smile,
  ChevronRight,
  Eye,
  Lightbulb,
  CheckCircle2,
  AlertCircle,
  Languages,
} from 'lucide-react';
import type { SubjectKey } from '../types/exam';
import {
  EXPLANATION_MODE_OPTIONS,
  ExplanationDisplayMode,
  formatDetailedExplanation,
  formatGrade1Explanation,
  formatStepByStepExplanation,
  loadExplanationMode,
  loadShowStepTranslations,
  saveExplanationMode,
  saveShowStepTranslations,
  subscribeExplanationMode,
  subscribeShowStepTranslations,
} from '../lib/explanationFormatter';
import type { QuestionTranslationPack, StepTranslation } from '../lib/stepTranslator';
import { MathText } from './MathText';

interface ExplanationModeBoxProps {
  explanation: string;
  /** Original question text (and optional dialogue/passage) used to translate the prompt & steps */
  question?: string;
  subject?: SubjectKey;
  topic?: string;
  subtopic?: string;
  hint?: string;
  choices?: readonly string[];
  correctIndex?: number | null;
  acceptedAnswers?: readonly string[];
  keyVocab?: string;
  /** Unique key per question so progressive step reveal resets cleanly when switching questions */
  questionKey?: string;
  compact?: boolean;
}

const StepTranslationBlock: React.FC<{
  stepNumber: number;
  translation: StepTranslation;
  tone?: 'default' | 'warm';
}> = ({ stepNumber, translation, tone = 'default' }) => {
  const containerClass =
    tone === 'warm'
      ? 'mt-1.5 rounded-md border border-amber-200/80 bg-amber-50/70 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-950'
      : 'mt-1.5 rounded-md border border-sky-200/80 bg-sky-50/70 px-2.5 py-1.5 text-[11px] leading-relaxed text-sky-950';
  const labelClass =
    tone === 'warm' ? 'font-bold text-amber-900' : 'font-bold text-[#0F4C81]';

  return (
    <div className={containerClass}>
      <div className="flex items-start gap-1.5">
        <Languages className="mt-0.5 h-3 w-3 shrink-0 opacity-80" />
        <div className="min-w-0">
          <span className={labelClass}>คำแปลขั้นที่ {stepNumber}: </span>
          <span>{translation.plainThai}</span>
        </div>
      </div>
      {translation.vocabPairs.length > 0 && (
        <div className="mt-1 border-t border-black/5 pt-1 text-[10.5px] text-slate-700">
          <span className="font-semibold text-slate-800">แปลศัพท์สำคัญในขั้นนี้: </span>
          {translation.vocabPairs.map((pair, idx) => (
            <span key={`${pair.term}-${idx}`}>
              {idx > 0 ? ' · ' : ''}
              <strong className="font-semibold text-slate-900">{pair.term}</strong> = {pair.meaningTh}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

const QuestionTranslationBanner: React.FC<{ pack: QuestionTranslationPack }> = ({ pack }) => {
  if (!pack.questionTranslationTh && pack.choiceTranslations.length === 0) return null;

  return (
    <div className="space-y-2 rounded-lg border border-sky-200 bg-sky-50/60 px-3 py-2.5 text-xs text-slate-800">
      {pack.questionTranslationTh && (
        <div>
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#0F4C81]">
            <Languages className="h-3.5 w-3.5" />
            <span>คำแปลโจทย์เป็นภาษาไทย</span>
          </div>
          <p className="mt-1 whitespace-pre-line leading-relaxed text-slate-800">
            {pack.questionTranslationTh}
          </p>
        </div>
      )}

      {pack.questionVocabPairs.length > 0 && (
        <div className="border-t border-sky-200/70 pt-1.5 text-[11px] text-slate-700">
          <span className="font-semibold text-slate-900">คำศัพท์หลักในโจทย์: </span>
          {pack.questionVocabPairs.map((pair, idx) => (
            <span key={`${pair.term}-${idx}`}>
              {idx > 0 ? ' · ' : ''}
              <strong className="font-semibold text-slate-900">{pair.term}</strong> = {pair.meaningTh}
            </span>
          ))}
        </div>
      )}

      {pack.choiceTranslations.length > 0 && (
        <div className="border-t border-sky-200/70 pt-2">
          <div className="mb-1 text-[11px] font-bold text-slate-800">คำแปลตัวเลือก ก–ง</div>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {pack.choiceTranslations.map((ch) => (
              <div
                key={ch.label}
                className={`rounded-md border px-2 py-1 text-[11px] leading-snug ${
                  ch.isCorrect
                    ? 'border-emerald-300 bg-emerald-50/90 text-emerald-950'
                    : 'border-slate-200 bg-white/90 text-slate-700'
                }`}
              >
                <span className="font-bold">{ch.label}. </span>
                <span>{ch.translationTh}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const ExplanationModeBox: React.FC<ExplanationModeBoxProps> = ({
  explanation,
  question,
  subject,
  topic,
  subtopic,
  hint,
  choices,
  correctIndex,
  acceptedAnswers,
  keyVocab,
  questionKey,
  compact = false,
}) => {
  const [mode, setMode] = useState<ExplanationDisplayMode>(() => loadExplanationMode());
  const [showTranslations, setShowTranslations] = useState<boolean>(() =>
    loadShowStepTranslations()
  );
  const [progressiveOnly, setProgressiveOnly] = useState(false);
  const [visibleStepsCount, setVisibleStepsCount] = useState(1);

  useEffect(() => {
    const unsubMode = subscribeExplanationMode((nextMode) => {
      setMode(nextMode);
    });
    const unsubTrans = subscribeShowStepTranslations((enabled) => {
      setShowTranslations(enabled);
    });
    return () => {
      unsubMode();
      unsubTrans();
    };
  }, []);

  useEffect(() => {
    setVisibleStepsCount(1);
    setProgressiveOnly(false);
  }, [questionKey, explanation]);

  const input = useMemo(
    () => ({
      explanation,
      question,
      subject,
      topic,
      subtopic,
      hint,
      choices,
      correctIndex,
      acceptedAnswers,
      keyVocab,
    }),
    [
      explanation,
      question,
      subject,
      topic,
      subtopic,
      hint,
      choices,
      correctIndex,
      acceptedAnswers,
      keyVocab,
    ]
  );

  const stepData = useMemo(() => formatStepByStepExplanation(input), [input]);
  const detailedData = useMemo(() => formatDetailedExplanation(input), [input]);
  const grade1Data = useMemo(() => formatGrade1Explanation(input), [input]);

  const handleSelectMode = (next: ExplanationDisplayMode) => {
    setMode(next);
    saveExplanationMode(next);
  };

  const handleToggleTranslations = () => {
    const next = !showTranslations;
    setShowTranslations(next);
    saveShowStepTranslations(next);
  };

  const renderModeIcon = (m: ExplanationDisplayMode) => {
    if (m === 'step_by_step') return <ListOrdered className="h-3.5 w-3.5" />;
    if (m === 'detailed') return <BookOpenText className="h-3.5 w-3.5" />;
    return <Smile className="h-3.5 w-3.5" />;
  };

  const totalSteps = stepData.steps.length;
  const shownSteps = progressiveOnly
    ? stepData.steps.slice(0, Math.min(visibleStepsCount, totalSteps))
    : stepData.steps;

  return (
    <div
      className={`rounded-lg border border-slate-200 bg-white ${
        compact ? 'p-3' : 'p-3.5 sm:p-4'
      } space-y-3`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Mode selector + per-step translation toggle bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-700">รูปแบบคำอธิบายเฉลย</span>
          <button
            type="button"
            onClick={handleToggleTranslations}
            title="แสดงหรือซ่อนคำแปลภาษาไทยในทุกขั้นตอนของเฉลย"
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
              showTranslations
                ? 'border-sky-300 bg-sky-50 text-[#0F4C81]'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white'
            }`}
          >
            <Languages className="h-3 w-3" />
            <span>{showTranslations ? 'แปลทุกขั้น: เปิด' : 'แปลทุกขั้น: ปิด'}</span>
          </button>
        </div>
        <div
          className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-0.5"
          role="group"
          aria-label="เลือกรูปแบบคำอธิบายเฉลย"
        >
          {EXPLANATION_MODE_OPTIONS.map((opt) => {
            const active = mode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                title={opt.descriptionTh}
                onClick={() => handleSelectMode(opt.value)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? opt.value === 'grade1'
                      ? 'bg-amber-500 text-white'
                      : 'bg-[#0F4C81] text-white'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                {renderModeIcon(opt.value)}
                <span>{compact ? opt.shortLabelTh : opt.labelTh}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Question & Choice Translation Header (shown when translations ON and English content exists) */}
      {showTranslations && <QuestionTranslationBanner pack={stepData.questionTranslation} />}

      {/* ==================== 1. STEP-BY-STEP MODE ==================== */}
      {mode === 'step_by_step' && (
        <div className="space-y-2.5">
          {totalSteps > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                อธิบายทีละขั้นทั้งหมด <strong className="text-slate-800">{totalSteps} ขั้นตอน</strong>
                {showTranslations ? ' (พร้อมคำแปลทุกขั้น)' : ''}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (progressiveOnly) {
                    setProgressiveOnly(false);
                  } else {
                    setProgressiveOnly(true);
                    setVisibleStepsCount(1);
                  }
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-[#0F4C81] hover:bg-sky-50 whitespace-nowrap"
              >
                <Eye className="h-3 w-3" />
                {progressiveOnly ? 'แสดงครบทุกขั้น' : 'ฝึกเปิดทีละขั้น'}
              </button>
            </div>
          )}

          <ol className="space-y-2">
            {shownSteps.map((st) => (
              <li
                key={st.stepNumber}
                className="flex items-start gap-2.5 rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2.5"
              >
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#0F4C81] font-mono text-[11px] font-bold text-white tabular-nums">
                  {st.stepNumber}
                </span>
                <div className="min-w-0 flex-1 text-xs leading-relaxed text-slate-800 sm:text-sm">
                  <div className="font-semibold text-slate-900">
                    ขั้นที่ {st.stepNumber}: <MathText text={st.title} />
                  </div>
                  <p className="mt-0.5 text-slate-700">
                    <MathText text={st.body} />
                  </p>
                  {showTranslations && (
                    <StepTranslationBlock
                      stepNumber={st.stepNumber}
                      translation={st.translation}
                    />
                  )}
                </div>
              </li>
            ))}
          </ol>

          {progressiveOnly && visibleStepsCount < totalSteps && (
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setVisibleStepsCount((c) => Math.min(totalSteps, c + 1))}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
              >
                เปิดขั้นที่ {visibleStepsCount + 1} / {totalSteps}
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setProgressiveOnly(false)}
                className="inline-flex min-h-[34px] items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
              >
                เปิดทั้งหมด
              </button>
            </div>
          )}

          {(!progressiveOnly || visibleStepsCount >= totalSteps) && stepData.answerSummary && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs text-emerald-900">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                <span>
                  สรุปคำตอบที่ถูกต้อง: <MathText text={stepData.answerSummary} />
                </span>
              </div>
              {showTranslations && stepData.answerTranslationTh && (
                <div className="mt-1 pl-6 text-[11px] font-medium text-emerald-800">
                  คำแปลคำตอบ: ข้อ {stepData.answerTranslationTh}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================== 2. DETAILED MODE ==================== */}
      {mode === 'detailed' && (
        <div className="space-y-2.5 text-xs leading-relaxed text-slate-700 sm:text-sm">
          {detailedData.topicLine && (
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#0F4C81]">
              ขอบเขตเนื้อหา: {detailedData.topicLine}
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-slate-800">
            <div className="mb-1 text-xs font-bold text-slate-900">คำอธิบายเฉลยฉบับเต็ม</div>
            <p className="whitespace-pre-line">
              <MathText text={detailedData.fullExplanation} />
            </p>
          </div>

          {/* Step-by-step translation breakdown inside Detailed mode */}
          {showTranslations && detailedData.detailedSteps.length > 0 && (
            <div className="space-y-1.5 rounded-lg border border-sky-200/80 bg-white px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F4C81]">
                <Languages className="h-3.5 w-3.5" />
                <span>คำแปลและคำอธิบายประกอบทุกขั้นตอน</span>
              </div>
              <div className="space-y-1.5">
                {detailedData.detailedSteps.map((st) => (
                  <div
                    key={st.stepNumber}
                    className="rounded-md border border-slate-100 bg-slate-50/60 px-2.5 py-1.5 text-xs"
                  >
                    <div className="font-semibold text-slate-800">
                      ขั้นที่ {st.stepNumber}: <MathText text={st.body} />
                    </div>
                    <StepTranslationBlock
                      stepNumber={st.stepNumber}
                      translation={st.translation}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {detailedData.coreConcept && (
            <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50/60 px-3 py-2 text-xs text-sky-950">
              <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F4C81]" />
              <div>
                <span className="font-semibold">หลักการสำคัญ: </span>
                <MathText text={detailedData.coreConcept} />
              </div>
            </div>
          )}

          {detailedData.correctAnswerText && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-950">
              <div>
                <span className="font-semibold text-emerald-900">คำตอบที่ถูกต้อง: </span>
                <MathText text={detailedData.correctAnswerText} />
              </div>
              {showTranslations && detailedData.correctAnswerTranslationTh && (
                <div className="mt-1 text-[11px] font-medium text-emerald-800">
                  คำแปลคำตอบ: ข้อ {detailedData.correctAnswerTranslationTh}
                </div>
              )}
            </div>
          )}

          {detailedData.distractorNotes.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
              <div className="font-semibold text-slate-800">
                ตัวเลือกอื่นที่ไม่ใช่คำตอบ (ระวังจุดหลอก):
              </div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {detailedData.distractorNotes.map((item, idx) => (
                  <li key={idx}>
                    <MathText text={item} />
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
            <span>
              <strong className="text-slate-800">จุดระวังในห้องสอบ: </strong>
              {detailedData.examCautionTip}
            </span>
          </div>
        </div>
      )}

      {/* ==================== 3. GRADE 1 (KID-FRIENDLY) MODE ==================== */}
      {mode === 'grade1' && (
        <div className="space-y-2.5 rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-xs leading-relaxed text-slate-800 sm:text-sm">
          <div className="flex items-start gap-2 font-semibold text-amber-950">
            <Smile className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>
              <MathText text={grade1Data.storyIntro} />
            </span>
          </div>

          <ul className="space-y-2 pl-1">
            {grade1Data.easySteps.map((step) => (
              <li
                key={step.stepNumber}
                className="rounded-lg border border-amber-200/70 bg-white px-3 py-2 text-slate-800"
              >
                <div>
                  <MathText text={step.text} />
                </div>
                {showTranslations && (
                  <StepTranslationBlock
                    stepNumber={step.stepNumber}
                    translation={step.translation}
                    tone="warm"
                  />
                )}
              </li>
            ))}
          </ul>

          {grade1Data.answerBox && (
            <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 sm:text-sm">
              <div className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                <span>
                  <MathText text={grade1Data.answerBox} />
                </span>
              </div>
              {showTranslations && grade1Data.answerTranslationTh && (
                <div className="mt-1 pl-6 text-[11px] font-medium text-emerald-800">
                  แปลให้เข้าใจง่าย: ข้อ {grade1Data.answerTranslationTh}
                </div>
              )}
            </div>
          )}

          <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50/80 px-3 py-2 text-xs text-sky-950">
            <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F4C81]" />
            <span>{grade1Data.memoryTip}</span>
          </div>
        </div>
      )}
    </div>
  );
};
