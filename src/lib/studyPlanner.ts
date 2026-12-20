import {
  AppDatabase,
  MasteryPolicyConfig,
  Question,
  SUBJECT_MAP,
  StudyPhaseKey,
  StudyPlanPinnedTopic,
  StudyPlanState,
  SubjectKey,
  TopicMasteryTier,
} from '../types/exam';
import {
  computeReadinessAssessment,
  daysBetweenDates,
  getDueReviewEntries,
  getLocalDateKey,
} from './adaptiveEngine';
import { addDaysToYmd, getBangkokDateKey, normalizeCalendarDateYmd } from './dateUtils';
import {
  P3MasteryReport,
  TopicMasterySummary,
  computeP3MasteryReport,
  getActiveMasteryPolicy,
} from './masteryEngine';
import { inferSubjectFromQuestionId, summarizeSessionAttempts } from './reportMetrics';

export interface StudyPhaseDefinition {
  key: StudyPhaseKey;
  titleTh: string;
  subtitle: string;
  startDay: number;
  endDay: number;
  recommendedMode: 'exam' | 'practice' | 'weak_point' | 'wrong_book' | 'adaptive';
  focusDescription: string;
}

export type PlannerTopicCategory =
  | 'weak_topic'
  | 'insufficient_evidence'
  | 'verify_consolidate';

export interface StudyPlanTopicRecommendation {
  id: string;
  subject: SubjectKey;
  subjectNameTh: string;
  topic: string;
  category: PlannerTopicCategory;
  categoryLabelTh: string;
  masteryTier: TopicMasteryTier;
  priorityScore: number;
  reasonTh: string;
  recommendedQuestions: number;
  effectiveUnseenCount: number;
  unseenAvailable: number;
  totalEligibleCount: number;
  unseenShortfall: boolean;
  unseenShortfallNoteTh: string | null;
  estimatedMinutes: number;
  secPerQuestion: number;
  selectedQuestionIds: string[];
  reviewFallbackQuestionIds: string[];
  signals: {
    independentAccuracyPct: number | null;
    uniqueQuestionsAttempted: number;
    sessionCount: number;
    dueWrongBookCount: number;
    firstAttemptMissCount: number;
    lowConfidenceCount: number;
    assistedCorrectCount: number;
    needsVerificationCount: number;
    recentWithinWindow: boolean;
  };
}

export interface StudyPlanChecklistItem {
  id: string;
  label: string;
  detail: string;
  done: boolean;
  actionType: 'daily_pretest' | 'spaced_review' | 'adaptive_drill' | 'mock_exam';
  questionCount: number;
  estimatedMinutes: number;
  recommendedQuestionIds?: string[];
  unseenShortfall?: boolean;
  unseenShortfallNoteTh?: string | null;
}

export interface StudyPlanOverview {
  totalPlanDays: number;
  currentDay: number;
  daysRemaining: number;
  progressPercent: number;
  activePhase: StudyPhaseDefinition;
  phases: Array<StudyPhaseDefinition & { status: 'completed' | 'current' | 'upcoming' }>;
  todayRecommendedQuestions: number;
  workloadAdjustmentReason: string;
  todayCompletedQuestions: number;
  dueReviewCount: number;
  dailyChecklist: StudyPlanChecklistItem[];
  /** WP-06: P3 Mastery & Policy integration */
  p3PolicyVersion: string;
  p3Policy: MasteryPolicyConfig;
  p3Report: P3MasteryReport;
  p3ReadinessSufficient: boolean;
  p3ReadinessStatusLabel: string;
  p3ReadinessScore: number | null;
  estimatedTotalMinutes: number;
  weakTopics: StudyPlanTopicRecommendation[];
  insufficientEvidenceTopics: StudyPlanTopicRecommendation[];
  verifyConsolidateTopics: StudyPlanTopicRecommendation[];
  topicRecommendations: StudyPlanTopicRecommendation[];
  unseenShortfallCount: number;
  excludedWithdrawnCount: number;
  activeDueWrongBookIds: string[];
}

export interface StudyPlannerOptions {
  policy?: Partial<MasteryPolicyConfig>;
  now?: Date;
}

export interface StudyPlanAdjustmentDiffItem {
  field: 'examDate' | 'baseDailyQuestions' | 'autoAdjustWorkload' | 'pinnedFocusTopics' | 'policyVersion';
  labelTh: string;
  before: string;
  after: string;
}

export interface StudyPlanAdjustmentPreview {
  hasChanges: boolean;
  changes: StudyPlanAdjustmentDiffItem[];
  policyVersion: string;
  currentOverview: StudyPlanOverview;
  previewOverview: StudyPlanOverview;
  proposedPlan: StudyPlanState;
  preservedCompletedMilestonesCount: number;
  preservedTodayCompletedQuestions: number;
  unseenShortfallCount: number;
  excludedWithdrawnCount: number;
  guaranteeTh: string;
}

export function createDefaultStudyPlan(todayYmd: string = getLocalDateKey()): StudyPlanState {
  const safeToday = normalizeCalendarDateYmd(todayYmd);
  const examDate = addDaysToYmd(safeToday, 90);
  return {
    startDate: safeToday,
    examDate,
    baseDailyQuestions: 20,
    autoAdjustWorkload: true,
    completedMilestones: [],
  };
}

interface TopicSupplementarySignals {
  lowConfidenceCount: number;
  firstAttemptMissCount: number;
  needsVerificationCount: number;
  dueWrongIds: string[];
  selfUnderstoodUnverifiedCount: number;
}

function isQuestionUnavailableOrWithdrawn(q: Question): boolean {
  if (!q.active) return true;
  if (q.qcStatus === 'REJECTED') return true;
  if (q.reviewStatus && q.reviewStatus !== 'approved') return true;
  return false;
}

/**
 * Collects question IDs that were withdrawn (WP-04) or marked inactive/rejected in the bank,
 * plus counts how many student history/wrong-book records were excluded so defective items
 * are NEVER penalized as student weaknesses or offered as practice drills.
 */
function collectWithdrawnExclusionSet(db: AppDatabase): {
  withdrawnQuestionIds: Set<string>;
  excludedWithdrawnCount: number;
} {
  const withdrawnQuestionIds = new Set<string>();
  const studentExposedWithdrawnIds = new Set<string>();

  for (const q of db.questions ?? []) {
    if (isQuestionUnavailableOrWithdrawn(q)) {
      withdrawnQuestionIds.add(q.id);
    }
  }

  for (const session of db.history ?? []) {
    if (!session) continue;
    const attempts = session.attempts ?? {};
    for (const [qId, att] of Object.entries(attempts)) {
      if (!att) continue;
      if (att.withdrawn) {
        withdrawnQuestionIds.add(qId);
        studentExposedWithdrawnIds.add(qId);
      } else if (withdrawnQuestionIds.has(qId)) {
        studentExposedWithdrawnIds.add(qId);
      }
    }
  }

  for (const entry of Object.values(db.wrongBook ?? {})) {
    if (entry && withdrawnQuestionIds.has(entry.questionId)) {
      studentExposedWithdrawnIds.add(entry.questionId);
    }
  }

  return {
    withdrawnQuestionIds,
    excludedWithdrawnCount: studentExposedWithdrawnIds.size,
  };
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function buildTopicRecommendations(
  db: AppDatabase,
  p3Report: P3MasteryReport,
  effectivePolicy: MasteryPolicyConfig,
  withdrawnQuestionIds: Set<string>,
  activeDueWrongEntries: ReturnType<typeof getDueReviewEntries>,
  readinessSubjectAttempts: Map<SubjectKey, number>,
  dailyQuestionBudget: number
): {
  weakTopics: StudyPlanTopicRecommendation[];
  insufficientEvidenceTopics: StudyPlanTopicRecommendation[];
  verifyConsolidateTopics: StudyPlanTopicRecommendation[];
  topicRecommendations: StudyPlanTopicRecommendation[];
} {
  const qMap = new Map<string, Question>();
  for (const q of db.questions ?? []) {
    qMap.set(q.id, q);
  }

  const signalsByTopic = new Map<string, TopicSupplementarySignals>();
  const getOrCreateSignal = (key: string): TopicSupplementarySignals => {
    let entry = signalsByTopic.get(key);
    if (!entry) {
      entry = {
        lowConfidenceCount: 0,
        firstAttemptMissCount: 0,
        needsVerificationCount: 0,
        dueWrongIds: [],
        selfUnderstoodUnverifiedCount: 0,
      };
      signalsByTopic.set(key, entry);
    }
    return entry;
  };

  // Scan completed history once for Confidence, First Attempt, and Verification signals (skipping withdrawn!)
  for (const session of db.history ?? []) {
    if (!session || session.status !== 'completed') continue;
    const attempts = session.attempts ?? {};
    const qIds = Array.isArray(session.questionIds) ? session.questionIds : Object.keys(attempts);
    for (const qId of qIds) {
      if (withdrawnQuestionIds.has(qId)) continue;
      const att = attempts[qId];
      if (!att || att.withdrawn) continue;
      const q = qMap.get(qId);
      const subj: SubjectKey | null =
        q?.subject ??
        inferSubjectFromQuestionId(qId) ??
        (session.subjectFilter !== 'all' ? session.subjectFilter : null);
      if (!subj) continue;
      const topicName = q?.topic || `บทเรียนทั่วไป (${SUBJECT_MAP[subj].nameTh})`;
      const sig = getOrCreateSignal(`${subj}::${topicName}`);

      if (att.confidence === 'unsure' || att.confidence === 'guess') {
        sig.lowConfidenceCount += 1;
      }
      if (att.firstAttempt) {
        if (att.firstAttempt.isCorrect === false) {
          sig.firstAttemptMissCount += 1;
        }
      } else if (att.isCorrect === false && (att.selectedIndex !== null || att.isUnknown)) {
        sig.firstAttemptMissCount += 1;
      }
      if (att.needsVerification) {
        sig.needsVerificationCount += 1;
      }
    }
  }

  // Attach active, non-withdrawn due wrong-book entries to their topics
  for (const w of activeDueWrongEntries) {
    if (withdrawnQuestionIds.has(w.questionId)) continue;
    const q = qMap.get(w.questionId);
    const subj: SubjectKey | null = q?.subject ?? inferSubjectFromQuestionId(w.questionId);
    if (!subj) continue;
    const topicName = q?.topic || `บทเรียนทั่วไป (${SUBJECT_MAP[subj].nameTh})`;
    const sig = getOrCreateSignal(`${subj}::${topicName}`);
    if (!sig.dueWrongIds.includes(w.questionId)) {
      sig.dueWrongIds.push(w.questionId);
    }
    if (w.selfUnderstoodAt && (w.verifiedPassCount ?? 0) === 0) {
      sig.selfUnderstoodUnverifiedCount += 1;
    }
  }

  const weakTopics: StudyPlanTopicRecommendation[] = [];
  const insufficientEvidenceTopics: StudyPlanTopicRecommendation[] = [];
  const verifyConsolidateTopics: StudyPlanTopicRecommendation[] = [];

  const maxPerBlock = clamp(Math.round(dailyQuestionBudget * 0.4), 4, 8);

  const buildRecommendation = (
    t: TopicMasterySummary,
    category: PlannerTopicCategory,
    priorityScore: number,
    requestedQuestions: number,
    reasonTh: string,
    sig: TopicSupplementarySignals
  ): StudyPlanTopicRecommendation => {
    const eligibleUnseenIds = t.unseenQuestionIds.filter((id) => !withdrawnQuestionIds.has(id));
    const eligibleTotalIds = t.questionIds.filter((id) => !withdrawnQuestionIds.has(id));
    const unseenAvailable = eligibleUnseenIds.length;
    const unseenShortfall = unseenAvailable < requestedQuestions;

    // WP-03 policy: NEVER silently pad with repeated questions!
    const selectedQuestionIds = eligibleUnseenIds.slice(0, requestedQuestions);

    // Explicit opt-in review fallback (due wrong-book items first, then remaining eligible items)
    const selectedSet = new Set(selectedQuestionIds);
    const reviewFallbackQuestionIds: string[] = [];
    for (const id of sig.dueWrongIds) {
      if (!withdrawnQuestionIds.has(id) && !selectedSet.has(id) && !reviewFallbackQuestionIds.includes(id)) {
        reviewFallbackQuestionIds.push(id);
      }
    }
    for (const id of eligibleTotalIds) {
      if (reviewFallbackQuestionIds.length >= requestedQuestions) break;
      if (!selectedSet.has(id) && !reviewFallbackQuestionIds.includes(id)) {
        reviewFallbackQuestionIds.push(id);
      }
    }

    let unseenShortfallNoteTh: string | null = null;
    if (unseenShortfall) {
      if (unseenAvailable === 0 && eligibleTotalIds.length > 0) {
        unseenShortfallNoteTh = `ข้อสอบใหม่ในบทนี้หมดแล้ว (0/${requestedQuestions} ข้อ) — ระบบไม่นำข้อเดิมมาปนโดยไม่แจ้ง สามารถกดเลือกทบทวนข้อเดิมได้`;
      } else if (unseenAvailable === 0 && eligibleTotalIds.length === 0) {
        unseenShortfallNoteTh = 'ยังไม่มีข้อสอบที่ผ่านเกณฑ์พร้อมใช้งานในบทนี้';
      } else {
        unseenShortfallNoteTh = `มีข้อสอบใหม่ในบทนี้ ${unseenAvailable} ข้อ (แผนแนะนำ ${requestedQuestions} ข้อ) — ระบบเลือกเฉพาะข้อใหม่ ${unseenAvailable} ข้อโดยไม่ผสมข้อซ้ำ`;
      }
    }

    const secPerQuestion = clamp(
      Math.round(t.independentAvgSec ?? t.recommendedSec ?? 60),
      20,
      180
    );
    const countForEstimate =
      selectedQuestionIds.length > 0
        ? selectedQuestionIds.length
        : Math.min(requestedQuestions, reviewFallbackQuestionIds.length);
    const estimatedMinutes =
      countForEstimate > 0 ? Math.max(1, Math.ceil((countForEstimate * secPerQuestion) / 60)) : 0;

    const categoryLabelTh =
      category === 'weak_topic'
        ? 'จุดอ่อนที่ควรแก้ก่อน (มีหลักฐานยืนยัน)'
        : category === 'insufficient_evidence'
          ? 'หลักฐานยังไม่พอ (รอประเมิน — ยังไม่จัดเป็นจุดอ่อน)'
          : 'ทบทวน / ยืนยันความเข้าใจ';

    return {
      id: `${t.subject}::${t.topic}`,
      subject: t.subject,
      subjectNameTh: t.subjectNameTh,
      topic: t.topic,
      category,
      categoryLabelTh,
      masteryTier: t.tier,
      priorityScore: Math.round(priorityScore * 10) / 10,
      reasonTh,
      recommendedQuestions: requestedQuestions,
      effectiveUnseenCount: selectedQuestionIds.length,
      unseenAvailable,
      totalEligibleCount: eligibleTotalIds.length,
      unseenShortfall,
      unseenShortfallNoteTh,
      estimatedMinutes,
      secPerQuestion,
      selectedQuestionIds,
      reviewFallbackQuestionIds: reviewFallbackQuestionIds.slice(0, requestedQuestions),
      signals: {
        independentAccuracyPct: t.independentAccuracyPct,
        uniqueQuestionsAttempted: t.uniqueQuestionsAttempted,
        sessionCount: t.sessionCount,
        dueWrongBookCount: sig.dueWrongIds.length,
        firstAttemptMissCount: sig.firstAttemptMissCount,
        lowConfidenceCount: sig.lowConfidenceCount,
        assistedCorrectCount: t.assistedCorrect,
        needsVerificationCount: sig.needsVerificationCount,
        recentWithinWindow: t.recentWithinWindow,
      },
    };
  };

  for (const t of p3Report.topicMasteries) {
    // Skip topics that have 0 eligible active questions AND 0 attempts (e.g. only withdrawn items existed)
    const eligibleTotal = t.questionIds.filter((id) => !withdrawnQuestionIds.has(id));
    if (eligibleTotal.length === 0 && t.uniqueQuestionsAttempted === 0) continue;

    const key = `${t.subject}::${t.topic}`;
    const sig = signalsByTopic.get(key) ?? {
      lowConfidenceCount: 0,
      firstAttemptMissCount: 0,
      needsVerificationCount: 0,
      dueWrongIds: [],
      selfUnderstoodUnverifiedCount: 0,
    };

    // Strict separation:
    // 1) Insufficient evidence NEVER gets classified as a weak topic!
    if (t.tier === 'insufficient') {
      const missingUnique = Math.max(0, effectivePolicy.minUniqueQuestions - t.uniqueQuestionsAttempted);
      const requested = clamp(Math.max(missingUnique, 2), 2, Math.min(5, maxPerBlock));
      const subjectAttempts = readinessSubjectAttempts.get(t.subject) ?? 0;
      const hasStarted = t.uniqueQuestionsAttempted > 0;
      // Partially started topics get prioritized to complete evidence; untested subjects next
      const priorityScore =
        (hasStarted ? 45 : 25) +
        (subjectAttempts === 0 ? 15 : 0) +
        Math.min(10, t.uniqueQuestionsAttempted * 3);

      const reasonParts: string[] = [];
      if (t.uniqueQuestionsAttempted === 0) {
        reasonParts.push(
          `ยังไม่เคยฝึกบทนี้ (หลักฐานยังไม่พอ — ยังไม่สรุปว่าเป็นจุดอ่อน) ต้องทำอย่างน้อย ${effectivePolicy.minUniqueQuestions} ข้อไม่ซ้ำใน ${effectivePolicy.minSessions} รอบ`
        );
      } else {
        reasonParts.push(
          `หลักฐานยังไม่พอประเมิน (${t.uniqueQuestionsAttempted}/${effectivePolicy.minUniqueQuestions} ข้อไม่ซ้ำ · ${t.sessionCount}/${effectivePolicy.minSessions} รอบ) — ยังไม่จัดเป็นจุดอ่อน`
        );
      }
      if (sig.lowConfidenceCount > 0) {
        reasonParts.push(`มีความไม่มั่นใจ ${sig.lowConfidenceCount} ครั้ง`);
      }

      insufficientEvidenceTopics.push(
        buildRecommendation(t, 'insufficient_evidence', priorityScore, requested, reasonParts.join(' · '), sig)
      );
      continue;
    }

    // 2) Verified Weak Topics: developing tier OR proficient with active wrong-book / first-attempt / low-confidence risk
    const hasWeakRiskOnProficient =
      t.tier === 'proficient' &&
      (sig.dueWrongIds.length > 0 ||
        sig.firstAttemptMissCount >= 2 ||
        sig.lowConfidenceCount >= 2 ||
        sig.selfUnderstoodUnverifiedCount > 0);

    if (t.tier === 'developing' || hasWeakRiskOnProficient) {
      const indepAcc = t.independentAccuracyPct ?? t.overallAccuracyPct ?? 0;
      const gapFromThreshold = Math.max(0, effectivePolicy.minIndependentAccuracyPct - indepAcc);
      const priorityScore =
        (t.tier === 'developing' ? 100 : 72) +
        gapFromThreshold * 0.8 +
        sig.dueWrongIds.length * 9 +
        sig.firstAttemptMissCount * 4 +
        sig.lowConfidenceCount * 3 +
        t.assistedCorrect * 2 +
        sig.selfUnderstoodUnverifiedCount * 6;

      const requested = clamp(
        t.tier === 'developing' ? Math.max(4, Math.min(maxPerBlock, 6)) : 4,
        3,
        maxPerBlock
      );

      const reasonParts: string[] = [];
      if (t.tier === 'developing') {
        reasonParts.push(
          `ความแม่นยำทำเอง ${t.independentAccuracyPct ?? 0}% (ต่ำกว่าเกณฑ์ ${effectivePolicy.minIndependentAccuracyPct}%)`
        );
      } else {
        reasonParts.push(
          `ระดับเข้าใจดี (${t.independentAccuracyPct ?? 0}%) แต่ยังมีสัญญาณเสี่ยงที่ควรแก้ก่อน`
        );
      }
      if (sig.dueWrongIds.length > 0) {
        reasonParts.push(`มีข้อครบกำหนดทบทวน ${sig.dueWrongIds.length} ข้อ`);
      }
      if (sig.firstAttemptMissCount > 0) {
        reasonParts.push(`ตอบพลาดในครั้งแรก (First Attempt) ${sig.firstAttemptMissCount} ครั้ง`);
      }
      if (sig.lowConfidenceCount > 0) {
        reasonParts.push(`ระบุไม่มั่นใจ/เดา ${sig.lowConfidenceCount} ข้อ`);
      }
      if (t.assistedCorrect > 0) {
        reasonParts.push(`ตอบถูกแบบพึ่งคำใบ้ ${t.assistedCorrect} ข้อ`);
      }

      weakTopics.push(
        buildRecommendation(t, 'weak_topic', priorityScore, requested, reasonParts.join(' · '), sig)
      );
      continue;
    }

    // 3) Verify / Consolidate: proficient ready to level up OR mastered needing recency / rapid-answer verification
    const needsConsolidation =
      t.tier === 'proficient' ||
      !t.recentWithinWindow ||
      sig.needsVerificationCount > 0 ||
      sig.dueWrongIds.length > 0;

    if (needsConsolidation) {
      const priorityScore =
        (t.tier === 'proficient' ? 50 : 35) +
        (!t.recentWithinWindow ? 12 : 0) +
        sig.needsVerificationCount * 5 +
        sig.dueWrongIds.length * 6;
      const requested = clamp(Math.max(3, sig.dueWrongIds.length), 3, 5);

      const reasonParts: string[] = [];
      if (t.tier === 'proficient') {
        reasonParts.push(
          `ระดับเข้าใจดี (${t.independentAccuracyPct ?? 0}%) — ฝึกทำเองแบบไม่ใช้คำใบ้เพื่อแตะเกณฑ์ Mastered ≥ ${effectivePolicy.promoteMasteredAccuracyPct}%`
        );
      } else if (!t.recentWithinWindow) {
        reasonParts.push(
          `ไม่มีหลักฐานใหม่ภายใน ${effectivePolicy.minRecentCoverageDays} วัน — แนะนำทบทวนสั้นเพื่อคงระดับ Mastered`
        );
      } else if (sig.needsVerificationCount > 0) {
        reasonParts.push(
          `มี ${sig.needsVerificationCount} ข้อที่ตอบเร็วมาก — แนะนำยืนยันความเข้าใจจริง`
        );
      } else if (sig.dueWrongIds.length > 0) {
        reasonParts.push(`มีข้อค้างทบทวนตามรอบ Spaced Repetition ${sig.dueWrongIds.length} ข้อ`);
      }

      verifyConsolidateTopics.push(
        buildRecommendation(t, 'verify_consolidate', priorityScore, requested, reasonParts.join(' · '), sig)
      );
    }
  }

  weakTopics.sort((a, b) => b.priorityScore - a.priorityScore || a.id.localeCompare(b.id));
  insufficientEvidenceTopics.sort((a, b) => b.priorityScore - a.priorityScore || a.id.localeCompare(b.id));
  verifyConsolidateTopics.sort((a, b) => b.priorityScore - a.priorityScore || a.id.localeCompare(b.id));

  const topicRecommendations = [
    ...weakTopics,
    ...insufficientEvidenceTopics,
    ...verifyConsolidateTopics,
  ];

  return {
    weakTopics,
    insufficientEvidenceTopics,
    verifyConsolidateTopics,
    topicRecommendations,
  };
}

export function buildStudyPlanOverview(
  db: AppDatabase,
  todayYmd: string = getLocalDateKey(),
  options: StudyPlannerOptions = {}
): StudyPlanOverview {
  const plan = db.studyPlan;
  const now = options.now ?? new Date();
  const safeToday = normalizeCalendarDateYmd(todayYmd);
  const safeStartDate = normalizeCalendarDateYmd(plan.startDate, safeToday);
  const safeExamDate = normalizeCalendarDateYmd(plan.examDate, addDaysToYmd(safeToday, 90));
  const totalPlanDays = Math.max(7, daysBetweenDates(safeStartDate, safeExamDate));
  const rawElapsed = daysBetweenDates(safeStartDate, safeToday) + 1;
  const currentDay = Math.max(1, Math.min(totalPlanDays, rawElapsed));
  const daysRemaining = Math.max(0, daysBetweenDates(safeToday, safeExamDate));
  const progressPercent = Math.min(100, Math.round((currentDay / totalPlanDays) * 100));

  // Scale 6 phases proportionally to totalPlanDays (exact 90-day anchors when totalPlanDays === 90)
  const scale = (d90: number) => Math.max(1, Math.round((d90 / 90) * totalPlanDays));
  const d1 = Math.min(totalPlanDays, scale(5));
  const d2 = Math.min(totalPlanDays, Math.max(d1 + 1, scale(30)));
  const d3 = Math.min(totalPlanDays, Math.max(d2 + 1, scale(55)));
  const d4 = Math.min(totalPlanDays, Math.max(d3 + 1, scale(72)));
  const d5 = Math.min(totalPlanDays, Math.max(d4 + 1, scale(82)));

  const rawPhases: StudyPhaseDefinition[] = [
    {
      key: 'diagnostic',
      titleTh: 'ระยะที่ 1: ประเมินพื้นฐาน 6 วิชา (Diagnostic)',
      subtitle: `วันที่ 1–${d1}`,
      startDay: 1,
      endDay: d1,
      recommendedMode: 'exam',
      focusDescription:
        'ทำข้อสอบวัดระดับครบ 6 วิชา (คณิต วิทย์ อังกฤษ ไทย สังคม ความถนัด) เพื่อเก็บหลักฐานจริงก่อนสรุปจุดอ่อน',
    },
    {
      key: 'foundation',
      titleTh: 'ระยะที่ 2: ซ่อมแซมพื้นฐาน (Foundation Repair)',
      subtitle: `วันที่ ${d1 + 1}–${d2}`,
      startDay: d1 + 1,
      endDay: d2,
      recommendedMode: 'practice',
      focusDescription:
        'เก็บระดับ BASIC และ NORMAL ให้แม่นยำ ≥ 80% พร้อมทบทวนสูตรและแนวคิดหลัก',
    },
    {
      key: 'advanced',
      titleTh: 'ระยะที่ 3: ยกระดับโจทย์แข่งขัน (Advanced Practice)',
      subtitle: `วันที่ ${d2 + 1}–${d3}`,
      startDay: d2 + 1,
      endDay: d3,
      recommendedMode: 'adaptive',
      focusDescription:
        'ฝึกโจทย์ระดับ ADVANCED และ HARD พร้อมวิเคราะห์ความถนัดและเหตุผลเชิงลึก',
    },
    {
      key: 'mock_exams',
      titleTh: 'ระยะที่ 4: จำลองสนามสอบจริง (Mock Exams)',
      subtitle: `วันที่ ${d3 + 1}–${d4}`,
      startDay: d3 + 1,
      endDay: d4,
      recommendedMode: 'exam',
      focusDescription:
        'ฝึกสอบจับเวลาจริงชุด 50–100 ข้อ เพื่อคุมจังหวะเวลาและความอึดในห้องสอบ',
    },
    {
      key: 'weak_recovery',
      titleTh: 'ระยะที่ 5: เก็บตกจุดอ่อนและข้อผิดซ้ำ (Weak-Point Recovery)',
      subtitle: `วันที่ ${d4 + 1}–${d5}`,
      startDay: d4 + 1,
      endDay: d5,
      recommendedMode: 'wrong_book',
      focusDescription:
        'เคลียร์สมุดข้อที่ผิดแบบ Spaced Repetition (1/3/7/14/30 วัน) และปิดจุดอ่อนทุกบท',
    },
    {
      key: 'final_prep',
      titleTh: 'ระยะที่ 6: โค้งสุดท้ายก่อนสอบ (Final Preparation)',
      subtitle: `วันที่ ${d5 + 1}–${totalPlanDays}`,
      startDay: d5 + 1,
      endDay: totalPlanDays,
      recommendedMode: 'adaptive',
      focusDescription:
        'ทบทวนสรุปสูตร ข้อควรระวัง และทำชุดสั้นรักษาความเฉียบคมโดยไม่หักโหม',
    },
  ];

  const phases = rawPhases.map((p) => ({
    ...p,
    status: (currentDay > p.endDay
      ? 'completed'
      : currentDay >= p.startDay && currentDay <= p.endDay
        ? 'current'
        : 'upcoming') as 'completed' | 'current' | 'upcoming',
  }));

  const activePhase = phases.find((p) => p.status === 'current') ?? phases[phases.length - 1];

  // Calculate today's completed questions using Asia/Bangkok calendar day & actual attempted questions
  // (0-answer submitted sessions contribute 0, never totalQuestions)
  const todayCompletedQuestions = db.history
    .filter((h) => {
      if (h.status !== 'completed') return false;
      const ts = h.completedAt ?? h.updatedAt;
      return Boolean(ts) && getBangkokDateKey(ts) === safeToday;
    })
    .reduce((sum, h) => sum + summarizeSessionAttempts(h).attemptedCount, 0);

  // WP-04: Exclude withdrawn/inactive/rejected questions from wrong-book and weakness signals
  const { withdrawnQuestionIds, excludedWithdrawnCount } = collectWithdrawnExclusionSet(db);

  // WP-05 + WP-06: Reuse single source of truth from Mastery Engine & Readiness Assessment
  const effectivePolicy: MasteryPolicyConfig = {
    ...getActiveMasteryPolicy(),
    ...(options.policy ?? {}),
  };
  const p3Report = computeP3MasteryReport(db, {
    policy: effectivePolicy,
    now,
  });
  const readiness = computeReadinessAssessment(db);
  const readinessSubjectAttempts = new Map<SubjectKey, number>();
  for (const s of readiness.subjectBreakdown) {
    readinessSubjectAttempts.set(s.subject, s.attempted);
  }

  const activeDueWrongEntries = getDueReviewEntries(db.wrongBook, now).filter(
    (entry) => !withdrawnQuestionIds.has(entry.questionId)
  );
  const activeDueWrongBookIds = activeDueWrongEntries.map((entry) => entry.questionId);
  const dueReviewCount = activeDueWrongEntries.length;

  // Build P3 prioritized recommendations (strictly separating weak vs insufficient evidence)
  const baseBudget = clamp(plan.baseDailyQuestions, 6, 60);
  const {
    weakTopics,
    insufficientEvidenceTopics,
    verifyConsolidateTopics,
    topicRecommendations,
  } = buildTopicRecommendations(
    db,
    p3Report,
    effectivePolicy,
    withdrawnQuestionIds,
    activeDueWrongEntries,
    readinessSubjectAttempts,
    baseBudget
  );

  // Verified weak topics ONLY (insufficient_evidence is NEVER treated as weak!)
  const verifiedWeakCount = weakTopics.length;

  // Auto-adjust daily workload deterministically using verified P3 weak topics & active due reviews
  let todayRecommendedQuestions = baseBudget;
  let workloadAdjustmentReason = `ใช้ภาระงานมาตรฐานตามที่ตั้งค่าไว้ (อ้างอิงนโยบาย P3 v${p3Report.policyVersion})`;

  if (plan.autoAdjustWorkload) {
    if (activePhase.key === 'final_prep') {
      todayRecommendedQuestions = Math.max(6, Math.round(plan.baseDailyQuestions * 0.75));
      workloadAdjustmentReason =
        'ช่วงโค้งสุดท้าย (Final Prep): ลดปริมาณข้อลง 25% เพื่อป้องกันความล้าและเน้นความแม่นยำ';
    } else if (daysRemaining <= 21 && (dueReviewCount >= 10 || verifiedWeakCount >= 4)) {
      todayRecommendedQuestions = Math.min(50, Math.round(plan.baseDailyQuestions * 1.35));
      workloadAdjustmentReason = `เหลือ ${daysRemaining} วัน และมีจุดอ่อนยืนยันแล้ว/ข้อรอทบทวน ${dueReviewCount + verifiedWeakCount} รายการ: ปรับเพิ่มภาระงาน +35%`;
    } else if (dueReviewCount >= 8) {
      todayRecommendedQuestions = Math.min(
        45,
        plan.baseDailyQuestions + Math.min(10, Math.ceil(dueReviewCount / 2))
      );
      workloadAdjustmentReason = `มีข้อสอบครบกำหนดทบทวน Spaced Repetition ${dueReviewCount} ข้อ: ปรับเพิ่มโควตาวันนี้`;
    } else if (
      db.dailyPretest.currentStreak >= 7 &&
      verifiedWeakCount === 0 &&
      db.history.length >= 5
    ) {
      todayRecommendedQuestions = Math.max(12, plan.baseDailyQuestions);
      workloadAdjustmentReason = `วินัยต่อเนื่อง ${db.dailyPretest.currentStreak} วันและไม่มีจุดอ่อนวิกฤตที่ยืนยันแล้ว: คงปริมาณฝึกที่สมดุล`;
    } else if (verifiedWeakCount > 0) {
      workloadAdjustmentReason = `พบจุดอ่อนที่มีหลักฐานยืนยัน ${verifiedWeakCount} บท — จัดลำดับในแผนฝึกวันนี้ก่อนหัวข้ออื่น (นโยบาย P3 v${p3Report.policyVersion})`;
    } else if (insufficientEvidenceTopics.length > 0 && p3Report.evidence.attemptedCount < 30) {
      workloadAdjustmentReason = `ยังมี ${insufficientEvidenceTopics.length} บทที่หลักฐานไม่พอประเมิน — แนะนำฝึกเก็บหลักฐานเพิ่มโดยไม่เพิ่มภาระเกินจำเป็น`;
    }
  }

  const dailyPretestDoneToday = db.dailyPretest.lastCompletedDate === safeToday;
  const adaptiveBlockSize = Math.max(
    6,
    Math.min(30, todayRecommendedQuestions - db.dailyPretest.defaultCount)
  );

  // Assemble prioritized unseen question IDs for the adaptive/P3 focus block (never mixing repeats silently)
  const focusQueue =
    weakTopics.length > 0
      ? [...weakTopics, ...insufficientEvidenceTopics]
      : [...insufficientEvidenceTopics, ...verifyConsolidateTopics];

  const adaptiveRecommendedIds: string[] = [];
  for (const rec of focusQueue) {
    for (const qId of rec.selectedQuestionIds) {
      if (adaptiveRecommendedIds.length >= adaptiveBlockSize) break;
      if (!adaptiveRecommendedIds.includes(qId)) {
        adaptiveRecommendedIds.push(qId);
      }
    }
    if (adaptiveRecommendedIds.length >= adaptiveBlockSize) break;
  }

  const primaryFocusTopic = focusQueue[0] ?? null;
  const adaptiveHasShortfall =
    activePhase.key !== 'mock_exams' &&
    focusQueue.length > 0 &&
    adaptiveRecommendedIds.length < adaptiveBlockSize;
  const adaptiveShortfallNoteTh = adaptiveHasShortfall
    ? adaptiveRecommendedIds.length === 0
      ? 'ข้อสอบใหม่ในบทเป้าหมายหมดแล้ว — กดเริ่มฝึกเพื่อเลือกรูปแบบหรือทบทวนข้อเดิม'
      : `มีข้อสอบใหม่ในบทเป้าหมาย ${adaptiveRecommendedIds.length}/${adaptiveBlockSize} ข้อ (ไม่ผสมข้อซ้ำโดยไม่แจ้ง)`
    : null;

  const avgSecPerQ = clamp(
    Math.round(p3Report.evidence.independentMcqAvgSec ?? 60),
    30,
    120
  );
  const pretestMinutes = Math.max(3, Math.ceil((db.dailyPretest.defaultCount * avgSecPerQ) / 60));
  const reviewCountForTask = Math.min(20, dueReviewCount);
  const reviewMinutes =
    reviewCountForTask > 0 ? Math.max(2, Math.ceil((reviewCountForTask * avgSecPerQ) / 60)) : 0;
  const adaptiveCountForTask =
    activePhase.key === 'mock_exams' ? Math.max(25, adaptiveBlockSize) : adaptiveBlockSize;
  const adaptiveMinutes = Math.max(
    5,
    Math.ceil(
      ((adaptiveRecommendedIds.length > 0 && activePhase.key !== 'mock_exams'
        ? adaptiveRecommendedIds.length
        : adaptiveCountForTask) *
        avgSecPerQ) /
        60
    )
  );

  const adaptiveDetail = primaryFocusTopic
    ? primaryFocusTopic.category === 'weak_topic'
      ? `เน้นแก้จุดอ่อน: ${primaryFocusTopic.subjectNameTh} — ${primaryFocusTopic.topic} (${primaryFocusTopic.reasonTh})`
      : primaryFocusTopic.category === 'insufficient_evidence'
        ? `เก็บหลักฐานเพิ่มเติม: ${primaryFocusTopic.subjectNameTh} — ${primaryFocusTopic.topic} (${primaryFocusTopic.reasonTh})`
        : `ทบทวน/ยืนยันความเข้าใจ: ${primaryFocusTopic.subjectNameTh} — ${primaryFocusTopic.topic}`
    : activePhase.focusDescription;

  const dailyChecklist: StudyPlanChecklistItem[] = [
    {
      id: 'task-daily-pretest',
      label: `Daily Pretest ประจำวัน (${db.dailyPretest.defaultCount} ข้อ)`,
      detail: dailyPretestDoneToday
        ? 'ทำครบแล้ววันนี้ · รักษา Streak สำเร็จ'
        : 'อุ่นเครื่องครบ 6 วิชา (คณิต วิทย์ อังกฤษ ไทย สังคม ความถนัด)',
      done: dailyPretestDoneToday,
      actionType: 'daily_pretest',
      questionCount: db.dailyPretest.defaultCount,
      estimatedMinutes: pretestMinutes,
    },
    {
      id: 'task-spaced-review',
      label: `ทบทวนข้อที่เคยผิดตามรอบ Spaced Repetition (${dueReviewCount} ข้อ)`,
      detail:
        dueReviewCount > 0
          ? 'มีข้อสอบครบกำหนดทบทวนรอบ 1/3/7/14/30 วันแล้ว (คัดกรองข้อที่ถูกถอนออกแล้ว)'
          : 'ไม่มีข้อสอบค้างครบกำหนดวันนี้',
      done: dueReviewCount === 0,
      actionType: 'spaced_review',
      questionCount: Math.max(1, reviewCountForTask),
      estimatedMinutes: reviewMinutes,
      recommendedQuestionIds: activeDueWrongBookIds.slice(0, 20),
    },
    {
      id: 'task-adaptive-phase',
      label:
        activePhase.key === 'mock_exams'
          ? `จำลองสอบจับเวลา (${adaptiveCountForTask} ข้อ)`
          : primaryFocusTopic
            ? `ชุดฝึก P3 ตามแผน: ${primaryFocusTopic.topic} (${adaptiveRecommendedIds.length > 0 ? adaptiveRecommendedIds.length : adaptiveCountForTask} ข้อ)`
            : `ชุดฝึกปรับระดับตามแผน ${activePhase.titleTh.split(':')[0]} (${adaptiveCountForTask} ข้อ)`,
      detail: adaptiveDetail,
      done: todayCompletedQuestions >= todayRecommendedQuestions,
      actionType: activePhase.key === 'mock_exams' ? 'mock_exam' : 'adaptive_drill',
      questionCount:
        activePhase.key !== 'mock_exams' && adaptiveRecommendedIds.length > 0
          ? adaptiveRecommendedIds.length
          : adaptiveCountForTask,
      estimatedMinutes: adaptiveMinutes,
      recommendedQuestionIds:
        activePhase.key !== 'mock_exams' ? adaptiveRecommendedIds : undefined,
      unseenShortfall: adaptiveHasShortfall,
      unseenShortfallNoteTh: adaptiveShortfallNoteTh,
    },
  ];

  const estimatedTotalMinutes = dailyChecklist.reduce((sum, item) => sum + item.estimatedMinutes, 0);
  const unseenShortfallCount = topicRecommendations.filter((r) => r.unseenShortfall).length;

  return {
    totalPlanDays,
    currentDay,
    daysRemaining,
    progressPercent,
    activePhase,
    phases,
    todayRecommendedQuestions,
    workloadAdjustmentReason,
    todayCompletedQuestions,
    dueReviewCount,
    dailyChecklist,
    p3PolicyVersion: p3Report.policyVersion,
    p3Policy: effectivePolicy,
    p3Report,
    p3ReadinessSufficient: readiness.hasSufficientData,
    p3ReadinessStatusLabel: readiness.statusLabel,
    p3ReadinessScore: readiness.overallScore,
    estimatedTotalMinutes,
    weakTopics,
    insufficientEvidenceTopics,
    verifyConsolidateTopics,
    topicRecommendations,
    unseenShortfallCount,
    excludedWithdrawnCount,
    activeDueWrongBookIds,
  };
}

function buildPinnedFocusSnapshot(overview: StudyPlanOverview): StudyPlanPinnedTopic[] {
  const combined = [
    ...overview.weakTopics.slice(0, 4),
    ...overview.insufficientEvidenceTopics.slice(0, 2),
  ].slice(0, 6);
  return combined.map((rec) => ({
    subject: rec.subject,
    topic: rec.topic,
    category: rec.category,
    recommendedQuestions: rec.recommendedQuestions,
  }));
}

function formatPinnedTopicsSummary(topics: StudyPlanPinnedTopic[] | undefined): string {
  if (!topics || topics.length === 0) return 'ยังไม่ผูกหัวข้อ P3';
  const shown = topics.slice(0, 3).map((t) => t.topic);
  return topics.length > 3 ? `${shown.join(', ')} (+${topics.length - 3} บท)` : shown.join(', ');
}

/**
 * Pure read-only Preview of a study plan adjustment (WP-06).
 * NEVER mutates `db` or `db.studyPlan`; safe to call repeatedly and cancel with zero side effects.
 */
export function previewStudyPlanAdjustment(
  db: AppDatabase,
  draft: Partial<Pick<StudyPlanState, 'examDate' | 'baseDailyQuestions' | 'autoAdjustWorkload'>> & {
    syncP3FocusTopics?: boolean;
  },
  todayYmd: string = getLocalDateKey(),
  options: StudyPlannerOptions = {}
): StudyPlanAdjustmentPreview {
  const currentPlan = db.studyPlan;
  const currentOverview = buildStudyPlanOverview(db, todayYmd, options);

  const nextExamDate = draft.examDate
    ? normalizeCalendarDateYmd(draft.examDate, currentPlan.examDate)
    : currentPlan.examDate;
  const nextBaseDaily =
    typeof draft.baseDailyQuestions === 'number' && Number.isFinite(draft.baseDailyQuestions)
      ? clamp(Math.round(draft.baseDailyQuestions), 6, 60)
      : currentPlan.baseDailyQuestions;
  const nextAutoAdjust =
    typeof draft.autoAdjustWorkload === 'boolean'
      ? draft.autoAdjustWorkload
      : currentPlan.autoAdjustWorkload;

  // Build candidate plan keeping startDate & completedMilestones 100% intact
  const draftPlanForEval: StudyPlanState = {
    ...currentPlan,
    startDate: currentPlan.startDate,
    examDate: nextExamDate,
    baseDailyQuestions: nextBaseDaily,
    autoAdjustWorkload: nextAutoAdjust,
    completedMilestones: [...(currentPlan.completedMilestones ?? [])],
  };

  const previewOverview = buildStudyPlanOverview(
    { ...db, studyPlan: draftPlanForEval },
    todayYmd,
    options
  );

  const shouldSyncP3 = draft.syncP3FocusTopics !== false;
  const nextPinnedTopics = shouldSyncP3
    ? buildPinnedFocusSnapshot(previewOverview)
    : currentPlan.pinnedFocusTopics;

  const proposedPlan: StudyPlanState = {
    ...draftPlanForEval,
    lastSyncedPolicyVersion: previewOverview.p3PolicyVersion,
    pinnedFocusTopics: nextPinnedTopics,
  };

  const changes: StudyPlanAdjustmentDiffItem[] = [];
  if (currentPlan.examDate !== proposedPlan.examDate) {
    changes.push({
      field: 'examDate',
      labelTh: 'วันสอบเป้าหมาย',
      before: currentPlan.examDate,
      after: proposedPlan.examDate,
    });
  }
  if (currentPlan.baseDailyQuestions !== proposedPlan.baseDailyQuestions) {
    changes.push({
      field: 'baseDailyQuestions',
      labelTh: 'เป้าหมายจำนวนข้อพื้นฐาน/วัน',
      before: `${currentPlan.baseDailyQuestions} ข้อ/วัน`,
      after: `${proposedPlan.baseDailyQuestions} ข้อ/วัน`,
    });
  }
  if (currentPlan.autoAdjustWorkload !== proposedPlan.autoAdjustWorkload) {
    changes.push({
      field: 'autoAdjustWorkload',
      labelTh: 'ปรับภาระงานอัตโนมัติตาม P3',
      before: currentPlan.autoAdjustWorkload ? 'เปิดใช้งาน' : 'ปิดใช้งาน',
      after: proposedPlan.autoAdjustWorkload ? 'เปิดใช้งาน' : 'ปิดใช้งาน',
    });
  }
  if ((currentPlan.lastSyncedPolicyVersion ?? '') !== previewOverview.p3PolicyVersion) {
    changes.push({
      field: 'policyVersion',
      labelTh: 'เวอร์ชันนโยบาย Mastery (P3)',
      before: currentPlan.lastSyncedPolicyVersion ? `v${currentPlan.lastSyncedPolicyVersion}` : 'ยังไม่ซิงก์',
      after: `v${previewOverview.p3PolicyVersion}`,
    });
  }

  const prevPinnedKey = JSON.stringify(currentPlan.pinnedFocusTopics ?? []);
  const nextPinnedKey = JSON.stringify(proposedPlan.pinnedFocusTopics ?? []);
  if (prevPinnedKey !== nextPinnedKey) {
    changes.push({
      field: 'pinnedFocusTopics',
      labelTh: 'ลำดับหัวข้อโฟกัสจากผล P3',
      before: formatPinnedTopicsSummary(currentPlan.pinnedFocusTopics),
      after: formatPinnedTopicsSummary(proposedPlan.pinnedFocusTopics),
    });
  }

  return {
    hasChanges: changes.length > 0,
    changes,
    policyVersion: previewOverview.p3PolicyVersion,
    currentOverview,
    previewOverview,
    proposedPlan,
    preservedCompletedMilestonesCount: (currentPlan.completedMilestones ?? []).length,
    preservedTodayCompletedQuestions: currentOverview.todayCompletedQuestions,
    unseenShortfallCount: previewOverview.unseenShortfallCount,
    excludedWithdrawnCount: previewOverview.excludedWithdrawnCount,
    guaranteeTh:
      'ประวัติการทำข้อสอบ ผลคะแนนเดิม และงานที่ทำเสร็จแล้วทั้งหมดจะถูกเก็บรักษาไว้ครบถ้วน (ไม่ลบหรือรีเซ็ตข้อมูล)',
  };
}

/**
 * Applies a previously previewed StudyPlanAdjustmentPreview onto `currentPlan`,
 * strictly preserving `startDate` and `completedMilestones`.
 */
export function applyStudyPlanAdjustment(
  currentPlan: StudyPlanState,
  preview: StudyPlanAdjustmentPreview,
  nowIso: string = new Date().toISOString()
): StudyPlanState {
  return {
    ...currentPlan,
    examDate: preview.proposedPlan.examDate,
    baseDailyQuestions: preview.proposedPlan.baseDailyQuestions,
    autoAdjustWorkload: preview.proposedPlan.autoAdjustWorkload,
    startDate: currentPlan.startDate,
    completedMilestones: [...(currentPlan.completedMilestones ?? [])],
    lastSyncedPolicyVersion: preview.policyVersion,
    lastRebuiltAt: nowIso,
    pinnedFocusTopics: preview.proposedPlan.pinnedFocusTopics
      ? preview.proposedPlan.pinnedFocusTopics.map((t) => ({ ...t }))
      : currentPlan.pinnedFocusTopics,
  };
}
