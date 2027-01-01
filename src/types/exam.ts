export type SubjectKey = 'math' | 'science' | 'english' | 'thai' | 'social' | 'aptitude';

export type GradeLevel = 'P4' | 'P5' | 'P6';

export type Difficulty = 'BASIC' | 'NORMAL' | 'ADVANCED' | 'HARD' | 'EXPERT';

export type LegacyDifficulty = Difficulty | 'easy' | 'medium' | 'hard';

export type IllustrationType =
  | 'none'
  | 'geometry'
  | 'bar_model'
  | 'fraction_number_line'
  | 'science_experiment'
  | 'circuit'
  | 'human_body'
  | 'chart_table'
  | 'map_timeline'
  | 'english_scene'
  | 'thai_reading'
  | 'aptitude_pattern';

export type ExamModeType =
  | 'exam'
  | 'full_mock'
  | 'practice'
  | 'learning'
  | 'speed'
  | 'weak_point'
  | 'wrong_book'
  | 'daily_pretest'
  | 'adaptive';

export type AcademicQcStatus =
  | 'DRAFT'
  | 'AUTO_VALIDATED'
  | 'REVIEW_REQUIRED'
  | 'APPROVED'
  | 'REJECTED'
  | 'PUBLISHED';

export type DifficultyLevel6 =
  | 'VERY_EASY'
  | 'EASY'
  | 'MEDIUM'
  | 'HARD'
  | 'VERY_HARD'
  | 'CHALLENGE';

export type QuestionInputType =
  | 'mcq'
  | 'numeric'
  | 'fraction'
  | 'numeric_unit'
  | 'short_answer'
  | 'step_fill'
  | 'matching'
  | 'ordering'
  | 'answer_reason';

export type AttemptConfidence = 'confident' | 'unsure' | 'guess';

export type AttemptEvidenceStatus =
  | 'independent_correct'
  | 'assisted_correct'
  | 'incorrect'
  | 'unknown_self_reported'
  | 'unanswered'
  | 'legacy_untracked_correct';

/** P2-TIME: Explicit exam invigilation policy — defaults to log_only unless supervised_strict is opted in before start. */
export type ExamStrictPolicy = 'log_only' | 'supervised_strict';

/** P3-LEARNING: Structured error root-cause taxonomy (student-selected strictly separated from system-inferred). */
export type ErrorCauseKey =
  | 'concept'
  | 'calculation'
  | 'misread'
  | 'unit'
  | 'time_pressure'
  | 'unknown';

export const ERROR_CAUSE_LABELS: Record<ErrorCauseKey, string> = {
  concept: 'ยังไม่แม่นแนวคิด/หลักการ',
  calculation: 'คิดเลข/คำนวณพลาด',
  misread: 'อ่านโจทย์/เงื่อนไขไม่ครบ',
  unit: 'แปลงหน่วย/ลืมหน่วยผิด',
  time_pressure: 'รีบทำ/เวลาไม่พอ',
  unknown: 'ยังไม่ทราบสาเหตุแน่ชัด',
};

/** P3-METRICS: Versioned topic mastery tiers (product planning guide, not an admission guarantee). */
export type TopicMasteryTier =
  | 'insufficient'
  | 'developing'
  | 'proficient'
  | 'mastered';

export const TOPIC_MASTERY_LABELS: Record<TopicMasteryTier, string> = {
  insufficient: 'ข้อมูลยังไม่พอ',
  developing: 'กำลังปูพื้นฐาน',
  proficient: 'เข้าใจดี (รอขยายความแม่นยำ)',
  mastered: 'เข้าใจยืนยันแล้ว',
};

export interface MasteryPolicyConfig {
  version: string;
  minUniqueQuestions: number;
  minSessions: number;
  minIndependentAccuracyPct: number;
  promoteMasteredAccuracyPct: number;
  demoteMasteredAccuracyPct: number;
  minRecentCoverageDays: number;
}

export type MasteryPolicyEditableFields = Omit<MasteryPolicyConfig, 'version'>;

export interface MasteryPolicyValidationError {
  field: keyof MasteryPolicyEditableFields | 'thresholdOrder' | 'reason' | 'confirmed';
  code: string;
  message: string;
}

export interface MasteryPolicyValidationResult {
  valid: boolean;
  errors: MasteryPolicyValidationError[];
  normalized?: MasteryPolicyEditableFields;
}

export interface MasteryPolicyChangeDiffItem {
  field: keyof MasteryPolicyEditableFields;
  labelTh: string;
  unitTh: string;
  before: number;
  after: number;
}

export interface MasteryPolicyHistoryRecord {
  auditId: string;
  version: string;
  action: 'update' | 'reset_default';
  actorUserId: string;
  actorRole: string;
  actorEmail?: string | null;
  timestamp: string;
  reason: string;
  before: MasteryPolicyConfig;
  after: MasteryPolicyConfig;
  changes: MasteryPolicyChangeDiffItem[];
}

export interface MasteryPolicyPreviewResult {
  valid: boolean;
  errors: MasteryPolicyValidationError[];
  currentPolicy: MasteryPolicyConfig;
  proposedPolicy?: MasteryPolicyConfig;
  nextVersion?: string;
  hasChanges: boolean;
  isResetToDefault: boolean;
  changes: MasteryPolicyChangeDiffItem[];
  retroactiveScoreImpact: 'none';
  noticeTh: string;
}

export interface MasteryPolicyStateResponse {
  activePolicy: MasteryPolicyConfig;
  defaultPolicy: MasteryPolicyConfig;
  isDefault: boolean;
  lastUpdatedAt: string | null;
  lastUpdatedBy: string | null;
  lastUpdatedRole: string | null;
  lastReason: string | null;
  lastAuditId: string | null;
  history: MasteryPolicyHistoryRecord[];
}

export interface MasteryPolicyMutationResult {
  ok: true;
  auditId: string;
  version: string;
  action: 'update' | 'reset_default';
  activePolicy: MasteryPolicyConfig;
  previousPolicy: MasteryPolicyConfig;
  changes: MasteryPolicyChangeDiffItem[];
  timestamp: string;
  reason: string;
}

/**
 * P2-ANSWER: Server-only deterministic grading rule (NEVER sent to non-admin clients before reveal).
 * Strictly zero-eval and non-AI authoritative.
 */
export type AnswerCheckRule =
  | {
      kind: 'numeric';
      expected: number[];
      tolerance?: number;
      decimalPlaces?: number;
    }
  | {
      kind: 'fraction';
      expected: string[];
      allowEquivalent?: boolean;
      allowDecimal?: boolean;
      requireReduced?: boolean;
      tolerance?: number;
    }
  | {
      kind: 'numeric_unit';
      expectedValue: number;
      canonicalUnit: string;
      /** Map of normalized unit string -> multiplier into canonicalUnit (e.g., { 'ม.': 100, 'ซม.': 1 }) */
      allowedUnits: Record<string, number>;
      tolerance?: number;
      requireUnit?: boolean;
    }
  | {
      kind: 'short_answer';
      allowlist: string[];
      caseSensitive?: boolean;
    }
  | {
      kind: 'step_fill';
      steps: Array<{ key: string; label?: string; rule: AnswerCheckRule }>;
    }
  | {
      kind: 'matching';
      expectedPairs: Record<string, string>;
    }
  | {
      kind: 'ordering';
      expectedOrder: string[];
    }
  | {
      kind: 'answer_reason';
      answerRule: AnswerCheckRule;
      expectedReasonIds: string[];
      requireBoth?: boolean;
    };

export type QuestionPoolType = 'SECURE_EXAM' | 'PRACTICE' | 'OFFLINE_PRACTICE' | 'MOCK_EXAM';

export const SECURE_EXAM_MODES: ReadonlySet<ExamModeType> = new Set<ExamModeType>([
  'exam',
  'full_mock',
  'speed',
  'daily_pretest',
]);

export function isSecureExamMode(mode: ExamModeType): boolean {
  return SECURE_EXAM_MODES.has(mode);
}

export type ModuleKey =
  | 'dashboard'
  | 'game_arena'
  | 'daily_pretest'
  | 'study_planner'
  | 'exam_center'
  | 'question_bank'
  | 'practice'
  | 'exam'
  | 'weak_point'
  | 'speed_training'
  | 'wrong_book'
  | 'history'
  | 'smart_learning'
  | 'school_targets'
  | 'resources'
  | 'parent'
  | 'admin'
  | 'account';

export interface SubjectMeta {
  key: SubjectKey;
  nameTh: string;
  nameEn: string;
  shortCode: string;
  accentHex: string;
  targetSeconds: number;
}

export const SUBJECTS: SubjectMeta[] = [
  { key: 'math', nameTh: 'คณิตศาสตร์', nameEn: 'Mathematics', shortCode: 'MAT', accentHex: '#0284C7', targetSeconds: 75 },
  { key: 'science', nameTh: 'วิทยาศาสตร์', nameEn: 'Science', shortCode: 'SCI', accentHex: '#059669', targetSeconds: 60 },
  { key: 'english', nameTh: 'ภาษาอังกฤษ', nameEn: 'English', shortCode: 'ENG', accentHex: '#4F46E5', targetSeconds: 55 },
  { key: 'thai', nameTh: 'ภาษาไทย', nameEn: 'Thai Language', shortCode: 'THA', accentHex: '#D97706', targetSeconds: 50 },
  { key: 'social', nameTh: 'สังคมศึกษา', nameEn: 'Social Studies', shortCode: 'SOC', accentHex: '#0F766E', targetSeconds: 50 },
  { key: 'aptitude', nameTh: 'ความถนัดและเหตุผล', nameEn: 'Aptitude', shortCode: 'APT', accentHex: '#7C3AED', targetSeconds: 55 },
];

export const SUBJECT_MAP: Record<SubjectKey, SubjectMeta> = {
  math: SUBJECTS[0],
  science: SUBJECTS[1],
  english: SUBJECTS[2],
  thai: SUBJECTS[3],
  social: SUBJECTS[4],
  aptitude: SUBJECTS[5],
};

export const CHOICE_LABELS = ['ก', 'ข', 'ค', 'ง'] as const;

export const GRADE_LEVEL_ORDER: GradeLevel[] = ['P4', 'P5', 'P6'];

export const GRADE_LEVEL_LABELS: Record<GradeLevel, string> = {
  P4: 'ป.4',
  P5: 'ป.5',
  P6: 'ป.6',
};

export const GRADE_LEVEL_FULL_LABELS: Record<GradeLevel, string> = {
  P4: 'ประถมศึกษาปีที่ 4 (ป.4)',
  P5: 'ประถมศึกษาปีที่ 5 (ป.5)',
  P6: 'ประถมศึกษาปีที่ 6 (ป.6 / เตรียมสอบเข้า ม.1)',
};

export function normalizeGradeLevel(raw?: string | null): GradeLevel {
  const s = String(raw ?? '').trim().toUpperCase();
  if (s === 'P4' || s.includes('ป.4') || s.includes('ป4') || s.includes('ปีที่ 4')) return 'P4';
  if (s === 'P5' || s.includes('ป.5') || s.includes('ป5') || s.includes('ปีที่ 5')) return 'P5';
  return 'P6';
}

export function normalizeGradeLevelFilter(raw?: string | null): GradeLevel | 'all' {
  const s = String(raw ?? '').trim().toUpperCase();
  if (!s || s === 'ALL') return 'all';
  if (s === 'P4' || s.includes('ป.4') || s.includes('ป4') || s.includes('ปีที่ 4')) return 'P4';
  if (s === 'P5' || s.includes('ป.5') || s.includes('ป5') || s.includes('ปีที่ 5')) return 'P5';
  if (s === 'P6' || s.includes('ป.6') || s.includes('ป6') || s.includes('ปีที่ 6')) return 'P6';
  return 'all';
}

export const DIFFICULTY_ORDER: Difficulty[] = ['BASIC', 'NORMAL', 'ADVANCED', 'HARD', 'EXPERT'];

export const DIFFICULTY_QUOTA_PER_SUBJECT: Record<Difficulty, number> = {
  BASIC: 10,
  NORMAL: 15,
  ADVANCED: 25,
  HARD: 30,
  EXPERT: 20,
};

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  BASIC: 'BASIC (พื้นฐาน)',
  NORMAL: 'NORMAL (มาตรฐาน)',
  ADVANCED: 'ADVANCED (ก้าวหน้า)',
  HARD: 'HARD (แข่งขัน/เข้มข้น)',
  EXPERT: 'EXPERT (ห้องเรียนพิเศษ)',
};

export const DIFFICULTY_6_ORDER: DifficultyLevel6[] = [
  'VERY_EASY',
  'EASY',
  'MEDIUM',
  'HARD',
  'VERY_HARD',
  'CHALLENGE',
];

export const DIFFICULTY_6_LABELS: Record<DifficultyLevel6, string> = {
  VERY_EASY: 'ง่ายมาก',
  EASY: 'ง่าย',
  MEDIUM: 'ปานกลาง',
  HARD: 'ยาก',
  VERY_HARD: 'ยากพิเศษ',
  CHALLENGE: 'ยากมาก/ท้าทาย',
};

/**
 * Non-destructive mapping from legacy 5-tier Difficulty to P2 6-level scale.
 * Preserves the original legacy difficulty value so historical scores never change meaning.
 */
export function mapDifficultyToLevel6(
  legacyDifficulty: Difficulty,
  explicitLevel6?: DifficultyLevel6
): { level6: DifficultyLevel6; legacyDifficulty: Difficulty; mappedByRule: boolean } {
  if (explicitLevel6) {
    return { level6: explicitLevel6, legacyDifficulty, mappedByRule: false };
  }
  const map: Record<Difficulty, DifficultyLevel6> = {
    BASIC: 'EASY',
    NORMAL: 'MEDIUM',
    ADVANCED: 'HARD',
    HARD: 'VERY_HARD',
    EXPERT: 'CHALLENGE',
  };
  return {
    level6: map[legacyDifficulty] ?? 'MEDIUM',
    legacyDifficulty,
    mappedByRule: true,
  };
}

export const SR_INTERVALS_DAYS = [1, 3, 7, 14, 30] as const;

export const MAX_QUESTION_BANK_CAPACITY = 50000;

export function normalizeDifficulty(raw: string | undefined): Difficulty {
  if (raw === 'BASIC' || raw === 'NORMAL' || raw === 'ADVANCED' || raw === 'HARD' || raw === 'EXPERT') {
    return raw;
  }
  if (raw === 'easy') return 'BASIC';
  if (raw === 'medium') return 'NORMAL';
  if (raw === 'hard') return 'HARD';
  return 'NORMAL';
}

export type QuestionReviewStatus = 'approved' | 'pending_review' | 'rejected';

/**
 * WP-02: Non-secret client UI prompt metadata for structured answer types
 * (step_fill, matching, ordering, answer_reason).
 * STRICT SECURITY RULE: NEVER contains expected answers, expectedPairs, expectedOrder, or expectedReasonIds.
 */
export type StructuredQuestionPrompt =
  | {
      kind: 'step_fill';
      steps: Array<{
        key: string;
        label: string;
        placeholder?: string;
        inputMode?: 'decimal' | 'text';
      }>;
    }
  | {
      kind: 'matching';
      leftItems: Array<{ id: string; label: string }>;
      /** Deterministically shuffled on server so array order NEVER reveals expectedPairs. */
      rightItems: Array<{ id: string; label: string }>;
    }
  | {
      kind: 'ordering';
      directionLabel?: string;
      /** Deterministically scrambled on server (guaranteed !== expectedOrder when length >= 2). */
      items: Array<{ id: string; label: string }>;
    }
  | {
      kind: 'answer_reason';
      answerLabel?: string;
      answerPlaceholder?: string;
      answerInputMode?: 'decimal' | 'text';
      reasonLabel?: string;
      reasonOptions: Array<{ id: string; label: string }>;
    };

export const STRUCTURED_QUESTION_TYPES: ReadonlySet<QuestionInputType> = new Set<QuestionInputType>([
  'step_fill',
  'matching',
  'ordering',
  'answer_reason',
]);

export function isStructuredQuestionType(type?: QuestionInputType | null): boolean {
  return Boolean(type && STRUCTURED_QUESTION_TYPES.has(type));
}

export interface Question {
  id: string;
  code: string;
  subject: SubjectKey;
  topic: string;
  subtopic: string;
  difficulty: Difficulty;
  /** Primary grade level: P4 (ป.4), P5 (ป.5), P6 (ป.6 / M.1 entrance; default for legacy questions). */
  gradeLevel?: GradeLevel;
  /** P2-LEVEL: Optional explicit 6-level difficulty (legacy `difficulty` is preserved intact). */
  level6?: DifficultyLevel6;
  questionType?: QuestionInputType;
  pool?: QuestionPoolType;
  question: string;
  choices: [string, string, string, string];
  /**
   * WP-02: Non-secret UI metadata for structured widgets (step_fill, matching, ordering, answer_reason).
   * Safe to send to client before reveal; contains zero answer keys.
   */
  structuredPrompt?: StructuredQuestionPrompt;
  /**
   * V3.0.4: Server-only protected answer key.
   * Undefined on client for unsubmitted questions (populated only after authorized server submission or for ADMIN).
   */
  correctIndex?: 0 | 1 | 2 | 3;
  /** Optional accepted text/numeric answers for numeric/short_answer items (server-only). */
  acceptedAnswers?: string[];
  /** P2-ANSWER: Server-only deterministic grading rule (NEVER sent to non-admin clients before reveal). */
  answerCheckRule?: AnswerCheckRule;
  /**
   * V3.0.4: Server-only protected explanation.
   * Undefined on client for unsubmitted questions.
   */
  explanation?: string;
  hint: string;
  /** P2-EVIDENCE: Optional 3-step progressive hints [แนวคิด, วิธีเริ่ม, ขั้นตอนเพิ่มเติม] (Practice only). */
  hints?: [string, string, string];
  recommendedSeconds: number;
  active: boolean;
  illustration_type: IllustrationType;
  illustration_data?: Record<string, unknown>;
  explanation_illustration_data?: Record<string, unknown>;
  /** V3.0 Expansion Engine & Import provenance */
  reviewStatus?: QuestionReviewStatus;
  /** V3.0.4 Academic Quality Control status */
  qcStatus?: AcademicQcStatus;
  qcNotes?: string[];
  sourceTag?: string;
  templateId?: string;
  templateFamily?: string;
  questionVersion?: number;
  createdAt?: string;
}

/** Strict server-side question representation containing protected answer key & explanation. */
export interface ProtectedQuestion extends Question {
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
}

/** Authorized answer reveal returned by server ONLY after valid submission or in Practice/Learning after answering. */
export interface RevealedAnswerDetail {
  questionId: string;
  isCorrect: boolean;
  correctIndex: 0 | 1 | 2 | 3;
  acceptedAnswers?: string[];
  explanation: string;
  explanation_illustration_data?: Record<string, unknown>;
}

/**
 * Reasoning-choice pick ("เลือกวิธีคิดก่อนดูเฉลย") — practice + Daily Pretest
 * only. Stores an opaque option id with NO correctness flag, so nothing in
 * local/session storage reveals whether the method was right before the
 * answer is revealed. Correctness is re-derived deterministically from
 * (question, seed) by src/lib/reasoningChoice.ts when a summary is shown.
 */
export interface ReasoningChoiceRecord {
  optionId: string;
  templateId: string;
  chosenAt: string;
}

export interface PracticeFirstAttemptSnapshot {
  selectedIndex: number | null;
  textAnswer?: string | null;
  structuredAnswer?: Record<string, unknown> | null;
  isCorrect: boolean | null;
  confidence?: AttemptConfidence | null;
  hintsUsedCount: number;
  recordedAt: string;
}

export interface QuestionAttempt {
  questionId: string;
  selectedIndex: number | null;
  textAnswer?: string | null;
  structuredAnswer?: Record<string, unknown> | null;
  isUnknown?: boolean;
  skipped?: boolean;
  isCorrect: boolean | null;
  timeSpentSec: number;
  flagged: boolean;
  answeredAt: string | null;
  /** P2-EVIDENCE: Self-reported confidence (never penalized for honesty). */
  confidence?: AttemptConfidence | null;
  /** P2-EVIDENCE: Explicitly true when P2 hint/exposure instrumentation was active; undefined on legacy attempts => 'unknown'. */
  assistanceTracked?: boolean;
  hintsUsedCount?: 0 | 1 | 2 | 3;
  hintEvents?: Array<{ step: 1 | 2 | 3; at: string }>;
  revealEvents?: Array<{ kind: 'explanation' | 'retry_check'; at: string }>;
  evidenceStatus?: AttemptEvidenceStatus;
  /** P2-EVIDENCE: Neutral verification marker for rapid responses (<=4s), never a cheating accusation. */
  needsVerification?: boolean;
  /** P2-ATTEMPT: Immutable first-try record in Practice mode; retries after reveal never overwrite it. */
  firstAttempt?: PracticeFirstAttemptSnapshot | null;
  retryCount?: number;
  isRetryAfterReveal?: boolean;
  /** WP-04: Preserved original grading snapshot before any audited question withdrawal/regrade. */
  originalGradeSnapshot?: AttemptOriginalGradeSnapshot | null;
  /** WP-04: Set when this question was withdrawn as defective by an authorized admin. */
  withdrawn?: AttemptWithdrawalInfo | null;
}

export const WP04_REGRADE_POLICY_VERSION = '2026-12-12-wp04.1';

export type RegradePolicyMode = 'award_credit' | 'exclude_from_total';

export interface AttemptOriginalGradeSnapshot {
  isCorrect: boolean | null;
  evidenceStatus?: AttemptEvidenceStatus;
  selectedIndex: number | null;
  textAnswer?: string | null;
  structuredAnswer?: Record<string, unknown> | null;
  isUnknown?: boolean;
  skipped?: boolean;
  recordedAt: string;
}

export interface AttemptWithdrawalInfo {
  questionId: string;
  auditId: string;
  withdrawnAt: string;
  reason: string;
  policyVersion: string;
  policyMode: RegradePolicyMode;
  effectiveRule: 'award_credit' | 'exclude_from_total' | 'award_credit_protected';
  actorUserId: string;
}

export interface SessionRegradeRecord {
  auditId: string;
  idempotencyKey: string;
  questionId: string;
  actorUserId: string;
  actorRole: string;
  reason: string;
  timestamp: string;
  policyVersion: string;
  policyMode: RegradePolicyMode;
  effectiveRule: 'award_credit' | 'exclude_from_total' | 'award_credit_protected';
  originalScore: number;
  newScore: number;
  originalTotalQuestions: number;
  newTotalQuestions: number;
  originalAccuracy: number;
  newAccuracy: number;
  originalIsCorrect: boolean | null;
  newIsCorrect: boolean | null;
}

export interface QuestionWithdrawalSessionImpact {
  sessionId: string;
  attemptId: string;
  ownerUserId: string;
  title: string;
  mode: ExamModeType;
  status: 'in_progress' | 'completed';
  completedAt: string | null;
  originalScore: number;
  newScore: number;
  originalTotalQuestions: number;
  newTotalQuestions: number;
  originalAccuracy: number;
  newAccuracy: number;
  scoreDelta: number;
  accuracyDelta: number;
  originalIsCorrect: boolean | null;
  newIsCorrect: boolean | null;
  effectiveRule: 'award_credit' | 'exclude_from_total' | 'award_credit_protected';
  willRemoveFromWrongBook: boolean;
}

export interface QuestionWithdrawalPreview {
  questionId: string;
  questionCode: string;
  subject: SubjectKey;
  topic: string;
  currentQcStatus: AcademicQcStatus;
  isActive: boolean;
  alreadyWithdrawn: boolean;
  existingAuditId?: string | null;
  policyVersion: string;
  policyMode: RegradePolicyMode;
  affectedStudentCount: number;
  affectedCompletedSessionCount: number;
  affectedInProgressSessionCount: number;
  studentsImprovedCount: number;
  studentsHarmedCount: number;
  wrongBookAffectedCount: number;
  sessionImpacts: QuestionWithdrawalSessionImpact[];
}

export interface QuestionWithdrawalExecutionResult {
  ok: true;
  idempotentReplay: boolean;
  alreadyWithdrawn: boolean;
  auditId: string;
  idempotencyKey: string;
  questionId: string;
  questionCode: string;
  actorUserId: string;
  actorRole: string;
  reason: string;
  timestamp: string;
  policyVersion: string;
  policyMode: RegradePolicyMode;
  affectedStudentCount: number;
  affectedCompletedSessionCount: number;
  affectedInProgressSessionCount: number;
  wrongBookRemovedCount: number;
  adjustments: QuestionWithdrawalSessionImpact[];
}

export interface QuestionWithdrawalAuditRecord {
  logId: string;
  auditId: string;
  idempotencyKey: string;
  questionId: string;
  questionCode: string;
  actorUserId: string;
  actorRole: string;
  reason: string;
  timestamp: string;
  policyVersion: string;
  policyMode: RegradePolicyMode;
  affectedStudentCount: number;
  affectedCompletedSessionCount: number;
  affectedInProgressSessionCount: number;
  wrongBookRemovedCount: number;
  adjustments: Array<{
    sessionId: string;
    attemptId: string;
    ownerUserId: string;
    scoreBefore: number;
    scoreAfter: number;
    totalBefore: number;
    totalAfter: number;
    accuracyBefore: number;
    accuracyAfter: number;
    originalIsCorrect: boolean | null;
    newIsCorrect: boolean | null;
    effectiveRule: string;
  }>;
}

export type IntegrityEvidenceType =
  | 'tab_switch'
  | 'tab_return'
  | 'copy_attempt'
  | 'paste_attempt'
  | 'shortcut_attempt'
  | 'split_screen_resize'
  | 'fullscreen_exit'
  | 'switch_after_reveal_attempt'
  | 'rapid_guess'
  | 'idle_lock'
  | 'violation_lock';

export interface IntegrityEvidenceEvent {
  id: string;
  type: IntegrityEvidenceType;
  at: string;
  questionIndex?: number;
  questionCode?: string;
  durationAwaySec?: number;
  detail: string;
  severity: 'info' | 'warning' | 'high';
}

export interface IntegrityEventInput {
  type: IntegrityEvidenceType;
  questionIndex?: number;
  questionCode?: string;
  durationAwaySec?: number;
  detail?: string;
  at?: string;
}

export interface ExamIntegritySummary {
  choicesShuffled: boolean;
  tabSwitchCount: number;
  copyAttemptCount: number;
  fullscreenExitCount: number;
  pasteAttemptCount?: number;
  shortcutAttemptCount?: number;
  splitScreenCount?: number;
  switchAfterRevealAttemptCount?: number;
  awayTotalSec?: number;
  rapidGuessCount: number;
  sameChoiceStreakMax: number;
  guessingFlag: boolean;
  idleLocked?: boolean;
  violationLocked?: boolean;
  integrityLevel: 'CLEAN' | 'NOTICE' | 'WARNING';
  notes?: string[];
  evidenceLog?: IntegrityEvidenceEvent[];
}

export type AdaptiveStepDirection = 'up' | 'down' | 'stay';

export interface AdaptiveHistoryEntry {
  questionId: string;
  difficulty: Difficulty;
  isCorrect: boolean;
  nextDifficulty: Difficulty;
  direction: AdaptiveStepDirection;
}

export interface AdaptiveSessionState {
  targetCount: number;
  currentDifficulty: Difficulty;
  startingDifficulty: Difficulty;
  correctStreak: number;
  wrongStreak: number;
  answeredCount: number;
  gradeLevel?: GradeLevel | 'all';
  subject?: SubjectKey | 'all';
  subjects?: SubjectKey[];
  examTrack?: 'all' | 'pretest' | 'general' | 'gifted';
  lastDirection?: AdaptiveStepDirection;
  history: AdaptiveHistoryEntry[];
}

export interface AdaptiveAnswerUpdate {
  previousDifficulty: Difficulty;
  currentDifficulty: Difficulty;
  direction: AdaptiveStepDirection;
  correctStreak: number;
  wrongStreak: number;
  answeredCount: number;
  targetCount: number;
  completedTarget: boolean;
}

export interface ExamSession {
  id: string;
  mode: ExamModeType;
  title: string;
  subjectFilter: SubjectKey | 'all';
  questionIds: string[];
  attempts: Record<string, QuestionAttempt>;
  currentIndex: number;
  elapsedSec: number;
  timeLimitSec: number | null;
  /** P2-TIME: Server-authoritative UTC deadline ISO string for timed secure exams (refresh/clock edits cannot extend). */
  deadlineAt?: string | null;
  /** P2-TIME: Total seconds spent paused in Practice mode (separated from active solving time). */
  pausedDurationSec?: number;
  perQuestionTargetSec: number | null;
  isPaused: boolean;
  status: 'in_progress' | 'completed';
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
  score: number;
  totalQuestions: number;
  accuracy: number;
  avgTimePerQuestionSec: number;
  /** Server-authorized session flag (true for server-backed sessions) */
  serverManaged?: boolean;
  /** Post-submission revealed answers returned by server (ONLY populated after completed submission) */
  revealedAnswers?: Record<string, RevealedAnswerDetail>;
  /** Reasoning-choice picks per question (practice/daily_pretest only; optional, legacy-safe) */
  reasoningChoices?: Record<string, ReasoningChoiceRecord>;
  /** Non-secret display permutation of choices [0..3] per question (enables exact grading after server restart) */
  choiceOrders?: Record<string, [number, number, number, number]>;
  /** Server-authoritative anti-cheat & anti-guessing summary */
  integrity?: ExamIntegritySummary;
  /** P2-TIME: Exam invigilation policy ('log_only' default vs opt-in 'supervised_strict' with 3x/5m lock). */
  strictPolicy?: ExamStrictPolicy;
  /** P2-ATTEMPT / WP-03: Discloses if requested unseen count exceeded available unseen bank items. */
  unseenShortfall?: UnseenShortfallNotice;
  /** WP-04: Audited retroactive regrade history when a defective question in this session was withdrawn. */
  regradeHistory?: SessionRegradeRecord[];
  /** V3.3.0: Real server-managed Adaptive Exam progression state */
  adaptiveState?: AdaptiveSessionState;
  /** V3.3.0: Optional Target School Admission Simulator benchmark target (%) */
  targetPassPct?: number;
  /** V3.3.0: Optional Target School Admission Simulator blueprint label */
  targetBlueprintLabel?: string;
}

export type UnseenShortfallResolution =
  | 'require_confirm'
  | 'use_unseen_only'
  | 'include_review_repeats';

export interface UnseenShortfallNotice {
  requested: number;
  unseenAvailable: number;
  repeatedCount: number;
  totalEligible?: number;
  resolution?: 'use_unseen_only' | 'include_review_repeats';
  distributionRule?: string;
}

export interface UnseenShortfallProposal {
  requested: number;
  unseenAvailable: number;
  totalEligible: number;
  repeatedNeeded: number;
  mode: ExamModeType;
  isSecureExam: boolean;
  canUseUnseenOnly: boolean;
  canIncludeRepeats: boolean;
  allowedResolutions: Array<'use_unseen_only' | 'include_review_repeats'>;
  distributionRule: string;
}

export interface WrongAnswerEntry {
  questionId: string;
  wrongCount: number;
  lastWrongAt: string;
  lastSelectedIndex: number;
  mastered: boolean;
  masteredAt: string | null;
  note: string;
  /** V3.0 Spaced Repetition (1, 3, 7, 14, 30 days) */
  reviewStage?: number; // 0..4 => SR_INTERVALS_DAYS[stage], 5 => mastered
  nextReviewAt?: string | null;
  lastReviewedAt?: string | null;
  correctStreak?: number;
  repeatMistakeCount?: number;
  /** P3-LEARNING: Separates wrong attempt vs explicit "ไม่รู้" self-report */
  entryReason?: 'wrong' | 'unknown';
  /** P3-LEARNING: Student self-selected error root cause (strictly separated from system-inferred) */
  studentErrorCause?: ErrorCauseKey | null;
  /** P3-LEARNING: System-inferred error cause hint */
  inferredErrorCause?: ErrorCauseKey | null;
  /** P3-LEARNING: Self-reported "ฉันเข้าใจแล้ว" timestamp (NOT equal to verified mastery!) */
  selfUnderstoodAt?: string | null;
  /** P3-LEARNING: Count of independent post-review passes verifying true understanding */
  verifiedPassCount?: number;
  lastVerifiedPassAt?: string | null;
}

export interface DailyPretestRecord {
  date: string; // YYYY-MM-DD (local date)
  sessionId: string;
  questionCount: number;
  score: number;
  accuracy: number;
  completedAt: string;
}

export interface DailyPretestState {
  defaultCount: number; // 6..100 (default 6 = 1 per subject)
  reminderEnabled: boolean;
  reminderTime: string; // HH:mm
  currentStreak: number;
  longestStreak: number;
  lastCompletedDate: string | null;
  records: DailyPretestRecord[];
}

export type StudyPhaseKey =
  | 'diagnostic'
  | 'foundation'
  | 'advanced'
  | 'mock_exams'
  | 'weak_recovery'
  | 'final_prep';

export interface StudyPlanPinnedTopic {
  subject: SubjectKey;
  topic: string;
  category: 'weak_topic' | 'insufficient_evidence' | 'verify_consolidate';
  recommendedQuestions: number;
}

export interface StudyPlanState {
  startDate: string; // YYYY-MM-DD
  examDate: string; // YYYY-MM-DD (default startDate + 90 days)
  baseDailyQuestions: number;
  autoAdjustWorkload: boolean;
  completedMilestones: string[];
  /** WP-06: Active MasteryPolicyConfig version when the plan was last confirmed/synced */
  lastSyncedPolicyVersion?: string;
  /** WP-06: ISO timestamp when the user last confirmed a plan adjustment */
  lastRebuiltAt?: string;
  /** WP-06: Confirmed prioritized focus topics from P3 Mastery Report */
  pinnedFocusTopics?: StudyPlanPinnedTopic[];
}

export interface TargetSchool {
  id: string;
  schoolName: string;
  program: string;
  examSubjects: SubjectKey[];
  subjectWeights: Partial<Record<SubjectKey, number>>; // percentage weights (optional until verified)
  admissionCriteria: string;
  applicationDates: string;
  examDate: string;
  officialSourceUrl: string;
  verificationStatus: 'official_portal_only' | 'user_verified';
  selected: boolean;
  notes: string;
  updatedAt: string;
}

export interface LearningResourceItem {
  id: string;
  title: string;
  subject: SubjectKey | 'all';
  category: 'summary' | 'formula' | 'illustrated_guide' | 'verified_link' | 'imported_material';
  summary: string;
  content?: string;
  formulaList?: string[];
  illustration_type?: IllustrationType;
  illustration_data?: Record<string, unknown>;
  externalUrl?: string;
  sourceLabel: string;
  importedQuestionCount?: number;
  createdAt: string;
}

export interface QuestionExpansionState {
  maxCapacity: number; // 50000
  pendingQuestions: Question[];
  totalGeneratedCount: number;
  lastGeneratedAt: string | null;
  syncedQuestionIds: string[];
  lastIncrementalSyncAt: string | null;
}

export interface AdminSecurityState {
  pinRequired: boolean;
  pinHash: string; // SHA-256 hex of salted PIN (never plaintext)
  isDefaultPin: boolean;
  updatedAt: string;
}

export interface GoalChangeRecord {
  type: 'daily' | 'weekly';
  previousTarget: number;
  nextTarget: number;
  effectiveFrom: string; // YYYY-MM-DD (Asia/Bangkok)
  updatedAt: string;
  updatedBy?: 'student' | 'parent';
}

export interface StudentProfile {
  name: string;
  grade: string;
  targetSchool: string;
  dailyGoalQuestions: number;
  dailyGoalEffectiveFrom?: string; // YYYY-MM-DD (Asia/Bangkok)
  weeklyGoalQuestions?: number;
  weeklyGoalEffectiveFrom?: string; // YYYY-MM-DD (Asia/Bangkok)
  goalHistory?: GoalChangeRecord[];
  parentPin: string;
}

export interface BackupSnapshot {
  id: string;
  version: string;
  createdAt: string;
  checksum: string;
  source: 'local' | 'google_drive';
  driveFileId?: string;
  driveFileUrl?: string;
  summary: {
    questionCount: number;
    historyCount: number;
    wrongCount: number;
    activeSessionCount: number;
  };
  payloadJson: string;
}

export interface CloudProvisionState {
  driveFolderId: string | null;
  driveFolderUrl: string | null;
  spreadsheetId: string | null;
  spreadsheetUrl: string | null;
  sourceZipFileId: string | null;
  sourceZipUrl: string | null;
  appsScriptId?: string | null;
  appsScriptProjectUrl?: string | null;
  appsScriptWebAppUrl?: string | null;
  appsScriptDeploymentId?: string | null;
  appsScriptVersion?: number | null;
  appsScriptDeployedAt?: string | null;
  appsScriptError?: string | null;
  lastSyncedAt: string | null;
  installedVersion: string;
  installRuns: number;
  userEmail: string | null;
}

export type LogLevel = 'INFO' | 'SUCCESS' | 'WARN' | 'ERROR';

export interface SystemLogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  module: string;
  action: string;
  message: string;
}

export type QAStatus = 'PASS' | 'FAIL' | 'SKIP' | 'BLOCKED';

export interface QATestItem {
  id: string;
  phase: string;
  name: string;
  status: QAStatus;
  durationMs: number;
  evidence: string;
}

export interface WatchdogReport {
  checkedAt: string;
  healthy: boolean;
  totalQuestions: number;
  activeQuestions: number;
  duplicateCodes: number;
  invalidSchemas: number;
  orphanedWrongRefs: number;
  corruptedSessions: number;
  repairedItems: number;
  details: string[];
}

export interface AppDatabase {
  schemaVersion: string;
  profile: StudentProfile;
  questions: Question[];
  activeSessions: ExamSession[];
  history: ExamSession[];
  /** Runtime pagination metadata from Firestore exam_history loader (non-persisted) */
  historyScope?: {
    loadedCount: number;
    hasMore: boolean;
    maxLoadedCap: number;
  };
  wrongBook: Record<string, WrongAnswerEntry>;
  backups: BackupSnapshot[];
  cloud: CloudProvisionState;
  logs: SystemLogEntry[];
  lastWatchdog: WatchdogReport | null;
  /** V3.0 Extensions (backward-compatible & idempotently migrated) */
  dailyPretest: DailyPretestState;
  studyPlan: StudyPlanState;
  targetSchools: TargetSchool[];
  learningResources: LearningResourceItem[];
  expansion: QuestionExpansionState;
  adminSecurity: AdminSecurityState;
}
