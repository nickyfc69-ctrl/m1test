/**
 * Targeted WP-02 Verification Script (4 Structured Exam UI Widgets & Server/Metrics Flow)
 *
 * Scope INCLUDED here:
 *  - Suite 1 [PURE LOGIC]: buildSanitizedStructuredPrompt non-secret guarantees (zero leak of
 *            answerCheckRule / expected / expectedPairs / expectedOrder / expectedReasonIds;
 *            ordering scrambled !== expectedOrder; matching rightItems shuffled),
 *            hasStructuredAnswerValue, formatStructuredAnswerSummary, and React SSR smoke render
 *            of StructuredQuestionWidget for all 4 types (step_fill, matching, ordering, answer_reason).
 *  - Suite 2 [SQLITE-ONLY EXPRESS — :memory:, NOT data/auth.db or live Firebase]:
 *            Full lifecycle for all 4 structured question types across BOTH Secure Exam & Practice:
 *            - Non-secret sanitization on POST /api/exam/sessions (no keys leaked to client)
 *            - Saving structuredAnswer via POST /api/exam/sessions/:id/answer
 *            - Refresh Recovery via GET /api/exam/sessions/:id (exact structuredAnswer retained)
 *            - Explicit null clear / skip / unknown clearing of structuredAnswer
 *            - Practice immutable firstAttempt.structuredAnswer + retry tracking + P3 Evidence
 *            - Secure Exam server-side grading on POST /api/exam/sessions/:id/submit + P3 summarizeSessionAttempts & computeEvidenceBreakdown
 *
 * Scope EXCLUDED here (deferred to WP-09 Live QA):
 *  - Real mobile device touch/visual QA and Live Firebase Auth / Firestore sync
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import express from 'express';
import { getAuthDatabase } from '../server/db.ts';
import { sha256Hex } from '../server/authCrypto.ts';
import { createSecureExamRouter } from '../server/secureExamRoutes.ts';
import {
  toSanitizedPublicQuestion,
  upsertProtectedQuestionAdmin,
} from '../server/secureQuestionStore.ts';
import type { ExamSession, ProtectedQuestion, Question } from '../src/types/exam.ts';
import {
  buildSanitizedStructuredPrompt,
  formatStructuredAnswerSummary,
  hasStructuredAnswerValue,
} from '../src/lib/ruleAnswerGrader.ts';
import {
  isAttemptAnsweredDirect,
  summarizeSessionAttempts,
} from '../src/lib/reportMetrics.ts';
import { computeEvidenceBreakdown } from '../src/lib/masteryEngine.ts';
import { StructuredQuestionWidget } from '../src/components/StructuredQuestionWidget.tsx';

function seedSyntheticStudent(db: ReturnType<typeof getAuthDatabase>): { userId: string; token: string } {
  const userId = `wp02_student_${crypto.randomUUID().slice(0, 8)}`;
  const nowIso = new Date().toISOString();
  db.prepare(`
    INSERT INTO users (
      id, username, email, display_name, role, status, auth_provider,
      email_verified, parental_consent_accepted, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'STUDENT', 'ACTIVE', 'local', 1, 1, ?, ?)
  `).run(userId, userId, `${userId}@test.local`, 'WP-02 Test Student', nowIso, nowIso);

  const rawToken = `wp02_tok_${crypto.randomBytes(16).toString('hex')}`;
  const expiresAt = new Date(Date.now() + 3600_000).toISOString();
  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at, last_seen_at, ip_address, user_agent)
    VALUES (?, ?, ?, ?, ?, ?, '127.0.0.1', 'verify-wp02')
  `).run(`sess_${crypto.randomUUID()}`, userId, sha256Hex(rawToken), expiresAt, nowIso, nowIso);
  return { userId, token: rawToken };
}

function buildSyntheticStructuredQuestions(): ProtectedQuestion[] {
  return [
    {
      id: 'WP02-STEP-01',
      code: 'WP02-M-S1',
      subject: 'math',
      topic: 'สมการเชิงเส้น',
      subtopic: 'การแก้สมการ',
      difficulty: 'NORMAL',
      level6: 'MEDIUM',
      questionType: 'step_fill',
      pool: 'SECURE_EXAM',
      question: 'แก้สมการ 2x + 4 = 14 ทีละขั้นตอน',
      choices: ['10', '5', '7', '14'],
      correctIndex: 1,
      acceptedAnswers: ['ขั้นที่ 1: 10, ขั้นที่ 2: 5'],
      answerCheckRule: {
        kind: 'step_fill',
        steps: [
          { key: 'step1', label: '2x =', rule: { kind: 'numeric', expected: [10] } },
          { key: 'step2', label: 'x =', rule: { kind: 'numeric', expected: [5] } },
        ],
      },
      explanation: 'ย้าย 4 ไปลบได้ 2x = 10 แล้วหารด้วย 2 ได้ x = 5',
      hint: 'ย้ายค่าคงที่ก่อนแล้วจึงหารด้วยสัมประสิทธิ์',
      recommendedSeconds: 75,
      active: true,
      illustration_type: 'none',
      reviewStatus: 'approved',
      qcStatus: 'APPROVED',
      sourceTag: 'WP02_SYNTHETIC',
    },
    {
      id: 'WP02-MATCH-01',
      code: 'WP02-M-M1',
      subject: 'math',
      topic: 'เรขาคณิต',
      subtopic: 'สูตรพื้นที่',
      difficulty: 'NORMAL',
      level6: 'MEDIUM',
      questionType: 'matching',
      pool: 'SECURE_EXAM',
      question: 'จับคู่รูปเรขาคณิตกับสูตรพื้นที่ให้ถูกต้อง',
      choices: ['สามเหลี่ยม', 'สี่เหลี่ยมผืนผ้า', 'วงกลม', 'สี่เหลี่ยมจัตุรัส'],
      correctIndex: 0,
      acceptedAnswers: ['สามเหลี่ยม→1/2×ฐาน×สูง, ผืนผ้า→กว้าง×ยาว, วงกลม→πr²'],
      answerCheckRule: {
        kind: 'matching',
        expectedPairs: {
          triangle: 'half_bh',
          rectangle: 'wl',
          circle: 'pi_r2',
        },
      },
      illustration_type: 'none',
      illustration_data: {
        structuredPrompt: {
          kind: 'matching',
          leftItems: [
            { id: 'triangle', label: 'รูปสามเหลี่ยม' },
            { id: 'rectangle', label: 'รูปสี่เหลี่ยมผืนผ้า' },
            { id: 'circle', label: 'รูปวงกลม' },
          ],
          rightItems: [
            { id: 'half_bh', label: '½ × ฐาน × สูง' },
            { id: 'wl', label: 'กว้าง × ยาว' },
            { id: 'pi_r2', label: 'π × r²' },
          ],
        },
      },
      explanation: 'พื้นที่สามเหลี่ยม = ½×ฐาน×สูง, ผืนผ้า = กว้าง×ยาว, วงกลม = πr²',
      hint: 'สังเกตว่ารูปวงกลมต้องมีค่า π',
      recommendedSeconds: 60,
      active: true,
      reviewStatus: 'approved',
      qcStatus: 'APPROVED',
      sourceTag: 'WP02_SYNTHETIC',
    },
    {
      id: 'WP02-ORDER-01',
      code: 'WP02-M-O1',
      subject: 'math',
      topic: 'เศษส่วน',
      subtopic: 'การเรียงลำดับ',
      difficulty: 'NORMAL',
      level6: 'MEDIUM',
      questionType: 'ordering',
      pool: 'SECURE_EXAM',
      question: 'เรียงลำดับเศษส่วนจากน้อยไปมาก',
      choices: ['1/4', '1/2', '3/4', '1'],
      correctIndex: 0,
      acceptedAnswers: ['1/4 → 1/2 → 3/4'],
      answerCheckRule: {
        kind: 'ordering',
        expectedOrder: ['1/4', '1/2', '3/4'],
      },
      explanation: '1/4 = 0.25 < 1/2 = 0.50 < 3/4 = 0.75',
      hint: 'ทำตัวส่วนให้เท่ากับ 4 ก่อนเปรียบเทียบ',
      recommendedSeconds: 60,
      active: true,
      illustration_type: 'none',
      reviewStatus: 'approved',
      qcStatus: 'APPROVED',
      sourceTag: 'WP02_SYNTHETIC',
    },
    {
      id: 'WP02-AR-01',
      code: 'WP02-S-AR1',
      subject: 'science',
      topic: 'ความร้อนและสถานะสาร',
      subtopic: 'จุดเดือดของน้ำ',
      difficulty: 'ADVANCED',
      level6: 'HARD',
      questionType: 'answer_reason',
      pool: 'SECURE_EXAM',
      question: 'น้ำบริสุทธิ์เดือดที่ความดันปกติกี่องศาเซลเซียส และเพราะเหตุใดอุณหภูมิจึงคงที่ขณะเดือด',
      choices: ['ความร้อนแฝงของการกลายเป็นไอ', 'มวลน้ำลดลง', 'ความดันอากาศเพิ่มขึ้น', 'ความจุความร้อนเป็นศูนย์'],
      correctIndex: 0,
      acceptedAnswers: ['100 °C (ความร้อนแฝงของการกลายเป็นไอ)'],
      answerCheckRule: {
        kind: 'answer_reason',
        answerRule: {
          kind: 'numeric_unit',
          expectedValue: 100,
          canonicalUnit: '°c',
          allowedUnits: { '°c': 1, c: 1, 'องศาเซลเซียส': 1 },
          requireUnit: false,
        },
        expectedReasonIds: ['latent_heat'],
        requireBoth: true,
      },
      illustration_type: 'none',
      illustration_data: {
        structuredPrompt: {
          kind: 'answer_reason',
          answerLabel: 'ส่วนที่ 1: อุณหภูมิจุดเดือด (°C)',
          answerPlaceholder: 'เช่น 100 หรือ 100 °C',
          answerInputMode: 'text',
          reasonLabel: 'ส่วนที่ 2: เหตุผลที่อุณหภูมิคงที่ขณะเดือด',
          reasonOptions: [
            { id: 'mass_loss', label: 'มวลของน้ำลดลงอย่างต่อเนื่อง' },
            { id: 'latent_heat', label: 'พลังงานความร้อนถูกใช้เป็นความร้อนแฝงเพื่อเปลี่ยนสถานะเป็นแก๊ส' },
            { id: 'pressure_up', label: 'ความดันอากาศเหนือผิวน้ำเพิ่มขึ้น' },
          ],
        },
      },
      explanation: 'น้ำเดือดที่ 100 °C และอุณหภูมิคงที่เพราะพลังงานถูกใช้เป็นความร้อนแฝงในการเปลี่ยนสถานะ',
      hint: 'นึกถึงความร้อนแฝงของการเปลี่ยนสถานะ',
      recommendedSeconds: 75,
      active: true,
      reviewStatus: 'approved',
      qcStatus: 'APPROVED',
      sourceTag: 'WP02_SYNTHETIC',
    },
  ];
}

async function startIsolatedServer(db: ReturnType<typeof getAuthDatabase>) {
  const app = express();
  app.use(express.json());
  app.use('/api', createSecureExamRouter(db, { sessionCookieName: 'm1_wp02_session' }));
  const server = await new Promise<http.Server>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

async function apiReq<T = any>(
  baseUrl: string,
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'SmartM1Client',
  };
  if (opts.token) {
    headers.Cookie = `m1_wp02_session=${opts.token}`;
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

async function main() {
  console.log('=== WP-02 TARGETED VERIFICATION START ===');
  const syntheticQuestions = buildSyntheticStructuredQuestions();

  // ---------------------------------------------------------------------------
  // SUITE 1: PURE SANITIZATION, HELPERS & SSR RENDER OF ALL 4 WIDGETS
  // ---------------------------------------------------------------------------
  console.log('[Suite 1] Pure sanitization, structured helpers & SSR widget render...');
  for (const q of syntheticQuestions) {
    const pub = toSanitizedPublicQuestion(q, { includeHint: false });
    const serialized = JSON.stringify(pub);

    // Zero secret leakage checks
    assert.equal(pub.correctIndex, undefined, `${q.id}: correctIndex must be stripped`);
    assert.equal(pub.explanation, undefined, `${q.id}: explanation must be stripped`);
    assert.equal(pub.acceptedAnswers, undefined, `${q.id}: acceptedAnswers must be stripped`);
    assert.equal(pub.answerCheckRule, undefined, `${q.id}: answerCheckRule must be stripped`);
    assert.ok(!serialized.includes('expectedPairs'), `${q.id}: must not leak expectedPairs`);
    assert.ok(!serialized.includes('expectedOrder'), `${q.id}: must not leak expectedOrder`);
    assert.ok(!serialized.includes('expectedReasonIds'), `${q.id}: must not leak expectedReasonIds`);
    assert.ok(pub.structuredPrompt, `${q.id}: structuredPrompt must be present`);
    assert.equal(pub.structuredPrompt.kind, q.questionType);

    if (pub.structuredPrompt.kind === 'ordering' && q.answerCheckRule?.kind === 'ordering') {
      const promptOrder = pub.structuredPrompt.items.map((i) => i.id);
      assert.notDeepEqual(
        promptOrder,
        q.answerCheckRule.expectedOrder,
        'Ordering prompt must be scrambled and NEVER equal expectedOrder'
      );
      assert.equal(promptOrder.length, q.answerCheckRule.expectedOrder.length);
    }

    if (pub.structuredPrompt.kind === 'matching' && q.answerCheckRule?.kind === 'matching') {
      const rightIds = pub.structuredPrompt.rightItems.map((r) => r.id);
      const expectedRightInLeftOrder = pub.structuredPrompt.leftItems.map(
        (l) => (q.answerCheckRule?.kind === 'matching' ? q.answerCheckRule.expectedPairs[l.id] : '')
      );
      assert.notDeepEqual(
        rightIds,
        expectedRightInLeftOrder,
        'Matching rightItems must be shuffled and NEVER aligned 1:1 with expectedPairs'
      );
    }

    // SSR smoke test: render StructuredQuestionWidget without throwing
    const html = renderToStaticMarkup(
      React.createElement(StructuredQuestionWidget, {
        question: pub,
        savedStructuredAnswer: null,
        onSubmitStructured: () => {},
      })
    );
    assert.ok(html.includes('บันทึกคำตอบ'), `${q.id}: widget must render submit button`);
  }

  // Helper checks
  assert.equal(hasStructuredAnswerValue(null), false);
  assert.equal(hasStructuredAnswerValue({ steps: { step1: '   ' } }), false);
  assert.equal(hasStructuredAnswerValue({ steps: { step1: '10' } }), true);
  assert.equal(hasStructuredAnswerValue({ pairs: { triangle: 'half_bh' } }), true);
  assert.equal(hasStructuredAnswerValue({ order: [] }), false);
  assert.equal(hasStructuredAnswerValue({ order: ['1/4', '1/2', '3/4'] }), true);
  assert.equal(hasStructuredAnswerValue({ answerText: '100', reasonId: 'latent_heat' }), true);
  assert.ok(
    formatStructuredAnswerSummary(
      { order: ['1/4', '1/2', '3/4'] },
      buildSanitizedStructuredPrompt(syntheticQuestions[2])
    ).includes('1/4 → 1/2 → 3/4')
  );
  console.log('  PASS Suite 1 (all 4 structured types sanitized, scrambled, and SSR-rendered)');

  // ---------------------------------------------------------------------------
  // SUITE 2: ISOLATED :memory: SQLITE EXPRESS FLOW (SECURE EXAM + PRACTICE)
  // ---------------------------------------------------------------------------
  console.log('[Suite 2] Isolated :memory: SQLite Express Secure Exam + Practice lifecycle...');
  const db = getAuthDatabase(':memory:');
  for (const q of syntheticQuestions) {
    upsertProtectedQuestionAdmin(db, q);
  }
  const { token } = seedSyntheticStudent(db);
  const { server, baseUrl } = await startIsolatedServer(db);

  try {
    const customIds = syntheticQuestions.map((q) => q.id);

    // 2A. SECURE EXAM MODE: start -> save all 4 -> refresh recover -> clear & re-save -> submit -> P3 metrics
    const startSecure = await apiReq<{
      session: ExamSession;
      questions: Question[];
    }>(baseUrl, '/api/exam/sessions', {
      method: 'POST',
      token,
      body: {
        mode: 'exam',
        title: 'WP-02 Secure Structured Test',
        questionIds: customIds,
        strictPolicy: 'log_only',
      },
    });
    assert.equal(startSecure.status, 201, `Start secure exam failed: ${JSON.stringify(startSecure.data)}`);
    assert.equal(startSecure.data.questions.length, 4);

    // Ensure zero secrets in /sessions response payload
    const rawStartPayload = JSON.stringify(startSecure.data);
    assert.ok(!rawStartPayload.includes('answerCheckRule'));
    assert.ok(!rawStartPayload.includes('expectedPairs'));
    assert.ok(!rawStartPayload.includes('expectedOrder'));
    assert.ok(!rawStartPayload.includes('expectedReasonIds'));
    assert.ok(!rawStartPayload.includes('correctIndex'));

    const secureSessionId = startSecure.data.session.id;

    // Save structured answers for all 4 types (3 correct, 1 intentionally wrong on ordering first then fixed)
    const stepPayload = { steps: { step1: '๑๐', step2: '5' } }; // Thai digits + Arabic
    const matchPayload = { pairs: { triangle: 'half_bh', rectangle: 'wl', circle: 'pi_r2' } };
    const orderPayload = { order: ['1/4', '1/2', '3/4'] };
    const arWrongPayload = { answerText: '100', reasonId: 'mass_loss' }; // right answer, wrong reason -> false

    const r1 = await apiReq(baseUrl, `/api/exam/sessions/${secureSessionId}/answer`, {
      method: 'POST',
      token,
      body: {
        questionId: 'WP02-STEP-01',
        selectedIndex: null,
        textAnswer: null,
        structuredAnswer: stepPayload,
        confidence: 'confident',
        timeSpentSec: 18,
        elapsedSec: 18,
        currentIndex: 0,
      },
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.data.revealed, undefined, 'Secure Exam must NEVER reveal before submit');

    const r2 = await apiReq(baseUrl, `/api/exam/sessions/${secureSessionId}/answer`, {
      method: 'POST',
      token,
      body: {
        questionId: 'WP02-MATCH-01',
        selectedIndex: null,
        textAnswer: null,
        structuredAnswer: matchPayload,
        confidence: 'confident',
        timeSpentSec: 22,
        elapsedSec: 40,
        currentIndex: 1,
      },
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.data.revealed, undefined);

    const r3 = await apiReq(baseUrl, `/api/exam/sessions/${secureSessionId}/answer`, {
      method: 'POST',
      token,
      body: {
        questionId: 'WP02-ORDER-01',
        selectedIndex: null,
        textAnswer: null,
        structuredAnswer: orderPayload,
        confidence: 'unsure',
        timeSpentSec: 15,
        elapsedSec: 55,
        currentIndex: 2,
      },
    });
    assert.equal(r3.status, 200);

    const r4 = await apiReq(baseUrl, `/api/exam/sessions/${secureSessionId}/answer`, {
      method: 'POST',
      token,
      body: {
        questionId: 'WP02-AR-01',
        selectedIndex: null,
        textAnswer: null,
        structuredAnswer: arWrongPayload,
        confidence: 'guess',
        timeSpentSec: 20,
        elapsedSec: 75,
        currentIndex: 3,
      },
    });
    assert.equal(r4.status, 200);

    // REFRESH RECOVERY CHECK: GET session before submit restores exact structuredAnswer & prompts
    const resumed = await apiReq<{ session: ExamSession; questions: Question[] }>(
      baseUrl,
      `/api/exam/sessions/${secureSessionId}`,
      { token }
    );
    assert.equal(resumed.status, 200);
    assert.deepEqual(resumed.data.session.attempts['WP02-STEP-01']?.structuredAnswer, stepPayload);
    assert.deepEqual(resumed.data.session.attempts['WP02-MATCH-01']?.structuredAnswer, matchPayload);
    assert.deepEqual(resumed.data.session.attempts['WP02-ORDER-01']?.structuredAnswer, orderPayload);
    assert.deepEqual(resumed.data.session.attempts['WP02-AR-01']?.structuredAnswer, arWrongPayload);
    assert.equal(resumed.data.session.attempts['WP02-STEP-01']?.confidence, 'confident');

    // Clear test: explicitly clearing WP02-ORDER-01 to null then re-saving
    const clearOrder = await apiReq(baseUrl, `/api/exam/sessions/${secureSessionId}/answer`, {
      method: 'POST',
      token,
      body: {
        questionId: 'WP02-ORDER-01',
        selectedIndex: null,
        textAnswer: null,
        structuredAnswer: null,
        timeSpentSec: 16,
        elapsedSec: 76,
        currentIndex: 2,
      },
    });
    assert.equal(clearOrder.status, 200);
    assert.equal(clearOrder.data.attempt.structuredAnswer, null);

    // Re-save WP02-ORDER-01 before submit
    await apiReq(baseUrl, `/api/exam/sessions/${secureSessionId}/answer`, {
      method: 'POST',
      token,
      body: {
        questionId: 'WP02-ORDER-01',
        selectedIndex: null,
        textAnswer: null,
        structuredAnswer: orderPayload,
        timeSpentSec: 19,
        elapsedSec: 80,
        currentIndex: 2,
      },
    });

    // Submit Secure Exam and verify server-authoritative grading (3/4 = 75%)
    const submitted = await apiReq<{ session: ExamSession }>(
      baseUrl,
      `/api/exam/sessions/${secureSessionId}/submit`,
      {
        method: 'POST',
        token,
        body: { elapsedSec: 82 },
      }
    );
    assert.equal(submitted.status, 200);
    const completedSecure = submitted.data.session;
    assert.equal(completedSecure.score, 3, 'Expected 3/4 correct (step_fill + matching + ordering correct, answer_reason wrong reason)');
    assert.equal(completedSecure.accuracy, 75);
    assert.equal(completedSecure.attempts['WP02-STEP-01'].isCorrect, true);
    assert.equal(completedSecure.attempts['WP02-MATCH-01'].isCorrect, true);
    assert.equal(completedSecure.attempts['WP02-ORDER-01'].isCorrect, true);
    assert.equal(completedSecure.attempts['WP02-AR-01'].isCorrect, false);

    // Verify P3 Metrics & Evidence Breakdown count all 4 structured attempts accurately
    assert.equal(isAttemptAnsweredDirect(completedSecure.attempts['WP02-STEP-01']), true);
    assert.equal(isAttemptAnsweredDirect(completedSecure.attempts['WP02-MATCH-01']), true);
    assert.equal(isAttemptAnsweredDirect(completedSecure.attempts['WP02-ORDER-01']), true);
    assert.equal(isAttemptAnsweredDirect(completedSecure.attempts['WP02-AR-01']), true);

    const summary = summarizeSessionAttempts(completedSecure);
    assert.equal(summary.answeredDirect, 4);
    assert.equal(summary.attemptedCount, 4);
    assert.equal(summary.unansweredCount, 0);
    assert.equal(summary.correctCount, 3);
    assert.equal(summary.wrongCount, 1);

    const qMap = new Map<string, Question>(
      syntheticQuestions.map((q) => [q.id, toSanitizedPublicQuestion(q)])
    );
    const evidence = computeEvidenceBreakdown([completedSecure], qMap);
    assert.equal(evidence.independentCorrect, 3);
    assert.equal(evidence.incorrectCount, 1);
    assert.equal(evidence.unansweredCount, 0);
    assert.ok(
      evidence.independentTextAvgSec !== null && evidence.independentTextAvgSec > 0,
      'Structured questions must track non-MCQ independent fluency separately'
    );

    // 2B. PRACTICE MODE: immutable firstAttempt lock + retry + assisted_correct with hints
    const startPractice = await apiReq<{ session: ExamSession; questions: Question[] }>(
      baseUrl,
      '/api/exam/sessions',
      {
        method: 'POST',
        token,
        body: {
          mode: 'practice',
          title: 'WP-02 Practice Structured Test',
          questionIds: ['WP02-AR-01', 'WP02-STEP-01'],
        },
      }
    );
    assert.equal(startPractice.status, 201);
    const practiceId = startPractice.data.session.id;

    // First attempt on WP02-AR-01: wrong reason -> reveals explanation & locks firstAttempt
    const pFirst = await apiReq(baseUrl, `/api/exam/sessions/${practiceId}/answer`, {
      method: 'POST',
      token,
      body: {
        questionId: 'WP02-AR-01',
        selectedIndex: null,
        textAnswer: null,
        structuredAnswer: { answerText: '100', reasonId: 'mass_loss' },
        confidence: 'unsure',
        hintsUsedCount: 0,
        timeSpentSec: 14,
        elapsedSec: 14,
        currentIndex: 0,
      },
    });
    assert.equal(pFirst.status, 200);
    assert.equal(pFirst.data.revealed?.isCorrect, false);
    assert.equal(pFirst.data.attempt.firstAttempt?.isCorrect, false);
    assert.deepEqual(pFirst.data.attempt.firstAttempt?.structuredAnswer, {
      answerText: '100',
      reasonId: 'mass_loss',
    });

    // Retry after reveal on WP02-AR-01 with correct answer + reason -> firstAttempt MUST remain immutable (false)!
    const pRetry = await apiReq(baseUrl, `/api/exam/sessions/${practiceId}/answer`, {
      method: 'POST',
      token,
      body: {
        questionId: 'WP02-AR-01',
        selectedIndex: null,
        textAnswer: null,
        structuredAnswer: { answerText: '100 °C', reasonId: 'latent_heat' },
        confidence: 'confident',
        hintsUsedCount: 0,
        timeSpentSec: 25,
        elapsedSec: 25,
        currentIndex: 0,
      },
    });
    assert.equal(pRetry.status, 200);
    assert.equal(pRetry.data.revealed?.isCorrect, true);
    assert.equal(pRetry.data.attempt.isRetryAfterReveal, true);
    assert.equal(pRetry.data.attempt.retryCount, 1);
    assert.equal(pRetry.data.attempt.evidenceStatus, 'assisted_correct');
    assert.equal(
      pRetry.data.attempt.firstAttempt?.isCorrect,
      false,
      'Practice retry MUST NEVER overwrite immutable firstAttempt!'
    );

    // First attempt on WP02-STEP-01 with 1 hint -> assisted_correct
    const pHinted = await apiReq(baseUrl, `/api/exam/sessions/${practiceId}/answer`, {
      method: 'POST',
      token,
      body: {
        questionId: 'WP02-STEP-01',
        selectedIndex: null,
        textAnswer: null,
        structuredAnswer: { steps: { step1: '10', step2: '5' } },
        confidence: 'confident',
        hintsUsedCount: 1,
        hintEvents: [{ step: 1, at: new Date().toISOString() }],
        timeSpentSec: 20,
        elapsedSec: 45,
        currentIndex: 1,
      },
    });
    assert.equal(pHinted.status, 200);
    assert.equal(pHinted.data.revealed?.isCorrect, true);
    assert.equal(pHinted.data.attempt.evidenceStatus, 'assisted_correct');

    console.log('  PASS Suite 2 (Secure Exam + Refresh Recovery + Grading + P3 Metrics + Practice firstAttempt & Hints)');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  console.log('=== WP-02 TARGETED VERIFICATION: ALL SUITES PASSED ===');
}

main().catch((err) => {
  console.error('WP-02 VERIFICATION FAILED:', err);
  process.exit(1);
});
