import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  WP04_REGRADE_POLICY_VERSION,
  type AcademicQcStatus,
  type AttemptOriginalGradeSnapshot,
  type AttemptWithdrawalInfo,
  type ExamModeType,
  type ExamSession,
  type QuestionAttempt,
  type QuestionWithdrawalAuditRecord,
  type QuestionWithdrawalExecutionResult,
  type QuestionWithdrawalPreview,
  type QuestionWithdrawalSessionImpact,
  type RegradePolicyMode,
  type SessionRegradeRecord,
  type SubjectKey,
  type WrongAnswerEntry,
} from '../src/types/exam.ts';
import { invalidateAcademicQcReportCache } from './secureQuestionStore.ts';

interface ProtectedQuestionLiteRow {
  id: string;
  code: string;
  subject: SubjectKey;
  topic: string;
  qc_status: AcademicQcStatus;
  qc_notes_json: string | null;
  active: number;
}

interface SessionRowLite {
  id: string;
  owner_user_id: string;
  mode: ExamModeType;
  title: string;
  question_ids_json: string;
  attempts_json: string;
  status: 'in_progress' | 'completed';
  completed_at: string | null;
  score: number;
  total_questions: number;
  accuracy: number;
  integrity_json: string | null;
  updated_at: string;
}

interface StudentStateRowLite {
  owner_user_id: string;
  history_json: string;
  wrong_book_json: string;
}

interface AuditLogRowLite {
  id: string;
  timestamp: string;
  actor_user_id: string | null;
  actor_role: string | null;
  event_type: string;
  target_id: string | null;
  status: string;
  detail: string | null;
}

export interface ExecuteQuestionWithdrawalInput {
  questionId: string;
  actorUserId: string;
  actorRole: string;
  reason: string;
  confirmed: boolean;
  policyMode?: RegradePolicyMode;
  idempotencyKey?: string;
  ipAddress?: string | null;
  /** Test-only hook executed inside the SQLite transaction right before COMMIT to verify atomic rollback. */
  onBeforeCommitHook?: () => void;
}

export class QuestionWithdrawalError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function normalizeRegradePolicyMode(raw: unknown): RegradePolicyMode {
  return raw === 'exclude_from_total' ? 'exclude_from_total' : 'award_credit';
}

export function parseRegradeHistoryFromIntegrityJson(
  raw: string | null | undefined
): SessionRegradeRecord[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { __regradeHistory?: unknown };
    if (Array.isArray(parsed?.__regradeHistory)) {
      return parsed.__regradeHistory as SessionRegradeRecord[];
    }
  } catch {
    // ignore malformed JSON
  }
  return [];
}

function appendRegradeHistoryToIntegrityJson(
  raw: string | null | undefined,
  record: SessionRegradeRecord
): string {
  let baseObj: Record<string, unknown> = {};
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        baseObj = parsed as Record<string, unknown>;
      }
    } catch {
      baseObj = {};
    }
  }
  const existing = Array.isArray(baseObj.__regradeHistory)
    ? (baseObj.__regradeHistory as SessionRegradeRecord[])
    : [];
  const next = [...existing.filter((r) => r.questionId !== record.questionId), record];
  return JSON.stringify({
    ...baseObj,
    __regradeHistory: next,
  });
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function buildOriginalSnapshot(att: QuestionAttempt | undefined, recordedAt: string): AttemptOriginalGradeSnapshot {
  if (att?.originalGradeSnapshot) {
    return att.originalGradeSnapshot;
  }
  return {
    isCorrect: att?.isCorrect ?? null,
    evidenceStatus: att?.evidenceStatus,
    selectedIndex: att?.selectedIndex ?? null,
    textAnswer: att?.textAnswer ?? null,
    structuredAnswer: att?.structuredAnswer ?? null,
    isUnknown: Boolean(att?.isUnknown),
    skipped: Boolean(att?.skipped),
    recordedAt: att?.answeredAt || recordedAt,
  };
}

interface ComputedSessionRegrade {
  nextAttempts: Record<string, QuestionAttempt>;
  originalScore: number;
  newScore: number;
  originalTotalQuestions: number;
  newTotalQuestions: number;
  originalAccuracy: number;
  newAccuracy: number;
  originalIsCorrect: boolean | null;
  newIsCorrect: boolean | null;
  effectiveRule: 'award_credit' | 'exclude_from_total' | 'award_credit_protected';
}

/**
 * Pure deterministic, student-protective session regrade calculation.
 * Guarantees:
 * - Original answer & original grading outcome are preserved verbatim in originalGradeSnapshot.
 * - A student is NEVER made worse off (newAccuracy >= originalAccuracy and newScore >= originalScore
 *   for award_credit; exclude_from_total auto-protects any student whose accuracy would otherwise drop).
 */
function computeCompletedSessionRegrade(
  row: SessionRowLite,
  questionId: string,
  policyMode: RegradePolicyMode,
  withdrawalMetaBase: Omit<AttemptWithdrawalInfo, 'effectiveRule'>,
  nowIso: string
): ComputedSessionRegrade {
  const questionIds = safeParseJson<string[]>(row.question_ids_json, []);
  const attempts = safeParseJson<Record<string, QuestionAttempt>>(row.attempts_json, {});
  const existingAtt = attempts[questionId];
  const snapshot = buildOriginalSnapshot(existingAtt, nowIso);
  const originalIsCorrect = existingAtt ? existingAtt.isCorrect : false;

  const originalScore = Number(row.score) || 0;
  const originalTotalQuestions = Math.max(1, Number(row.total_questions) || questionIds.length || 1);
  const originalAccuracy = Number(row.accuracy) || 0;

  const baseAttempt: QuestionAttempt = existingAtt
    ? { ...existingAtt }
    : {
        questionId,
        selectedIndex: null,
        textAnswer: null,
        structuredAnswer: null,
        isUnknown: false,
        skipped: true,
        isCorrect: false,
        timeSpentSec: 0,
        flagged: false,
        answeredAt: null,
      };

  const evaluateWithRule = (
    effectiveRule: 'award_credit' | 'exclude_from_total' | 'award_credit_protected'
  ): {
    nextAttempts: Record<string, QuestionAttempt>;
    newScore: number;
    newTotalQuestions: number;
    newAccuracy: number;
    newIsCorrect: boolean | null;
  } => {
    const isExcluded = effectiveRule === 'exclude_from_total';
    const nextIsCorrect: boolean | null = isExcluded ? null : true;
    const withdrawnInfo: AttemptWithdrawalInfo = {
      ...withdrawalMetaBase,
      effectiveRule,
    };

    const nextAttempts: Record<string, QuestionAttempt> = {
      ...attempts,
      [questionId]: {
        ...baseAttempt,
        originalGradeSnapshot: snapshot,
        withdrawn: withdrawnInfo,
        isCorrect: nextIsCorrect,
      },
    };

    let scoredTotal = 0;
    let scoredCorrect = 0;
    for (const qId of questionIds) {
      const a = nextAttempts[qId];
      if (a?.withdrawn?.effectiveRule === 'exclude_from_total') {
        continue;
      }
      scoredTotal += 1;
      if (a?.isCorrect === true) {
        scoredCorrect += 1;
      }
    }

    const newAccuracy =
      scoredTotal > 0 ? Math.round((scoredCorrect / scoredTotal) * 1000) / 10 : originalAccuracy;

    return {
      nextAttempts,
      newScore: scoredCorrect,
      newTotalQuestions: scoredTotal,
      newAccuracy,
      newIsCorrect: nextIsCorrect,
    };
  };

  if (policyMode === 'exclude_from_total') {
    const excludedResult = evaluateWithRule('exclude_from_total');
    // Student-protective guarantee: never penalize a student who originally solved the item correctly
    // if dropping it from the denominator lowers their overall accuracy or empties the session.
    if (
      excludedResult.newTotalQuestions === 0 ||
      excludedResult.newAccuracy < originalAccuracy
    ) {
      const protectedResult = evaluateWithRule('award_credit_protected');
      return {
        ...protectedResult,
        originalScore,
        originalTotalQuestions,
        originalAccuracy,
        originalIsCorrect,
        effectiveRule: 'award_credit_protected',
      };
    }
    return {
      ...excludedResult,
      originalScore,
      originalTotalQuestions,
      originalAccuracy,
      originalIsCorrect,
      effectiveRule: 'exclude_from_total',
    };
  }

  const creditResult = evaluateWithRule('award_credit');
  return {
    ...creditResult,
    originalScore,
    originalTotalQuestions,
    originalAccuracy,
    originalIsCorrect,
    effectiveRule: 'award_credit',
  };
}

function findExistingWithdrawalAudit(
  db: DatabaseSync,
  questionId: string,
  idempotencyKey?: string
): { logRow: AuditLogRowLite; parsedDetail: Record<string, unknown> } | null {
  const rows = db
    .prepare(
      `SELECT id, timestamp, actor_user_id, actor_role, event_type, target_id, status, detail
       FROM audit_logs
       WHERE event_type = 'QUESTION_WITHDRAWN_AND_REGRADED' AND status = 'SUCCESS'
       ORDER BY timestamp DESC`
    )
    .all() as unknown as AuditLogRowLite[];

  for (const row of rows) {
    const detail = safeParseJson<Record<string, unknown>>(row.detail, {});
    if (row.target_id === questionId) {
      return { logRow: row, parsedDetail: detail };
    }
    if (idempotencyKey && typeof detail.idempotencyKey === 'string' && detail.idempotencyKey === idempotencyKey) {
      return { logRow: row, parsedDetail: detail };
    }
  }
  return null;
}

function findSessionsContainingQuestion(db: DatabaseSync, questionId: string): SessionRowLite[] {
  const rows = db
    .prepare(
      `SELECT id, owner_user_id, mode, title, question_ids_json, attempts_json, status,
              completed_at, score, total_questions, accuracy, integrity_json, updated_at
       FROM secure_exam_sessions
       ORDER BY updated_at DESC`
    )
    .all() as unknown as SessionRowLite[];

  return rows.filter((row) => {
    const qIds = safeParseJson<string[]>(row.question_ids_json, []);
    return Array.isArray(qIds) && qIds.includes(questionId);
  });
}

function getWrongBookAffectedUsers(db: DatabaseSync, questionId: string): Set<string> {
  const rows = db
    .prepare('SELECT owner_user_id, wrong_book_json FROM student_states')
    .all() as unknown as Array<{ owner_user_id: string; wrong_book_json: string }>;
  const affected = new Set<string>();
  for (const row of rows) {
    const wb = safeParseJson<Record<string, WrongAnswerEntry>>(row.wrong_book_json, {});
    if (wb && Object.prototype.hasOwnProperty.call(wb, questionId)) {
      affected.add(row.owner_user_id);
    }
  }
  return affected;
}

/**
 * PURE READ-ONLY preview of withdrawing a question and regrading affected sessions.
 * Never writes to the database and never leaks answer keys.
 */
export function previewQuestionWithdrawal(
  db: DatabaseSync,
  input: { questionId: string; policyMode?: RegradePolicyMode }
): QuestionWithdrawalPreview {
  const questionId = String(input.questionId || '').trim();
  const policyMode = normalizeRegradePolicyMode(input.policyMode);

  const qRow = db
    .prepare(
      `SELECT id, code, subject, topic, qc_status, qc_notes_json, active
       FROM protected_questions
       WHERE id = ?`
    )
    .get(questionId) as unknown as ProtectedQuestionLiteRow | undefined;

  if (!qRow) {
    throw new QuestionWithdrawalError(404, 'QUESTION_NOT_FOUND', 'ไม่พบข้อสอบที่ระบุในคลังข้อสอบ');
  }

  const existingAudit = findExistingWithdrawalAudit(db, questionId);
  const sessions = findSessionsContainingQuestion(db, questionId);
  const wrongBookUsers = getWrongBookAffectedUsers(db, questionId);

  const nowIso = new Date().toISOString();
  const affectedStudents = new Set<string>();
  const improvedStudents = new Set<string>();
  const harmedStudents = new Set<string>();
  let completedCount = 0;
  let inProgressCount = 0;

  const sessionImpacts: QuestionWithdrawalSessionImpact[] = [];

  for (const row of sessions) {
    affectedStudents.add(row.owner_user_id);
    if (row.status === 'completed') {
      completedCount += 1;
      const calc = computeCompletedSessionRegrade(
        row,
        questionId,
        policyMode,
        {
          questionId,
          auditId: 'PREVIEW',
          withdrawnAt: nowIso,
          reason: 'PREVIEW',
          policyVersion: WP04_REGRADE_POLICY_VERSION,
          policyMode,
          actorUserId: 'PREVIEW',
        },
        nowIso
      );
      const scoreDelta = calc.newScore - calc.originalScore;
      const accuracyDelta = Math.round((calc.newAccuracy - calc.originalAccuracy) * 10) / 10;
      if (scoreDelta > 0 || accuracyDelta > 0) {
        improvedStudents.add(row.owner_user_id);
      }
      if (accuracyDelta < 0) {
        harmedStudents.add(row.owner_user_id);
      }
      sessionImpacts.push({
        sessionId: row.id,
        attemptId: `${row.id}:${questionId}`,
        ownerUserId: row.owner_user_id,
        title: row.title,
        mode: row.mode,
        status: 'completed',
        completedAt: row.completed_at,
        originalScore: calc.originalScore,
        newScore: calc.newScore,
        originalTotalQuestions: calc.originalTotalQuestions,
        newTotalQuestions: calc.newTotalQuestions,
        originalAccuracy: calc.originalAccuracy,
        newAccuracy: calc.newAccuracy,
        scoreDelta,
        accuracyDelta,
        originalIsCorrect: calc.originalIsCorrect,
        newIsCorrect: calc.newIsCorrect,
        effectiveRule: calc.effectiveRule,
        willRemoveFromWrongBook: wrongBookUsers.has(row.owner_user_id),
      });
    } else {
      inProgressCount += 1;
      sessionImpacts.push({
        sessionId: row.id,
        attemptId: `${row.id}:${questionId}`,
        ownerUserId: row.owner_user_id,
        title: row.title,
        mode: row.mode,
        status: 'in_progress',
        completedAt: null,
        originalScore: row.score,
        newScore: row.score,
        originalTotalQuestions: row.total_questions,
        newTotalQuestions: row.total_questions,
        originalAccuracy: row.accuracy,
        newAccuracy: row.accuracy,
        scoreDelta: 0,
        accuracyDelta: 0,
        originalIsCorrect: null,
        newIsCorrect: policyMode === 'exclude_from_total' ? null : true,
        effectiveRule: policyMode,
        willRemoveFromWrongBook: wrongBookUsers.has(row.owner_user_id),
      });
    }
  }

  for (const uid of wrongBookUsers) {
    affectedStudents.add(uid);
  }

  return {
    questionId: qRow.id,
    questionCode: qRow.code,
    subject: qRow.subject,
    topic: qRow.topic,
    currentQcStatus: qRow.qc_status,
    isActive: Boolean(qRow.active),
    alreadyWithdrawn: Boolean(existingAudit),
    existingAuditId:
      existingAudit && typeof existingAudit.parsedDetail.auditId === 'string'
        ? existingAudit.parsedDetail.auditId
        : null,
    policyVersion: WP04_REGRADE_POLICY_VERSION,
    policyMode,
    affectedStudentCount: affectedStudents.size,
    affectedCompletedSessionCount: completedCount,
    affectedInProgressSessionCount: inProgressCount,
    studentsImprovedCount: improvedStudents.size,
    studentsHarmedCount: harmedStudents.size,
    wrongBookAffectedCount: wrongBookUsers.size,
    sessionImpacts,
  };
}

/**
 * Atomically withdraws a defective question, regrades all affected sessions under a versioned
 * student-protective policy, updates student_states (history + wrong_book), and records a
 * structured audit trail inside a single SQLite BEGIN IMMEDIATE transaction.
 */
export function executeQuestionWithdrawalAndRegrade(
  db: DatabaseSync,
  input: ExecuteQuestionWithdrawalInput
): QuestionWithdrawalExecutionResult {
  const questionId = String(input.questionId || '').trim();
  const reason = String(input.reason || '').trim().slice(0, 600);
  const policyMode = normalizeRegradePolicyMode(input.policyMode);
  const actorUserId = String(input.actorUserId || '').trim();
  const actorRole = String(input.actorRole || '').trim();

  if (!questionId) {
    throw new QuestionWithdrawalError(400, 'INVALID_QUESTION_ID', 'กรุณาระบุรหัสข้อสอบ');
  }
  if (!input.confirmed) {
    throw new QuestionWithdrawalError(
      400,
      'CONFIRMATION_REQUIRED',
      'ต้องยืนยันการถอนข้อสอบและปรับคะแนนก่อนดำเนินการจริง'
    );
  }
  if (reason.length < 5) {
    throw new QuestionWithdrawalError(
      400,
      'REASON_REQUIRED',
      'กรุณาระบุเหตุผลการถอนข้อสอบอย่างน้อย 5 ตัวอักษร'
    );
  }
  if (!actorUserId || (actorRole !== 'ADMIN' && actorRole !== 'SUPER_ADMIN')) {
    throw new QuestionWithdrawalError(
      403,
      'ADMIN_REQUIRED',
      'เฉพาะผู้ดูแลระบบ (ADMIN) เท่านั้นที่สามารถถอนข้อสอบและปรับคะแนนได้'
    );
  }

  const normalizedIdempotencyKey =
    typeof input.idempotencyKey === 'string' && input.idempotencyKey.trim().length > 0
      ? input.idempotencyKey.trim().slice(0, 128)
      : `withdraw:${questionId}:${WP04_REGRADE_POLICY_VERSION}`;

  let inTx = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    inTx = true;

    // 1. Idempotency check INSIDE write lock — prevents duplicate/concurrent double-regrading.
    const existingAudit = findExistingWithdrawalAudit(db, questionId, normalizedIdempotencyKey);
    if (existingAudit) {
      db.exec('ROLLBACK');
      inTx = false;
      const d = existingAudit.parsedDetail;
      return {
        ok: true,
        idempotentReplay: true,
        alreadyWithdrawn: true,
        auditId: typeof d.auditId === 'string' ? d.auditId : `audit_${existingAudit.logRow.id}`,
        idempotencyKey:
          typeof d.idempotencyKey === 'string' ? d.idempotencyKey : normalizedIdempotencyKey,
        questionId: typeof d.questionId === 'string' ? d.questionId : questionId,
        questionCode: typeof d.questionCode === 'string' ? d.questionCode : questionId,
        actorUserId:
          typeof d.actorUserId === 'string'
            ? d.actorUserId
            : existingAudit.logRow.actor_user_id || actorUserId,
        actorRole:
          typeof d.actorRole === 'string'
            ? d.actorRole
            : existingAudit.logRow.actor_role || actorRole,
        reason: typeof d.reason === 'string' ? d.reason : reason,
        timestamp:
          typeof d.timestamp === 'string' ? d.timestamp : existingAudit.logRow.timestamp,
        policyVersion:
          typeof d.policyVersion === 'string' ? d.policyVersion : WP04_REGRADE_POLICY_VERSION,
        policyMode: normalizeRegradePolicyMode(d.policyMode),
        affectedStudentCount: Number(d.affectedStudentCount) || 0,
        affectedCompletedSessionCount: Number(d.affectedCompletedSessionCount) || 0,
        affectedInProgressSessionCount: Number(d.affectedInProgressSessionCount) || 0,
        wrongBookRemovedCount: Number(d.wrongBookRemovedCount) || 0,
        adjustments: Array.isArray(d.adjustments)
          ? (d.adjustments as QuestionWithdrawalSessionImpact[])
          : [],
      };
    }

    // 2. Verify question exists
    const qRow = db
      .prepare(
        `SELECT id, code, subject, topic, qc_status, qc_notes_json, active
         FROM protected_questions
         WHERE id = ?`
      )
      .get(questionId) as unknown as ProtectedQuestionLiteRow | undefined;

    if (!qRow) {
      throw new QuestionWithdrawalError(404, 'QUESTION_NOT_FOUND', 'ไม่พบข้อสอบที่ระบุในคลังข้อสอบ');
    }

    const nowIso = new Date().toISOString();
    const auditId = `wd_${crypto.randomUUID().slice(0, 12)}`;

    // 3. Withdraw question in protected_questions (active = 0, qc_status = 'REJECTED')
    const existingNotes = safeParseJson<string[]>(qRow.qc_notes_json, []);
    const nextNotes = [
      ...existingNotes,
      `[WITHDRAWN:${WP04_REGRADE_POLICY_VERSION}:${auditId}] ${reason}`,
    ];
    db.prepare(
      `UPDATE protected_questions
       SET active = 0, qc_status = 'REJECTED', qc_notes_json = ?, updated_at = ?
       WHERE id = ?`
    ).run(JSON.stringify(nextNotes), nowIso, questionId);

    // 4. Regrade all affected sessions in secure_exam_sessions
    const affectedSessions = findSessionsContainingQuestion(db, questionId);
    const wrongBookUsers = getWrongBookAffectedUsers(db, questionId);
    const affectedStudentIds = new Set<string>(wrongBookUsers);

    const updatedSessionsById = new Map<
      string,
      {
        attempts: Record<string, QuestionAttempt>;
        score: number;
        totalQuestions: number;
        accuracy: number;
        regradeRecord: SessionRegradeRecord;
        updatedAt: string;
      }
    >();

    const adjustments: QuestionWithdrawalSessionImpact[] = [];
    let affectedCompletedSessionCount = 0;
    let affectedInProgressSessionCount = 0;

    const updateSessionStmt = db.prepare(
      `UPDATE secure_exam_sessions
       SET attempts_json = ?, score = ?, total_questions = ?, accuracy = ?,
           integrity_json = ?, updated_at = ?
       WHERE id = ?`
    );

    for (const row of affectedSessions) {
      affectedStudentIds.add(row.owner_user_id);

      if (row.status === 'completed') {
        affectedCompletedSessionCount += 1;
        const calc = computeCompletedSessionRegrade(
          row,
          questionId,
          policyMode,
          {
            questionId,
            auditId,
            withdrawnAt: nowIso,
            reason,
            policyVersion: WP04_REGRADE_POLICY_VERSION,
            policyMode,
            actorUserId,
          },
          nowIso
        );

        const regradeRecord: SessionRegradeRecord = {
          auditId,
          idempotencyKey: normalizedIdempotencyKey,
          questionId,
          actorUserId,
          actorRole,
          reason,
          timestamp: nowIso,
          policyVersion: WP04_REGRADE_POLICY_VERSION,
          policyMode,
          effectiveRule: calc.effectiveRule,
          originalScore: calc.originalScore,
          newScore: calc.newScore,
          originalTotalQuestions: calc.originalTotalQuestions,
          newTotalQuestions: calc.newTotalQuestions,
          originalAccuracy: calc.originalAccuracy,
          newAccuracy: calc.newAccuracy,
          originalIsCorrect: calc.originalIsCorrect,
          newIsCorrect: calc.newIsCorrect,
        };

        const nextIntegrityJson = appendRegradeHistoryToIntegrityJson(
          row.integrity_json,
          regradeRecord
        );

        updateSessionStmt.run(
          JSON.stringify(calc.nextAttempts),
          calc.newScore,
          calc.newTotalQuestions,
          calc.newAccuracy,
          nextIntegrityJson,
          nowIso,
          row.id
        );

        updatedSessionsById.set(row.id, {
          attempts: calc.nextAttempts,
          score: calc.newScore,
          totalQuestions: calc.newTotalQuestions,
          accuracy: calc.newAccuracy,
          regradeRecord,
          updatedAt: nowIso,
        });

        adjustments.push({
          sessionId: row.id,
          attemptId: `${row.id}:${questionId}`,
          ownerUserId: row.owner_user_id,
          title: row.title,
          mode: row.mode,
          status: 'completed',
          completedAt: row.completed_at,
          originalScore: calc.originalScore,
          newScore: calc.newScore,
          originalTotalQuestions: calc.originalTotalQuestions,
          newTotalQuestions: calc.newTotalQuestions,
          originalAccuracy: calc.originalAccuracy,
          newAccuracy: calc.newAccuracy,
          scoreDelta: calc.newScore - calc.originalScore,
          accuracyDelta: Math.round((calc.newAccuracy - calc.originalAccuracy) * 10) / 10,
          originalIsCorrect: calc.originalIsCorrect,
          newIsCorrect: calc.newIsCorrect,
          effectiveRule: calc.effectiveRule,
          willRemoveFromWrongBook: wrongBookUsers.has(row.owner_user_id),
        });
      } else {
        // In-progress session: attach withdrawn marker on attempt & integrity_json so submit honors it safely
        affectedInProgressSessionCount += 1;
        const attempts = safeParseJson<Record<string, QuestionAttempt>>(row.attempts_json, {});
        const existingAtt = attempts[questionId];
        const snapshot = buildOriginalSnapshot(existingAtt, nowIso);
        const withdrawnInfo: AttemptWithdrawalInfo = {
          questionId,
          auditId,
          withdrawnAt: nowIso,
          reason,
          policyVersion: WP04_REGRADE_POLICY_VERSION,
          policyMode,
          effectiveRule: policyMode,
          actorUserId,
        };
        const nextAttempts: Record<string, QuestionAttempt> = {
          ...attempts,
          [questionId]: {
            ...(existingAtt ?? {
              questionId,
              selectedIndex: null,
              textAnswer: null,
              structuredAnswer: null,
              isUnknown: false,
              skipped: false,
              isCorrect: null,
              timeSpentSec: 0,
              flagged: false,
              answeredAt: null,
            }),
            originalGradeSnapshot: snapshot,
            withdrawn: withdrawnInfo,
          },
        };
        const regradeRecord: SessionRegradeRecord = {
          auditId,
          idempotencyKey: normalizedIdempotencyKey,
          questionId,
          actorUserId,
          actorRole,
          reason,
          timestamp: nowIso,
          policyVersion: WP04_REGRADE_POLICY_VERSION,
          policyMode,
          effectiveRule: policyMode,
          originalScore: row.score,
          newScore: row.score,
          originalTotalQuestions: row.total_questions,
          newTotalQuestions: row.total_questions,
          originalAccuracy: row.accuracy,
          newAccuracy: row.accuracy,
          originalIsCorrect: null,
          newIsCorrect: policyMode === 'exclude_from_total' ? null : true,
        };
        const nextIntegrityJson = appendRegradeHistoryToIntegrityJson(
          row.integrity_json,
          regradeRecord
        );
        updateSessionStmt.run(
          JSON.stringify(nextAttempts),
          row.score,
          row.total_questions,
          row.accuracy,
          nextIntegrityJson,
          nowIso,
          row.id
        );
        adjustments.push({
          sessionId: row.id,
          attemptId: `${row.id}:${questionId}`,
          ownerUserId: row.owner_user_id,
          title: row.title,
          mode: row.mode,
          status: 'in_progress',
          completedAt: null,
          originalScore: row.score,
          newScore: row.score,
          originalTotalQuestions: row.total_questions,
          newTotalQuestions: row.total_questions,
          originalAccuracy: row.accuracy,
          newAccuracy: row.accuracy,
          scoreDelta: 0,
          accuracyDelta: 0,
          originalIsCorrect: null,
          newIsCorrect: policyMode === 'exclude_from_total' ? null : true,
          effectiveRule: policyMode,
          willRemoveFromWrongBook: wrongBookUsers.has(row.owner_user_id),
        });
      }
    }

    // 5. Sync affected student_states (history_json & wrong_book_json)
    let wrongBookRemovedCount = 0;
    const selectStudentStateStmt = db.prepare(
      'SELECT owner_user_id, history_json, wrong_book_json FROM student_states WHERE owner_user_id = ?'
    );
    const updateStudentStateStmt = db.prepare(
      `UPDATE student_states
       SET history_json = ?, wrong_book_json = ?, updated_at = ?
       WHERE owner_user_id = ?`
    );

    for (const userId of affectedStudentIds) {
      const stateRow = selectStudentStateStmt.get(userId) as unknown as
        | StudentStateRowLite
        | undefined;
      if (!stateRow) continue;

      let stateMutated = false;
      const history = safeParseJson<ExamSession[]>(stateRow.history_json, []);
      const nextHistory = history.map((sess) => {
        const updated = updatedSessionsById.get(sess.id);
        if (!updated) return sess;
        stateMutated = true;
        const prevRegrades = Array.isArray(sess.regradeHistory) ? sess.regradeHistory : [];
        return {
          ...sess,
          attempts: updated.attempts,
          score: updated.score,
          totalQuestions: updated.totalQuestions,
          accuracy: updated.accuracy,
          updatedAt: updated.updatedAt,
          regradeHistory: [
            ...prevRegrades.filter((r) => r.questionId !== questionId),
            updated.regradeRecord,
          ],
        };
      });

      const wrongBook = safeParseJson<Record<string, WrongAnswerEntry>>(
        stateRow.wrong_book_json,
        {}
      );
      if (wrongBook && Object.prototype.hasOwnProperty.call(wrongBook, questionId)) {
        delete wrongBook[questionId];
        wrongBookRemovedCount += 1;
        stateMutated = true;
      }

      if (stateMutated) {
        updateStudentStateStmt.run(
          JSON.stringify(nextHistory),
          JSON.stringify(wrongBook),
          nowIso,
          userId
        );
      }
    }

    // 6. Insert structured audit trail into audit_logs (zero schema change)
    const auditDetailPayload = {
      auditId,
      idempotencyKey: normalizedIdempotencyKey,
      questionId: qRow.id,
      questionCode: qRow.code,
      actorUserId,
      actorRole,
      reason,
      timestamp: nowIso,
      policyVersion: WP04_REGRADE_POLICY_VERSION,
      policyMode,
      affectedStudentCount: affectedStudentIds.size,
      affectedCompletedSessionCount,
      affectedInProgressSessionCount,
      wrongBookRemovedCount,
      adjustments: adjustments.map((a) => ({
        sessionId: a.sessionId,
        attemptId: a.attemptId,
        ownerUserId: a.ownerUserId,
        scoreBefore: a.originalScore,
        scoreAfter: a.newScore,
        totalBefore: a.originalTotalQuestions,
        totalAfter: a.newTotalQuestions,
        accuracyBefore: a.originalAccuracy,
        accuracyAfter: a.newAccuracy,
        originalIsCorrect: a.originalIsCorrect,
        newIsCorrect: a.newIsCorrect,
        effectiveRule: a.effectiveRule,
      })),
    };

    db.prepare(
      `INSERT INTO audit_logs (id, timestamp, actor_user_id, actor_role, event_type, target_id, status, ip_address, detail)
       VALUES (?, ?, ?, ?, 'QUESTION_WITHDRAWN_AND_REGRADED', ?, 'SUCCESS', ?, ?)`
    ).run(
      auditId,
      nowIso,
      actorUserId,
      actorRole,
      qRow.id,
      input.ipAddress ?? null,
      JSON.stringify(auditDetailPayload)
    );

    // Optional test hook for simulating a mid-transaction crash before COMMIT
    if (typeof input.onBeforeCommitHook === 'function') {
      input.onBeforeCommitHook();
    }

    db.exec('COMMIT');
    inTx = false;

    invalidateAcademicQcReportCache();

    return {
      ok: true,
      idempotentReplay: false,
      alreadyWithdrawn: false,
      auditId,
      idempotencyKey: normalizedIdempotencyKey,
      questionId: qRow.id,
      questionCode: qRow.code,
      actorUserId,
      actorRole,
      reason,
      timestamp: nowIso,
      policyVersion: WP04_REGRADE_POLICY_VERSION,
      policyMode,
      affectedStudentCount: affectedStudentIds.size,
      affectedCompletedSessionCount,
      affectedInProgressSessionCount,
      wrongBookRemovedCount,
      adjustments,
    };
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    throw err;
  }
}

export function listQuestionWithdrawalAudits(
  db: DatabaseSync,
  options?: { questionId?: string; limit?: number }
): QuestionWithdrawalAuditRecord[] {
  const limit = Math.max(1, Math.min(100, Math.floor(Number(options?.limit) || 30)));
  const questionId = options?.questionId ? String(options.questionId).trim() : '';

  const rows = questionId
    ? (db
        .prepare(
          `SELECT id, timestamp, actor_user_id, actor_role, event_type, target_id, status, detail
           FROM audit_logs
           WHERE event_type = 'QUESTION_WITHDRAWN_AND_REGRADED' AND status = 'SUCCESS' AND target_id = ?
           ORDER BY timestamp DESC
           LIMIT ?`
        )
        .all(questionId, limit) as unknown as AuditLogRowLite[])
    : (db
        .prepare(
          `SELECT id, timestamp, actor_user_id, actor_role, event_type, target_id, status, detail
           FROM audit_logs
           WHERE event_type = 'QUESTION_WITHDRAWN_AND_REGRADED' AND status = 'SUCCESS'
           ORDER BY timestamp DESC
           LIMIT ?`
        )
        .all(limit) as unknown as AuditLogRowLite[]);

  return rows.map((row) => {
    const d = safeParseJson<Record<string, unknown>>(row.detail, {});
    return {
      logId: row.id,
      auditId: typeof d.auditId === 'string' ? d.auditId : `audit_${row.id}`,
      idempotencyKey: typeof d.idempotencyKey === 'string' ? d.idempotencyKey : '',
      questionId: typeof d.questionId === 'string' ? d.questionId : row.target_id || '',
      questionCode: typeof d.questionCode === 'string' ? d.questionCode : row.target_id || '',
      actorUserId:
        typeof d.actorUserId === 'string' ? d.actorUserId : row.actor_user_id || '',
      actorRole: typeof d.actorRole === 'string' ? d.actorRole : row.actor_role || '',
      reason: typeof d.reason === 'string' ? d.reason : '',
      timestamp: typeof d.timestamp === 'string' ? d.timestamp : row.timestamp,
      policyVersion:
        typeof d.policyVersion === 'string' ? d.policyVersion : WP04_REGRADE_POLICY_VERSION,
      policyMode: normalizeRegradePolicyMode(d.policyMode),
      affectedStudentCount: Number(d.affectedStudentCount) || 0,
      affectedCompletedSessionCount: Number(d.affectedCompletedSessionCount) || 0,
      affectedInProgressSessionCount: Number(d.affectedInProgressSessionCount) || 0,
      wrongBookRemovedCount: Number(d.wrongBookRemovedCount) || 0,
      adjustments: Array.isArray(d.adjustments)
        ? (d.adjustments as QuestionWithdrawalAuditRecord['adjustments'])
        : [],
    };
  });
}
