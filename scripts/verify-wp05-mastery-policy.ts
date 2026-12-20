/**
 * WP-05 Targeted Regression Test — Versioned Admin MasteryPolicyConfig
 * Runs strictly against an in-memory SQLite database (:memory:) so real data/auth.db is untouched.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { getAuthDatabase } from '../server/db.ts';
import { createSecureExamRouter } from '../server/secureExamRoutes.ts';
import {
  computeP3MasteryReport,
  DEFAULT_MASTERY_POLICY,
  getActiveMasteryPolicy,
  P3_MASTERY_POLICY_VERSION,
  setActiveMasteryPolicy,
  validateMasteryPolicyInput,
} from '../src/lib/masteryEngine.ts';
import type {
  AppDatabase,
  ExamSession,
  MasteryPolicyConfig,
  MasteryPolicyMutationResult,
  MasteryPolicyPreviewResult,
  MasteryPolicyStateResponse,
  Question,
} from '../src/types/exam.ts';
import type { VerifiedExamPrincipal } from '../server/firebaseFirestoreAuthCheck.ts';

async function runTests(): Promise<void> {
  // 1. Unit tests on shared validator: Valid / Invalid Policy & Invalid Threshold Order
  const defaultCheck = validateMasteryPolicyInput(DEFAULT_MASTERY_POLICY);
  assert.equal(defaultCheck.valid, true, 'DEFAULT_MASTERY_POLICY must pass validation');

  const invalidRange = validateMasteryPolicyInput({
    minUniqueQuestions: 1, // < 2
    minSessions: 1, // < 2
    minIndependentAccuracyPct: 20, // < 30
    demoteMasteredAccuracyPct: 98, // > 95
    promoteMasteredAccuracyPct: 105, // > 100
    minRecentCoverageDays: 3, // < 7
  });
  assert.equal(invalidRange.valid, false, 'Out-of-range values must fail validation');
  assert(invalidRange.errors.length >= 6);

  const nonIntCheck = validateMasteryPolicyInput({
    minUniqueQuestions: 3.5,
    minSessions: 2,
    minIndependentAccuracyPct: 65,
    demoteMasteredAccuracyPct: 70,
    promoteMasteredAccuracyPct: 80,
    minRecentCoverageDays: 30,
  });
  assert.equal(nonIntCheck.valid, false, 'Non-integer fields must fail validation');

  const invertedProficientAboveDemote = validateMasteryPolicyInput({
    minUniqueQuestions: 3,
    minSessions: 2,
    minIndependentAccuracyPct: 75,
    demoteMasteredAccuracyPct: 70,
    promoteMasteredAccuracyPct: 85,
    minRecentCoverageDays: 30,
  });
  assert.equal(invertedProficientAboveDemote.valid, false);
  assert(
    invertedProficientAboveDemote.errors.some((e) => e.code === 'PROFICIENT_ABOVE_DEMOTE'),
    'Proficient > Demote must be rejected'
  );

  const invertedDemoteAbovePromote = validateMasteryPolicyInput({
    minUniqueQuestions: 3,
    minSessions: 2,
    minIndependentAccuracyPct: 65,
    demoteMasteredAccuracyPct: 85,
    promoteMasteredAccuracyPct: 80,
    minRecentCoverageDays: 30,
  });
  assert.equal(invertedDemoteAbovePromote.valid, false);
  assert(
    invertedDemoteAbovePromote.errors.some((e) => e.code === 'DEMOTE_NOT_BELOW_PROMOTE'),
    'Demote >= Promote must be rejected'
  );

  const narrowHysteresis = validateMasteryPolicyInput({
    minUniqueQuestions: 3,
    minSessions: 2,
    minIndependentAccuracyPct: 65,
    demoteMasteredAccuracyPct: 78,
    promoteMasteredAccuracyPct: 80, // gap = 2 < 5
    minRecentCoverageDays: 30,
  });
  assert.equal(narrowHysteresis.valid, false);
  assert(
    narrowHysteresis.errors.some((e) => e.code === 'HYSTERESIS_BAND_TOO_NARROW'),
    'Hysteresis band < 5% must be rejected'
  );

  // 2. Express + :memory: SQLite API tests
  const db = getAuthDatabase(':memory:');
  const now = new Date().toISOString();

  // Seed a historical completed exam session to verify policy edits NEVER alter historical scores
  db.prepare(
    `INSERT INTO secure_exam_sessions (
      id, owner_user_id, mode, is_secure_mode, title, subject_filter,
      question_ids_json, attempts_json, choice_orders_json, current_index,
      elapsed_sec, time_limit_sec, per_question_target_sec, is_paused,
      status, started_at, updated_at, completed_at, score, total_questions,
      accuracy, avg_time_per_question_sec, integrity_json
    ) VALUES ('sess_hist_1', 'uid_student_1', 'exam', 1, 'ชุดสอบเดิม', 'math', '["q1","q2","q3"]', '{}', NULL, 2, 120, 600, 60, 0, 'completed', ?, ?, ?, 2, 3, 66.7, 40, '{}')`
  ).run(now, now, now);

  const principalsByToken: Record<string, VerifiedExamPrincipal> = {
    'tok.admin.jwt': {
      id: 'uid_admin_1',
      email: 'admin@m1test.local',
      displayName: 'Admin One',
      role: 'ADMIN',
      status: 'ACTIVE',
      authSource: 'firebase',
    },
    'tok.super.jwt': {
      id: 'uid_super_1',
      email: 'super@m1test.local',
      displayName: 'Super Admin',
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      authSource: 'firebase',
    },
    'tok.student.jwt': {
      id: 'uid_student_1',
      email: 'student@m1test.local',
      displayName: 'Student One',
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
      sessionCookieName: 'm1_wp05_sid',
      firebasePrincipalResolver: async (token: string) => {
        const p = principalsByToken[token];
        if (!p) throw new Error('Invalid test token');
        return p;
      },
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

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
    // 2a. Default Policy Compatibility on fresh DB
    const sysDefault = await reqJson('/api/system/mastery-policy');
    assert.equal(sysDefault.status, 200);
    assert.equal(sysDefault.data.isDefault, true);
    assert.equal(sysDefault.data.activePolicy.version, P3_MASTERY_POLICY_VERSION);
    assert.deepEqual(sysDefault.data.activePolicy, DEFAULT_MASTERY_POLICY);

    // 2b. Unauthorized Access (401 unauth, 403 STUDENT/PARENT)
    const unauthAdminGet = await reqJson('/api/admin/mastery-policy');
    assert.equal(unauthAdminGet.status, 401, 'Unauthenticated admin GET must return 401');

    const studentPreview = await reqJson('/api/admin/mastery-policy/preview', {
      method: 'POST',
      token: 'tok.student.jwt',
      body: { policy: DEFAULT_MASTERY_POLICY },
    });
    assert.equal(studentPreview.status, 403, 'STUDENT must be forbidden (403) on preview');

    const parentUpdate = await reqJson('/api/admin/mastery-policy', {
      method: 'PUT',
      token: 'tok.parent.jwt',
      body: {
        policy: { ...DEFAULT_MASTERY_POLICY, minUniqueQuestions: 5 },
        reason: 'Parent attempting unauthorized update',
        confirmed: true,
      },
    });
    assert.equal(parentUpdate.status, 403, 'PARENT must be forbidden (403) on PUT');

    const studentReset = await reqJson('/api/admin/mastery-policy/reset', {
      method: 'POST',
      token: 'tok.student.jwt',
      body: { reason: 'Unauthorized reset', confirmed: true },
    });
    assert.equal(studentReset.status, 403, 'STUDENT must be forbidden (403) on reset');

    // 2c. Preview / Cancel (Strictly Read-Only)
    const auditBeforePreview = db
      .prepare(`SELECT COUNT(*) AS cnt FROM audit_logs WHERE event_type = 'MASTERY_POLICY_UPDATED'`)
      .get() as { cnt: number };
    assert.equal(auditBeforePreview.cnt, 0);

    const proposedCustom = {
      minUniqueQuestions: 4,
      minSessions: 3,
      minIndependentAccuracyPct: 68,
      demoteMasteredAccuracyPct: 72,
      promoteMasteredAccuracyPct: 82,
      minRecentCoverageDays: 45,
    };
    const previewRes = await reqJson('/api/admin/mastery-policy/preview', {
      method: 'POST',
      token: 'tok.admin.jwt',
      body: { policy: proposedCustom },
    });
    assert.equal(previewRes.status, 200);
    const preview: MasteryPolicyPreviewResult = previewRes.data.preview;
    assert.equal(preview.valid, true);
    assert.equal(preview.hasChanges, true);
    assert.equal(preview.changes.length, 6);
    assert.equal(preview.retroactiveScoreImpact, 'none');
    assert(preview.nextVersion && preview.nextVersion.endsWith('-p3.2'));

    // Cancel simulation: verify ZERO mutations after preview
    const auditAfterPreview = db
      .prepare(`SELECT COUNT(*) AS cnt FROM audit_logs WHERE event_type = 'MASTERY_POLICY_UPDATED'`)
      .get() as { cnt: number };
    assert.equal(auditAfterPreview.cnt, 0, 'Preview/Cancel must never write to audit_logs');

    // 2d. Server rejects invalid threshold order, missing reason, or unconfirmed save
    const badOrderPut = await reqJson('/api/admin/mastery-policy', {
      method: 'PUT',
      token: 'tok.admin.jwt',
      body: {
        policy: { ...proposedCustom, demoteMasteredAccuracyPct: 85, promoteMasteredAccuracyPct: 80 },
        reason: 'Trying invalid order',
        confirmed: true,
      },
    });
    assert.equal(badOrderPut.status, 400, 'Server must reject invalid threshold order with 400');

    const missingConfirmPut = await reqJson('/api/admin/mastery-policy', {
      method: 'PUT',
      token: 'tok.admin.jwt',
      body: {
        policy: proposedCustom,
        reason: 'Valid reason but confirmed is false',
        confirmed: false,
      },
    });
    assert.equal(missingConfirmPut.status, 400, 'Server must require confirmed=true');

    const shortReasonPut = await reqJson('/api/admin/mastery-policy', {
      method: 'PUT',
      token: 'tok.admin.jwt',
      body: {
        policy: proposedCustom,
        reason: 'abc',
        confirmed: true,
      },
    });
    assert.equal(shortReasonPut.status, 400, 'Server must require reason >= 5 chars');

    // 2e. Valid Save -> Policy Versioning + Audit Trail + Historical Score Untouched
    const saveRes = await reqJson('/api/admin/mastery-policy', {
      method: 'PUT',
      token: 'tok.admin.jwt',
      body: {
        policy: proposedCustom,
        reason: 'เพิ่มเกณฑ์ข้อใหม่ขั้นต่ำและช่วง Hysteresis สำหรับรอบติวเข้มก่อนสอบ',
        confirmed: true,
      },
    });
    assert.equal(saveRes.status, 200);
    const saved: MasteryPolicyMutationResult = saveRes.data;
    assert.equal(saved.ok, true);
    assert.equal(saved.action, 'update');
    assert(saved.version.endsWith('-p3.2'));
    assert.equal(saved.activePolicy.minUniqueQuestions, 4);
    assert.equal(saved.activePolicy.promoteMasteredAccuracyPct, 82);
    assert.equal(saved.previousPolicy.version, P3_MASTERY_POLICY_VERSION);
    assert.equal(saved.changes.length, 6);

    // Verify historical exam session is 100% untouched
    const histSessAfter = db
      .prepare('SELECT score, total_questions, accuracy FROM secure_exam_sessions WHERE id = ?')
      .get('sess_hist_1') as { score: number; total_questions: number; accuracy: number };
    assert.equal(histSessAfter.score, 2, 'Policy update must NEVER alter historical scores');
    assert.equal(histSessAfter.accuracy, 66.7, 'Policy update must NEVER alter historical accuracy');

    // Verify public read endpoint reflects active versioned policy
    const sysAfterSave = await reqJson('/api/system/mastery-policy');
    assert.equal(sysAfterSave.status, 200);
    assert.equal(sysAfterSave.data.isDefault, false);
    assert.equal(sysAfterSave.data.activePolicy.version, saved.version);

    // 2f. Reset to Default as SUPER_ADMIN -> creates v3 preserving prior versions
    const resetRes = await reqJson('/api/admin/mastery-policy/reset', {
      method: 'POST',
      token: 'tok.super.jwt',
      body: {
        reason: 'คืนค่าเกณฑ์เริ่มต้นหลังจบช่วงทดลองนโยบายเข้มงวด',
        confirmed: true,
      },
    });
    assert.equal(resetRes.status, 200);
    const resetData: MasteryPolicyMutationResult = resetRes.data;
    assert.equal(resetData.action, 'reset_default');
    assert(resetData.version.endsWith('-p3.3'));
    assert.equal(resetData.activePolicy.minUniqueQuestions, DEFAULT_MASTERY_POLICY.minUniqueQuestions);

    const adminStateRes = await reqJson('/api/admin/mastery-policy', {
      token: 'tok.admin.jwt',
    });
    assert.equal(adminStateRes.status, 200);
    const adminState: MasteryPolicyStateResponse = adminStateRes.data;
    assert.equal(adminState.isDefault, true);
    assert.equal(adminState.activePolicy.version, resetData.version);
    assert.equal(adminState.history.length, 2, 'Both update and reset versions must be preserved in immutable history');
    assert.equal(adminState.history[0].action, 'reset_default');
    assert.equal(adminState.history[0].actorUserId, 'uid_super_1');
    assert.equal(adminState.history[0].actorRole, 'SUPER_ADMIN');
    assert.equal(adminState.history[1].action, 'update');
    assert.equal(adminState.history[1].actorUserId, 'uid_admin_1');
    assert.equal(adminState.history[1].actorRole, 'ADMIN');

    // 3. P3 Mastery Engine Runtime Policy Integration & Default Compatibility
    const questions: Question[] = ['q1', 'q2', 'q3', 'q4'].map((id, i) => ({
      id,
      code: `M-${i + 1}`,
      subject: 'math',
      topic: 'เศษส่วน',
      subtopic: 'บวกลบเศษส่วน',
      difficulty: 'NORMAL',
      question: `Q ${id}`,
      choices: ['A', 'B', 'C', 'D'],
      hint: 'hint',
      illustration_type: 'none',
      recommendedSeconds: 60,
      active: true,
      reviewStatus: 'approved',
    }));

    const mkSess = (id: string, qIds: string[]): ExamSession => {
      const attempts: ExamSession['attempts'] = {};
      for (const qId of qIds) {
        attempts[qId] = {
          questionId: qId,
          selectedIndex: 0,
          isCorrect: true,
          timeSpentSec: 25,
          flagged: false,
          answeredAt: now,
          assistanceTracked: true,
          hintsUsedCount: 0,
          evidenceStatus: 'independent_correct',
        };
      }
      return {
        id,
        mode: 'exam',
        title: id,
        subjectFilter: 'math',
        questionIds: qIds,
        attempts,
        currentIndex: qIds.length - 1,
        elapsedSec: 60,
        timeLimitSec: 600,
        perQuestionTargetSec: 60,
        isPaused: false,
        status: 'completed',
        startedAt: now,
        updatedAt: now,
        completedAt: now,
        score: qIds.length,
        totalQuestions: qIds.length,
        accuracy: 100,
        avgTimePerQuestionSec: 25,
      };
    };

    const mockDb = {
      schemaVersion: '3.0.5',
      profile: { name: 'Tester', targetSchool: 'Test', dailyGoalQuestions: 20 },
      questions,
      activeSessions: [],
      history: [mkSess('s1', ['q1', 'q2']), mkSess('s2', ['q3'])], // 3 unique questions across 2 sessions (100%)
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

    // Under default policy (minUniqueQuestions=3, minSessions=2), 3 unique across 2 sessions => mastered
    setActiveMasteryPolicy(null);
    const defaultReport = computeP3MasteryReport(mockDb);
    assert.equal(defaultReport.policyVersion, P3_MASTERY_POLICY_VERSION);
    assert.equal(
      defaultReport.topicMasteries.find((t) => t.topic === 'เศษส่วน')?.tier,
      'mastered'
    );

    // Under stricter custom Admin policy (minUniqueQuestions=4, minSessions=3), same 3-question evidence => insufficient!
    const customPolicy: MasteryPolicyConfig = {
      version: saved.version,
      ...proposedCustom,
    };
    setActiveMasteryPolicy(customPolicy);
    assert.equal(getActiveMasteryPolicy().version, saved.version);
    const stricterReport = computeP3MasteryReport(mockDb);
    assert.equal(stricterReport.policyVersion, saved.version);
    assert.equal(
      stricterReport.topicMasteries.find((t) => t.topic === 'เศษส่วน')?.tier,
      'insufficient',
      'Active Admin MasteryPolicyConfig must govern P3 Mastery Engine without duplicating formulas'
    );

    // Restore default runtime policy
    setActiveMasteryPolicy(null);
    assert.equal(getActiveMasteryPolicy().version, P3_MASTERY_POLICY_VERSION);

    console.log('✅ WP-05 ALL REGRESSION TESTS PASSED (7/7 suites verified on :memory: SQLite)');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
}

runTests().catch((err) => {
  console.error('❌ WP-05 REGRESSION TEST FAILED:', err);
  process.exit(1);
});
