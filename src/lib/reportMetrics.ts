import type { ExamSession, QuestionAttempt, SubjectKey } from '../types/exam.ts';
import { getBangkokDateKey, getBangkokWindowDateRange } from './dateUtils.ts';
import { hasStructuredAnswerValue } from './ruleAnswerGrader.ts';

export type ReportTimeframeKey = 'daily' | 'weekly' | 'monthly';

export function inferSubjectFromQuestionId(questionId: string): SubjectKey | null {
  const upper = String(questionId || '').toUpperCase();
  if (/(^|[-_])(MATH|MTH)([-_]|$)/.test(upper) || upper.startsWith('MATH')) return 'math';
  if (/(^|[-_])(SCI|SCIENCE)([-_]|$)/.test(upper) || upper.startsWith('SCI')) return 'science';
  if (/(^|[-_])(ENG|ENGLISH)([-_]|$)/.test(upper) || upper.startsWith('ENG')) return 'english';
  if (/(^|[-_])(THAI|THA)([-_]|$)/.test(upper) || upper.startsWith('THAI')) return 'thai';
  if (/(^|[-_])(SOC|SOCIAL)([-_]|$)/.test(upper) || upper.startsWith('SOC')) return 'social';
  if (/(^|[-_])(APT|APTITUDE|IQ)([-_]|$)/.test(upper) || upper.startsWith('APT')) return 'aptitude';
  return null;
}

export interface SessionAttemptBreakdown {
  totalQuestions: number;
  answeredDirect: number;
  unknownCount: number;
  attemptedCount: number;
  unansweredCount: number;
  correctCount: number;
  wrongCount: number;
}

export function isAttemptAnsweredDirect(att: QuestionAttempt | undefined | null): boolean {
  if (!att) return false;
  if (att.selectedIndex !== null && att.selectedIndex !== undefined) return true;
  if (typeof att.textAnswer === 'string' && att.textAnswer.trim().length > 0) return true;
  if (hasStructuredAnswerValue(att.structuredAnswer)) return true;
  return false;
}

export function isAttemptCounted(att: QuestionAttempt | undefined | null): boolean {
  if (!att) return false;
  return isAttemptAnsweredDirect(att) || Boolean(att.isUnknown);
}

/**
 * Breaks down a single ExamSession into exact, non-overlapping counts.
 * Guarantees a 0-answer session yields attemptedCount === 0.
 */
export function summarizeSessionAttempts(session: ExamSession): SessionAttemptBreakdown {
  const qIds = Array.isArray(session.questionIds) ? session.questionIds : [];
  const attemptsMap = session.attempts ?? {};

  let excludedWithdrawn = 0;
  let answeredDirect = 0;
  let unknownCount = 0;
  let correctCount = 0;

  for (const qId of qIds) {
    const att = attemptsMap[qId];
    if (!att) continue;
    if (att.withdrawn?.effectiveRule === 'exclude_from_total') {
      excludedWithdrawn += 1;
      continue;
    }
    if (att.withdrawn && att.isCorrect === true) {
      answeredDirect += 1;
      correctCount += 1;
      continue;
    }
    if (isAttemptAnsweredDirect(att)) {
      answeredDirect += 1;
      if (att.isCorrect === true) correctCount += 1;
    } else if (att.isUnknown) {
      unknownCount += 1;
    }
  }

  const baseTotal = qIds.length > 0 ? Math.max(0, qIds.length - excludedWithdrawn) : Number(session.totalQuestions) || 0;
  const totalQuestions = Math.max(baseTotal, Number(session.totalQuestions) || 0);
  const attemptedCount = answeredDirect + unknownCount;
  const unansweredCount = Math.max(0, totalQuestions - attemptedCount);
  const wrongCount = Math.max(0, attemptedCount - correctCount);

  return {
    totalQuestions,
    answeredDirect,
    unknownCount,
    attemptedCount,
    unansweredCount,
    correctCount,
    wrongCount,
  };
}

export interface TimeframeReportMetrics {
  timeframe: ReportTimeframeKey;
  windowDays: number;
  startYmd: string;
  endYmd: string;
  sessionCount: number;
  totalQuestions: number;
  attempts: number;
  answeredDirect: number;
  unknownCount: number;
  unansweredCount: number;
  correct: number;
  wrong: number;
  /** null when attempts === 0 so "no data" is never disguised as 0% */
  accuracy: number | null;
  /** null when attempts === 0 */
  avgTimeSec: number | null;
  totalSec: number;
  activeDays: number;
  consistencyPct: number;
  improvementDelta: number | null;
  trendPoints: Array<{
    label: string;
    ความแม่นยำ: number;
    เวลาเฉลี่ย: number;
  }>;
  filteredSessions: ExamSession[];
}

/**
 * Unified completed-exam timeframe aggregation shared by Student Dashboard,
 * Parent Dashboard, and PDF Report Export using Asia/Bangkok calendar days.
 */
export function computeTimeframeReport(
  history: ExamSession[],
  timeframe: ReportTimeframeKey,
  now: Date = new Date()
): TimeframeReportMetrics {
  const windowDays = timeframe === 'daily' ? 1 : timeframe === 'weekly' ? 7 : 30;
  const { startYmd, endYmd } = getBangkokWindowDateRange(windowDays, now);

  const completedHistory = (Array.isArray(history) ? history : []).filter(
    (h) => h && h.status === 'completed'
  );

  const filteredSessions = completedHistory.filter((h) => {
    const ts = h.completedAt ?? h.updatedAt;
    if (!ts) return false;
    const dateKey = getBangkokDateKey(ts);
    return dateKey >= startYmd && dateKey <= endYmd;
  });

  let totalQuestions = 0;
  let attempts = 0;
  let answeredDirect = 0;
  let unknownCount = 0;
  let unansweredCount = 0;
  let correct = 0;
  let wrong = 0;
  let totalSec = 0;
  const activeDaySet = new Set<string>();

  for (const s of filteredSessions) {
    const bd = summarizeSessionAttempts(s);
    totalQuestions += bd.totalQuestions;
    attempts += bd.attemptedCount;
    answeredDirect += bd.answeredDirect;
    unknownCount += bd.unknownCount;
    unansweredCount += bd.unansweredCount;
    correct += bd.correctCount;
    wrong += bd.wrongCount;
    totalSec += Math.max(0, Number(s.elapsedSec) || 0);

    // Only count an active study day when the student actually attempted >= 1 question
    if (bd.attemptedCount > 0) {
      const ts = s.completedAt ?? s.updatedAt;
      if (ts) activeDaySet.add(getBangkokDateKey(ts));
    }
  }

  const trendSource = [
    ...(filteredSessions.length >= 2 ? filteredSessions : completedHistory),
  ].reverse();

  let improvementDelta: number | null = null;
  if (trendSource.length >= 2) {
    const mid = Math.floor(trendSource.length / 2);
    const earlyAvg =
      trendSource.slice(0, mid).reduce((acc, s) => acc + s.accuracy, 0) / Math.max(1, mid);
    const recentAvg =
      trendSource.slice(mid).reduce((acc, s) => acc + s.accuracy, 0) /
      Math.max(1, trendSource.length - mid);
    improvementDelta = Math.round((recentAvg - earlyAvg) * 10) / 10;
  }

  const trendPoints = trendSource.slice(-14).map((s, idx) => {
    const ts = s.completedAt ?? s.updatedAt;
    const bkkKey = ts ? getBangkokDateKey(ts) : '';
    const bd = summarizeSessionAttempts(s);
    return {
      label: bkkKey ? bkkKey.slice(5, 10) : `#${idx + 1}`,
      ความแม่นยำ: s.accuracy,
      เวลาเฉลี่ย:
        bd.attemptedCount > 0
          ? Math.round(Math.max(0, s.elapsedSec) / bd.attemptedCount)
          : s.totalQuestions > 0
            ? Math.round(Math.max(0, s.elapsedSec) / s.totalQuestions)
            : 0,
    };
  });

  return {
    timeframe,
    windowDays,
    startYmd,
    endYmd,
    sessionCount: filteredSessions.length,
    totalQuestions,
    attempts,
    answeredDirect,
    unknownCount,
    unansweredCount,
    correct,
    wrong,
    accuracy: attempts > 0 ? Math.round((correct / attempts) * 1000) / 10 : null,
    avgTimeSec: attempts > 0 ? Math.round((totalSec / attempts) * 10) / 10 : null,
    totalSec,
    activeDays: activeDaySet.size,
    consistencyPct: Math.min(100, Math.round((activeDaySet.size / windowDays) * 100)),
    improvementDelta,
    trendPoints,
    filteredSessions,
  };
}
