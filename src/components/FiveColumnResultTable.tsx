import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  MinusCircle,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Clock,
} from 'lucide-react';
import { CHOICE_LABELS, ExamSession, Question, SUBJECT_MAP } from '../types/exam';
import {
  formatStructuredAnswerSummary,
  hasStructuredAnswerValue,
} from '../lib/ruleAnswerGrader';
import { formatMinutesSecondsTh, formatSeconds } from '../lib/storageEngine';
import { QuestionIllustration } from './QuestionIllustration';
import { EnglishAudioBar } from './EnglishAudioBar';
import { ExplanationModeBox } from './ExplanationModeBox';
import { MathText } from './MathText';

interface FiveColumnResultTableProps {
  session: ExamSession;
  questionMap: Map<string, Question>;
}

type FilterMode = 'all' | 'wrong' | 'correct' | 'unknown' | 'slow';

export const FiveColumnResultTable: React.FC<FiveColumnResultTableProps> = ({
  session,
  questionMap,
}) => {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const rows = useMemo(() => {
    return session.questionIds
      .map((qId, idx) => {
        const question = questionMap.get(qId);
        const attempt = session.attempts[qId];
        if (!question || !attempt) return null;
        const revealed = session.revealedAnswers?.[qId];
        const correctIndex =
          typeof revealed?.correctIndex === 'number'
            ? revealed.correctIndex
            : typeof question.correctIndex === 'number'
              ? question.correctIndex
              : null;
        const explanation = revealed?.explanation ?? question.explanation ?? '';
        const explanationDiagram =
          revealed?.explanation_illustration_data ?? question.explanation_illustration_data;
        const acceptedAnswers = revealed?.acceptedAnswers ?? question.acceptedAnswers;
        const targetSec = session.perQuestionTargetSec ?? question.recommendedSeconds;
        const isSlow = attempt.timeSpentSec > targetSec;
        const isUnansweredOrUnknown =
          Boolean(attempt.isUnknown) ||
          Boolean(attempt.skipped) ||
          (attempt.selectedIndex === null &&
            !attempt.textAnswer &&
            !hasStructuredAnswerValue(attempt.structuredAnswer));
        const status: 'correct' | 'wrong' | 'gray' = attempt.withdrawn
          ? attempt.withdrawn.effectiveRule === 'exclude_from_total'
            ? 'gray'
            : 'correct'
          : attempt.isCorrect
            ? 'correct'
            : isUnansweredOrUnknown
              ? 'gray'
              : 'wrong';

        return {
          index: idx + 1,
          question,
          attempt,
          correctIndex,
          explanation,
          explanationDiagram,
          acceptedAnswers,
          targetSec,
          isSlow,
          status,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
  }, [session, questionMap]);

  const filteredRows = useMemo(() => {
    if (filter === 'wrong') return rows.filter((r) => r.status === 'wrong');
    if (filter === 'correct') return rows.filter((r) => r.status === 'correct');
    if (filter === 'unknown') return rows.filter((r) => r.status === 'gray');
    if (filter === 'slow') return rows.filter((r) => r.isSlow);
    return rows;
  }, [rows, filter]);

  const correctCount = rows.filter((r) => r.status === 'correct').length;
  const wrongCount = rows.filter((r) => r.status === 'wrong').length;
  const grayCount = rows.filter((r) => r.status === 'gray').length;
  const slowCount = rows.filter((r) => r.isSlow).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            ตารางวิเคราะห์ผลสอบรายข้อ (5 คอลัมน์)
          </h3>
          <p className="text-xs text-slate-500">
            คลิกที่แต่ละแถวเพื่อดูเฉลยละเอียดทีละขั้นตอน · เวลาทำจริง{' '}
            <span className="font-mono tabular-nums">{formatMinutesSecondsTh(session.elapsedSec)}</span>
            {(session.pausedDurationSec ?? 0) > 0 && (
              <>
                {' · '}
                <span className="font-mono text-amber-800 tabular-nums">
                  พัก {formatMinutesSecondsTh(session.pausedDurationSec ?? 0)}
                </span>
              </>
            )}
            {' · '}
            <span className="font-medium text-emerald-700">ถูก {correctCount}</span>
            {' · '}
            <span className="font-medium text-red-600">ผิด {wrongCount}</span>
            {' · '}
            <span className="font-medium text-slate-500">ไม่ทราบ/ข้าม {grayCount}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
          {(
            [
              { key: 'all', label: `ทั้งหมด (${rows.length})` },
              { key: 'correct', label: `ถูกต้อง (${correctCount})` },
              { key: 'wrong', label: `ตอบผิด (${wrongCount})` },
              { key: 'unknown', label: `ไม่ทราบ/ข้าม (${grayCount})` },
              { key: 'slow', label: `เกินเวลา (${slowCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                filter === tab.key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {session.regradeHistory && session.regradeHistory.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-950">
          <div className="font-semibold text-amber-900">
            มีการปรับคะแนนย้อนหลังจากการถอนข้อสอบที่ผิดพลาด ({session.regradeHistory.length} รายการ)
          </div>
          <div className="mt-1 space-y-1">
            {session.regradeHistory.map((rec) => (
              <div key={rec.auditId} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-amber-900/90">
                <span className="font-mono font-semibold">{rec.questionId}</span>
                <span>
                  คะแนนเดิม {rec.originalScore}/{rec.originalTotalQuestions} ({rec.originalAccuracy}%) → คะแนนใหม่{' '}
                  <strong>
                    {rec.newScore}/{rec.newTotalQuestions} ({rec.newAccuracy}%)
                  </strong>
                </span>
                <span>· เหตุผล: {rec.reason}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[760px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="w-[110px] px-4 py-3">1. ข้อที่ / รหัส</th>
              <th className="px-4 py-3">2. คำถามและวิชา</th>
              <th className="w-[180px] px-4 py-3">3. คำตอบของคุณ</th>
              <th className="w-[180px] px-4 py-3">4. เฉลยที่ถูกต้อง</th>
              <th className="w-[140px] px-4 py-3 text-right">5. ผลลัพธ์ / เวลา</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500">
                  ไม่มีข้อสอบที่ตรงกับตัวกรองนี้
                </td>
              </tr>
            ) : (
              filteredRows.map(
                ({
                  index,
                  question,
                  attempt,
                  correctIndex,
                  explanation,
                  explanationDiagram,
                  acceptedAnswers,
                  targetSec,
                  isSlow,
                  status,
                }) => {
                  const isExpanded = expandedId === question.id;
                  const subjectMeta = SUBJECT_MAP[question.subject];

                  const userChoiceText = attempt.isUnknown
                    ? 'ไม่ทราบคำตอบ'
                    : attempt.skipped
                      ? 'ข้ามข้อ'
                      : attempt.textAnswer
                        ? attempt.textAnswer
                        : hasStructuredAnswerValue(attempt.structuredAnswer)
                          ? formatStructuredAnswerSummary(
                              attempt.structuredAnswer,
                              question.structuredPrompt
                            )
                          : attempt.selectedIndex !== null
                            ? `${CHOICE_LABELS[attempt.selectedIndex]}. ${question.choices[attempt.selectedIndex] ?? ''}`
                            : 'ไม่ได้ตอบ';

                  const correctChoiceText =
                    acceptedAnswers && acceptedAnswers.length > 0 && question.questionType && question.questionType !== 'mcq'
                      ? acceptedAnswers[0]
                      : correctIndex !== null
                        ? `${CHOICE_LABELS[correctIndex]}. ${question.choices[correctIndex] ?? ''}`
                        : 'ซ่อนเฉลย (ต้องส่งข้อสอบก่อน)';

                  return (
                    <React.Fragment key={question.id}>
                      <tr
                        onClick={() => setExpandedId(isExpanded ? null : question.id)}
                        className="cursor-pointer transition-colors hover:bg-slate-50"
                      >
                        <td className="px-4 py-3.5 align-top">
                          <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                            ข้อ {index}
                          </div>
                          <div className="font-mono text-xs text-slate-500">{question.code}</div>
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          <div className="flex items-center gap-1.5 text-xs text-slate-500">
                            <span className="font-medium text-slate-700">{subjectMeta.nameTh}</span>
                            <span aria-hidden="true">·</span>
                            <span>{question.topic}</span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-sm text-slate-900">
                            <MathText
                              text={question.question || '(กำลังโหลดเนื้อหาโจทย์...)'}
                            />
                          </p>
                          <div className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81]">
                            {isExpanded ? (
                              <>
                                ซ่อนคำอธิบาย <ChevronUp className="h-3.5 w-3.5" />
                              </>
                            ) : (
                              <>
                                ดูเฉลยละเอียด <ChevronDown className="h-3.5 w-3.5" />
                              </>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          <span
                            className={`text-sm ${
                              status === 'gray'
                                ? 'text-slate-500 italic'
                                : status === 'correct'
                                  ? 'font-medium text-emerald-700'
                                  : 'font-medium text-red-700'
                            }`}
                          >
                            <MathText text={userChoiceText} />
                          </span>
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          <span className="text-sm font-medium text-slate-900">
                            <MathText text={correctChoiceText} />
                          </span>
                        </td>

                        <td className="px-4 py-3.5 text-right align-top">
                          <div className="inline-flex items-center justify-end gap-1.5 text-xs font-semibold">
                            {attempt.withdrawn ? (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-amber-800 border border-amber-200">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {attempt.withdrawn.effectiveRule === 'exclude_from_total'
                                  ? 'ถอนข้อสอบ (ตัดออก)'
                                  : 'ถอนข้อสอบ (ให้คะแนน)'}
                              </span>
                            ) : status === 'correct' ? (
                              <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-emerald-700">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                ถูกต้อง
                              </span>
                            ) : status === 'wrong' ? (
                              <span className="inline-flex items-center gap-1 rounded bg-red-50 px-2 py-0.5 text-red-700">
                                <XCircle className="h-3.5 w-3.5" />
                                ตอบผิด
                              </span>
                            ) : attempt.isUnknown ? (
                              <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-slate-600">
                                <HelpCircle className="h-3.5 w-3.5" />
                                ไม่ทราบคำตอบ
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-slate-600">
                                <MinusCircle className="h-3.5 w-3.5" />
                                ข้ามข้อ
                              </span>
                            )}
                          </div>
                          <div
                            className={`mt-1 flex items-center justify-end gap-1 font-mono text-xs tabular-nums ${
                              isSlow ? 'font-semibold text-amber-700' : 'text-slate-500'
                            }`}
                          >
                            <Clock className="h-3.5 w-3.5" />
                            <span>
                              {attempt.timeSpentSec}s / {targetSec}s
                            </span>
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={5} className="px-6 py-4">
                            <div className="space-y-2 text-sm">
                              <p className="whitespace-pre-line font-medium text-slate-900">
                                <MathText text={question.question} />
                              </p>
                              {question.subject === 'english' && question.question && (
                                <div className="pt-1" onClick={(e) => e.stopPropagation()}>
                                  <EnglishAudioBar
                                    questionId={`review-${question.id}`}
                                    promptText={question.question}
                                    choices={question.choices}
                                    allowChoiceAudio
                                    compact
                                  />
                                </div>
                              )}
                              {question.illustration_type &&
                                question.illustration_type !== 'none' &&
                                question.illustration_data && (
                                  <div className="py-1">
                                    <QuestionIllustration
                                      type={question.illustration_type}
                                      data={question.illustration_data}
                                      compact
                                    />
                                  </div>
                                )}
                              {question.choices.some((c) => c.trim().length > 0) && (
                                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                                  {question.choices.map((ch, cIdx) => (
                                    <div
                                      key={cIdx}
                                      className={`rounded-lg border px-3 py-2 text-xs ${
                                        correctIndex !== null && cIdx === correctIndex
                                          ? 'border-emerald-300 bg-emerald-50 font-semibold text-emerald-900'
                                          : cIdx === attempt.selectedIndex
                                            ? 'border-red-300 bg-red-50 text-red-900'
                                            : 'border-slate-200 bg-white text-slate-700'
                                      }`}
                                    >
                                      {CHOICE_LABELS[cIdx]}. {ch}
                                    </div>
                                  ))}
                                </div>
                              )}
                              <div className="pt-2">
                                <ExplanationModeBox
                                  questionKey={`result-${question.id}`}
                                  question={question.question}
                                  explanation={explanation || 'ไม่พบคำอธิบายสำหรับชุดข้อสอบนี้'}
                                  subject={question.subject}
                                  topic={question.topic}
                                  subtopic={question.subtopic}
                                  hint={question.hint}
                                  choices={question.choices}
                                  correctIndex={correctIndex}
                                  acceptedAnswers={acceptedAnswers}
                                  compact
                                />
                              </div>
                              {explanationDiagram &&
                                question.illustration_type &&
                                question.illustration_type !== 'none' && (
                                  <div className="pt-2">
                                    <QuestionIllustration
                                      type={question.illustration_type}
                                      data={explanationDiagram}
                                      caption="แผนภาพประกอบคำอธิบายเฉลย"
                                      compact
                                    />
                                  </div>
                                )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                }
              )
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
