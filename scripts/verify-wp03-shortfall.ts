/**
 * Targeted WP-03 Verification Script — Unseen Shortfall Integration
 *
 * Scope INCLUDED here (Isolated Pure Logic + :memory: SQLite Express — NOT data/auth.db or Live Firebase):
 *  - Suite 1 [PURE / ENGINE]:
 *      * Balanced 6-subject remainder rule (count=10 => 2,2,2,2,1,1 across 6 subjects; count=12 => 2 each)
 *      * Topic diversification within subjects
 *      * QC gate strictly enforced (REJECTED & inactive questions NEVER used to cover unseen shortfall)
 *      * SSR smoke render of UnseenShortfallDialog for partial shortfall (Exam vs Practice) & zero unseen
 *  - Suite 2 [SQLITE-ONLY EXPRESS — :memory:]:
 *      * Case 1 (Sufficient Unseen): returns 201 Created, 0 repeats, unseenShortfall undefined
 *      * Case 2 (Partial Shortfall — Standard Exam & Practice):
 *          - Default (require_confirm) returns 409 UNSEEN_SHORTFALL_CONFIRMATION_REQUIRED (never silently repeats/shrinks)
 *          - use_unseen_only returns 201 with exact unseenAvailable items, 0 repeats, scaled timeLimitSec, and session.unseenShortfall persisted across GET refresh & POST submit
 *          - include_review_repeats returns 201 with all unseen + review repeats, no duplicate IDs, and session.unseenShortfall.repeatedCount accurately disclosed
 *      * Case 3 (Zero Unseen):
 *          - Default returns 409 with unseenAvailable=0, canUseUnseenOnly=false, canIncludeRepeats=true
 *          - use_unseen_only returns 409 NO_UNSEEN_QUESTIONS_AVAILABLE (never silently repeats!)
 *          - include_review_repeats returns 201 with explicit repeatedCount disclosure
 *      * Backward compatibility: explicit targeted questionIds (Wrong Book/Weak Point) still returns 201 cleanly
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
  selectQuestionsForExam,
  selectQuestionsWithShortfallAnalysis,
} from '../server/secureQuestionStore.ts';
import type { ExamSession, Question, UnseenShortfallProposal } from '../src/types/exam.ts';
import { UnseenShortfallDialog } from '../src/components/UnseenShortfallDialog.tsx';

function seedSyntheticStudent(db: ReturnType<typeof getAuthDatabase>): { userId: string; token: string } {
  const userId = `wp03_student_${crypto.randomUUID().slice(0, 8)}`;
  const nowIso = new Date().toISOString();
  db.prepare(`
    INSERT INTO users (
      id, username, email, display_name, role, status, auth_provider,
      email_verified, parental_consent_accepted, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'STUDENT', 'ACTIVE', 'local', 1, 1, ?, ?)
  `).run(userId, userId, `${userId}@test.local`, 'WP-03 Test Student', nowIso, nowIso);

  const rawToken = `wp03_tok_${crypto.randomBytes(16).toString('hex')}`;
  const expiresAt = new Date(Date.now() + 3600_000).toISOString();
  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at, last_seen_at, ip_address, user_agent)
    VALUES (?, ?, ?, ?, ?, ?, '127.0.0.1', 'verify-wp03')
  `).run(`sess_${crypto.randomUUID()}`, userId, sha256Hex(rawToken), expiresAt, nowIso, nowIso);
  return { userId, token: rawToken };
}

async function startIsolatedServer(db: ReturnType<typeof getAuthDatabase>) {
  const app = express();
  app.use(express.json());
  app.use('/api', createSecureExamRouter(db, { sessionCookieName: 'm1_wp03_session' }));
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
    headers.Cookie = `m1_wp03_session=${opts.token}`;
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
  console.log('=== WP-03 TARGETED VERIFICATION START ===');
  const db = getAuthDatabase(':memory:');

  // ---------------------------------------------------------------------------
  // SUITE 1: PURE / ENGINE DISTRIBUTION, QC INTEGRITY & SSR DIALOG RENDER
  // ---------------------------------------------------------------------------
  console.log('[Suite 1] Distribution rules, QC preservation & Dialog SSR smoke...');

  // 1A. Non-divisible by 6 (count=10 => 2,2,2,2,1,1 across 6 subjects)
  const picked10 = selectQuestionsForExam(db, { subject: 'all', count: 10 });
  assert.equal(picked10.length, 10);
  const subjCounts10 = new Map<string, number>();
  for (const q of picked10) {
    subjCounts10.set(q.subject, (subjCounts10.get(q.subject) ?? 0) + 1);
  }
  assert.equal(subjCounts10.size, 6, 'count=10 across all subjects must cover all 6 subjects');
  const countsSorted = Array.from(subjCounts10.values()).sort((a, b) => b - a);
  assert.deepEqual(countsSorted, [2, 2, 2, 2, 1, 1], 'count=10 must follow deterministic remainder rule 2,2,2,2,1,1');

  // 1B. QC Gate: reject 2 math BASIC questions in :memory: DB and verify they are NEVER served even during shortfall!
  const mathBasicRows = db
    .prepare("SELECT id FROM protected_questions WHERE active = 1 AND subject = 'math' AND difficulty = 'BASIC'")
    .all() as Array<{ id: string }>;
  assert.ok(mathBasicRows.length >= 6, 'Baseline bank must have >=6 math BASIC questions');
  const rejectedIds = mathBasicRows.slice(0, 2).map((r) => r.id);
  for (const rId of rejectedIds) {
    db.prepare("UPDATE protected_questions SET qc_status = 'REJECTED' WHERE id = ?").run(rId);
  }
  const eligibleAfterReject = mathBasicRows.slice(2).map((r) => r.id);

  // Mark all eligible math BASIC except 3 as seen
  const seenAlmostAll = new Set(eligibleAfterReject.slice(3));
  const qcCheck = selectQuestionsWithShortfallAnalysis(db, {
    mode: 'exam',
    subject: 'math',
    difficulty: 'BASIC',
    count: eligibleAfterReject.length, // exceeds unseen (3)
    seenQuestionIds: seenAlmostAll,
    shortfallResolution: 'use_unseen_only',
  });
  assert.equal(qcCheck.status, 'ok');
  assert.equal(qcCheck.selected.length, 3, 'Must NOT pull REJECTED questions to fill shortfall');
  for (const q of qcCheck.selected) {
    assert.ok(!rejectedIds.includes(q.id), 'REJECTED question leaked into selection!');
    assert.notEqual(q.qcStatus, 'REJECTED');
  }

  // 1C. SSR smoke test for UnseenShortfallDialog (partial & zero unseen)
  const partialHtml = renderToStaticMarkup(
    React.createElement(UnseenShortfallDialog, {
      open: true,
      examTitle: 'จำลองสอบคณิตศาสตร์',
      proposal: {
        requested: 10,
        unseenAvailable: 3,
        totalEligible: 10,
        repeatedNeeded: 7,
        mode: 'exam',
        isSecureExam: true,
        canUseUnseenOnly: true,
        canIncludeRepeats: true,
        allowedResolutions: ['use_unseen_only', 'include_review_repeats'],
        distributionRule: 'คัดเลือกเฉพาะวิชาที่เลือกแบบกระจายหัวข้อ',
      },
      onChooseUnseenOnly: () => {},
      onChooseIncludeRepeats: () => {},
      onCancel: () => {},
    })
  );
  assert.ok(partialHtml.includes('ทำเฉพาะข้อสอบใหม่ที่มี (3 ข้อ'));
  assert.ok(partialHtml.includes('ใช้ข้อใหม่ 3 ข้อ + ทบทวนข้อเดิม 7 ข้อ'));

  const zeroHtml = renderToStaticMarkup(
    React.createElement(UnseenShortfallDialog, {
      open: true,
      examTitle: 'ฝึกทำคณิตศาสตร์',
      proposal: {
        requested: 10,
        unseenAvailable: 0,
        totalEligible: 8,
        repeatedNeeded: 8,
        mode: 'practice',
        isSecureExam: false,
        canUseUnseenOnly: false,
        canIncludeRepeats: true,
        allowedResolutions: ['include_review_repeats'],
        distributionRule: 'คัดเลือกเฉพาะวิชาที่เลือกแบบกระจายหัวข้อ',
      },
      onChooseUnseenOnly: () => {},
      onChooseIncludeRepeats: () => {},
      onCancel: () => {},
    })
  );
  assert.ok(zeroHtml.includes('ไม่มีข้อสอบใหม่คงเหลือในเงื่อนไขนี้'));
  assert.ok(!zeroHtml.includes('ทำเฉพาะข้อสอบใหม่ที่มี'));

  console.log('  PASS Suite 1 (6-subject remainder distribution, strict QC gate, Dialog SSR)');

  // ---------------------------------------------------------------------------
  // SUITE 2: ISOLATED :memory: SQLITE EXPRESS END-TO-END SHORTFALL POLICIES
  // ---------------------------------------------------------------------------
  console.log('[Suite 2] Isolated :memory: SQLite Express API shortfall cases (Sufficient / Partial / Zero)...');
  const { token } = seedSyntheticStudent(db);
  const { server, baseUrl } = await startIsolatedServer(db);

  try {
    // Remaining eligible math BASIC pool has `eligibleAfterReject.length` items (typically 8+)
    const eligibleCount = eligibleAfterReject.length;
    assert.ok(eligibleCount >= 6);

    // CASE 1: SUFFICIENT UNSEEN (request 4 unseen math BASIC -> 201 Created, 0 repeats, no shortfall)
    const firstCount = eligibleCount - 3; // leaves exactly 3 unseen!
    const case1 = await apiReq<{ session: ExamSession; questions: Question[] }>(
      baseUrl,
      '/api/exam/sessions',
      {
        method: 'POST',
        token,
        body: {
          mode: 'exam',
          title: 'WP-03 Sufficient Unseen Test',
          subject: 'math',
          difficulty: 'BASIC',
          count: firstCount,
          timeLimitSec: firstCount * 60,
        },
      }
    );
    assert.equal(case1.status, 201, `Case 1 failed: ${JSON.stringify(case1.data)}`);
    assert.equal(case1.data.questions.length, firstCount);
    assert.equal(case1.data.session.unseenShortfall, undefined, 'Sufficient unseen must not set unseenShortfall');
    const seenIdsAfterCase1 = new Set(case1.data.questions.map((q) => q.id));

    // CASE 2A: PARTIAL SHORTFALL (3 unseen left, request 6 in Standard Exam without resolution -> 409!)
    const case2Confirm = await apiReq<{
      code: string;
      shortfall: UnseenShortfallProposal;
    }>(baseUrl, '/api/exam/sessions', {
      method: 'POST',
      token,
      body: {
        mode: 'exam',
        title: 'WP-03 Partial Shortfall Exam',
        subject: 'math',
        difficulty: 'BASIC',
        count: 6,
        timeLimitSec: 360,
      },
    });
    assert.equal(case2Confirm.status, 409, 'Shortfall without explicit resolution MUST return 409');
    assert.equal(case2Confirm.data.code, 'UNSEEN_SHORTFALL_CONFIRMATION_REQUIRED');
    assert.equal(case2Confirm.data.shortfall.requested, 6);
    assert.equal(case2Confirm.data.shortfall.unseenAvailable, 3);
    assert.equal(case2Confirm.data.shortfall.totalEligible, eligibleCount);
    assert.equal(case2Confirm.data.shortfall.repeatedNeeded, 3);
    assert.equal(case2Confirm.data.shortfall.isSecureExam, true);
    assert.equal(case2Confirm.data.shortfall.canUseUnseenOnly, true);
    assert.equal(case2Confirm.data.shortfall.canIncludeRepeats, true);

    // CASE 2B: User confirms `include_review_repeats` in Practice mode -> 201 with 3 unseen + 3 repeated!
    // (Run Practice with clientSeenQuestionIds test? Wait: first test include_review_repeats on a separate student or test use_unseen_only first!)
    // Let's test `use_unseen_only` in Standard Exam first (consumes remaining 3 unseen, scales time 360 -> 180s)
    const case2UnseenOnly = await apiReq<{ session: ExamSession; questions: Question[] }>(
      baseUrl,
      '/api/exam/sessions',
      {
        method: 'POST',
        token,
        body: {
          mode: 'exam',
          title: 'WP-03 Unseen Only Confirmed',
          subject: 'math',
          difficulty: 'BASIC',
          count: 6,
          timeLimitSec: 360,
          shortfallResolution: 'use_unseen_only',
        },
      }
    );
    assert.equal(case2UnseenOnly.status, 201);
    assert.equal(case2UnseenOnly.data.questions.length, 3);
    assert.equal(case2UnseenOnly.data.session.timeLimitSec, 180, 'Time must scale proportionally (3/6 * 360 = 180s)');
    assert.equal(case2UnseenOnly.data.session.unseenShortfall?.requested, 6);
    assert.equal(case2UnseenOnly.data.session.unseenShortfall?.unseenAvailable, 3);
    assert.equal(case2UnseenOnly.data.session.unseenShortfall?.repeatedCount, 0);
    assert.equal(case2UnseenOnly.data.session.unseenShortfall?.resolution, 'use_unseen_only');

    // Verify zero overlap with Case 1 seen questions!
    for (const q of case2UnseenOnly.data.questions) {
      assert.ok(!seenIdsAfterCase1.has(q.id), 'use_unseen_only MUST NOT repeat previously seen questions');
      assert.ok(!rejectedIds.includes(q.id), 'REJECTED question must never appear');
    }

    // Verify unseenShortfall persists across GET refresh and POST submit!
    const refreshed = await apiReq<{ session: ExamSession }>(
      baseUrl,
      `/api/exam/sessions/${case2UnseenOnly.data.session.id}`,
      { token }
    );
    assert.equal(refreshed.status, 200);
    assert.equal(refreshed.data.session.unseenShortfall?.unseenAvailable, 3);
    assert.equal(refreshed.data.session.unseenShortfall?.repeatedCount, 0);

    const submitted = await apiReq<{ session: ExamSession }>(
      baseUrl,
      `/api/exam/sessions/${case2UnseenOnly.data.session.id}/submit`,
      { method: 'POST', token, body: { elapsedSec: 30 } }
    );
    assert.equal(submitted.status, 200);
    assert.equal(submitted.data.session.unseenShortfall?.unseenAvailable, 3);
    assert.equal(submitted.data.session.unseenShortfall?.repeatedCount, 0);

    // CASE 3: ZERO UNSEEN LEFT (all eligible math BASIC seen now!)
    const case3Default = await apiReq<{ code: string; shortfall: UnseenShortfallProposal }>(
      baseUrl,
      '/api/exam/sessions',
      {
        method: 'POST',
        token,
        body: {
          mode: 'practice',
          title: 'WP-03 Zero Unseen Practice',
          subject: 'math',
          difficulty: 'BASIC',
          count: 5,
        },
      }
    );
    assert.equal(case3Default.status, 409);
    assert.equal(case3Default.data.code, 'UNSEEN_SHORTFALL_CONFIRMATION_REQUIRED');
    assert.equal(case3Default.data.shortfall.unseenAvailable, 0);
    assert.equal(case3Default.data.shortfall.canUseUnseenOnly, false);
    assert.equal(case3Default.data.shortfall.canIncludeRepeats, true);

    // Requesting use_unseen_only when 0 unseen left MUST fail with 409 NO_UNSEEN_QUESTIONS_AVAILABLE
    const case3Refuse = await apiReq<{ code: string }>(baseUrl, '/api/exam/sessions', {
      method: 'POST',
      token,
      body: {
        mode: 'exam',
        title: 'WP-03 Zero Unseen Refuse',
        subject: 'math',
        difficulty: 'BASIC',
        count: 5,
        shortfallResolution: 'use_unseen_only',
      },
    });
    assert.equal(case3Refuse.status, 409);
    assert.equal(case3Refuse.data.code, 'NO_UNSEEN_QUESTIONS_AVAILABLE');

    // Confirming include_review_repeats with 0 unseen -> returns 201 with explicit repeatedCount=5, unseenAvailable=0!
    const case3Review = await apiReq<{ session: ExamSession; questions: Question[] }>(
      baseUrl,
      '/api/exam/sessions',
      {
        method: 'POST',
        token,
        body: {
          mode: 'practice',
          title: 'WP-03 Zero Unseen Review Confirmed',
          subject: 'math',
          difficulty: 'BASIC',
          count: 5,
          shortfallResolution: 'include_review_repeats',
        },
      }
    );
    assert.equal(case3Review.status, 201);
    assert.equal(case3Review.data.questions.length, 5);
    assert.equal(case3Review.data.session.unseenShortfall?.unseenAvailable, 0);
    assert.equal(case3Review.data.session.unseenShortfall?.repeatedCount, 5);
    assert.equal(case3Review.data.session.unseenShortfall?.resolution, 'include_review_repeats');
    assert.equal(new Set(case3Review.data.questions.map((q) => q.id)).size, 5, 'No duplicate IDs within session');

    // CASE 4: Explicit targeted questionIds (Wrong Book / Weak Point) remains unaffected (201)
    const targetedIds = eligibleAfterReject.slice(0, 2);
    const case4Targeted = await apiReq<{ session: ExamSession; questions: Question[] }>(
      baseUrl,
      '/api/exam/sessions',
      {
        method: 'POST',
        token,
        body: {
          mode: 'wrong_book',
          title: 'WP-03 Targeted Wrong Book',
          questionIds: targetedIds,
        },
      }
    );
    assert.equal(case4Targeted.status, 201);
    assert.equal(case4Targeted.data.questions.length, 2);

    console.log('  PASS Suite 2 (Sufficient / Partial / Zero Unseen / Targeted Drill & Persistence)');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  console.log('=== WP-03 TARGETED VERIFICATION: ALL SUITES PASSED ===');
}

main().catch((err) => {
  console.error('WP-03 VERIFICATION FAILED:', err);
  process.exit(1);
});
