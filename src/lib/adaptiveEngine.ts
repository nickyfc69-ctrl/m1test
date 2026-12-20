import {
  AppDatabase,
  DIFFICULTY_ORDER,
  DailyPretestState,
  Difficulty,
  ErrorCauseKey,
  ExamSession,
  Question,
  SR_INTERVALS_DAYS,
  SUBJECTS,
  SUBJECT_MAP,
  SubjectKey,
  TargetSchool,
  WrongAnswerEntry,
} from '../types/exam';

import {
  addDaysToYmd,
  daysBetweenYmd,
  getBangkokDateKey,
} from './dateUtils';
import {
  inferSubjectFromQuestionId,
  isAttemptCounted,
  summarizeSessionAttempts,
} from './reportMetrics';
import { classifyAttemptEvidence } from './ruleAnswerGrader';

export function getLocalDateKey(date: Date = new Date()): string {
  return getBangkokDateKey(date);
}

export function addDaysIso(baseIso: string, days: number): string {
  const dt = new Date(baseIso);
  if (Number.isNaN(dt.getTime())) {
    const fallback = new Date();
    fallback.setDate(fallback.getDate() + days);
    return fallback.toISOString();
  }
  dt.setDate(dt.getDate() + days);
  return dt.toISOString();
}

export function daysBetweenDates(fromYmd: string, toYmd: string): number {
  return daysBetweenYmd(fromYmd, toYmd);
}

export { addDaysToYmd };

/* ==================== SPACED REPETITION (1, 3, 7, 14, 30 DAYS) ==================== */

export function normalizeWrongEntry(entry: WrongAnswerEntry): Required<WrongAnswerEntry> {
  const stage =
    typeof entry.reviewStage === 'number'
      ? Math.max(0, Math.min(5, entry.reviewStage))
      : entry.mastered
        ? 5
        : 0;
  const nextReviewAt =
    entry.mastered || stage >= 5
      ? null
      : entry.nextReviewAt ?? addDaysIso(entry.lastWrongAt, SR_INTERVALS_DAYS[stage] ?? 1);
  return {
    ...entry,
    reviewStage: stage,
    nextReviewAt,
    lastReviewedAt: entry.lastReviewedAt ?? entry.lastWrongAt,
    correctStreak: entry.correctStreak ?? 0,
    repeatMistakeCount: entry.repeatMistakeCount ?? Math.max(0, entry.wrongCount - 1),
    entryReason: entry.entryReason ?? 'wrong',
    studentErrorCause: entry.studentErrorCause ?? null,
    inferredErrorCause: entry.inferredErrorCause ?? null,
    selfUnderstoodAt: entry.selfUnderstoodAt ?? null,
    verifiedPassCount: entry.verifiedPassCount ?? (entry.mastered ? 1 : 0),
    lastVerifiedPassAt: entry.lastVerifiedPassAt ?? (entry.mastered ? entry.masteredAt : null),
  };
}

export function applySpacedRepetitionResult(
  existing: WrongAnswerEntry | undefined,
  questionId: string,
  selectedIndex: number,
  isCorrect: boolean,
  nowIso: string = new Date().toISOString(),
  meta?: {
    isUnknown?: boolean;
    inferredErrorCause?: ErrorCauseKey | null;
    wasIndependentCorrect?: boolean;
  }
): WrongAnswerEntry | null {
  if (!isCorrect) {
    // Wrong or "ไม่รู้" answer: enter or reset to Stage 0 (1-day interval), reschedule automatically
    const prev = existing ? normalizeWrongEntry(existing) : null;
    const entryReason: 'wrong' | 'unknown' = meta?.isUnknown ? 'unknown' : 'wrong';
    return {
      questionId,
      wrongCount: (prev?.wrongCount ?? 0) + 1,
      lastWrongAt: nowIso,
      lastSelectedIndex: selectedIndex,
      mastered: false,
      masteredAt: null,
      note: prev?.note ?? '',
      reviewStage: 0,
      nextReviewAt: addDaysIso(nowIso, SR_INTERVALS_DAYS[0]),
      lastReviewedAt: nowIso,
      correctStreak: 0,
      repeatMistakeCount: prev ? prev.repeatMistakeCount + 1 : 0,
      entryReason,
      studentErrorCause: prev?.studentErrorCause ?? null,
      inferredErrorCause: meta?.inferredErrorCause ?? prev?.inferredErrorCause ?? null,
      selfUnderstoodAt: null,
      verifiedPassCount: prev?.verifiedPassCount ?? 0,
      lastVerifiedPassAt: prev?.lastVerifiedPassAt ?? null,
    };
  }

  // Correct answer for a question already tracked in wrongBook: advance interval 1 -> 3 -> 7 -> 14 -> 30 -> mastered
  if (!existing) return null;
  const prev = normalizeWrongEntry(existing);
  const countsAsVerifiedPass = meta?.wasIndependentCorrect !== false;
  const nextStage = countsAsVerifiedPass ? Math.min(5, prev.reviewStage + 1) : prev.reviewStage;
  const isNowMastered = nextStage >= SR_INTERVALS_DAYS.length;

  return {
    ...prev,
    reviewStage: nextStage,
    mastered: isNowMastered,
    masteredAt: isNowMastered ? nowIso : null,
    lastReviewedAt: nowIso,
    nextReviewAt: isNowMastered ? null : addDaysIso(nowIso, SR_INTERVALS_DAYS[nextStage]),
    correctStreak: countsAsVerifiedPass ? prev.correctStreak + 1 : prev.correctStreak,
    verifiedPassCount: countsAsVerifiedPass
      ? (prev.verifiedPassCount ?? 0) + 1
      : (prev.verifiedPassCount ?? 0),
    lastVerifiedPassAt: countsAsVerifiedPass ? nowIso : prev.lastVerifiedPassAt,
  };
}

export function getDueReviewEntries(
  wrongBook: Record<string, WrongAnswerEntry>,
  now: Date = new Date()
): Required<WrongAnswerEntry>[] {
  const nowMs = now.getTime();
  return Object.values(wrongBook)
    .map(normalizeWrongEntry)
    .filter((e) => !e.mastered && (!e.nextReviewAt || new Date(e.nextReviewAt).getTime() <= nowMs))
    .sort((a, b) => {
      if (b.repeatMistakeCount !== a.repeatMistakeCount) {
        return b.repeatMistakeCount - a.repeatMistakeCount;
      }
      return (a.nextReviewAt ?? '').localeCompare(b.nextReviewAt ?? '');
    });
}

export function getStageIntervalLabel(stage: number | undefined, mastered: boolean): string {
  if (mastered || (stage ?? 0) >= SR_INTERVALS_DAYS.length) return 'เชี่ยวชาญแล้ว (Mastered)';
  const idx = Math.max(0, Math.min(SR_INTERVALS_DAYS.length - 1, stage ?? 0));
  return `รอบทบทวนขั้นที่ ${idx + 1}/5 (${SR_INTERVALS_DAYS[idx]} วัน)`;
}

/* ==================== DAILY PRETEST ENGINE ==================== */

export function buildDailyPretestQuestions(
  db: AppDatabase,
  requestedCount: number = db.dailyPretest.defaultCount
): Question[] {
  const count = Math.max(6, Math.min(100, Math.round(requestedCount)));
  const activePool = db.questions.filter(
    (q) => q.active && (q.reviewStatus ?? 'approved') === 'approved'
  );
  if (activePool.length === 0) return [];

  const attemptedIds = new Set<string>();
  for (const s of db.history) {
    for (const qId of s.questionIds) {
      if (s.attempts[qId]?.selectedIndex !== null) attemptedIds.add(qId);
    }
  }
  const dueWrongIds = new Set(getDueReviewEntries(db.wrongBook).map((e) => e.questionId));

  // Deterministic priority score: due wrong > unseen > older seen, with day-seed tiebreaker
  const todaySeed = getLocalDateKey()
    .split('-')
    .reduce((acc, part) => acc * 31 + Number(part), 7);

  const rankQuestion = (q: Question, idx: number): number => {
    let priority = 0;
    if (dueWrongIds.has(q.id)) priority += 100;
    if (!attemptedIds.has(q.id)) priority += 50;
    const hash = ((idx + 1) * 2654435761 + todaySeed) % 1000;
    return priority * 1000 + hash;
  };

  const selected: Question[] = [];
  const pickedIds = new Set<string>();

  // Guarantee at least floor(count / 6) per subject across all 6 subjects (default 6 = 1 per subject)
  const basePerSubject = Math.max(1, Math.floor(count / SUBJECTS.length));
  for (const subj of SUBJECTS) {
    const subjCandidates = activePool
      .filter((q) => q.subject === subj.key)
      .map((q, idx) => ({ q, score: rankQuestion(q, idx) }))
      .sort((a, b) => b.score - a.score);

    for (const item of subjCandidates.slice(0, basePerSubject)) {
      if (selected.length < count && !pickedIds.has(item.q.id)) {
        selected.push(item.q);
        pickedIds.add(item.q.id);
      }
    }
  }

  // Fill remaining slots proportionally across all subjects
  if (selected.length < count) {
    const leftovers = activePool
      .filter((q) => !pickedIds.has(q.id))
      .map((q, idx) => ({ q, score: rankQuestion(q, idx) }))
      .sort((a, b) => b.score - a.score);
    for (const item of leftovers) {
      if (selected.length >= count) break;
      selected.push(item.q);
      pickedIds.add(item.q.id);
    }
  }

  return selected;
}

export function recordDailyPretestCompletion(
  current: DailyPretestState,
  session: ExamSession,
  todayYmd: string = getLocalDateKey()
): DailyPretestState {
  // P1-DATE / P1-DATA: Opening or submitting a 0-answer session must NOT increment streak
  const breakdown = summarizeSessionAttempts(session);
  if (breakdown.attemptedCount <= 0) {
    return current;
  }

  const newRec = {
    date: todayYmd,
    sessionId: session.id,
    questionCount: breakdown.attemptedCount,
    score: session.score,
    accuracy: session.accuracy,
    completedAt: session.completedAt ?? new Date().toISOString(),
  };

  const existingDates = new Set(current.records.map((r) => r.date));
  const records = [newRec, ...current.records.filter((r) => r.sessionId !== session.id)].slice(
    0,
    180
  );

  let nextStreak = current.currentStreak;
  if (!existingDates.has(todayYmd)) {
    if (!current.lastCompletedDate) {
      nextStreak = 1;
    } else {
      const gap = daysBetweenDates(current.lastCompletedDate, todayYmd);
      if (gap === 1) nextStreak = current.currentStreak + 1;
      else if (gap === 0) nextStreak = Math.max(1, current.currentStreak);
      else nextStreak = 1;
    }
  } else {
    nextStreak = Math.max(1, current.currentStreak);
  }

  return {
    ...current,
    currentStreak: nextStreak,
    longestStreak: Math.max(current.longestStreak, nextStreak),
    lastCompletedDate: todayYmd,
    records,
  };
}

/* ==================== DETERMINISTIC ADAPTIVE LEARNING ENGINE ==================== */

export interface DifficultyPerformance {
  difficulty: Difficulty;
  attempted: number;
  correct: number;
  accuracy: number;
  avgTimeSec: number;
}

export interface AdaptiveTopicPriority {
  subject: SubjectKey;
  topic: string;
  attempted: number;
  accuracy: number;
  avgTimeSec: number;
  recommendedSec: number;
  timeRatio: number;
  recommendedDifficulty: Difficulty;
  priorityScore: number; // Higher = more urgent to practice
  reason: string;
  questionIds: string[];
}

export interface AdaptiveProfile {
  byDifficulty: DifficultyPerformance[];
  topicPriorities: AdaptiveTopicPriority[];
  recommendedNextDifficulty: Record<SubjectKey, Difficulty>;
}

export function computeDetailedAdaptiveProfile(db: AppDatabase): AdaptiveProfile {
  const qMap = new Map(db.questions.map((q) => [q.id, q]));

  const diffMap: Record<Difficulty, { attempted: number; correct: number; totalSec: number }> = {
    BASIC: { attempted: 0, correct: 0, totalSec: 0 },
    NORMAL: { attempted: 0, correct: 0, totalSec: 0 },
    ADVANCED: { attempted: 0, correct: 0, totalSec: 0 },
    HARD: { attempted: 0, correct: 0, totalSec: 0 },
    EXPERT: { attempted: 0, correct: 0, totalSec: 0 },
  };

  const subjStats: Record<SubjectKey, { attempted: number; correct: number; totalSec: number; recSec: number }> = {
    math: { attempted: 0, correct: 0, totalSec: 0, recSec: 0 },
    science: { attempted: 0, correct: 0, totalSec: 0, recSec: 0 },
    english: { attempted: 0, correct: 0, totalSec: 0, recSec: 0 },
    thai: { attempted: 0, correct: 0, totalSec: 0, recSec: 0 },
    social: { attempted: 0, correct: 0, totalSec: 0, recSec: 0 },
    aptitude: { attempted: 0, correct: 0, totalSec: 0, recSec: 0 },
  };

  const topicBuckets = new Map<
    string,
    {
      subject: SubjectKey;
      topic: string;
      attempted: number;
      correct: number;
      totalSec: number;
      recTotal: number;
      recCount: number;
      wrongOpenCount: number;
      questionIds: string[];
    }
  >();

  for (const q of db.questions) {
    if (!q.active || (q.reviewStatus ?? 'approved') !== 'approved') continue;
    const key = `${q.subject}::${q.topic}`;
    if (!topicBuckets.has(key)) {
      topicBuckets.set(key, {
        subject: q.subject,
        topic: q.topic,
        attempted: 0,
        correct: 0,
        totalSec: 0,
        recTotal: 0,
        recCount: 0,
        wrongOpenCount: 0,
        questionIds: [],
      });
    }
    const b = topicBuckets.get(key)!;
    b.questionIds.push(q.id);
    b.recTotal += q.recommendedSeconds;
    b.recCount += 1;
    if (db.wrongBook[q.id] && !db.wrongBook[q.id].mastered) {
      b.wrongOpenCount += 1;
    }
  }

  for (const session of db.history) {
    for (const qId of session.questionIds) {
      const q = qMap.get(qId);
      const att = session.attempts[qId];
      if (!q || !att || att.selectedIndex === null) continue;

      diffMap[q.difficulty].attempted += 1;
      if (att.isCorrect) diffMap[q.difficulty].correct += 1;
      diffMap[q.difficulty].totalSec += att.timeSpentSec;

      subjStats[q.subject].attempted += 1;
      if (att.isCorrect) subjStats[q.subject].correct += 1;
      subjStats[q.subject].totalSec += att.timeSpentSec;
      subjStats[q.subject].recSec += q.recommendedSeconds;

      const b = topicBuckets.get(`${q.subject}::${q.topic}`);
      if (b) {
        b.attempted += 1;
        if (att.isCorrect) b.correct += 1;
        b.totalSec += att.timeSpentSec;
      }
    }
  }

  const byDifficulty: DifficultyPerformance[] = DIFFICULTY_ORDER.map((d) => {
    const v = diffMap[d];
    return {
      difficulty: d,
      attempted: v.attempted,
      correct: v.correct,
      accuracy: v.attempted > 0 ? Math.round((v.correct / v.attempted) * 1000) / 10 : 0,
      avgTimeSec: v.attempted > 0 ? Math.round((v.totalSec / v.attempted) * 10) / 10 : 0,
    };
  });

  const recommendedNextDifficulty = {} as Record<SubjectKey, Difficulty>;
  for (const s of SUBJECTS) {
    const st = subjStats[s.key];
    if (st.attempted < 4) {
      recommendedNextDifficulty[s.key] = 'NORMAL';
    } else {
      const acc = (st.correct / st.attempted) * 100;
      const speedRatio = st.recSec > 0 ? st.totalSec / st.recSec : 1;
      if (acc < 55) recommendedNextDifficulty[s.key] = 'BASIC';
      else if (acc < 70) recommendedNextDifficulty[s.key] = 'NORMAL';
      else if (acc < 82) recommendedNextDifficulty[s.key] = 'ADVANCED';
      else if (acc < 92 || speedRatio > 1.15) recommendedNextDifficulty[s.key] = 'HARD';
      else recommendedNextDifficulty[s.key] = 'EXPERT';
    }
  }

  const topicPriorities: AdaptiveTopicPriority[] = Array.from(topicBuckets.values())
    .map((b) => {
      const accuracy = b.attempted > 0 ? Math.round((b.correct / b.attempted) * 1000) / 10 : 0;
      const avgTimeSec = b.attempted > 0 ? Math.round((b.totalSec / b.attempted) * 10) / 10 : 0;
      const recommendedSec = b.recCount > 0 ? Math.round(b.recTotal / b.recCount) : 60;
      const timeRatio = b.attempted > 0 ? Math.round((avgTimeSec / Math.max(1, recommendedSec)) * 100) / 100 : 1;

      let priorityScore = 0;
      let reason = 'บทเรียนใหม่ที่ยังไม่ได้ประเมิน';
      let recDiff: Difficulty = 'NORMAL';

      if (b.attempted === 0) {
        priorityScore = 45;
        recDiff = 'NORMAL';
      } else {
        const accGap = Math.max(0, 100 - accuracy);
        const slowPenalty = timeRatio > 1.25 ? Math.min(30, (timeRatio - 1) * 35) : 0;
        const wrongPenalty = Math.min(25, b.wrongOpenCount * 8);
        priorityScore = Math.round(accGap * 0.75 + slowPenalty + wrongPenalty);

        if (accuracy < 60) {
          recDiff = 'BASIC';
          reason = `ความแม่นยำต่ำ (${accuracy}%) ควรปูพื้นฐานใหม่`;
        } else if (accuracy < 75) {
          recDiff = 'NORMAL';
          reason = `ความแม่นยำ ${accuracy}% ต้องเสริมความมั่นใจ`;
        } else if (timeRatio > 1.3) {
          recDiff = 'ADVANCED';
          reason = `ตอบแม่น (${accuracy}%) แต่ใช้เวลาเฉลี่ย ${avgTimeSec}s เกินเกณฑ์ ${recommendedSec}s`;
        } else if (accuracy < 88) {
          recDiff = 'HARD';
          reason = `พร้อมยกระดับสู่โจทย์แข่งขัน (${accuracy}%)`;
        } else {
          recDiff = 'EXPERT';
          reason = `แม่นยำสูง (${accuracy}%) เหมาะฝึกข้อสอบห้องเรียนพิเศษ`;
        }
      }

      return {
        subject: b.subject,
        topic: b.topic,
        attempted: b.attempted,
        accuracy,
        avgTimeSec,
        recommendedSec,
        timeRatio,
        recommendedDifficulty: recDiff,
        priorityScore,
        reason,
        questionIds: b.questionIds,
      };
    })
    .sort((a, b) => b.priorityScore - a.priorityScore);

  return {
    byDifficulty,
    topicPriorities,
    recommendedNextDifficulty,
  };
}

export function generateAdaptivePracticeSet(
  db: AppDatabase,
  options: { count?: number; subject?: SubjectKey | 'all'; includeDueReview?: boolean } = {}
): { questionIds: string[]; summary: string } {
  const count = Math.max(6, Math.min(60, options.count ?? 12));
  const subjectFilter = options.subject ?? 'all';
  const includeDueReview = options.includeDueReview ?? true;

  const profile = computeDetailedAdaptiveProfile(db);
  const qMap = new Map(db.questions.map((q) => [q.id, q]));
  const picked: string[] = [];
  const pickedSet = new Set<string>();

  // 1. Due Spaced Repetition reviews first (up to 40% of the set)
  if (includeDueReview) {
    const maxDue = Math.max(2, Math.floor(count * 0.4));
    const dueEntries = getDueReviewEntries(db.wrongBook);
    for (const entry of dueEntries) {
      if (picked.length >= maxDue) break;
      const q = qMap.get(entry.questionId);
      if (!q || !q.active) continue;
      if (subjectFilter !== 'all' && q.subject !== subjectFilter) continue;
      picked.push(q.id);
      pickedSet.add(q.id);
    }
  }

  // 2. Priority topics matched to recommended difficulty tier
  const relevantTopics = profile.topicPriorities.filter(
    (t) => subjectFilter === 'all' || t.subject === subjectFilter
  );

  for (const topic of relevantTopics) {
    if (picked.length >= count) break;
    const candidates = topic.questionIds
      .map((id) => qMap.get(id))
      .filter((q): q is Question => Boolean(q && q.active && !pickedSet.has(q.id)));

    // Prefer questions near recommendedDifficulty
    const targetIdx = DIFFICULTY_ORDER.indexOf(topic.recommendedDifficulty);
    candidates.sort((a, b) => {
      const da = Math.abs(DIFFICULTY_ORDER.indexOf(a.difficulty) - targetIdx);
      const dbDiff = Math.abs(DIFFICULTY_ORDER.indexOf(b.difficulty) - targetIdx);
      return da - dbDiff;
    });

    for (const q of candidates.slice(0, 2)) {
      if (picked.length >= count) break;
      picked.push(q.id);
      pickedSet.add(q.id);
    }
  }

  // 3. Fallback fill if still short
  if (picked.length < count) {
    for (const q of db.questions) {
      if (picked.length >= count) break;
      if (!q.active || (q.reviewStatus ?? 'approved') !== 'approved') continue;
      if (subjectFilter !== 'all' && q.subject !== subjectFilter) continue;
      if (!pickedSet.has(q.id)) {
        picked.push(q.id);
        pickedSet.add(q.id);
      }
    }
  }

  const topTopics = relevantTopics
    .slice(0, 2)
    .map((t) => `${SUBJECT_MAP[t.subject].shortCode}:${t.topic}`)
    .join(', ');

  return {
    questionIds: picked,
    summary: `ชุดฝึกปรับระดับอัตโนมัติ ${picked.length} ข้อ (เน้น ${topTopics || 'ครบทุกวิชา'})`,
  };
}

/* ==================== TRANSPARENT READINESS ASSESSMENT ==================== */

export interface ReadinessAssessment {
  hasSufficientData: boolean;
  formulaVersion: string;
  minimumAttemptsRequired: number;
  minimumSubjectsRequired: number;
  currentAttempts: number;
  coveredSubjectsCount: number;
  overallScore: number | null; // null when insufficient data (never disguised as 0%)
  statusLabel: string;
  components: {
    accuracyScore: number; // 55% weight
    difficultyMasteryScore: number; // 20% weight
    speedEfficiencyScore: number; // 15% weight
    consistencyRecoveryScore: number; // 10% weight
  } | null;
  subjectBreakdown: Array<{
    subject: SubjectKey;
    nameTh: string;
    attempted: number;
    accuracy: number;
    avgTimeSec: number;
    sufficient: boolean;
  }>;
  evidenceSummary: {
    independentCorrect: number;
    assistedCorrect: number;
    legacyUntrackedCorrect: number;
    unknownSelfReported: number;
    unanswered: number;
    needsVerificationCount: number;
    hintsUsedTotal: number;
  };
  missingTopics: Array<{ subject: SubjectKey; nameTh: string; topic: string }>;
  limitations: string[];
  disclaimer: string;
}

const READINESS_FORMULA_VERSION = '2026-12-12-p3.1';
const MIN_TOTAL_ATTEMPTS_FOR_READINESS = 30;
const MIN_SUBJECTS_FOR_READINESS = 4;

export function computeReadinessAssessment(
  db: AppDatabase,
  targetSchool?: TargetSchool | null
): ReadinessAssessment {
  const qMap = new Map(db.questions.map((q) => [q.id, q]));

  const perSubject: Record<
    SubjectKey,
    { attempted: number; correct: number; totalSec: number; recSec: number }
  > = {
    math: { attempted: 0, correct: 0, totalSec: 0, recSec: 0 },
    science: { attempted: 0, correct: 0, totalSec: 0, recSec: 0 },
    english: { attempted: 0, correct: 0, totalSec: 0, recSec: 0 },
    thai: { attempted: 0, correct: 0, totalSec: 0, recSec: 0 },
    social: { attempted: 0, correct: 0, totalSec: 0, recSec: 0 },
    aptitude: { attempted: 0, correct: 0, totalSec: 0, recSec: 0 },
  };

  let totalAttempts = 0;
  let upperTierAttempts = 0;
  let upperTierCorrect = 0;
  let totalSec = 0;
  let totalRecSec = 0;

  let independentCorrect = 0;
  let assistedCorrect = 0;
  let legacyUntrackedCorrect = 0;
  let unknownSelfReported = 0;
  let unanswered = 0;
  let needsVerificationCount = 0;
  let hintsUsedTotal = 0;
  const practicedTopicKeys = new Set<string>();

  for (const session of db.history) {
    if (session.status !== 'completed') continue;
    const bd = summarizeSessionAttempts(session);
    unanswered += bd.unansweredCount;

    for (const qId of session.questionIds) {
      const q = qMap.get(qId);
      const att = session.attempts[qId];
      if (!isAttemptCounted(att)) continue;

      const isText = Boolean(q && q.questionType && q.questionType !== 'mcq');
      const ev = classifyAttemptEvidence(att, { isTextInput: isText });
      if (ev.evidenceStatus === 'independent_correct') independentCorrect += 1;
      else if (ev.evidenceStatus === 'assisted_correct') assistedCorrect += 1;
      else if (ev.evidenceStatus === 'legacy_untracked_correct') legacyUntrackedCorrect += 1;
      else if (ev.evidenceStatus === 'unknown_self_reported') unknownSelfReported += 1;
      if (ev.needsVerification) needsVerificationCount += 1;
      if (att.assistanceTracked === true) hintsUsedTotal += att.hintsUsedCount ?? 0;

      const recSec = q?.recommendedSeconds ?? 60;
      totalAttempts += 1;
      totalSec += att.timeSpentSec;
      totalRecSec += recSec;

      const resolvedSubject: SubjectKey | null =
        q?.subject ??
        inferSubjectFromQuestionId(qId) ??
        (session.subjectFilter !== 'all' ? session.subjectFilter : null);

      if (q && resolvedSubject) {
        practicedTopicKeys.add(`${resolvedSubject}::${q.topic}`);
      }

      if (resolvedSubject && perSubject[resolvedSubject]) {
        const s = perSubject[resolvedSubject];
        s.attempted += 1;
        if (att.isCorrect) s.correct += 1;
        s.totalSec += att.timeSpentSec;
        s.recSec += recSec;
      }

      if (q && (q.difficulty === 'ADVANCED' || q.difficulty === 'HARD' || q.difficulty === 'EXPERT')) {
        upperTierAttempts += 1;
        if (att.isCorrect) upperTierCorrect += 1;
      }
    }
  }

  // Collect topics present in active bank that have 0 attempts yet
  const missingTopicMap = new Map<string, { subject: SubjectKey; nameTh: string; topic: string }>();
  for (const q of db.questions) {
    if (!q.active || (q.reviewStatus ?? 'approved') !== 'approved') continue;
    const key = `${q.subject}::${q.topic}`;
    if (!practicedTopicKeys.has(key) && !missingTopicMap.has(key)) {
      missingTopicMap.set(key, {
        subject: q.subject,
        nameTh: SUBJECT_MAP[q.subject].nameTh,
        topic: q.topic,
      });
    }
  }
  const missingTopics = Array.from(missingTopicMap.values());

  const subjectBreakdown = SUBJECTS.map((s) => {
    const st = perSubject[s.key];
    return {
      subject: s.key,
      nameTh: s.nameTh,
      attempted: st.attempted,
      accuracy: st.attempted > 0 ? Math.round((st.correct / st.attempted) * 1000) / 10 : 0,
      avgTimeSec: st.attempted > 0 ? Math.round((st.totalSec / st.attempted) * 10) / 10 : 0,
      sufficient: st.attempted >= 5,
    };
  });

  const coveredSubjectsCount = subjectBreakdown.filter((s) => s.attempted >= 3).length;
  const hasSufficientData =
    totalAttempts >= MIN_TOTAL_ATTEMPTS_FOR_READINESS &&
    coveredSubjectsCount >= MIN_SUBJECTS_FOR_READINESS;

  const evidenceSummary = {
    independentCorrect,
    assistedCorrect,
    legacyUntrackedCorrect,
    unknownSelfReported,
    unanswered,
    needsVerificationCount,
    hintsUsedTotal,
  };

  const limitations: string[] = [
    `เกณฑ์ขั้นต่ำ (${MIN_TOTAL_ATTEMPTS_FOR_READINESS} ข้อ / ${MIN_SUBJECTS_FOR_READINESS} วิชา) ใช้เพื่อเริ่มประเมินแนวโน้ม ไม่ได้รับรองว่าครอบคลุมทุกบทเรียนหรือทุกทักษะ`,
    'ไม่ใช่การคาดการณ์ "โอกาสสอบติด (%)" เพราะเกณฑ์รับเข้าจริงขึ้นกับข้อสอบและผู้สมัครแต่ละปี',
  ];
  if (missingTopics.length > 0) {
    limitations.push(`ยังมี ${missingTopics.length} บทเรียนในคลังที่ยังไม่ได้ทดสอบ`);
  }
  if (legacyUntrackedCorrect > 0) {
    limitations.push(
      `มีคำตอบถูกจากช่วงก่อน P2 จำนวน ${legacyUntrackedCorrect} ข้อที่ไม่ระบุการใช้คำใบ้ (แสดงแยกเป็นข้อมูลเก่า)`
    );
  }
  if (assistedCorrect > 0) {
    limitations.push(
      `มี ${assistedCorrect} ข้อที่ตอบถูกหลังใช้คำใบ้/เฉลย จึงควรยืนยันด้วยชุดสอบที่ไม่ใช้คำใบ้`
    );
  }

  const disclaimer =
    'คะแนนความพร้อมคำนวณอย่างโปร่งใสจากผลสอบจริงของนักเรียนเท่านั้น (ไม่คาดการณ์ "โอกาสสอบติด %" เพราะคะแนนตัดตัวจริงขึ้นกับจำนวนผู้สมัครและข้อสอบในแต่ละปีการศึกษา)';

  if (!hasSufficientData) {
    return {
      hasSufficientData: false,
      formulaVersion: READINESS_FORMULA_VERSION,
      minimumAttemptsRequired: MIN_TOTAL_ATTEMPTS_FOR_READINESS,
      minimumSubjectsRequired: MIN_SUBJECTS_FOR_READINESS,
      currentAttempts: totalAttempts,
      coveredSubjectsCount,
      overallScore: null,
      statusLabel: 'ข้อมูลยังไม่เพียงพอ (Insufficient Data)',
      components: null,
      subjectBreakdown,
      evidenceSummary,
      missingTopics,
      limitations,
      disclaimer,
    };
  }

  // Weighted Accuracy Score (55%)
  let weightedAccSum = 0;
  let weightSum = 0;
  for (const s of subjectBreakdown) {
    if (s.attempted === 0) continue;
    const customWeight = targetSchool?.subjectWeights?.[s.subject];
    const w = typeof customWeight === 'number' && customWeight > 0 ? customWeight : 1;
    weightedAccSum += s.accuracy * w;
    weightSum += w;
  }
  const accuracyScore = weightSum > 0 ? Math.round((weightedAccSum / weightSum) * 10) / 10 : 0;

  // Upper-tier Difficulty Mastery (20%)
  const difficultyMasteryScore =
    upperTierAttempts >= 5
      ? Math.round((upperTierCorrect / upperTierAttempts) * 1000) / 10
      : Math.round(accuracyScore * 0.85 * 10) / 10;

  // Speed Efficiency (15%): 100 when avgTime <= recommended, scales down linearly if slower
  const timeRatio = totalRecSec > 0 ? totalSec / totalRecSec : 1;
  const speedEfficiencyScore =
    timeRatio <= 1
      ? 100
      : Math.max(20, Math.round((100 - (timeRatio - 1) * 70) * 10) / 10);

  // Consistency & Wrong-Answer Recovery (10%)
  const wrongValues = Object.values(db.wrongBook);
  const recoveryRate =
    wrongValues.length > 0
      ? (wrongValues.filter((w) => w.mastered).length / wrongValues.length) * 100
      : 80;
  const streakBonus = Math.min(100, db.dailyPretest.currentStreak * 15);
  const consistencyRecoveryScore = Math.round((recoveryRate * 0.6 + streakBonus * 0.4) * 10) / 10;

  const overallScore = Math.round(
    accuracyScore * 0.55 +
      difficultyMasteryScore * 0.2 +
      speedEfficiencyScore * 0.15 +
      consistencyRecoveryScore * 0.1
  );

  let statusLabel = 'กำลังพัฒนาพื้นฐาน';
  if (overallScore >= 85) statusLabel = 'ความพร้อมระดับสูง (High Readiness)';
  else if (overallScore >= 72) statusLabel = 'ความพร้อมระดับดี (Good Readiness)';
  else if (overallScore >= 58) statusLabel = 'ความพร้อมระดับปานกลาง (Developing)';

  return {
    hasSufficientData: true,
    formulaVersion: READINESS_FORMULA_VERSION,
    minimumAttemptsRequired: MIN_TOTAL_ATTEMPTS_FOR_READINESS,
    minimumSubjectsRequired: MIN_SUBJECTS_FOR_READINESS,
    currentAttempts: totalAttempts,
    coveredSubjectsCount,
    overallScore,
    statusLabel,
    components: {
      accuracyScore,
      difficultyMasteryScore,
      speedEfficiencyScore,
      consistencyRecoveryScore,
    },
    subjectBreakdown,
    evidenceSummary,
    missingTopics,
    limitations,
    disclaimer,
  };
}
