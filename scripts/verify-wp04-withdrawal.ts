/**
 * WP-04 Targeted Regression Test — Question Withdrawal & Audited Regrading
 * Runs strictly against an in-memory SQLite database (:memory:) so real data/auth.db is untouched.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { getAuthDatabase } from '../server/db.ts';
import { createSecureExamRouter } from '../server/secureExamRoutes.ts';
import {
  executeQuestionWithdrawalAndRegrade,
  previewQuestionWithdrawal,
} from '../server/questionWithdrawalService.ts';
import { summarizeSessionAttempts } from '../src/lib/reportMetrics.ts';
import {
  computeEvidenceBreakdown,
  computeP3MasteryReport,
} from '../src/lib/masteryEngine.ts';
import {
  WP04_REGRADE_POLICY_VERSION,
  type AppDatabase,
  type ExamSession,
  type Question,
  type QuestionWithdrawalExecutionResult,
  type QuestionWithdrawalPreview,
} from '../src/types/exam.ts';
import type { VerifiedExamPrincipal } from '../server/firebaseFirestoreAuthCheck.ts';

function seedSyntheticQuestion(
  db: ReturnType<typeof getAuthDatabase>,
  id: string,
  code: string,
  correctIndex = 0
): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO protected_questions (
      id, code, subject, topic, subtopic, difficulty, pool, question_type, question_text,
      choices_json, correct_index, accepted_answers_json, explanation, hint,
      recommended_seconds, active, illustration_type, illustration_data_json,
      explanation_illustration_data_json, qc_status, qc_notes_json, source_tag,
      created_at, updated_at
    ) VALUES (?, ?, 'math', 'สมการเชิงเส้น', 'แก้สมการ', 'NORMAL', 'SECURE_EXAM', 'mcq', ?, ?, ?, NULL, ?, 'คำใบ้ทดสอบ', 60, 1, 'none', NULL, NULL, 'APPROVED', '[]', 'wp04_test', ?, ?)`
  ).run(
    id,
    code,
    `โจทย์ทดสอบ WP-04 (${code})`,
    JSON.stringify(['ตัวเลือก ก', 'ตัวเลือก ข', 'ตัวเลือก ค', 'ตัวเลือก ง']),
    correctIndex,
    'เฉลยทดสอบ WP-04',
    now,
    now
  );
}

function seedCompletedSession(
  db: ReturnType<typeof getAuthDatabase>,
  params: {
    sessionId: string;
    ownerUserId: string;
    questionIds: string[];
    attempts: ExamSession['attempts'];
    score: number;
    accuracy: number;
  }
): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO secure_exam_sessions (
      id, owner_user_id, mode, is_secure_mode, title, subject_filter,
      question_ids_json, attempts_json, choice_orders_json, current_index,
      elapsed_sec, time_limit_sec, per_question_target_sec, is_paused,
      status, started_at, updated_at, completed_at, score, total_questions,
      accuracy, avg_time_per_question_sec, integrity_json
    ) VALUES (?, ?, 'exam', 1, ?, 'math', ?, ?, NULL, 0, 120, 600, 60, 0, 'completed', ?, ?, ?, ?, ?, ?, 40, ?)`
  ).run(
    params.sessionId,
    params.ownerUserId,
    `ชุดสอบทดสอบ ${params.sessionId}`,
    JSON.stringify(params.questionIds),
    JSON.stringify(params.attempts),
    now,
    now,
    now,
    params.score,
    params.questionIds.length,
    params.accuracy,
    JSON.stringify({
      choicesShuffled: false,
      tabSwitchCount: 0,
      copyAttemptCount: 0,
      fullscreenExitCount: 0,
      rapidGuessCount: 0,
      sameChoiceStreakMax: 0,
      guessingFlag: false,
      integrityLevel: 'CLEAN',
      notes: [],
    })
  );
}

function seedInProgressSession(
  db: ReturnType<typeof getAuthDatabase>,
  params: {
    sessionId: string;
    ownerUserId: string;
    questionIds: string[];
  }
): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO secure_exam_sessions (
      id, owner_user_id, mode, is_secure_mode, title, subject_filter,
      question_ids_json, attempts_json, choice_orders_json, current_index,
      elapsed_sec, time_limit_sec, per_question_target_sec, is_paused,
      status, started_at, updated_at, completed_at, score, total_questions,
      accuracy, avg_time_per_question_sec, integrity_json
    ) VALUES (?, ?, 'exam', 1, ?, 'math', ?, '{}', NULL, 0, 30, 600, 60, 0, 'in_progress', ?, ?, NULL, 0, ?, 0, 0, ?)`
  ).run(
    params.sessionId,
    params.ownerUserId,
    `ชุดสอบกำลังทำ ${params.sessionId}`,
    JSON.stringify(params.questionIds),
    now,
    now,
    params.questionIds.length,
    JSON.stringify({
      choicesShuffled: false,
      tabSwitchCount: 0,
      copyAttemptCount: 0,
      fullscreenExitCount: 0,
      rapidGuessCount: 0,
      sameChoiceStreakMax: 0,
      guessingFlag: false,
      integrityLevel: 'CLEAN',
      notes: [],
    })
  );
}

function seedStudentState(
  db: ReturnType<typeof getAuthDatabase>,
  params: {
    userId: string;
    history: ExamSession[];
    wrongBook: Record<string, unknown>;
  }
): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO users (id, username, email, display_name, role, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'STUDENT', ?, ?)`
  ).run(params.userId, params.userId, `${params.userId}@m1test.local`, params.userId, now, now);

  db.prepare(
    `INSERT INTO student_states (
      owner_user_id, profile_json, active_sessions_json, history_json, wrong_book_json,
      daily_pretest_json, study_plan_json, target_schools_json, updated_at
    ) VALUES (?, '{}', '[]', ?, ?, '{}', '{}', '[]', ?)`
  ).run(params.userId, JSON.stringify(params.history), JSON.stringify(params.wrongBook), now);
}

async function runTests(): Promise<void> {
  const db = getAuthDatabase(':memory:');

  // Seed synthetic isolated test questions (real bank is NOT needed; test stays fast & clean)
  seedSyntheticQuestion(db, 'wp04_q_bad', 'WP04-BAD-001', 0);
  seedSyntheticQuestion(db, 'wp04_q_good1', 'WP04-GOOD-001', 0);
  seedSyntheticQuestion(db, 'wp04_q_good2', 'WP04-GOOD-002', 0);
  seedSyntheticQuestion(db, 'wp04_q_excl', 'WP04-EXCL-001', 0);
  seedSyntheticQuestion(db, 'wp04_q_rollback', 'WP04-RB-001', 0);
  seedSyntheticQuestion(db, 'wp04_q_concurrent', 'WP04-CONC-001', 0);

  const now = new Date().toISOString();

  // Student A: Got wp04_q_good1 RIGHT, wp04_q_bad WRONG (selectedIndex = 2), wp04_q_good2 RIGHT => 2/3 (66.7%)
  const studentAAttempts: ExamSession['attempts'] = {
    wp04_q_good1: {
      questionId: 'wp04_q_good1',
      selectedIndex: 0,
      isCorrect: true,
      timeSpentSec: 25,
      flagged: false,
      answeredAt: now,
      assistanceTracked: true,
      hintsUsedCount: 0,
      evidenceStatus: 'independent_correct',
    },
    wp04_q_bad: {
      questionId: 'wp04_q_bad',
      selectedIndex: 2,
      isCorrect: false,
      timeSpentSec: 35,
      flagged: false,
      answeredAt: now,
      assistanceTracked: true,
      hintsUsedCount: 0,
      evidenceStatus: 'incorrect',
    },
    wp04_q_good2: {
      questionId: 'wp04_q_good2',
      selectedIndex: 0,
      isCorrect: true,
      timeSpentSec: 22,
      flagged: false,
      answeredAt: now,
      assistanceTracked: true,
      hintsUsedCount: 0,
      evidenceStatus: 'independent_correct',
    },
  };
  seedCompletedSession(db, {
    sessionId: 'sess_student_a',
    ownerUserId: 'uid_student_a',
    questionIds: ['wp04_q_good1', 'wp04_q_bad', 'wp04_q_good2'],
    attempts: studentAAttempts,
    score: 2,
    accuracy: 66.7,
  });

  // Student A state includes session in history_json AND wp04_q_bad in wrong_book_json
  const studentASessionObj: ExamSession = {
    id: 'sess_student_a',
    mode: 'exam',
    title: 'ชุดสอบทดสอบ sess_student_a',
    subjectFilter: 'math',
    questionIds: ['wp04_q_good1', 'wp04_q_bad', 'wp04_q_good2'],
    attempts: studentAAttempts,
    currentIndex: 2,
    elapsedSec: 120,
    timeLimitSec: 600,
    perQuestionTargetSec: 60,
    isPaused: false,
    status: 'completed',
    startedAt: now,
    updatedAt: now,
    completedAt: now,
    score: 2,
    totalQuestions: 3,
    accuracy: 66.7,
    avgTimePerQuestionSec: 40,
  };
  seedStudentState(db, {
    userId: 'uid_student_a',
    history: [studentASessionObj],
    wrongBook: {
      wp04_q_bad: {
        questionId: 'wp04_q_bad',
        wrongCount: 1,
        lastWrongAt: now,
        lastSelectedIndex: 2,
        mastered: false,
        masteredAt: null,
        note: '',
      },
      wp04_q_good1: {
        questionId: 'wp04_q_good1',
        wrongCount: 1,
        lastWrongAt: now,
        lastSelectedIndex: 1,
        mastered: false,
        masteredAt: null,
        note: 'keep unrelated wrong book entry',
      },
    },
  });

  // Student B: Got wp04_q_good1 WRONG, wp04_q_bad RIGHT (selectedIndex = 0), wp04_q_good2 WRONG => 1/3 (33.3%)
  const studentBAttempts: ExamSession['attempts'] = {
    wp04_q_good1: {
      questionId: 'wp04_q_good1',
      selectedIndex: 1,
      isCorrect: false,
      timeSpentSec: 30,
      flagged: false,
      answeredAt: now,
      assistanceTracked: true,
      hintsUsedCount: 0,
      evidenceStatus: 'incorrect',
    },
    wp04_q_bad: {
      questionId: 'wp04_q_bad',
      selectedIndex: 0,
      isCorrect: true,
      timeSpentSec: 28,
      flagged: false,
      answeredAt: now,
      assistanceTracked: true,
      hintsUsedCount: 0,
      evidenceStatus: 'independent_correct',
    },
    wp04_q_good2: {
      questionId: 'wp04_q_good2',
      selectedIndex: 3,
      isCorrect: false,
      timeSpentSec: 30,
      flagged: false,
      answeredAt: now,
      assistanceTracked: true,
      hintsUsedCount: 0,
      evidenceStatus: 'incorrect',
    },
  };
  seedCompletedSession(db, {
    sessionId: 'sess_student_b',
    ownerUserId: 'uid_student_b',
    questionIds: ['wp04_q_good1', 'wp04_q_bad', 'wp04_q_good2'],
    attempts: studentBAttempts,
    score: 1,
    accuracy: 33.3,
  });

  // Student C: In-progress session containing wp04_q_bad
  seedInProgressSession(db, {
    sessionId: 'sess_student_c_ip',
    ownerUserId: 'uid_student_c',
    questionIds: ['wp04_q_good1', 'wp04_q_bad'],
  });

  // Token-to-principal mock map for HTTP testing
  const principalsByToken: Record<string, VerifiedExamPrincipal> = {
    'tok.admin.jwt': {
      id: 'uid_admin_1',
      email: 'admin@m1test.local',
      displayName: 'System Admin',
      role: 'ADMIN',
      status: 'ACTIVE',
      authSource: 'firebase',
    },
    'tok.student.jwt': {
      id: 'uid_student_a',
      email: 'studenta@m1test.local',
      displayName: 'Student A',
      role: 'STUDENT',
      status: 'ACTIVE',
      authSource: 'firebase',
    },
    'tok.studentc.jwt': {
      id: 'uid_student_c',
      email: 'studentc@m1test.local',
      displayName: 'Student C',
      role: 'STUDENT',
      status: 'ACTIVE',
      authSource: 'firebase',
    },
    'tok.parent.jwt': {
      id: 'uid_parent_1',
      email: 'parent@m1test.local',
      displayName: 'Parent One',
      role: 'PARENT',
      status: 'ACTIVE',
      authSource: 'firebase',
    },
  };

  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createSecureExamRouter(db, {
      sessionCookieName: 'm1_test_sid',
      firebasePrincipalResolver: async (token: string) => {
        const p = principalsByToken[token];
        if (!p) throw new Error('Invalid test token');
        return p;
      },
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  async function reqJson(
    path: string,
    opts: { method?: string; token?: string; body?: unknown } = {}
  ): Promise<{ status: number; data: any }> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    const res = await fetch(`${baseUrl}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }

  try {
    // 1. Auth & RBAC enforcement
    const unauthPreview = await reqJson('/api/questions/admin/wp04_q_bad/withdraw-preview', {
      method: 'POST',
      body: {},
    });
    assert.equal(unauthPreview.status, 401, 'Unauthenticated preview must return 401');

    const studentPreview = await reqJson('/api/questions/admin/wp04_q_bad/withdraw-preview', {
      method: 'POST',
      token: 'tok.student.jwt',
      body: {},
    });
    assert.equal(studentPreview.status, 403, 'STUDENT must be forbidden (403) from withdraw-preview');

    const parentWithdraw = await reqJson('/api/questions/admin/wp04_q_bad/withdraw', {
      method: 'POST',
      token: 'tok.parent.jwt',
      body: { reason: 'Parent attempting unauthorized withdrawal', confirmed: true },
    });
    assert.equal(parentWithdraw.status, 403, 'PARENT must be forbidden (403) from withdraw');

    const studentAudits = await reqJson('/api/questions/admin/withdrawal-audits', {
      token: 'tok.student.jwt',
    });
    assert.equal(studentAudits.status, 403, 'STUDENT must be forbidden (403) from withdrawal-audits');

    // 2. Read-only Preview verification (no mutation + no answer key leakage)
    const beforeQuestion = db
      .prepare('SELECT active, qc_status, qc_notes_json FROM protected_questions WHERE id = ?')
      .get('wp04_q_bad');
    const beforeSessA = db
      .prepare('SELECT score, accuracy, attempts_json FROM secure_exam_sessions WHERE id = ?')
      .get('sess_student_a');
    const beforeStateA = db
      .prepare('SELECT history_json, wrong_book_json FROM student_states WHERE owner_user_id = ?')
      .get('uid_student_a');

    const previewRes = await reqJson('/api/questions/admin/wp04_q_bad/withdraw-preview', {
      method: 'POST',
      token: 'tok.admin.jwt',
      body: { policyMode: 'award_credit' },
    });
    assert.equal(previewRes.status, 200);
    const preview: QuestionWithdrawalPreview = previewRes.data.preview;
    assert.equal(preview.questionId, 'wp04_q_bad');
    assert.equal(preview.policyVersion, WP04_REGRADE_POLICY_VERSION);
    assert.equal(preview.alreadyWithdrawn, false);
    assert.equal(preview.affectedStudentCount, 3);
    assert.equal(preview.affectedCompletedSessionCount, 2);
    assert.equal(preview.affectedInProgressSessionCount, 1);
    assert.equal(preview.studentsImprovedCount, 1);
    assert.equal(preview.studentsHarmedCount, 0);
    assert.equal(preview.wrongBookAffectedCount, 1);

    // Ensure ZERO answer keys leaked in preview JSON
    const previewJsonStr = JSON.stringify(previewRes.data);
    assert(!previewJsonStr.includes('correctIndex'), 'Preview must NEVER expose correctIndex');
    assert(!previewJsonStr.includes('acceptedAnswers'), 'Preview must NEVER expose acceptedAnswers');
    assert(!previewJsonStr.includes('answerCheckRule'), 'Preview must NEVER expose answerCheckRule');

    // Ensure DB completely untouched after preview
    assert.deepEqual(
      db.prepare('SELECT active, qc_status, qc_notes_json FROM protected_questions WHERE id = ?').get('wp04_q_bad'),
      beforeQuestion,
      'Preview must be strictly read-only on protected_questions'
    );
    assert.deepEqual(
      db.prepare('SELECT score, accuracy, attempts_json FROM secure_exam_sessions WHERE id = ?').get('sess_student_a'),
      beforeSessA,
      'Preview must be strictly read-only on secure_exam_sessions'
    );
    assert.deepEqual(
      db.prepare('SELECT history_json, wrong_book_json FROM student_states WHERE owner_user_id = ?').get('uid_student_a'),
      beforeStateA,
      'Preview must be strictly read-only on student_states'
    );

    // 3. Validation: missing reason or unconfirmed must fail 400 with zero mutation
    const missingReason = await reqJson('/api/questions/admin/wp04_q_bad/withdraw', {
      method: 'POST',
      token: 'tok.admin.jwt',
      body: { reason: '123', confirmed: true },
    });
    assert.equal(missingReason.status, 400, 'Short reason must be rejected with 400');

    const unconfirmed = await reqJson('/api/questions/admin/wp04_q_bad/withdraw', {
      method: 'POST',
      token: 'tok.admin.jwt',
      body: { reason: 'โจทย์มีเงื่อนไขขัดแย้งกันไม่สามารถหาคำตอบได้', confirmed: false },
    });
    assert.equal(unconfirmed.status, 400, 'confirmed=false must be rejected with 400');

    // 4. Execute Audited Withdrawal & Regrade
    const reasonText = 'โจทย์มีข้อมูลขัดแย้งกันและเฉลยต้นฉบับไม่ถูกต้องตามหลักคณิตศาสตร์';
    const execRes = await reqJson('/api/questions/admin/wp04_q_bad/withdraw', {
      method: 'POST',
      token: 'tok.admin.jwt',
      body: {
        reason: reasonText,
        confirmed: true,
        policyMode: 'award_credit',
        idempotencyKey: 'idem-wp04-bad-001',
      },
    });
    assert.equal(execRes.status, 200);
    const execData: QuestionWithdrawalExecutionResult = execRes.data;
    assert.equal(execData.ok, true);
    assert.equal(execData.idempotentReplay, false);
    assert.equal(execData.alreadyWithdrawn, false);
    assert.equal(execData.policyVersion, WP04_REGRADE_POLICY_VERSION);
    assert.equal(execData.affectedStudentCount, 3);
    assert.equal(execData.affectedCompletedSessionCount, 2);
    assert.equal(execData.affectedInProgressSessionCount, 1);
    assert.equal(execData.wrongBookRemovedCount, 1);

    // Verify protected_questions updated ONLY for wp04_q_bad
    const badQAfter = db
      .prepare('SELECT active, qc_status, qc_notes_json FROM protected_questions WHERE id = ?')
      .get('wp04_q_bad') as { active: number; qc_status: string; qc_notes_json: string };
    assert.equal(badQAfter.active, 0);
    assert.equal(badQAfter.qc_status, 'REJECTED');
    assert(badQAfter.qc_notes_json.includes(execData.auditId));

    const goodQAfter = db
      .prepare('SELECT active, qc_status FROM protected_questions WHERE id = ?')
      .get('wp04_q_good1') as { active: number; qc_status: string };
    assert.equal(goodQAfter.active, 1, 'Unrelated question must remain active');
    assert.equal(goodQAfter.qc_status, 'APPROVED', 'Unrelated question must remain APPROVED');

    // Verify Student A regraded score, preserved original answer/score, synced student_states & wrong_book
    const sessAAfter = db
      .prepare('SELECT score, total_questions, accuracy, attempts_json, integrity_json FROM secure_exam_sessions WHERE id = ?')
      .get('sess_student_a') as {
      score: number;
      total_questions: number;
      accuracy: number;
      attempts_json: string;
      integrity_json: string;
    };
    assert.equal(sessAAfter.score, 3, 'Student A score should improve from 2 to 3');
    assert.equal(sessAAfter.total_questions, 3);
    assert.equal(sessAAfter.accuracy, 100);
    const attA = JSON.parse(sessAAfter.attempts_json) as ExamSession['attempts'];
    assert.equal(attA.wp04_q_bad.selectedIndex, 2, 'Original student answer must NEVER be deleted');
    assert.equal(attA.wp04_q_bad.originalGradeSnapshot?.isCorrect, false, 'Original grade snapshot must be preserved');
    assert.equal(attA.wp04_q_bad.originalGradeSnapshot?.selectedIndex, 2);
    assert.equal(attA.wp04_q_bad.isCorrect, true);
    assert.equal(attA.wp04_q_bad.withdrawn?.auditId, execData.auditId);

    const stateAAfter = db
      .prepare('SELECT history_json, wrong_book_json FROM student_states WHERE owner_user_id = ?')
      .get('uid_student_a') as { history_json: string; wrong_book_json: string };
    const histA = JSON.parse(stateAAfter.history_json) as ExamSession[];
    assert.equal(histA[0].score, 3, 'student_states.history_json must reflect regraded score');
    assert.equal(histA[0].accuracy, 100);
    assert.equal(histA[0].regradeHistory?.length, 1);
    assert.equal(histA[0].regradeHistory?.[0].originalScore, 2);
    assert.equal(histA[0].regradeHistory?.[0].newScore, 3);
    const wbA = JSON.parse(stateAAfter.wrong_book_json) as Record<string, unknown>;
    assert(!('wp04_q_bad' in wbA), 'Withdrawn question must be removed from wrong_book_json');
    assert('wp04_q_good1' in wbA, 'Unrelated wrong_book entries must remain intact');

    // Verify Student B NOT harmed (already had wp04_q_bad right -> stays 1/3 33.3%)
    const sessBAfter = db
      .prepare('SELECT score, total_questions, accuracy, attempts_json FROM secure_exam_sessions WHERE id = ?')
      .get('sess_student_b') as {
      score: number;
      total_questions: number;
      accuracy: number;
      attempts_json: string;
    };
    assert.equal(sessBAfter.score, 1, 'Student B score must not drop');
    assert.equal(sessBAfter.accuracy, 33.3, 'Student B accuracy must not drop');
    const attB = JSON.parse(sessBAfter.attempts_json) as ExamSession['attempts'];
    assert.equal(attB.wp04_q_bad.selectedIndex, 0, 'Student B original choice preserved');
    assert.equal(attB.wp04_q_bad.originalGradeSnapshot?.isCorrect, true);

    // Verify Student C in-progress session submits safely & receives credit on withdrawn wp04_q_bad
    const submitC = await reqJson('/api/exam/sessions/sess_student_c_ip/submit', {
      method: 'POST',
      token: 'tok.studentc.jwt',
      body: {
        elapsedSec: 50,
        finalAnswers: {
          wp04_q_good1: { selectedIndex: 0, timeSpentSec: 25 },
          wp04_q_bad: { selectedIndex: 3, timeSpentSec: 25 }, // wrong option, but withdrawn!
        },
      },
    });
    assert.equal(submitC.status, 200);
    assert.equal(submitC.data.session.score, 2, 'In-progress session must honor withdrawn question credit on submit');
    assert.equal(submitC.data.session.accuracy, 100);

    // 5. Audit Trail verification via Admin endpoint
    const auditsRes = await reqJson('/api/questions/admin/withdrawal-audits?questionId=wp04_q_bad', {
      token: 'tok.admin.jwt',
    });
    assert.equal(auditsRes.status, 200);
    assert.equal(auditsRes.data.audits.length, 1);
    const audit = auditsRes.data.audits[0];
    assert.equal(audit.auditId, execData.auditId);
    assert.equal(audit.questionId, 'wp04_q_bad');
    assert.equal(audit.actorUserId, 'uid_admin_1');
    assert.equal(audit.actorRole, 'ADMIN');
    assert.equal(audit.reason, reasonText);
    assert.equal(audit.policyVersion, WP04_REGRADE_POLICY_VERSION);
    assert(audit.adjustments.some((a: any) => a.sessionId === 'sess_student_a' && a.scoreBefore === 2 && a.scoreAfter === 3));

    // 6. Idempotency verification (same key AND different key must NOT double-regrade)
    const replaySameKey = await reqJson('/api/questions/admin/wp04_q_bad/withdraw', {
      method: 'POST',
      token: 'tok.admin.jwt',
      body: {
        reason: reasonText,
        confirmed: true,
        policyMode: 'award_credit',
        idempotencyKey: 'idem-wp04-bad-001',
      },
    });
    assert.equal(replaySameKey.status, 200);
    assert.equal(replaySameKey.data.idempotentReplay, true);
    assert.equal(replaySameKey.data.auditId, execData.auditId);

    const replayDiffKey = await reqJson('/api/questions/admin/wp04_q_bad/withdraw', {
      method: 'POST',
      token: 'tok.admin.jwt',
      body: {
        reason: 'Trying duplicate withdraw with new key',
        confirmed: true,
        policyMode: 'award_credit',
        idempotencyKey: 'idem-wp04-bad-002',
      },
    });
    assert.equal(replayDiffKey.status, 200);
    assert.equal(replayDiffKey.data.idempotentReplay, true);

    const auditCountRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM audit_logs WHERE event_type = 'QUESTION_WITHDRAWN_AND_REGRADED' AND target_id = 'wp04_q_bad' AND status = 'SUCCESS'`
      )
      .get() as { cnt: number };
    assert.equal(auditCountRow.cnt, 1, 'Idempotent retries must never write duplicate SUCCESS audit rows');

    // 7. Student-protective exclude_from_total policy test
    seedCompletedSession(db, {
      sessionId: 'sess_excl_wrong',
      ownerUserId: 'uid_excl_1',
      questionIds: ['wp04_q_good1', 'wp04_q_excl'],
      attempts: {
        wp04_q_good1: { questionId: 'wp04_q_good1', selectedIndex: 0, isCorrect: true, timeSpentSec: 20, flagged: false, answeredAt: now },
        wp04_q_excl: { questionId: 'wp04_q_excl', selectedIndex: 2, isCorrect: false, timeSpentSec: 20, flagged: false, answeredAt: now },
      },
      score: 1,
      accuracy: 50,
    });
    seedCompletedSession(db, {
      sessionId: 'sess_excl_right_protected',
      ownerUserId: 'uid_excl_2',
      questionIds: ['wp04_q_good1', 'wp04_q_excl'],
      attempts: {
        wp04_q_good1: { questionId: 'wp04_q_good1', selectedIndex: 3, isCorrect: false, timeSpentSec: 20, flagged: false, answeredAt: now },
        wp04_q_excl: { questionId: 'wp04_q_excl', selectedIndex: 0, isCorrect: true, timeSpentSec: 20, flagged: false, answeredAt: now },
      },
      score: 1,
      accuracy: 50,
    });

    const exclResult = executeQuestionWithdrawalAndRegrade(db, {
      questionId: 'wp04_q_excl',
      actorUserId: 'uid_admin_1',
      actorRole: 'ADMIN',
      reason: 'ทดสอบนโยบายตัดข้อสอบออกพร้อมคุ้มครองไม่ให้คะแนนลด',
      confirmed: true,
      policyMode: 'exclude_from_total',
      idempotencyKey: 'idem-excl-001',
    });
    const exclImp1 = exclResult.adjustments.find((a) => a.sessionId === 'sess_excl_wrong')!;
    assert.equal(exclImp1.newScore, 1);
    assert.equal(exclImp1.newTotalQuestions, 1);
    assert.equal(exclImp1.newAccuracy, 100);
    assert.equal(exclImp1.effectiveRule, 'exclude_from_total');

    const exclImp2 = exclResult.adjustments.find((a) => a.sessionId === 'sess_excl_right_protected')!;
    assert.equal(exclImp2.newAccuracy, 50, 'Student who answered withdrawn question right must NEVER drop from 50% to 0%');
    assert.equal(exclImp2.effectiveRule, 'award_credit_protected');

    // 8. Transaction Rollback & Partial-Failure Recovery Test
    seedCompletedSession(db, {
      sessionId: 'sess_rb_test',
      ownerUserId: 'uid_rb_student',
      questionIds: ['wp04_q_good1', 'wp04_q_rollback'],
      attempts: {
        wp04_q_good1: { questionId: 'wp04_q_good1', selectedIndex: 0, isCorrect: true, timeSpentSec: 20, flagged: false, answeredAt: now },
        wp04_q_rollback: { questionId: 'wp04_q_rollback', selectedIndex: 2, isCorrect: false, timeSpentSec: 20, flagged: false, answeredAt: now },
      },
      score: 1,
      accuracy: 50,
    });
    seedStudentState(db, {
      userId: 'uid_rb_student',
      history: [],
      wrongBook: {
        wp04_q_rollback: { questionId: 'wp04_q_rollback', wrongCount: 1, lastWrongAt: now, lastSelectedIndex: 2, mastered: false, masteredAt: null, note: '' },
      },
    });

    let threwSimulatedFault = false;
    try {
      executeQuestionWithdrawalAndRegrade(db, {
        questionId: 'wp04_q_rollback',
        actorUserId: 'uid_admin_1',
        actorRole: 'ADMIN',
        reason: 'ทดสอบการยกเลิกธุรกรรมเมื่อเกิดความล้มเหลวกลางทาง',
        confirmed: true,
        policyMode: 'award_credit',
        idempotencyKey: 'idem-rb-001',
        onBeforeCommitHook: () => {
          throw new Error('SIMULATED_MID_TRANSACTION_FAILURE');
        },
      });
    } catch (err) {
      threwSimulatedFault = err instanceof Error && err.message === 'SIMULATED_MID_TRANSACTION_FAILURE';
    }
    assert.equal(threwSimulatedFault, true, 'Simulated mid-transaction failure must throw');

    // Verify ALL 4 tables rolled back cleanly
    const rbQ = db.prepare('SELECT active, qc_status FROM protected_questions WHERE id = ?').get('wp04_q_rollback') as { active: number; qc_status: string };
    assert.equal(rbQ.active, 1, 'Rollback must restore protected_questions.active = 1');
    assert.equal(rbQ.qc_status, 'APPROVED', 'Rollback must restore protected_questions.qc_status');
    const rbSess = db.prepare('SELECT score, accuracy FROM secure_exam_sessions WHERE id = ?').get('sess_rb_test') as { score: number; accuracy: number };
    assert.equal(rbSess.score, 1, 'Rollback must restore secure_exam_sessions.score');
    const rbState = db.prepare('SELECT wrong_book_json FROM student_states WHERE owner_user_id = ?').get('uid_rb_student') as { wrong_book_json: string };
    assert('wp04_q_rollback' in JSON.parse(rbState.wrong_book_json), 'Rollback must restore student_states.wrong_book_json');
    const rbAuditCnt = db
      .prepare(`SELECT COUNT(*) AS cnt FROM audit_logs WHERE target_id = 'wp04_q_rollback'`)
      .get() as { cnt: number };
    assert.equal(rbAuditCnt.cnt, 0, 'Rollback must leave zero audit_logs entries');

    // Retry cleanly after rollback -> succeeds completely!
    const rbRecovered = executeQuestionWithdrawalAndRegrade(db, {
      questionId: 'wp04_q_rollback',
      actorUserId: 'uid_admin_1',
      actorRole: 'ADMIN',
      reason: 'กู้คืนการถอนข้อสอบหลังข้อผิดพลาดชั่วคราว',
      confirmed: true,
      policyMode: 'award_credit',
      idempotencyKey: 'idem-rb-001',
    });
    assert.equal(rbRecovered.ok, true);
    assert.equal(rbRecovered.idempotentReplay, false);
    const rbSessRecovered = db.prepare('SELECT score FROM secure_exam_sessions WHERE id = ?').get('sess_rb_test') as { score: number };
    assert.equal(rbSessRecovered.score, 2, 'Retry after rollback must recover and complete cleanly');

    // 9. Concurrent Requests Verification (Promise.all)
    seedCompletedSession(db, {
      sessionId: 'sess_conc_test',
      ownerUserId: 'uid_conc_student',
      questionIds: ['wp04_q_good1', 'wp04_q_concurrent'],
      attempts: {
        wp04_q_good1: { questionId: 'wp04_q_good1', selectedIndex: 0, isCorrect: true, timeSpentSec: 20, flagged: false, answeredAt: now },
        wp04_q_concurrent: { questionId: 'wp04_q_concurrent', selectedIndex: 1, isCorrect: false, timeSpentSec: 20, flagged: false, answeredAt: now },
      },
      score: 1,
      accuracy: 50,
    });

    const [concA, concB] = await Promise.all([
      reqJson('/api/questions/admin/wp04_q_concurrent/withdraw', {
        method: 'POST',
        token: 'tok.admin.jwt',
        body: {
          reason: 'ทดสอบคำขอพร้อมกัน (Concurrent Request A)',
          confirmed: true,
          policyMode: 'award_credit',
          idempotencyKey: 'idem-conc-001',
        },
      }),
      reqJson('/api/questions/admin/wp04_q_concurrent/withdraw', {
        method: 'POST',
        token: 'tok.admin.jwt',
        body: {
          reason: 'ทดสอบคำขอพร้อมกัน (Concurrent Request B)',
          confirmed: true,
          policyMode: 'award_credit',
          idempotencyKey: 'idem-conc-001',
        },
      }),
    ]);
    assert.equal(concA.status, 200);
    assert.equal(concB.status, 200);
    const replays = [concA.data.idempotentReplay, concB.data.idempotentReplay].filter(Boolean).length;
    assert.equal(replays, 1, 'Exactly one concurrent request must execute and the other must replay idempotently');
    const concAuditCnt = db
      .prepare(`SELECT COUNT(*) AS cnt FROM audit_logs WHERE target_id = 'wp04_q_concurrent' AND status = 'SUCCESS'`)
      .get() as { cnt: number };
    assert.equal(concAuditCnt.cnt, 1, 'Concurrent requests must create exactly one SUCCESS audit record');

    // 10. Report Metrics & P3 Mastery Consistency Verification
    const regradedSessionA = histA[0];
    const breakdownA = summarizeSessionAttempts(regradedSessionA);
    assert.equal(breakdownA.totalQuestions, 3);
    assert.equal(breakdownA.correctCount, 3, 'Report metrics must reflect regraded correctCount');
    assert.equal(breakdownA.wrongCount, 0, 'Withdrawn question must NOT count as wrong in reports');

    const mockQuestions: Question[] = [
      {
        id: 'wp04_q_good1',
        code: 'WP04-GOOD-001',
        subject: 'math',
        topic: 'สมการเชิงเส้น',
        subtopic: 'แก้สมการ',
        difficulty: 'NORMAL',
        question: 'Q1',
        choices: ['A', 'B', 'C', 'D'],
        hint: 'คำใบ้',
        illustration_type: 'none',
        recommendedSeconds: 60,
        active: true,
        reviewStatus: 'approved',
      },
      {
        id: 'wp04_q_bad',
        code: 'WP04-BAD-001',
        subject: 'math',
        topic: 'สมการเชิงเส้น',
        subtopic: 'แก้สมการ',
        difficulty: 'NORMAL',
        question: 'QBad',
        choices: ['A', 'B', 'C', 'D'],
        hint: 'คำใบ้',
        illustration_type: 'none',
        recommendedSeconds: 60,
        active: false,
        reviewStatus: 'approved',
      },
      {
        id: 'wp04_q_good2',
        code: 'WP04-GOOD-002',
        subject: 'math',
        topic: 'สมการเชิงเส้น',
        subtopic: 'แก้สมการ',
        difficulty: 'NORMAL',
        question: 'Q2',
        choices: ['A', 'B', 'C', 'D'],
        hint: 'คำใบ้',
        illustration_type: 'none',
        recommendedSeconds: 60,
        active: true,
        reviewStatus: 'approved',
      },
    ];
    const qMap = new Map(mockQuestions.map((q) => [q.id, q]));
    const ev = computeEvidenceBreakdown([regradedSessionA], qMap);
    assert.equal(ev.incorrectCount, 0, 'Withdrawn item must not penalize P3 incorrectCount');
    assert.equal(ev.setScorePct, 100, 'P3 setScorePct must reflect regraded score');
    assert.equal(ev.independentCorrect, 2, 'Withdrawn credit must NOT artificially inflate independentCorrect mastery');
    assert.equal(ev.trackedAttemptsCount, 2, 'Withdrawn item excluded from tracked independent denominator');

    const mockAppDb = {
      schemaVersion: '3.0.5',
      profile: {
        name: 'Student A',
        targetSchool: 'Test School',
        dailyGoalQuestions: 20,
      },
      questions: mockQuestions,
      activeSessions: [],
      history: [regradedSessionA],
      wrongBook: {},
      backups: [],
      cloud: {},
      logs: [],
      lastWatchdog: null,
      dailyPretest: {
        defaultCount: 6,
        reminderEnabled: false,
        reminderTime: '18:00',
        currentStreak: 0,
        longestStreak: 0,
        lastCompletedDate: null,
        records: [],
      },
      studyPlan: {
        startDate: '2026-12-01',
        examDate: '2027-03-01',
        baseDailyQuestions: 20,
        autoAdjustWorkload: true,
        completedMilestones: [],
      },
      targetSchools: [],
      learningResources: [],
      expansion: {},
      adminSecurity: {},
    } as unknown as AppDatabase;
    const p3Report = computeP3MasteryReport(mockAppDb);
    const mathTopic = p3Report.topicMasteries.find((t) => t.topic === 'สมการเชิงเส้น');
    assert(mathTopic, 'Topic mastery record should exist');
    assert.equal(mathTopic.totalAttempts, 2, 'Topic mastery must exclude withdrawn defective item');
    assert.equal(mathTopic.independentCorrect, 2);

    // 11. Verify preview after execution reports alreadyWithdrawn = true
    const previewAfter = previewQuestionWithdrawal(db, { questionId: 'wp04_q_bad' });
    assert.equal(previewAfter.alreadyWithdrawn, true);
    assert.equal(previewAfter.existingAuditId, execData.auditId);

    console.log('✅ WP-04 ALL REGRESSION TESTS PASSED (11/11 suites verified on :memory: SQLite)');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
}

runTests().catch((err) => {
  console.error('❌ WP-04 REGRESSION TEST FAILED:', err);
  process.exit(1);
});
