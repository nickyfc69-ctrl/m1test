import {
  AcademicQcStatus,
  AdaptiveAnswerUpdate,
  AdaptiveSessionState,
  Difficulty,
  ExamModeType,
  ExamSession,
  GradeLevel,
  IntegrityEventInput,
  IntegrityEvidenceEvent,
  MasteryPolicyConfig,
  MasteryPolicyEditableFields,
  MasteryPolicyMutationResult,
  MasteryPolicyPreviewResult,
  MasteryPolicyStateResponse,
  Question,
  QuestionAttempt,
  QuestionWithdrawalAuditRecord,
  QuestionWithdrawalExecutionResult,
  QuestionWithdrawalPreview,
  RegradePolicyMode,
  RevealedAnswerDetail,
  SubjectKey,
  UnseenShortfallProposal,
  UnseenShortfallResolution,
} from '../types/exam';
import { firebaseAuth } from './firebaseClient';

export interface QuestionMetadataIndexItem {
  id: string;
  code: string;
  subject: SubjectKey;
  topic: string;
  subtopic: string;
  difficulty: Difficulty;
  gradeLevel?: GradeLevel;
  recommendedSeconds: number;
  active: boolean;
  illustration_type: Question['illustration_type'];
  questionType?: Question['questionType'];
  qcStatus?: AcademicQcStatus;
  pool?: Question['pool'];
}

export interface QuestionBankAggregateStats {
  total: number;
  activeCount: number;
  illustratedCount: number;
  bySubject: Record<SubjectKey, number>;
  byDifficulty: Record<Difficulty, number>;
  byGradeLevel?: Record<GradeLevel, number>;
  byQcStatus: Record<AcademicQcStatus, number>;
}

export interface PaginatedQuestionsResponse {
  items: Question[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  stats: QuestionBankAggregateStats;
  includesAnswerKeys?: boolean;
}

export interface AcademicQcFlaggedItem {
  questionId: string;
  code: string;
  subject: SubjectKey;
  topic: string;
  subtopic: string;
  difficulty: Difficulty;
  illustrationType: Question['illustration_type'];
  templateId: string;
  status: AcademicQcStatus;
  deterministicVerified: boolean;
  structuralPassed: boolean;
  diagramConsistent: boolean;
  topicConsistent: boolean;
  subtopicConsistent: boolean;
  answerVerified: boolean | null;
  nearDuplicateOf: string | null;
  exactDuplicateOf: string | null;
  issueCategories: string[];
  flags: string[];
  validatorEvidence: string;
}

export interface AcademicQcSummaryReport {
  generatedAt: string;
  totalQuestions: number;
  validatedQuestions: number;
  reviewRequiredQuestions: number;
  incorrectAnswers: number;
  incorrectExplanations: number;
  incorrectTopics: number;
  incorrectSubtopics: number;
  illustrationMismatches: number;
  duplicateQuestions: number;
  nearDuplicateQuestions: number;
  invalidDifficulties: number;
  approvedForExamCount: number;
  blockedFromExamCount: number;
  byStatus: Record<AcademicQcStatus, number>;
  bySubject: Record<
    SubjectKey,
    {
      total: number;
      autoValidated: number;
      reviewRequired: number;
      approved: number;
      rejected: number;
      flaggedWarnings: number;
    }
  >;
  structuralErrors: number;
  deterministicMathVerified: number;
  deterministicSequenceVerified: number;
  deterministicScienceVerified: number;
  deterministicSpatialVerified: number;
  diagramMismatchFlags: number;
  multipleEquivalentChoiceFlags: number;
  choiceLengthBiasWarnings?: number;
  nearDuplicatePairs: Array<{ idA: string; idB: string; similarity: number; exact?: boolean }>;
  flaggedItems: AcademicQcFlaggedItem[];
  allItems: AcademicQcFlaggedItem[];
  honestDisclosure: string;
}

async function buildAuthHeaders(isMutation: boolean): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (isMutation) {
    headers['Content-Type'] = 'application/json';
    headers['X-Requested-With'] = 'SmartM1Client';
  }
  const fbUser = firebaseAuth.currentUser;
  if (fbUser) {
    try {
      const idToken = await fbUser.getIdToken();
      if (idToken) {
        headers['Authorization'] = `Bearer ${idToken}`;
      }
    } catch {
      // Fall back to HttpOnly session cookie if present
    }
  }
  return headers;
}

async function apiJson<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown } = {}
): Promise<T> {
  const method = options.method ?? 'GET';
  const isMutation = method !== 'GET';
  const headers = await buildAuthHeaders(isMutation);
  const res = await fetch(path, {
    method,
    headers,
    credentials: 'include',
    body: isMutation && options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg =
      typeof data?.error === 'string' ? data.error : `Server request failed (${res.status})`;
    const err = new Error(errMsg) as Error & {
      status?: number;
      code?: string;
      shortfall?: UnseenShortfallProposal;
      data?: Record<string, unknown>;
    };
    err.status = res.status;
    err.data = data && typeof data === 'object' ? (data as Record<string, unknown>) : undefined;
    if (typeof data?.code === 'string') {
      err.code = data.code;
    }
    if (data?.shortfall && typeof data.shortfall === 'object') {
      err.shortfall = data.shortfall as UnseenShortfallProposal;
    }
    throw err;
  }
  return data as T;
}

/* ==================== PROTECTED QUESTION BANK APIs ==================== */

export async function fetchQuestionMetadata(
  limit = 5000,
  offset = 0
): Promise<{
  stats: QuestionBankAggregateStats;
  items: QuestionMetadataIndexItem[];
  serverProtected: boolean;
}> {
  return apiJson(`/api/questions/metadata?limit=${limit}&offset=${offset}`);
}

export async function fetchQuestionCatalog(params: {
  page?: number;
  limit?: number;
  subject?: SubjectKey | 'all';
  difficulty?: Difficulty | 'all';
  gradeLevel?: GradeLevel | 'all';
  qcStatus?: AcademicQcStatus | 'all';
  search?: string;
}): Promise<PaginatedQuestionsResponse> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.subject && params.subject !== 'all') qs.set('subject', params.subject);
  if (params.difficulty && params.difficulty !== 'all') qs.set('difficulty', params.difficulty);
  if (params.gradeLevel && params.gradeLevel !== 'all') qs.set('gradeLevel', params.gradeLevel);
  if (params.qcStatus && params.qcStatus !== 'all') qs.set('qcStatus', params.qcStatus);
  if (params.search && params.search.trim()) qs.set('search', params.search.trim());
  return apiJson(`/api/questions/catalog?${qs.toString()}`);
}

export async function fetchAuthorizedQuestionReview(questionId: string): Promise<{
  questionId: string;
  code: string;
  question: string;
  choices: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  acceptedAnswers?: string[];
  explanation: string;
  illustration_type?: Question['illustration_type'];
  illustration_data?: Record<string, unknown>;
  explanation_illustration_data?: Record<string, unknown>;
}> {
  return apiJson(`/api/questions/${encodeURIComponent(questionId)}/review`);
}

export async function fetchAdminQuestionList(params: {
  page?: number;
  limit?: number;
  subject?: SubjectKey | 'all';
  difficulty?: Difficulty | 'all';
  gradeLevel?: GradeLevel | 'all';
  qcStatus?: AcademicQcStatus | 'all';
  search?: string;
}): Promise<PaginatedQuestionsResponse> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.subject && params.subject !== 'all') qs.set('subject', params.subject);
  if (params.difficulty && params.difficulty !== 'all') qs.set('difficulty', params.difficulty);
  if (params.gradeLevel && params.gradeLevel !== 'all') qs.set('gradeLevel', params.gradeLevel);
  if (params.qcStatus && params.qcStatus !== 'all') qs.set('qcStatus', params.qcStatus);
  if (params.search && params.search.trim()) qs.set('search', params.search.trim());
  return apiJson(`/api/questions/admin/list?${qs.toString()}`);
}

export async function fetchAdminQcReport(
  refresh = false
): Promise<{ report: AcademicQcSummaryReport }> {
  return apiJson(`/api/questions/admin/qc-report${refresh ? '?refresh=true' : ''}`);
}

export async function fetchAdminQuestionById(
  id: string
): Promise<{ question: Question; qcResult: AcademicQcFlaggedItem }> {
  return apiJson(`/api/questions/admin/${encodeURIComponent(id)}`);
}

export async function revalidateAdminQuestions(
  questionId?: string
): Promise<{ ok: boolean; report: AcademicQcSummaryReport; question?: Question }> {
  return apiJson('/api/questions/admin/revalidate', {
    method: 'POST',
    body: questionId ? { questionId } : {},
  });
}

export async function updateAdminQuestionQcStatus(
  id: string,
  qcStatus: AcademicQcStatus,
  note?: string
): Promise<{ ok: boolean; question: Question }> {
  return apiJson(`/api/questions/admin/${encodeURIComponent(id)}/qc-status`, {
    method: 'PATCH',
    body: { qcStatus, note },
  });
}

export async function saveAdminQuestion(
  question: Question
): Promise<{ ok: boolean; question: Question }> {
  return apiJson('/api/questions/admin', {
    method: 'POST',
    body: { question },
  });
}

export async function toggleAdminQuestionActive(
  id: string
): Promise<{ ok: boolean; id: string; active: boolean }> {
  return apiJson(`/api/questions/admin/${encodeURIComponent(id)}/toggle`, {
    method: 'PATCH',
    body: {},
  });
}

export interface BulkImportQuestionPayload {
  code?: string;
  subject: SubjectKey;
  topic: string;
  subtopic?: string;
  difficulty: Difficulty;
  gradeLevel?: GradeLevel;
  question: string;
  choices: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanation?: string;
  hint?: string;
  sourceTag?: string;
  qcStatus?: AcademicQcStatus;
}

export async function bulkImportAdminQuestions(payload: {
  questions: BulkImportQuestionPayload[];
  sourceTag?: string;
  defaultGradeLevel?: GradeLevel;
  defaultQcStatus?: 'REVIEW_REQUIRED' | 'APPROVED' | 'DRAFT';
}): Promise<{
  ok: boolean;
  importedCount: number;
  skippedCount: number;
  errors: Array<{ index: number; message: string }>;
  imported: Question[];
}> {
  return apiJson('/api/questions/admin/bulk-import', {
    method: 'POST',
    body: payload,
  });
}

export interface ExtractedMediaDraft {
  subject: SubjectKey;
  topic: string;
  subtopic: string;
  difficulty: Difficulty;
  question: string;
  choices: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  hint: string;
  sourceTag: string;
  confidenceNote?: string;
}

export async function extractAdminQuestionsFromMedia(payload: {
  fileName: string;
  mimeType: string;
  base64Data: string;
  defaultSubject?: SubjectKey | 'auto';
  defaultDifficulty?: Difficulty | 'auto';
  sourceTag?: string;
}): Promise<{
  ok: boolean;
  fileName: string;
  model: string;
  count: number;
  drafts: ExtractedMediaDraft[];
}> {
  return apiJson('/api/questions/admin/extract-media', {
    method: 'POST',
    body: payload,
  });
}

/* ==================== SECURE EXAM SESSION APIs ==================== */

export async function createSecureExamSession(payload: {
  mode: ExamModeType;
  title: string;
  subject?: SubjectKey | 'all';
  subjects?: SubjectKey[];
  difficulty?: Difficulty | 'all';
  gradeLevel?: GradeLevel | 'all';
  examTrack?: 'all' | 'pretest' | 'general' | 'gifted';
  sourceTag?: string;
  count?: number;
  questionIds?: string[];
  seenQuestionIds?: string[];
  shortfallResolution?: UnseenShortfallResolution;
  timeLimitSec?: number | null;
  perQuestionTargetSec?: number | null;
  targetPassPct?: number;
  targetBlueprintLabel?: string;
}): Promise<{ session: ExamSession; questions: Question[] }> {
  return apiJson('/api/exam/sessions', {
    method: 'POST',
    body: payload,
  });
}

export async function listSecureExamSessions(): Promise<{
  activeSessions: ExamSession[];
  completedSessions: ExamSession[];
}> {
  return apiJson('/api/exam/sessions');
}

export async function getSecureExamSession(
  sessionId: string
): Promise<{ session: ExamSession; questions: Question[] }> {
  return apiJson(`/api/exam/sessions/${encodeURIComponent(sessionId)}`);
}

export async function restoreSecureExamSession(
  session: ExamSession
): Promise<{ session: ExamSession; questions: Question[] }> {
  const attemptsPayload: Record<
    string,
    {
      selectedIndex?: number | null;
      textAnswer?: string | null;
      isUnknown?: boolean;
      skipped?: boolean;
      flagged?: boolean;
      timeSpentSec?: number;
      answeredAt?: string | null;
    }
  > = {};
  for (const [qId, att] of Object.entries(session.attempts ?? {})) {
    attemptsPayload[qId] = {
      selectedIndex: att.selectedIndex,
      textAnswer: att.textAnswer ?? null,
      isUnknown: Boolean(att.isUnknown),
      skipped: Boolean(att.skipped),
      flagged: Boolean(att.flagged),
      timeSpentSec: att.timeSpentSec,
      answeredAt: att.answeredAt,
    };
  }
  return apiJson('/api/exam/sessions/restore', {
    method: 'POST',
    body: {
      id: session.id,
      mode: session.mode,
      title: session.title,
      subjectFilter: session.subjectFilter,
      questionIds: session.questionIds,
      attempts: attemptsPayload,
      currentIndex: session.currentIndex,
      elapsedSec: session.elapsedSec,
      timeLimitSec: session.timeLimitSec,
      perQuestionTargetSec: session.perQuestionTargetSec,
      startedAt: session.startedAt,
      integrity: session.integrity
        ? {
            tabSwitchCount: session.integrity.tabSwitchCount,
            copyAttemptCount: session.integrity.copyAttemptCount,
            fullscreenExitCount: session.integrity.fullscreenExitCount,
            idleLocked: Boolean(session.integrity.idleLocked),
            violationLocked: Boolean(session.integrity.violationLocked),
          }
        : undefined,
      choiceOrders: session.choiceOrders,
    },
  });
}

export async function saveSecureExamAnswer(
  sessionId: string,
  payload: {
    questionId: string;
    selectedIndex?: number | null;
    textAnswer?: string | null;
    structuredAnswer?: Record<string, unknown> | null;
    confidence?: 'confident' | 'unsure' | 'guess' | null;
    hintsUsedCount?: 0 | 1 | 2 | 3;
    hintEvents?: Array<{ step: 1 | 2 | 3; at: string }>;
    timeSpentSec?: number;
    elapsedSec?: number;
    currentIndex?: number;
    reveal?: boolean;
  }
): Promise<{
  ok: boolean;
  attempt: QuestionAttempt;
  updatedAt?: string;
  revealed?: RevealedAnswerDetail;
  nextQuestion?: Question;
  adaptiveState?: AdaptiveSessionState;
  adaptiveUpdate?: AdaptiveAnswerUpdate;
}> {
  return apiJson(`/api/exam/sessions/${encodeURIComponent(sessionId)}/answer`, {
    method: 'POST',
    body: payload,
  });
}

export async function skipSecureExamQuestion(
  sessionId: string,
  payload: {
    questionId: string;
    timeSpentSec?: number;
    elapsedSec?: number;
  }
): Promise<{ ok: boolean; attempt: QuestionAttempt; currentIndex: number }> {
  return apiJson(`/api/exam/sessions/${encodeURIComponent(sessionId)}/skip`, {
    method: 'POST',
    body: payload,
  });
}

export async function markSecureExamUnknown(
  sessionId: string,
  payload: {
    questionId: string;
    timeSpentSec?: number;
    elapsedSec?: number;
  }
): Promise<{ ok: boolean; attempt: QuestionAttempt }> {
  return apiJson(`/api/exam/sessions/${encodeURIComponent(sessionId)}/unknown`, {
    method: 'POST',
    body: payload,
  });
}

export async function syncSecureExamProgress(
  sessionId: string,
  payload: {
    elapsedSec?: number;
    pausedDurationSec?: number;
    currentIndex?: number;
    isPaused?: boolean;
    questionTimes?: Record<string, number>;
    flagQuestionId?: string;
    flagged?: boolean;
    integrityEvent?: IntegrityEventInput;
    integrityCounts?: {
      tabSwitchCount?: number;
      copyAttemptCount?: number;
      fullscreenExitCount?: number;
      pasteAttemptCount?: number;
      shortcutAttemptCount?: number;
      splitScreenCount?: number;
      switchAfterRevealAttemptCount?: number;
      awayTotalSec?: number;
      idleLocked?: boolean;
      violationLocked?: boolean;
    };
  }
): Promise<{
  ok: boolean;
  elapsedSec: number;
  currentIndex: number;
  isPaused: boolean;
  updatedAt: string;
}> {
  return apiJson(`/api/exam/sessions/${encodeURIComponent(sessionId)}/progress`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function submitSecureExamSession(
  sessionId: string,
  payload: {
    elapsedSec?: number;
    pausedDurationSec?: number;
    integrityCounts?: {
      tabSwitchCount?: number;
      copyAttemptCount?: number;
      fullscreenExitCount?: number;
      pasteAttemptCount?: number;
      shortcutAttemptCount?: number;
      splitScreenCount?: number;
      switchAfterRevealAttemptCount?: number;
      awayTotalSec?: number;
      idleLocked?: boolean;
      violationLocked?: boolean;
    };
    evidenceEvents?: IntegrityEvidenceEvent[];
    finalAnswers?: Record<
      string,
      {
        selectedIndex?: number | null;
        textAnswer?: string | null;
        structuredAnswer?: Record<string, unknown> | null;
        confidence?: 'confident' | 'unsure' | 'guess' | null;
        hintsUsedCount?: 0 | 1 | 2 | 3;
        isUnknown?: boolean;
        skipped?: boolean;
        flagged?: boolean;
        timeSpentSec?: number;
      }
    >;
  }
): Promise<{
  session: ExamSession;
  questions: Question[];
  revealedAnswers: Record<string, RevealedAnswerDetail>;
}> {
  return apiJson(`/api/exam/sessions/${encodeURIComponent(sessionId)}/submit`, {
    method: 'POST',
    body: payload,
  });
}

export async function getSecureExamResult(sessionId: string): Promise<{
  session: ExamSession;
  questions: Question[];
  revealedAnswers: Record<string, RevealedAnswerDetail>;
}> {
  return apiJson(`/api/exam/sessions/${encodeURIComponent(sessionId)}/result`);
}

export async function deleteSecureExamSession(
  sessionId: string
): Promise<{ ok: boolean; id: string }> {
  return apiJson(`/api/exam/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
}

export async function previewAdminQuestionWithdrawal(
  questionId: string,
  policyMode: RegradePolicyMode = 'award_credit'
): Promise<{ ok: true; preview: QuestionWithdrawalPreview }> {
  return apiJson(`/api/questions/admin/${encodeURIComponent(questionId)}/withdraw-preview`, {
    method: 'POST',
    body: { policyMode },
  });
}

export async function executeAdminQuestionWithdrawal(
  questionId: string,
  payload: {
    reason: string;
    confirmed: boolean;
    policyMode?: RegradePolicyMode;
    idempotencyKey?: string;
  }
): Promise<QuestionWithdrawalExecutionResult> {
  return apiJson(`/api/questions/admin/${encodeURIComponent(questionId)}/withdraw`, {
    method: 'POST',
    body: payload,
  });
}

export async function fetchAdminWithdrawalAudits(options?: {
  questionId?: string;
  limit?: number;
}): Promise<{ audits: QuestionWithdrawalAuditRecord[] }> {
  const params = new URLSearchParams();
  if (options?.questionId) params.set('questionId', options.questionId);
  if (options?.limit) params.set('limit', String(options.limit));
  const qs = params.toString();
  return apiJson(`/api/questions/admin/withdrawal-audits${qs ? `?${qs}` : ''}`);
}

export async function fetchActiveMasteryPolicy(): Promise<{
  activePolicy: MasteryPolicyConfig;
  defaultPolicy: MasteryPolicyConfig;
  isDefault: boolean;
  lastUpdatedAt: string | null;
}> {
  return apiJson('/api/system/mastery-policy');
}

export async function fetchAdminMasteryPolicyState(
  limit = 30
): Promise<MasteryPolicyStateResponse> {
  return apiJson(`/api/admin/mastery-policy?limit=${encodeURIComponent(String(limit))}`);
}

export async function previewAdminMasteryPolicy(
  policy: Partial<MasteryPolicyEditableFields>
): Promise<{ ok: boolean; preview: MasteryPolicyPreviewResult }> {
  return apiJson('/api/admin/mastery-policy/preview', {
    method: 'POST',
    body: { policy },
  });
}

export async function saveAdminMasteryPolicy(payload: {
  policy: MasteryPolicyEditableFields;
  reason: string;
  confirmed: boolean;
}): Promise<MasteryPolicyMutationResult> {
  return apiJson('/api/admin/mastery-policy', {
    method: 'PUT',
    body: payload,
  });
}

export async function resetAdminMasteryPolicy(payload: {
  reason: string;
  confirmed: boolean;
}): Promise<MasteryPolicyMutationResult> {
  return apiJson('/api/admin/mastery-policy/reset', {
    method: 'POST',
    body: payload,
  });
}

export async function requestPracticeLifeline5050(
  sessionId: string,
  questionId: string
): Promise<{ ok: boolean; questionId: string; eliminatedIndices: number[] }> {
  return apiJson(`/api/exam/sessions/${encodeURIComponent(sessionId)}/lifeline-5050`, {
    method: 'POST',
    body: { questionId },
  });
}

