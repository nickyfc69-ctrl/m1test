import { SUBJECTS, SUBJECT_MAP } from '../types/exam.ts';
import type {
  AppDatabase,
  ErrorCauseKey,
  ExamSession,
  MasteryPolicyChangeDiffItem,
  MasteryPolicyConfig,
  MasteryPolicyEditableFields,
  MasteryPolicyValidationError,
  MasteryPolicyValidationResult,
  Question,
  QuestionAttempt,
  SubjectKey,
  TopicMasteryTier,
  WrongAnswerEntry,
} from '../types/exam.ts';
import { getBangkokDateKey, daysBetweenYmd } from './dateUtils.ts';
import { classifyAttemptEvidence } from './ruleAnswerGrader.ts';
import { inferSubjectFromQuestionId, summarizeSessionAttempts } from './reportMetrics.ts';

/**
 * P3-METRICS & P3-LEARNING Deterministic Mastery, Evidence & Guidance Engine
 *
 * Guarantees:
 * - Strictly separates 3 dimensions:
 *   1) Set Score (score / totalQuestions) vs Answered Accuracy (correct / attempted) + skippedCount
 *   2) Verified Independent Understanding (independent_correct only; assisted & legacy untracked kept separate)
 *   3) Independent Fluency (solving speed strictly on independent_correct, separated MCQ vs text/structured)
 * - Versioned, configurable mastery policy with hysteresis (never promotes on 1 session or demotes on 1 slip).
 * - Legacy pre-P2 attempts (`assistanceTracked !== true`) NEVER inflate independent mastery.
 */

export const P3_MASTERY_POLICY_VERSION = '2026-12-12-p3.1';

export const DEFAULT_MASTERY_POLICY: MasteryPolicyConfig = Object.freeze({
  version: P3_MASTERY_POLICY_VERSION,
  minUniqueQuestions: 3,
  minSessions: 2,
  minIndependentAccuracyPct: 65,
  promoteMasteredAccuracyPct: 80,
  demoteMasteredAccuracyPct: 70,
  minRecentCoverageDays: 30,
});

export const MASTERY_POLICY_BOUNDS = {
  minUniqueQuestions: { min: 2, max: 30, labelTh: 'จำนวนข้อใหม่ไม่ซ้ำขั้นต่ำ', unitTh: 'ข้อ' },
  minSessions: { min: 2, max: 10, labelTh: 'จำนวนรอบสอบขั้นต่ำ', unitTh: 'รอบ' },
  minIndependentAccuracyPct: { min: 30, max: 95, labelTh: 'ความแม่นยำทำเองขั้นต่ำ (ระดับเข้าใจดี)', unitTh: '%' },
  demoteMasteredAccuracyPct: { min: 40, max: 95, labelTh: 'เกณฑ์คงระดับยืนยันแล้ว (Hysteresis Floor)', unitTh: '%' },
  promoteMasteredAccuracyPct: { min: 50, max: 100, labelTh: 'เกณฑ์เลื่อนขั้นยืนยันแล้ว (Mastered)', unitTh: '%' },
  minRecentCoverageDays: { min: 7, max: 365, labelTh: 'ช่วงวันหลักฐานล่าสุด (Recency Window)', unitTh: 'วัน' },
  minHysteresisGapPct: 5,
} as const;

let activeMasteryPolicyRuntime: MasteryPolicyConfig = { ...DEFAULT_MASTERY_POLICY };

export function getActiveMasteryPolicy(): MasteryPolicyConfig {
  return { ...activeMasteryPolicyRuntime };
}

export function setActiveMasteryPolicy(policy: MasteryPolicyConfig | null | undefined): MasteryPolicyConfig {
  if (!policy) {
    activeMasteryPolicyRuntime = { ...DEFAULT_MASTERY_POLICY };
    return getActiveMasteryPolicy();
  }
  const check = validateMasteryPolicyInput(policy);
  if (!check.valid || !check.normalized) {
    return getActiveMasteryPolicy();
  }
  const version =
    typeof policy.version === 'string' && policy.version.trim().length > 0
      ? policy.version.trim().slice(0, 64)
      : P3_MASTERY_POLICY_VERSION;
  activeMasteryPolicyRuntime = {
    version,
    ...check.normalized,
  };
  return getActiveMasteryPolicy();
}

export function validateMasteryPolicyInput(
  raw: Partial<MasteryPolicyEditableFields> | Record<string, unknown> | null | undefined
): MasteryPolicyValidationResult {
  const errors: MasteryPolicyValidationError[] = [];
  if (!raw || typeof raw !== 'object') {
    return {
      valid: false,
      errors: [
        {
          field: 'minUniqueQuestions',
          code: 'INVALID_PAYLOAD',
          message: 'ข้อมูลนโยบาย Mastery ไม่ถูกต้อง',
        },
      ],
    };
  }

  const checkIntField = (
    field: keyof MasteryPolicyEditableFields,
    bounds: { min: number; max: number; labelTh: string; unitTh: string }
  ): number | null => {
    const val = (raw as Record<string, unknown>)[field];
    const num = typeof val === 'number' ? val : Number(val);
    if (
      val === null ||
      val === undefined ||
      val === '' ||
      typeof val === 'boolean' ||
      !Number.isFinite(num) ||
      !Number.isInteger(num)
    ) {
      errors.push({
        field,
        code: 'INVALID_INTEGER',
        message: `${bounds.labelTh} ต้องเป็นจำนวนเต็มระหว่าง ${bounds.min}–${bounds.max} ${bounds.unitTh}`,
      });
      return null;
    }
    if (num < bounds.min || num > bounds.max) {
      errors.push({
        field,
        code: 'OUT_OF_RANGE',
        message: `${bounds.labelTh} ต้องอยู่ระหว่าง ${bounds.min}–${bounds.max} ${bounds.unitTh} (ได้รับ ${num})`,
      });
      return null;
    }
    return num;
  };

  const minUniqueQuestions = checkIntField(
    'minUniqueQuestions',
    MASTERY_POLICY_BOUNDS.minUniqueQuestions
  );
  const minSessions = checkIntField('minSessions', MASTERY_POLICY_BOUNDS.minSessions);
  const minIndependentAccuracyPct = checkIntField(
    'minIndependentAccuracyPct',
    MASTERY_POLICY_BOUNDS.minIndependentAccuracyPct
  );
  const demoteMasteredAccuracyPct = checkIntField(
    'demoteMasteredAccuracyPct',
    MASTERY_POLICY_BOUNDS.demoteMasteredAccuracyPct
  );
  const promoteMasteredAccuracyPct = checkIntField(
    'promoteMasteredAccuracyPct',
    MASTERY_POLICY_BOUNDS.promoteMasteredAccuracyPct
  );
  const minRecentCoverageDays = checkIntField(
    'minRecentCoverageDays',
    MASTERY_POLICY_BOUNDS.minRecentCoverageDays
  );

  // Strict threshold order & hysteresis invariants (prevents single-slip oscillation and inverted tiers)
  if (
    minIndependentAccuracyPct !== null &&
    demoteMasteredAccuracyPct !== null &&
    minIndependentAccuracyPct > demoteMasteredAccuracyPct
  ) {
    errors.push({
      field: 'thresholdOrder',
      code: 'PROFICIENT_ABOVE_DEMOTE',
      message: `เกณฑ์ระดับเข้าใจดี (${minIndependentAccuracyPct}%) ต้องไม่สูงกว่าเกณฑ์คงระดับยืนยันแล้ว (${demoteMasteredAccuracyPct}%)`,
    });
  }

  if (
    minIndependentAccuracyPct !== null &&
    promoteMasteredAccuracyPct !== null &&
    minIndependentAccuracyPct >= promoteMasteredAccuracyPct
  ) {
    errors.push({
      field: 'thresholdOrder',
      code: 'PROFICIENT_NOT_BELOW_PROMOTE',
      message: `เกณฑ์ระดับเข้าใจดี (${minIndependentAccuracyPct}%) ต้องต่ำกว่าเกณฑ์เลื่อนขั้นยืนยันแล้ว (${promoteMasteredAccuracyPct}%)`,
    });
  }

  if (
    demoteMasteredAccuracyPct !== null &&
    promoteMasteredAccuracyPct !== null
  ) {
    if (demoteMasteredAccuracyPct >= promoteMasteredAccuracyPct) {
      errors.push({
        field: 'thresholdOrder',
        code: 'DEMOTE_NOT_BELOW_PROMOTE',
        message: `เกณฑ์คงระดับยืนยันแล้ว (${demoteMasteredAccuracyPct}%) ต้องต่ำกว่าเกณฑ์เลื่อนขั้น (${promoteMasteredAccuracyPct}%) เพื่อรักษา Hysteresis`,
      });
    } else if (
      promoteMasteredAccuracyPct - demoteMasteredAccuracyPct <
      MASTERY_POLICY_BOUNDS.minHysteresisGapPct
    ) {
      errors.push({
        field: 'thresholdOrder',
        code: 'HYSTERESIS_BAND_TOO_NARROW',
        message: `ช่วงกันการแกว่งของระดับ (Promote − Demote) ต้องห่างกันอย่างน้อย ${MASTERY_POLICY_BOUNDS.minHysteresisGapPct}%`,
      });
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    normalized: {
      minUniqueQuestions: minUniqueQuestions!,
      minSessions: minSessions!,
      minIndependentAccuracyPct: minIndependentAccuracyPct!,
      promoteMasteredAccuracyPct: promoteMasteredAccuracyPct!,
      demoteMasteredAccuracyPct: demoteMasteredAccuracyPct!,
      minRecentCoverageDays: minRecentCoverageDays!,
    },
  };
}

export function diffMasteryPolicies(
  before: MasteryPolicyEditableFields,
  after: MasteryPolicyEditableFields
): MasteryPolicyChangeDiffItem[] {
  const fields: Array<keyof MasteryPolicyEditableFields> = [
    'minUniqueQuestions',
    'minSessions',
    'minIndependentAccuracyPct',
    'demoteMasteredAccuracyPct',
    'promoteMasteredAccuracyPct',
    'minRecentCoverageDays',
  ];
  const diffs: MasteryPolicyChangeDiffItem[] = [];
  for (const field of fields) {
    if (before[field] !== after[field]) {
      const meta = MASTERY_POLICY_BOUNDS[field];
      diffs.push({
        field,
        labelTh: meta.labelTh,
        unitTh: meta.unitTh,
        before: before[field],
        after: after[field],
      });
    }
  }
  return diffs;
}

export function isMatchingDefaultMasteryPolicy(policy: MasteryPolicyEditableFields): boolean {
  return diffMasteryPolicies(DEFAULT_MASTERY_POLICY, policy).length === 0;
}

export interface EvidenceBreakdownSummary {
  totalQuestionsInSets: number;
  attemptedCount: number;
  unansweredCount: number;
  skippedCount: number;
  correctTotal: number;
  independentCorrect: number;
  assistedCorrect: number;
  legacyUntrackedCorrect: number;
  incorrectCount: number;
  unknownSelfReported: number;
  needsVerificationCount: number;
  hintsUsedTotal: number;
  /** 1) Set score across all questions in completed sets (prevents skipping from inflating score) */
  setScorePct: number | null;
  /** Accuracy strictly among answered + unknown attempts */
  answeredAccuracyPct: number | null;
  /** 2) Verified independent understanding % among P2-tracked attempts (excludes legacy unknown) */
  verifiedIndependentPct: number | null;
  trackedAttemptsCount: number;
  /** 3) Fluency (avg sec) strictly on independent_correct attempts, separated by input format */
  independentMcqAvgSec: number | null;
  independentTextAvgSec: number | null;
}

export interface TopicMasterySummary {
  subject: SubjectKey;
  subjectNameTh: string;
  topic: string;
  tier: TopicMasteryTier;
  uniqueQuestionsAttempted: number;
  sessionCount: number;
  totalAttempts: number;
  trackedAttempts: number;
  independentCorrect: number;
  assistedCorrect: number;
  legacyUntrackedCorrect: number;
  unknownCount: number;
  independentAccuracyPct: number | null;
  overallAccuracyPct: number | null;
  independentAvgSec: number | null;
  recommendedSec: number;
  lastPracticedDate: string | null;
  recentWithinWindow: boolean;
  questionIds: string[];
  unseenQuestionIds: string[];
  reasonTh: string;
}

export interface RecommendedNextAction {
  kind: 'sr_review' | 'weak_topic' | 'verify_rapid' | 'daily_pretest' | 'challenge';
  titleTh: string;
  detailTh: string;
  ctaLabelTh: string;
  subject?: SubjectKey | 'all';
  topic?: string;
  questionIds?: string[];
  targetModule: 'wrong_book' | 'weak_point' | 'practice' | 'exam';
}

export interface ParentHomeGuidanceItem {
  priority: 'high' | 'medium' | 'positive';
  titleTh: string;
  detailTh: string;
}

export interface P3MasteryReport {
  policyVersion: string;
  policyDisclaimer: string;
  evidence: EvidenceBreakdownSummary;
  topicMasteries: TopicMasterySummary[];
  masteredTopicCount: number;
  proficientTopicCount: number;
  developingTopicCount: number;
  insufficientTopicCount: number;
  missingTopics: Array<{ subject: SubjectKey; subjectNameTh: string; topic: string }>;
  nextAction: RecommendedNextAction;
  parentGuidance: ParentHomeGuidanceItem[];
}

export function inferSystemErrorCause(
  attempt: QuestionAttempt,
  question?: Question | null
): ErrorCauseKey {
  if (attempt.isUnknown) return 'unknown';
  const recSec = question?.recommendedSeconds ?? 60;
  if (attempt.timeSpentSec > 0 && attempt.timeSpentSec <= 4) {
    return 'misread';
  }
  if (attempt.timeSpentSec >= recSec * 1.45) {
    return 'time_pressure';
  }
  if (question?.questionType === 'numeric_unit') {
    return 'unit';
  }
  if (question?.subject === 'math' || question?.questionType === 'numeric' || question?.questionType === 'fraction') {
    return 'calculation';
  }
  return 'concept';
}

/**
 * Computes the 3 separated P3 metrics across a list of completed sessions.
 * Shared across Student Dashboard, Parent Dashboard, and Parent PDF so every screen matches 100%.
 */
export function computeEvidenceBreakdown(
  sessions: ExamSession[],
  questionMap: Map<string, Question>
): EvidenceBreakdownSummary {
  let totalQuestionsInSets = 0;
  let attemptedCount = 0;
  let unansweredCount = 0;
  let skippedCount = 0;
  let correctTotal = 0;
  let independentCorrect = 0;
  let assistedCorrect = 0;
  let legacyUntrackedCorrect = 0;
  let incorrectCount = 0;
  let unknownSelfReported = 0;
  let needsVerificationCount = 0;
  let hintsUsedTotal = 0;
  let trackedAttemptsCount = 0;

  let indepMcqSec = 0;
  let indepMcqCount = 0;
  let indepTextSec = 0;
  let indepTextCount = 0;

  for (const session of sessions) {
    if (!session || session.status !== 'completed') continue;
    const bd = summarizeSessionAttempts(session);
    totalQuestionsInSets += bd.totalQuestions;
    unansweredCount += bd.unansweredCount;

    const qIds = Array.isArray(session.questionIds) ? session.questionIds : [];
    const attempts = session.attempts ?? {};

    for (const qId of qIds) {
      const att = attempts[qId];
      if (!att) continue;
      // WP-04: Withdrawn defective questions never penalize mastery and never inflate independent skill evidence.
      if (att.withdrawn) {
        if (att.withdrawn.effectiveRule !== 'exclude_from_total' && att.isCorrect === true) {
          attemptedCount += 1;
          correctTotal += 1;
        }
        continue;
      }
      if (att.skipped) skippedCount += 1;

      const q = questionMap.get(qId);
      const isText = Boolean(q && q.questionType && q.questionType !== 'mcq');
      const classified = classifyAttemptEvidence(att, { isTextInput: isText });

      if (classified.evidenceStatus === 'unanswered') continue;

      attemptedCount += 1;
      if (att.assistanceTracked === true) {
        trackedAttemptsCount += 1;
        hintsUsedTotal += att.hintsUsedCount ?? 0;
      }
      if (classified.needsVerification) {
        needsVerificationCount += 1;
      }

      switch (classified.evidenceStatus) {
        case 'independent_correct':
          correctTotal += 1;
          independentCorrect += 1;
          if (isText) {
            indepTextSec += Math.max(0, att.timeSpentSec || 0);
            indepTextCount += 1;
          } else {
            indepMcqSec += Math.max(0, att.timeSpentSec || 0);
            indepMcqCount += 1;
          }
          break;
        case 'assisted_correct':
          correctTotal += 1;
          assistedCorrect += 1;
          break;
        case 'legacy_untracked_correct':
          correctTotal += 1;
          legacyUntrackedCorrect += 1;
          break;
        case 'unknown_self_reported':
          unknownSelfReported += 1;
          break;
        case 'incorrect':
          incorrectCount += 1;
          break;
      }
    }
  }

  // Skipped count is at least unansweredCount if unanswered weren't explicitly flagged skipped
  const effectiveSkipped = Math.max(skippedCount, unansweredCount);

  return {
    totalQuestionsInSets,
    attemptedCount,
    unansweredCount,
    skippedCount: effectiveSkipped,
    correctTotal,
    independentCorrect,
    assistedCorrect,
    legacyUntrackedCorrect,
    incorrectCount,
    unknownSelfReported,
    needsVerificationCount,
    hintsUsedTotal,
    setScorePct:
      totalQuestionsInSets > 0
        ? Math.round((correctTotal / totalQuestionsInSets) * 1000) / 10
        : null,
    answeredAccuracyPct:
      attemptedCount > 0 ? Math.round((correctTotal / attemptedCount) * 1000) / 10 : null,
    verifiedIndependentPct:
      trackedAttemptsCount > 0
        ? Math.round((independentCorrect / trackedAttemptsCount) * 1000) / 10
        : null,
    trackedAttemptsCount,
    independentMcqAvgSec:
      indepMcqCount > 0 ? Math.round((indepMcqSec / indepMcqCount) * 10) / 10 : null,
    independentTextAvgSec:
      indepTextCount > 0 ? Math.round((indepTextSec / indepTextCount) * 10) / 10 : null,
  };
}

/**
 * Evaluates full P3 Mastery Report (3 separated metrics, versioned topic mastery with hysteresis,
 * missing topic coverage, next recommended action, and parent home guidance).
 */
export function computeP3MasteryReport(
  db: AppDatabase,
  options: {
    policy?: Partial<MasteryPolicyConfig>;
    now?: Date;
  } = {}
): P3MasteryReport {
  const policy: MasteryPolicyConfig = {
    ...activeMasteryPolicyRuntime,
    ...(options.policy ?? {}),
  };
  const now = options.now ?? new Date();
  const todayYmd = getBangkokDateKey(now);

  const qMap = new Map<string, Question>();
  for (const q of db.questions) {
    qMap.set(q.id, q);
  }

  const completedHistory = (db.history ?? []).filter((s) => s && s.status === 'completed');
  const evidence = computeEvidenceBreakdown(completedHistory, qMap);

  interface TopicAcc {
    subject: SubjectKey;
    topic: string;
    questionIds: string[];
    attemptedQuestionIds: Set<string>;
    sessionIds: Set<string>;
    totalAttempts: number;
    trackedAttempts: number;
    correctTotal: number;
    independentCorrect: number;
    assistedCorrect: number;
    legacyUntrackedCorrect: number;
    unknownCount: number;
    indepSecTotal: number;
    indepCount: number;
    recSecTotal: number;
    recSecCount: number;
    lastPracticedDate: string | null;
    everReachedMastered: boolean;
  }

  const topicMap = new Map<string, TopicAcc>();
  for (const q of db.questions) {
    if (!q.active || (q.reviewStatus ?? 'approved') !== 'approved') continue;
    const key = `${q.subject}::${q.topic}`;
    let acc = topicMap.get(key);
    if (!acc) {
      acc = {
        subject: q.subject,
        topic: q.topic,
        questionIds: [],
        attemptedQuestionIds: new Set<string>(),
        sessionIds: new Set<string>(),
        totalAttempts: 0,
        trackedAttempts: 0,
        correctTotal: 0,
        independentCorrect: 0,
        assistedCorrect: 0,
        legacyUntrackedCorrect: 0,
        unknownCount: 0,
        indepSecTotal: 0,
        indepCount: 0,
        recSecTotal: 0,
        recSecCount: 0,
        lastPracticedDate: null,
        everReachedMastered: false,
      };
      topicMap.set(key, acc);
    }
    acc.questionIds.push(q.id);
    acc.recSecTotal += q.recommendedSeconds || 60;
    acc.recSecCount += 1;
  }

  // Process chronologically (oldest -> newest) so hysteresis tracks prior mastered state cleanly
  const chronological = [...completedHistory].sort((a, b) =>
    (a.completedAt ?? a.updatedAt ?? '').localeCompare(b.completedAt ?? b.updatedAt ?? '')
  );

  for (const session of chronological) {
    const sessDate = getBangkokDateKey(session.completedAt ?? session.updatedAt);
    const qIds = Array.isArray(session.questionIds) ? session.questionIds : [];
    const attempts = session.attempts ?? {};

    for (const qId of qIds) {
      const att = attempts[qId];
      if (!att || att.withdrawn) continue;
      const q = qMap.get(qId);
      const isText = Boolean(q && q.questionType && q.questionType !== 'mcq');
      const classified = classifyAttemptEvidence(att, { isTextInput: isText });
      if (classified.evidenceStatus === 'unanswered') continue;

      const subj: SubjectKey | null =
        q?.subject ??
        inferSubjectFromQuestionId(qId) ??
        (session.subjectFilter !== 'all' ? session.subjectFilter : null);
      if (!subj) continue;
      const topicName = q?.topic || `บทเรียนทั่วไป (${SUBJECT_MAP[subj].nameTh})`;
      const key = `${subj}::${topicName}`;

      let acc = topicMap.get(key);
      if (!acc) {
        acc = {
          subject: subj,
          topic: topicName,
          questionIds: [qId],
          attemptedQuestionIds: new Set<string>(),
          sessionIds: new Set<string>(),
          totalAttempts: 0,
          trackedAttempts: 0,
          correctTotal: 0,
          independentCorrect: 0,
          assistedCorrect: 0,
          legacyUntrackedCorrect: 0,
          unknownCount: 0,
          indepSecTotal: 0,
          indepCount: 0,
          recSecTotal: q?.recommendedSeconds ?? 60,
          recSecCount: 1,
          lastPracticedDate: null,
          everReachedMastered: false,
        };
        topicMap.set(key, acc);
      }

      acc.attemptedQuestionIds.add(qId);
      acc.sessionIds.add(session.id);
      acc.totalAttempts += 1;
      if (!acc.lastPracticedDate || sessDate > acc.lastPracticedDate) {
        acc.lastPracticedDate = sessDate;
      }

      if (att.assistanceTracked === true) {
        acc.trackedAttempts += 1;
      }
      if (classified.evidenceStatus === 'independent_correct') {
        acc.correctTotal += 1;
        acc.independentCorrect += 1;
        acc.indepSecTotal += Math.max(0, att.timeSpentSec || 0);
        acc.indepCount += 1;
      } else if (classified.evidenceStatus === 'assisted_correct') {
        acc.correctTotal += 1;
        acc.assistedCorrect += 1;
      } else if (classified.evidenceStatus === 'legacy_untracked_correct') {
        acc.correctTotal += 1;
        acc.legacyUntrackedCorrect += 1;
      } else if (classified.evidenceStatus === 'unknown_self_reported') {
        acc.unknownCount += 1;
      }

      // Check intermediate promotion for hysteresis tracking
      if (
        acc.attemptedQuestionIds.size >= policy.minUniqueQuestions &&
        acc.sessionIds.size >= policy.minSessions &&
        acc.trackedAttempts >= policy.minUniqueQuestions
      ) {
        const runningIndepPct = (acc.independentCorrect / acc.trackedAttempts) * 100;
        if (runningIndepPct >= policy.promoteMasteredAccuracyPct) {
          acc.everReachedMastered = true;
        }
      }
    }
  }

  const topicMasteries: TopicMasterySummary[] = Array.from(topicMap.values()).map((acc) => {
    const uniqueCount = acc.attemptedQuestionIds.size;
    const sessCount = acc.sessionIds.size;
    const independentAccuracyPct =
      acc.trackedAttempts > 0
        ? Math.round((acc.independentCorrect / acc.trackedAttempts) * 1000) / 10
        : null;
    const overallAccuracyPct =
      acc.totalAttempts > 0
        ? Math.round((acc.correctTotal / acc.totalAttempts) * 1000) / 10
        : null;
    const independentAvgSec =
      acc.indepCount > 0 ? Math.round((acc.indepSecTotal / acc.indepCount) * 10) / 10 : null;
    const recommendedSec =
      acc.recSecCount > 0 ? Math.round(acc.recSecTotal / acc.recSecCount) : 60;
    const recentWithinWindow =
      Boolean(acc.lastPracticedDate) &&
      daysBetweenYmd(acc.lastPracticedDate!, todayYmd) <= policy.minRecentCoverageDays;

    const unseenQuestionIds = acc.questionIds.filter((id) => !acc.attemptedQuestionIds.has(id));

    let tier: TopicMasteryTier = 'insufficient';
    let reasonTh = `ยังทำข้อใหม่ไม่ครบขั้นต่ำ (${uniqueCount}/${policy.minUniqueQuestions} ข้อ · ${sessCount}/${policy.minSessions} รอบ)`;

    // Strictly require tracked P2 attempts to claim verified mastery; legacy untracked alone cannot auto-promote to mastered!
    const hasEnoughVolume =
      uniqueCount >= policy.minUniqueQuestions && sessCount >= policy.minSessions;

    if (acc.totalAttempts === 0) {
      tier = 'insufficient';
      reasonTh = 'ยังไม่ได้ทดสอบบทเรียนนี้';
    } else if (!hasEnoughVolume || acc.trackedAttempts < policy.minUniqueQuestions) {
      tier = 'insufficient';
      if (acc.trackedAttempts === 0 && acc.legacyUntrackedCorrect > 0) {
        reasonTh = `มีข้อมูลเก่า ${acc.totalAttempts} ข้อ (ไม่ระบุการใช้ตัวช่วย) ควรลองทำข้อใหม่แบบไม่ใช้คำใบ้เพื่อยืนยัน`;
      } else {
        reasonTh = `หลักฐานยังไม่พอ (${uniqueCount}/${policy.minUniqueQuestions} ข้อไม่ซ้ำ · ${sessCount}/${policy.minSessions} รอบ)`;
      }
    } else {
      const indepPct = independentAccuracyPct ?? 0;
      const keepMasteredByHysteresis =
        acc.everReachedMastered &&
        indepPct >= policy.demoteMasteredAccuracyPct &&
        recentWithinWindow;

      if ((indepPct >= policy.promoteMasteredAccuracyPct && recentWithinWindow) || keepMasteredByHysteresis) {
        tier = 'mastered';
        reasonTh = `ทำเองถูก ${indepPct}% จาก ${uniqueCount} ข้อ ใน ${sessCount} รอบ (ยืนยันล่าสุดภายใน ${policy.minRecentCoverageDays} วัน)`;
      } else if (indepPct >= policy.minIndependentAccuracyPct) {
        tier = 'proficient';
        reasonTh = recentWithinWindow
          ? `ทำเองถูก ${indepPct}% (ยังต้องทำเพิ่มให้ถึง ${policy.promoteMasteredAccuracyPct}% เพื่อยืนยันเต็มระดับ)`
          : `เคยทำเองถูก ${indepPct}% แต่เว้นช่วงเกิน ${policy.minRecentCoverageDays} วัน ควรทบทวนสั้น ๆ`;
      } else {
        tier = 'developing';
        reasonTh =
          acc.assistedCorrect > 0
            ? `ทำเองถูก ${indepPct}% (ถูกหลังคำใบ้ ${acc.assistedCorrect} ข้อ) ควรฝึกทำเองโดยลดคำใบ้`
            : `ทำเองถูก ${indepPct}% ควรทบทวนแนวคิดและฝึกโจทย์พื้นฐานของบทนี้`;
      }
    }

    return {
      subject: acc.subject,
      subjectNameTh: SUBJECT_MAP[acc.subject].nameTh,
      topic: acc.topic,
      tier,
      uniqueQuestionsAttempted: uniqueCount,
      sessionCount: sessCount,
      totalAttempts: acc.totalAttempts,
      trackedAttempts: acc.trackedAttempts,
      independentCorrect: acc.independentCorrect,
      assistedCorrect: acc.assistedCorrect,
      legacyUntrackedCorrect: acc.legacyUntrackedCorrect,
      unknownCount: acc.unknownCount,
      independentAccuracyPct,
      overallAccuracyPct,
      independentAvgSec,
      recommendedSec,
      lastPracticedDate: acc.lastPracticedDate,
      recentWithinWindow,
      questionIds: acc.questionIds,
      unseenQuestionIds,
      reasonTh,
    };
  });

  // Sort: developing (most urgent) -> proficient -> insufficient (with some attempts) -> insufficient (0) -> mastered
  const tierOrder: Record<TopicMasteryTier, number> = {
    developing: 0,
    proficient: 1,
    insufficient: 2,
    mastered: 3,
  };
  topicMasteries.sort((a, b) => {
    if (tierOrder[a.tier] !== tierOrder[b.tier]) return tierOrder[a.tier] - tierOrder[b.tier];
    const accA = a.independentAccuracyPct ?? a.overallAccuracyPct ?? 999;
    const accB = b.independentAccuracyPct ?? b.overallAccuracyPct ?? 999;
    return accA - accB;
  });

  const masteredTopicCount = topicMasteries.filter((t) => t.tier === 'mastered').length;
  const proficientTopicCount = topicMasteries.filter((t) => t.tier === 'proficient').length;
  const developingTopicCount = topicMasteries.filter((t) => t.tier === 'developing').length;
  const insufficientTopicCount = topicMasteries.filter((t) => t.tier === 'insufficient').length;

  const missingTopics = topicMasteries
    .filter((t) => t.uniqueQuestionsAttempted === 0)
    .map((t) => ({
      subject: t.subject,
      subjectNameTh: t.subjectNameTh,
      topic: t.topic,
    }));

  // Compute single concrete Next Action (always wired to a real existing flow — zero dead buttons)
  const wrongEntries = Object.values(db.wrongBook ?? {}) as WrongAnswerEntry[];
  const nowMs = now.getTime();
  const dueWrong = wrongEntries.filter(
    (w) => !w.mastered && (!w.nextReviewAt || new Date(w.nextReviewAt).getTime() <= nowMs)
  );
  const selfUnderstoodUnverified = wrongEntries.filter(
    (w) => !w.mastered && Boolean(w.selfUnderstoodAt) && (w.verifiedPassCount ?? 0) === 0
  );
  const topDeveloping = topicMasteries.find((t) => t.tier === 'developing');

  let nextAction: RecommendedNextAction;
  if (dueWrong.length > 0) {
    const dueIds = dueWrong.slice(0, 12).map((w) => w.questionId);
    nextAction = {
      kind: 'sr_review',
      titleTh: `ทบทวนข้อที่ครบกำหนดวันนี้ (${dueWrong.length} ข้อ)`,
      detailTh:
        selfUnderstoodUnverified.length > 0
          ? `มี ${selfUnderstoodUnverified.length} ข้อที่กด "ฉันเข้าใจแล้ว" รอทดสอบยืนยันความเข้าใจจริง`
          : 'ทำซ้ำข้อที่เคยผิดหรือกดไม่รู้ตามรอบ Spaced Repetition เพื่อยืนยันความจำระยะยาว',
      ctaLabelTh: `เริ่มทบทวน (${dueIds.length} ข้อ)`,
      questionIds: dueIds,
      targetModule: 'wrong_book',
    };
  } else if (topDeveloping) {
    const drillIds = (
      topDeveloping.unseenQuestionIds.length > 0
        ? topDeveloping.unseenQuestionIds
        : topDeveloping.questionIds
    ).slice(0, 10);
    nextAction = {
      kind: 'weak_topic',
      titleTh: `เสริมจุดอ่อนบท "${topDeveloping.topic}" (${topDeveloping.subjectNameTh})`,
      detailTh: topDeveloping.reasonTh,
      ctaLabelTh: `ฝึกบทนี้ (${drillIds.length} ข้อ)`,
      subject: topDeveloping.subject,
      topic: topDeveloping.topic,
      questionIds: drillIds,
      targetModule: 'weak_point',
    };
  } else if (evidence.needsVerificationCount >= 3) {
    nextAction = {
      kind: 'verify_rapid',
      titleTh: `ยืนยันความเข้าใจจากข้อที่ตอบเร็ว (${evidence.needsVerificationCount} ข้อ)`,
      detailTh: 'มีหลายข้อที่ตอบภายใน ≤4 วินาที แนะนำฝึกแบบค่อย ๆ คิดและเลือกความมั่นใจเพื่อยืนยันว่าเข้าใจจริง',
      ctaLabelTh: 'ฝึกแบบมีคำใบ้ 10 ข้อ',
      subject: 'all',
      targetModule: 'practice',
    };
  } else if (evidence.attemptedCount < 30) {
    nextAction = {
      kind: 'daily_pretest',
      titleTh: 'สะสมหลักฐานครบทั้ง 6 วิชาให้ถึง 30 ข้อ',
      detailTh: `ตอนนี้มีหลักฐาน ${evidence.attemptedCount}/30 ข้อ ทำเพิ่มอีกเล็กน้อยเพื่อให้ระบบประเมินความพร้อมได้ครบถ้วน`,
      ctaLabelTh: 'เริ่มฝึก 10 ข้อ',
      subject: 'all',
      targetModule: 'practice',
    };
  } else {
    nextAction = {
      kind: 'challenge',
      titleTh: 'จำลองสอบจับเวลาเพื่อยืนยันความคล่องสนามจริง',
      detailTh: 'พื้นฐานอยู่ในเกณฑ์ดี ลองทำชุดจำลองสอบจับเวลาโดยไม่ใช้คำใบ้เพื่อวัดความพร้อมจริง',
      ctaLabelTh: 'เริ่มจำลองสอบ 25 ข้อ',
      subject: 'all',
      targetModule: 'exam',
    };
  }

  // Supportive, actionable Parent Home Guidance (never accusatory)
  const parentGuidance: ParentHomeGuidanceItem[] = [];
  if (evidence.attemptedCount === 0) {
    parentGuidance.push({
      priority: 'medium',
      titleTh: 'เริ่มต้นด้วยชุดสั้นวันละ 6–10 ข้อ',
      detailTh: 'ชวนน้องทำแบบฝึกสั้น ๆ สม่ำเสมอทุกวันเพื่อให้ระบบเริ่มเห็นจุดแข็งและบทที่ควรเสริม',
    });
  } else {
    if (evidence.assistedCorrect > 0 && evidence.assistedCorrect >= evidence.independentCorrect) {
      parentGuidance.push({
        priority: 'high',
        titleTh: 'ช่วยให้น้องลองทำเองก่อนเปิดคำใบ้',
        detailTh: `น้องตอบถูกหลังใช้คำใบ้/เฉลย ${evidence.assistedCorrect} ข้อ (ทำเองถูก ${evidence.independentCorrect} ข้อ) ลองชวนน้องอธิบายวิธีคิดด้วยคำพูดของตัวเอง 1–2 ข้อหลังฝึกเสร็จ`,
      });
    }
    if (evidence.unknownSelfReported >= 3) {
      parentGuidance.push({
        priority: 'high',
        titleTh: 'ชมเชยความซื่อสัตย์ที่กด "ไม่รู้" และทบทวนเนื้อหาก่อนฝึกซ้ำ',
        detailTh: `น้องระบุว่า "ไม่รู้" ${evidence.unknownSelfReported} ข้อแทนการเดา ซึ่งเป็นสัญญาณที่ดีมาก ควรทบทวนสรุปบทเรียนหัวข้อนั้นร่วมกันก่อนลองทำข้อใหม่`,
      });
    }
    if (evidence.needsVerificationCount >= 3) {
      parentGuidance.push({
        priority: 'medium',
        titleTh: 'ชวนอ่านโจทย์ให้ครบก่อนเลือกคำตอบ',
        detailTh: `พบ ${evidence.needsVerificationCount} ข้อที่ตอบเร็วภายใน ≤4 วินาที (สถานะ "ต้องยืนยันความเข้าใจ") แนะนำฝึกอ่านคำสำคัญและขีดเส้นใต้สิ่งที่โจทย์ถาม`,
      });
    }
    if (topDeveloping) {
      parentGuidance.push({
        priority: 'high',
        titleTh: `โฟกัสช่วยบท "${topDeveloping.topic}" (${topDeveloping.subjectNameTh})`,
        detailTh: `${topDeveloping.reasonTh} ควรแบ่งเวลาวันละ 10–15 นาทีฝึกเฉพาะบทนี้สลับกับบทที่น้องถนัดเพื่อรักษากำลังใจ`,
      });
    }
    if (evidence.skippedCount > 0) {
      parentGuidance.push({
        priority: 'medium',
        titleTh: `ติดตามข้อที่ข้าม/ยังไม่ตอบ (${evidence.skippedCount} ข้อ)`,
        detailTh: 'คะแนนทั้งชุดกับความแม่นยำเฉพาะข้อที่ตอบแยกแสดงชัดเจน เพื่อให้เห็นภาพรวมจริงไม่ให้การข้ามข้อทำให้คะแนนดูสูงเกินจริง',
      });
    }
    if (parentGuidance.length === 0) {
      parentGuidance.push({
        priority: 'positive',
        titleTh: 'พัฒนาการสม่ำเสมอ รักษาวินัยการทบทวนต่อเนื่อง',
        detailTh: `น้องทำเองถูก ${evidence.independentCorrect} ข้อ (และข้อมูลเก่า ${evidence.legacyUntrackedCorrect} ข้อ) แนะนำคงจังหวะฝึกสั้น ๆ ทุกวันและสลับจำลองสอบจับเวลาสัปดาห์ละ 1–2 ครั้ง`,
      });
    }
  }

  return {
    policyVersion: policy.version,
    policyDisclaimer:
      'เกณฑ์ระดับความเข้าใจนี้เป็นเครื่องมือวางแผนการฝึกฝนของระบบ (แยกข้อมูลทำเอง ถูกหลังคำใบ้ และข้อมูลเก่าที่ไม่ระบุตัวช่วย) ไม่ใช่มาตรฐานรับรองผลการสอบเข้า',
    evidence,
    topicMasteries,
    masteredTopicCount,
    proficientTopicCount,
    developingTopicCount,
    insufficientTopicCount,
    missingTopics,
    nextAction,
    parentGuidance: parentGuidance.slice(0, 4),
  };
}

export function getSubjectMasterySummary(
  topicMasteries: TopicMasterySummary[]
): Array<{
  subject: SubjectKey;
  nameTh: string;
  totalTopics: number;
  mastered: number;
  proficient: number;
  developing: number;
  insufficient: number;
  independentCorrect: number;
  assistedCorrect: number;
  unknownCount: number;
}> {
  return SUBJECTS.map((s) => {
    const list = topicMasteries.filter((t) => t.subject === s.key);
    return {
      subject: s.key,
      nameTh: s.nameTh,
      totalTopics: list.length,
      mastered: list.filter((t) => t.tier === 'mastered').length,
      proficient: list.filter((t) => t.tier === 'proficient').length,
      developing: list.filter((t) => t.tier === 'developing').length,
      insufficient: list.filter((t) => t.tier === 'insufficient').length,
      independentCorrect: list.reduce((a, t) => a + t.independentCorrect, 0),
      assistedCorrect: list.reduce((a, t) => a + t.assistedCorrect, 0),
      unknownCount: list.reduce((a, t) => a + t.unknownCount, 0),
    };
  });
}
