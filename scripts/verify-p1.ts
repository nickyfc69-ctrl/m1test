/**
 * Isolated P1 Verification Script (Clearly Separated by Execution Scope)
 *
 * Scope INCLUDED here:
 *  - Suite 1 [PURE LOGIC]: Asia/Bangkok date & 90-day math
 *  - Suite 2 [PURE LOGIC]: Student = Parent = PDF metrics equality & edge cases
 *  - Suite 3 [MOCKED ADAPTER UNIT TEST — NOT LIVE FIRESTORE]: Concurrent exam_history create race & >100 pagination
 *  - Suite 4 [SQLITE-ONLY EXPRESS — NOT FIREBASE AUTH OR FIRESTORE RULES]: Secure Exam Server API flow
 *  - Suite 5 [SQLITE-ONLY EXPRESS — NOT FIREBASE AUTH OR FIRESTORE RULES]: P1-AUTH (invite concurrency/expiry/replay/revoke/IDOR) & P1-VERSION
 *
 * Scope EXCLUDED here (must be verified separately against Live Firebase / Browser):
 *  - Firebase Auth ID Token cryptographic verification
 *  - Live Firestore Security Rules (`firestore.rules`) evaluation
 *  - Live Parent-Student link creation/revocation on Firestore
 *  - Real browser offline/multi-tab UX & mobile Thai PDF rendering
 *
 * Strictly uses in-memory SQLite (:memory:) and synthetic test users — never touches data/auth.db or live Firestore.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import { getAuthDatabase } from '../server/db.ts';
import { sha256Hex } from '../server/authCrypto.ts';
import { createApiRouter } from '../server/routes.ts';
import { createSecureExamRouter } from '../server/secureExamRoutes.ts';
import {
  addDaysToYmd,
  daysBetweenYmd,
  getBangkokDateKey,
  getBangkokWeekBounds,
  normalizeCalendarDateYmd,
} from '../src/lib/dateUtils.ts';
import {
  computeTimeframeReport,
  summarizeSessionAttempts,
} from '../src/lib/reportMetrics.ts';
import {
  computePerformanceAnalytics,
  createInitialDatabase,
} from '../src/lib/storageEngine.ts';
import {
  computeReadinessAssessment,
  recordDailyPretestCompletion,
} from '../src/lib/adaptiveEngine.ts';
import { buildStudyPlanOverview } from '../src/lib/studyPlanner.ts';
import {
  fetchPaginatedExamHistory,
  runSerializedForUser,
  syncExamHistoryItemsIdempotent,
} from '../src/lib/examHistorySync.ts';
import type { AppDatabase, ExamSession } from '../src/types/exam.ts';

function makeMinimalCompletedSession(id: string, completedAt: string): ExamSession {
  return {
    id,
    mode: 'exam',
    title: `Synthetic Session ${id}`,
    subjectFilter: 'all',
    questionIds: ['MATH-001'],
    attempts: {
      'MATH-001': {
        questionId: 'MATH-001',
        selectedIndex: 0,
        isCorrect: true,
        isUnknown: false,
        skipped: false,
        flagged: false,
        timeSpentSec: 15,
        answeredAt: completedAt,
      },
    },
    currentIndex: 0,
    elapsedSec: 15,
    timeLimitSec: 600,
    perQuestionTargetSec: null,
    isPaused: false,
    status: 'completed',
    score: 1,
    totalQuestions: 1,
    accuracy: 100,
    avgTimePerQuestionSec: 15,
    startedAt: completedAt,
    updatedAt: completedAt,
    completedAt,
  };
}

function seedSyntheticUser(
  db: ReturnType<typeof getAuthDatabase>,
  user: { id: string; username: string; email: string; displayName: string; role: 'STUDENT' | 'PARENT' }
): string {
  const nowIso = new Date().toISOString();
  db.prepare(`
    INSERT INTO users (
      id, username, email, display_name, role, status, auth_provider,
      email_verified, parental_consent_accepted, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'ACTIVE', 'local', 1, 1, ?, ?)
  `).run(user.id, user.username, user.email, user.displayName, user.role, nowIso, nowIso);

  const rawToken = `test_tok_${user.id}_${crypto.randomBytes(16).toString('hex')}`;
  const expiresAt = new Date(Date.now() + 3600_000).toISOString();
  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at, last_seen_at, ip_address, user_agent)
    VALUES (?, ?, ?, ?, ?, ?, '127.0.0.1', 'verify-p1')
  `).run(`sess_${crypto.randomUUID()}`, user.id, sha256Hex(rawToken), expiresAt, nowIso, nowIso);
  return rawToken;
}

async function startIsolatedServer(db: ReturnType<typeof getAuthDatabase>) {
  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createSecureExamRouter(db, {
      sessionCookieName: 'm1_test_session',
    })
  );
  const server = await new Promise<http.Server>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral port');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return { server, baseUrl };
}

async function startIsolatedFullApiServer(db: ReturnType<typeof getAuthDatabase>) {
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter(db));
  const server = await new Promise<http.Server>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral port');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return { server, baseUrl };
}

async function apiReq<T = any>(
  baseUrl: string,
  path: string,
  opts: { method?: string; token?: string; body?: unknown; skipCsrfHeader?: boolean } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (!opts.skipCsrfHeader) headers['X-Requested-With'] = 'SmartM1Client';
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

async function runSuite1DateTests() {
  assert.equal(daysBetweenYmd('2026-12-12', '2027-03-12'), 90, '2026-12-12 -> 2027-03-12 must be 90 days');
  assert.equal(addDaysToYmd('2026-12-12', 90), '2027-03-12', 'addDaysToYmd +90 days');
  assert.equal(daysBetweenYmd('2026-12-12', '2026-12-12'), 0, 'same day diff is 0');
  assert.equal(daysBetweenYmd('2026-12-15', '2026-12-12'), -3, 'past date diff is negative');

  assert.equal(normalizeCalendarDateYmd('2570-03-12', '2027-01-01'), '2027-03-12', 'พ.ศ. 2570 -> ค.ศ. 2027');
  assert.equal(normalizeCalendarDateYmd('invalid', '2027-01-01'), '2027-01-01', 'invalid falls back');

  assert.equal(
    getBangkokDateKey(new Date('2026-12-11T17:30:00.000Z')),
    '2026-12-12',
    'UTC 17:30 is 00:30 next day in Asia/Bangkok'
  );
  assert.equal(
    getBangkokDateKey(new Date('2026-12-11T16:59:59.000Z')),
    '2026-12-11',
    'UTC 16:59:59 is 23:59:59 same day in Asia/Bangkok'
  );

  const satBkk = new Date('2026-12-12T05:00:00.000Z');
  const week = getBangkokWeekBounds(satBkk);
  assert.equal(week.mondayYmd, '2026-12-07');
  assert.equal(week.sundayYmd, '2026-12-13');
  assert.equal(week.daysRemaining, 2);
  console.log('[PASS][PURE LOGIC] Suite 1 (P1-DATE): Asia/Bangkok calendar, 90-day math, พ.ศ. normalization, week bounds');
}

async function runSuite2MetricsEqualityTests() {
  const now = new Date('2026-12-12T04:00:00.000Z');
  const todayBkk = getBangkokDateKey(now);
  assert.equal(todayBkk, '2026-12-12');

  const session1: ExamSession = {
    id: 'test_sess_1',
    mode: 'exam',
    title: 'ชุดทดสอบผสม (MCQ + เติมคำ + ไม่รู้)',
    subjectFilter: 'all',
    questionIds: ['MATH-001', 'SCI-001', 'MATH-002', 'ENG-001'],
    attempts: {
      'MATH-001': {
        questionId: 'MATH-001',
        selectedIndex: 1,
        isCorrect: true,
        isUnknown: false,
        skipped: false,
        flagged: false,
        timeSpentSec: 20,
        answeredAt: '2026-12-12T03:52:00.000Z',
      },
      'SCI-001': {
        questionId: 'SCI-001',
        selectedIndex: 2,
        isCorrect: true,
        isUnknown: false,
        skipped: false,
        flagged: false,
        timeSpentSec: 30,
        answeredAt: '2026-12-12T03:54:00.000Z',
      },
      'MATH-002': {
        questionId: 'MATH-002',
        selectedIndex: null,
        textAnswer: '42',
        isCorrect: true,
        isUnknown: false,
        skipped: false,
        flagged: false,
        timeSpentSec: 40,
        answeredAt: '2026-12-12T03:57:00.000Z',
      },
      'ENG-001': {
        questionId: 'ENG-001',
        selectedIndex: null,
        isCorrect: false,
        isUnknown: true,
        skipped: false,
        flagged: false,
        timeSpentSec: 10,
        answeredAt: '2026-12-12T03:59:00.000Z',
      },
    },
    currentIndex: 3,
    elapsedSec: 100,
    timeLimitSec: 1200,
    perQuestionTargetSec: null,
    isPaused: false,
    status: 'completed',
    score: 3,
    totalQuestions: 4,
    accuracy: 75,
    avgTimePerQuestionSec: 25,
    startedAt: '2026-12-12T03:50:00.000Z',
    updatedAt: '2026-12-12T04:00:00.000Z',
    completedAt: '2026-12-12T04:00:00.000Z',
  };

  const sessionZero: ExamSession = {
    id: 'test_sess_zero',
    mode: 'daily_pretest',
    title: 'ชุดส่งว่าง 0 ข้อ',
    subjectFilter: 'all',
    questionIds: ['z1', 'z2', 'z3', 'z4', 'z5'],
    attempts: {},
    currentIndex: 0,
    elapsedSec: 5,
    timeLimitSec: 600,
    perQuestionTargetSec: null,
    isPaused: false,
    status: 'completed',
    score: 0,
    totalQuestions: 5,
    accuracy: 0,
    avgTimePerQuestionSec: 1,
    startedAt: '2026-12-12T04:05:00.000Z',
    updatedAt: '2026-12-12T04:05:05.000Z',
    completedAt: '2026-12-12T04:05:05.000Z',
  };

  const activeSession: ExamSession = {
    ...session1,
    id: 'test_sess_active',
    status: 'in_progress',
    completedAt: null,
  };

  const s1Sum = summarizeSessionAttempts(session1);
  assert.deepEqual(s1Sum, {
    totalQuestions: 4,
    answeredDirect: 3,
    unknownCount: 1,
    attemptedCount: 4,
    unansweredCount: 0,
    correctCount: 3,
    wrongCount: 1,
  });

  const s0Sum = summarizeSessionAttempts(sessionZero);
  assert.equal(s0Sum.attemptedCount, 0);
  assert.equal(s0Sum.unansweredCount, 5);

  const baseDb = createInitialDatabase();
  const db: AppDatabase = {
    ...baseDb,
    profile: {
      ...baseDb.profile,
      name: 'นักเรียนทดสอบ',
      grade: 'ป.6',
      targetSchool: 'โรงเรียนทดสอบ',
      dailyGoalQuestions: 15,
      weeklyGoalQuestions: 75,
    },
    history: [sessionZero, session1],
    activeSessions: [activeSession],
    wrongBook: {},
    dailyPretest: {
      ...baseDb.dailyPretest,
      defaultCount: 10,
      records: [],
      currentStreak: 0,
      longestStreak: 0,
      lastCompletedDate: null,
    },
    studyPlan: {
      ...baseDb.studyPlan,
      startDate: '2026-12-12',
      examDate: '2027-03-12',
      baseDailyQuestions: 15,
      autoAdjustWorkload: true,
      completedMilestones: [],
    },
  };

  const analytics = computePerformanceAnalytics(db);
  const readiness = computeReadinessAssessment(db);
  const tfDaily = computeTimeframeReport(db.history, 'daily', now);
  const tfWeekly = computeTimeframeReport(db.history, 'weekly', now);
  const plan = buildStudyPlanOverview(db, todayBkk);

  assert.equal(analytics.totalAttempts, 4, 'analytics must count MCQ + textAnswer + isUnknown = 4');
  assert.equal(readiness.currentAttempts, 4, 'readiness must equal analytics.totalAttempts = 4');
  assert.equal(tfDaily.attempts, 4, 'parent/PDF daily attempts must equal 4');
  assert.equal(tfWeekly.attempts, 4, 'parent/PDF weekly attempts must equal 4');
  assert.equal(analytics.overallAccuracy, 75, 'overall accuracy = 3/4 = 75%');
  assert.equal(tfDaily.accuracy, 75, 'parent/PDF daily accuracy = 75%');
  assert.equal(tfWeekly.accuracy, 75, 'parent/PDF weekly accuracy = 75%');
  assert.equal(plan.todayCompletedQuestions, 4, 'todayCompletedQuestions must NOT be inflated by 0-answer session');
  assert.equal(plan.daysRemaining, 90, 'study plan countdown = 90 days');

  const afterZeroDaily = recordDailyPretestCompletion(db.dailyPretest, sessionZero, todayBkk);
  assert.equal(afterZeroDaily.currentStreak, 0, '0-answer daily pretest must not increment streak');
  assert.equal(afterZeroDaily.records.length, 0, '0-answer daily pretest must not record streak completion');

  const emptyTf = computeTimeframeReport([], 'weekly', now);
  assert.equal(emptyTf.attempts, 0);
  assert.equal(emptyTf.accuracy, null);
  assert.equal(emptyTf.avgTimeSec, null);

  console.log('[PASS][PURE LOGIC] Suite 2 (P1-DATA Metrics): Student = Parent = PDF equality, unloaded-metadata resilience, 0-answer & empty guards');
}

async function runSuite3MockedSyncAndPaginationTests() {
  // Test A: True concurrent double-read race (2 tabs both observe exists() === false before either creates)
  const store = new Map<string, ExamSession>();
  let createCalls = 0;
  let existsChecksForRaceDoc = 0;
  let releaseBarrier!: () => void;
  const bothReadNotExists = new Promise<void>((resolve) => {
    releaseBarrier = resolve;
  });

  const makeRacingAdapter = () => ({
    exists: async (docId: string) => {
      if (docId === 'sess_race_1' && !store.has(docId)) {
        existsChecksForRaceDoc += 1;
        if (existsChecksForRaceDoc === 2) {
          releaseBarrier();
        }
        await bothReadNotExists;
      }
      return store.has(docId);
    },
    create: async (docId: string, sess: ExamSession) => {
      createCalls += 1;
      if (store.has(docId)) {
        // Simulates Firestore `allow update: if false` on immutable exam_history/{sessionId}
        const err = new Error('Missing or insufficient permissions') as Error & { code?: string };
        err.code = 'permission-denied';
        throw err;
      }
      store.set(docId, sess);
    },
  });

  const sessRace = makeMinimalCompletedSession('sess_race_1', '2026-12-12T04:10:00.000Z');
  const sessTab2Sibling = makeMinimalCompletedSession('sess_tab2_sibling', '2026-12-12T04:11:00.000Z');
  const tab1Synced = new Set<string>();
  const tab2Synced = new Set<string>();

  const [resTab1, resTab2] = await Promise.all([
    syncExamHistoryItemsIdempotent({
      items: [{ docId: 'sess_race_1', session: sessRace }],
      syncedSet: tab1Synced,
      adapter: makeRacingAdapter(),
    }),
    syncExamHistoryItemsIdempotent({
      items: [
        { docId: 'sess_race_1', session: sessRace },
        { docId: 'sess_tab2_sibling', session: sessTab2Sibling },
      ],
      syncedSet: tab2Synced,
      adapter: makeRacingAdapter(),
    }),
  ]);

  assert.equal(store.size, 2, 'Store must contain exactly 2 unique docs (no duplicate)');
  assert.equal(tab1Synced.has('sess_race_1'), true);
  assert.equal(tab2Synced.has('sess_race_1'), true);
  assert.equal(tab2Synced.has('sess_tab2_sibling'), true);
  assert.equal(
    resTab1.createdCount + resTab2.createdCount,
    2,
    'Exactly 2 docs created across both concurrent tabs'
  );
  assert.equal(
    resTab1.recoveredConcurrentCount + resTab2.recoveredConcurrentCount,
    1,
    'Losing concurrent tab must recover via exists() re-check without failing'
  );
  assert.ok(createCalls >= 3, 'Both tabs attempted create on sess_race_1 + 1 sibling');

  // Test B: Genuine permission-denied (doc does NOT exist after error) MUST throw and NOT mark synced
  const deniedSynced = new Set<string>();
  let deniedThrew = false;
  try {
    await syncExamHistoryItemsIdempotent({
      items: [{ docId: 'sess_denied', session: sessRace }],
      syncedSet: deniedSynced,
      adapter: {
        exists: async () => false,
        create: async () => {
          const err = new Error('Missing or insufficient permissions') as Error & { code?: string };
          err.code = 'permission-denied';
          throw err;
        },
      },
    });
  } catch {
    deniedThrew = true;
  }
  assert.equal(deniedThrew, true, 'Genuine permission-denied must throw');
  assert.equal(deniedSynced.has('sess_denied'), false, 'Failed doc must NOT be marked synced');

  // Test C: Per-user serialization queue prevents overlapping same-tab writes
  const events: string[] = [];
  await Promise.all([
    runSerializedForUser('uid_serial', async () => {
      events.push('start1');
      await new Promise((r) => setTimeout(r, 25));
      events.push('end1');
    }),
    runSerializedForUser('uid_serial', async () => {
      events.push('start2');
      events.push('end2');
    }),
  ]);
  assert.deepEqual(events, ['start1', 'end1', 'start2', 'end2'], 'Per-user saves must run strictly sequentially');

  // Test D: Cursor pagination > 100 docs (125 docs -> 2 pages: 100 + 25, sorted newest first, hasMore=false)
  const dataset125 = Array.from({ length: 125 }, (_, i) => {
    const id = `doc_${String(i).padStart(4, '0')}`;
    const ts = new Date(Date.UTC(2026, 0, 1, 0, i, 0)).toISOString();
    return { docId: id, session: makeMinimalCompletedSession(id, ts) };
  });
  const paged125 = await fetchPaginatedExamHistory<number>({
    pageSize: 100,
    maxPages: 10,
    adapter: {
      fetchPage: async ({ cursor, pageSize }) => {
        const start = cursor === null ? 0 : cursor + 1;
        const slice = dataset125.slice(start, start + pageSize);
        return {
          items: slice,
          lastCursor: slice.length > 0 ? start + slice.length - 1 : null,
          rawCount: slice.length,
        };
      },
    },
  });
  assert.equal(paged125.history.length, 125, 'All 125 sessions loaded across 2 cursor pages');
  assert.equal(paged125.scope.hasMore, false, 'hasMore must be false when < cap');
  assert.equal(paged125.history[0].id, 'doc_0124', 'Newest session sorted first');

  // Test E: Cursor pagination exceeding cap (1,005 docs with maxPages=10 -> loads 1,000, probe sets hasMore=true)
  const dataset1005 = Array.from({ length: 1005 }, (_, i) => {
    const id = `big_${String(i).padStart(4, '0')}`;
    const ts = new Date(Date.UTC(2026, 0, 1, 0, i, 0)).toISOString();
    return { docId: id, session: makeMinimalCompletedSession(id, ts) };
  });
  const paged1005 = await fetchPaginatedExamHistory<number>({
    pageSize: 100,
    maxPages: 10,
    adapter: {
      fetchPage: async ({ cursor, pageSize }) => {
        const start = cursor === null ? 0 : cursor + 1;
        const slice = dataset1005.slice(start, start + pageSize);
        return {
          items: slice,
          lastCursor: slice.length > 0 ? start + slice.length - 1 : null,
          rawCount: slice.length,
        };
      },
    },
  });
  assert.equal(paged1005.history.length, 1000, 'Stops safely at maxLoadedCap = 1000');
  assert.equal(paged1005.scope.hasMore, true, '1-doc probe detects extra sessions beyond cap');
  assert.equal(paged1005.scope.maxLoadedCap, 1000);

  console.log('[PASS][MOCKED ADAPTER — NOT LIVE FIRESTORE] Suite 3 (P1-SYNC): Concurrent double-read race recovery, genuine denial throw, serialization, >100 & >1000 pagination');
}

async function runSuite4SqliteServerExamTests() {
  const db1 = getAuthDatabase(':memory:');
  const tokenA = seedSyntheticUser(db1, {
    id: 'test_student_a',
    username: 'test_student_a',
    email: 'test.student.a@example.test',
    displayName: 'Test Student A',
    role: 'STUDENT',
  });
  const tokenB = seedSyntheticUser(db1, {
    id: 'test_student_b',
    username: 'test_student_b',
    email: 'test.student.b@example.test',
    displayName: 'Test Student B',
    role: 'STUDENT',
  });

  const srv1 = await startIsolatedServer(db1);
  let createdSessionId = '';
  let createdSession: ExamSession;
  let q0Id = '';
  let q1Id = '';

  try {
    const unauth = await apiReq(srv1.baseUrl, '/api/exam/sessions', {
      method: 'POST',
      body: { mode: 'exam', subject: 'all', count: 5 },
    });
    assert.equal(unauth.status, 401, 'Unauthenticated create session must return 401');

    const created = await apiReq<{
      session: ExamSession;
      questions: Array<Record<string, unknown>>;
    }>(srv1.baseUrl, '/api/exam/sessions', {
      method: 'POST',
      token: tokenA,
      body: { mode: 'exam', subject: 'all', count: 5, title: 'P1 Isolated Secure Test' },
    });
    assert.equal(created.status, 201, `Create session expected 201, got ${created.status}`);
    assert.equal(created.data.session.serverManaged, true);
    assert.equal(created.data.session.integrity?.choicesShuffled, true);
    assert.equal(created.data.questions.length, 5);
    createdSession = created.data.session;
    createdSessionId = createdSession.id;
    q0Id = createdSession.questionIds[0];
    q1Id = createdSession.questionIds[1];

    for (const q of created.data.questions) {
      assert.equal('correctIndex' in q, false, 'correctIndex must never be sent during secure exam');
      assert.equal('explanation' in q, false, 'explanation must never be sent during secure exam');
      assert.equal('solutionSteps' in q, false, 'solutionSteps must never be sent during secure exam');
      assert.equal('acceptedTextAnswers' in q, false, 'acceptedTextAnswers must never be sent during secure exam');
    }
    assert.ok(createdSession.choiceOrders && Array.isArray(createdSession.choiceOrders[q0Id]), 'choiceOrders must be returned');

    const ansRes = await apiReq<{ ok: boolean; updatedAt?: string }>(
      srv1.baseUrl,
      `/api/exam/sessions/${encodeURIComponent(createdSessionId)}/answer`,
      {
        method: 'POST',
        token: tokenA,
        body: { questionId: q1Id, selectedIndex: 2, timeSpentSec: 14, currentIndex: 1, elapsedSec: 20 },
      }
    );
    assert.equal(ansRes.status, 200);
    assert.equal(ansRes.data.ok, true);
    assert.ok(typeof ansRes.data.updatedAt === 'string' && ansRes.data.updatedAt.length > 0);

    const bAns = await apiReq(
      srv1.baseUrl,
      `/api/exam/sessions/${encodeURIComponent(createdSessionId)}/answer`,
      { method: 'POST', token: tokenB, body: { questionId: q0Id, selectedIndex: 0 } }
    );
    assert.equal(bAns.status, 403, 'Cross-user answer must return 403');

    const bSub = await apiReq(
      srv1.baseUrl,
      `/api/exam/sessions/${encodeURIComponent(createdSessionId)}/submit`,
      { method: 'POST', token: tokenB, body: { elapsedSec: 30 } }
    );
    assert.equal(bSub.status, 403, 'Cross-user submit must return 403');

    const bRes = await apiReq(
      srv1.baseUrl,
      `/api/exam/sessions/${encodeURIComponent(createdSessionId)}/result`,
      { method: 'GET', token: tokenB }
    );
    assert.equal(bRes.status, 403, 'Cross-user result read must return 403');
  } finally {
    await new Promise<void>((resolve) => srv1.server.close(() => resolve()));
    db1.close();
  }

  // Simulated ephemeral server restart with brand-new :memory: SQLite DB
  const db2 = getAuthDatabase(':memory:');
  const tokenA2 = seedSyntheticUser(db2, {
    id: 'test_student_a',
    username: 'test_student_a',
    email: 'test.student.a@example.test',
    displayName: 'Test Student A',
    role: 'STUDENT',
  });
  const srv2 = await startIsolatedServer(db2);

  try {
    const restoreRes = await apiReq<{ session: ExamSession; questions: Array<Record<string, unknown>> }>(
      srv2.baseUrl,
      '/api/exam/sessions/restore',
      {
        method: 'POST',
        token: tokenA2,
        body: {
          id: createdSession!.id,
          mode: createdSession!.mode,
          title: createdSession!.title,
          subjectFilter: createdSession!.subjectFilter,
          questionIds: createdSession!.questionIds,
          currentIndex: 1,
          elapsedSec: 20,
          timeLimitSec: createdSession!.timeLimitSec,
          perQuestionTargetSec: createdSession!.perQuestionTargetSec,
          startedAt: createdSession!.startedAt,
          choiceOrders: createdSession!.choiceOrders,
          attempts: {
            [q1Id]: {
              selectedIndex: 2,
              isUnknown: false,
              skipped: false,
              flagged: false,
              timeSpentSec: 14,
              answeredAt: new Date().toISOString(),
            },
          },
        },
      }
    );
    assert.equal(restoreRes.status, 200, `Restore after restart expected 200, got ${restoreRes.status}`);
    assert.deepEqual(restoreRes.data.session.choiceOrders?.[q0Id], createdSession!.choiceOrders?.[q0Id]);

    const q0Row = db2
      .prepare('SELECT correct_index FROM protected_questions WHERE id = ?')
      .get(q0Id) as { correct_index: number } | undefined;
    assert.ok(q0Row, 'q0 must exist in protected_questions');
    const perm0 = createdSession!.choiceOrders![q0Id];
    const displayedCorrectIdx = perm0.indexOf(q0Row.correct_index);
    assert.ok(displayedCorrectIdx >= 0 && displayedCorrectIdx <= 3);

    const saveQ0 = await apiReq(
      srv2.baseUrl,
      `/api/exam/sessions/${encodeURIComponent(createdSessionId)}/answer`,
      {
        method: 'POST',
        token: tokenA2,
        body: { questionId: q0Id, selectedIndex: displayedCorrectIdx, timeSpentSec: 18, currentIndex: 0, elapsedSec: 38 },
      }
    );
    assert.equal(saveQ0.status, 200);

    const submitRes = await apiReq<{
      session: ExamSession;
      revealedAnswers: Record<string, { correctIndex: number }>;
    }>(
      srv2.baseUrl,
      `/api/exam/sessions/${encodeURIComponent(createdSessionId)}/submit`,
      {
        method: 'POST',
        token: tokenA2,
        body: {
          elapsedSec: 45,
          finalAnswers: {
            [q0Id]: { selectedIndex: null, textAnswer: '', isUnknown: false, skipped: false, timeSpentSec: 0 },
          },
        },
      }
    );
    assert.equal(submitRes.status, 200);
    assert.equal(submitRes.data.session.status, 'completed');
    assert.equal(submitRes.data.session.attempts[q0Id]?.selectedIndex, displayedCorrectIdx);
    assert.equal(submitRes.data.session.attempts[q0Id]?.isCorrect, true);
    assert.equal(submitRes.data.revealedAnswers[q0Id]?.correctIndex, displayedCorrectIdx);

    const dupSubmit = await apiReq<{ error: string; code?: string }>(
      srv2.baseUrl,
      `/api/exam/sessions/${encodeURIComponent(createdSessionId)}/submit`,
      { method: 'POST', token: tokenA2, body: { elapsedSec: 50 } }
    );
    assert.equal(dupSubmit.status, 409);
    assert.equal(dupSubmit.data.code, 'ALREADY_SUBMITTED');

    const postAns = await apiReq<{ error: string; code?: string }>(
      srv2.baseUrl,
      `/api/exam/sessions/${encodeURIComponent(createdSessionId)}/answer`,
      { method: 'POST', token: tokenA2, body: { questionId: q0Id, selectedIndex: 0 } }
    );
    assert.equal(postAns.status, 409);
    assert.equal(postAns.data.code, 'SESSION_ALREADY_COMPLETED');

    const recovered = await apiReq<{ session: ExamSession; revealedAnswers: Record<string, unknown> }>(
      srv2.baseUrl,
      `/api/exam/sessions/${encodeURIComponent(createdSessionId)}/result`,
      { method: 'GET', token: tokenA2 }
    );
    assert.equal(recovered.status, 200);
    assert.equal(recovered.data.session.score, submitRes.data.session.score);
    assert.equal(recovered.data.session.accuracy, submitRes.data.session.accuracy);
    assert.ok(recovered.data.revealedAnswers[q0Id]);

    console.log('[PASS][SQLITE-ONLY EXPRESS — NOT FIREBASE/FIRESTORE] Suite 4 (P1 Server Flow): auth(401), no key leak, save+updatedAt, cross-user(403), restart restore+choiceOrders, stale-blank guard, duplicate submit(409)+recovery');
  } finally {
    await new Promise<void>((resolve) => srv2.server.close(() => resolve()));
    db2.close();
  }
}

async function runSuite5SqliteAuthAndVersionTests() {
  const db = getAuthDatabase(':memory:');
  const studentToken = seedSyntheticUser(db, {
    id: 'test_stu_auth',
    username: 'test_stu_auth',
    email: 'test.stu.auth@example.test',
    displayName: 'Test Student Auth',
    role: 'STUDENT',
  });
  const parent1Token = seedSyntheticUser(db, {
    id: 'test_parent_1',
    username: 'test_parent_1',
    email: 'test.parent.1@example.test',
    displayName: 'Test Parent 1',
    role: 'PARENT',
  });
  const parent2Token = seedSyntheticUser(db, {
    id: 'test_parent_2',
    username: 'test_parent_2',
    email: 'test.parent.2@example.test',
    displayName: 'Test Parent 2',
    role: 'PARENT',
  });

  // Seed student state row so goal updates work
  db.prepare(`
    INSERT INTO student_states (
      owner_user_id, profile_json, active_sessions_json, history_json,
      wrong_book_json, daily_pretest_json, study_plan_json, target_schools_json, updated_at
    ) VALUES (?, ?, '[]', '[]', '{}', '{}', ?, '[]', ?)
  `).run(
    'test_stu_auth',
    JSON.stringify({
      name: 'Test Student Auth',
      grade: 'ป.6',
      targetSchool: 'โรงเรียนเดิม',
      dailyGoalQuestions: 20,
    }),
    JSON.stringify({ startDate: '2026-12-12', examDate: '2027-03-12' }),
    new Date().toISOString()
  );

  const srv = await startIsolatedFullApiServer(db);
  try {
    // 1. P1-VERSION: live system version & question bank counts
    const verRes = await apiReq<{
      appVersion: string;
      runtimeEnv: string;
      questionBank: {
        total: number;
        activeCount: number;
        retiredCount: number;
        byQcStatus: Record<string, number>;
        bankVersion: string;
      };
    }>(srv.baseUrl, '/api/system/version');
    assert.equal(verRes.status, 200);
    assert.equal(verRes.data.questionBank.total, 636, 'Live SQLite seeded question bank must report 636 questions');
    assert.equal(
      verRes.data.questionBank.activeCount + verRes.data.questionBank.retiredCount,
      verRes.data.questionBank.total,
      'activeCount + retiredCount must equal total'
    );
    const qcSum = Object.values(verRes.data.questionBank.byQcStatus).reduce((a, b) => a + b, 0);
    assert.equal(qcSum, verRes.data.questionBank.total, 'QC status counts must sum to total');

    // 2. P1-AUTH: Self-promotion via /auth/register blocked
    const selfPromo = await apiReq<{ error?: string; user?: { role: string } }>(
      srv.baseUrl,
      '/api/auth/register',
      {
        method: 'POST',
        body: {
          username: 'evil_admin_try',
          email: 'evil.admin.try@example.test',
          displayName: 'Evil Try',
          password: 'StrongPassword#2026',
          role: 'SUPER_ADMIN',
          parentalConsentAccepted: true,
        },
      }
    );
    assert.ok(
      selfPromo.status >= 400 || (selfPromo.data.user && selfPromo.data.user.role === 'STUDENT'),
      'Self-promotion to SUPER_ADMIN must never succeed'
    );

    // 2b. P1-AUTH: CSRF header missing on mutation blocked with 403
    const csrfBlocked = await apiReq(srv.baseUrl, '/api/student/invite-code', {
      method: 'POST',
      token: studentToken,
      skipCsrfHeader: true,
    });
    assert.equal(csrfBlocked.status, 403, 'Mutation without X-Requested-With header must be blocked (403)');

    // 3. P1-AUTH: Expired invite code rejected
    const expiredInvite = await apiReq<{ inviteId: string; code: string }>(
      srv.baseUrl,
      '/api/student/invite-code',
      { method: 'POST', token: studentToken }
    );
    assert.equal(expiredInvite.status, 201);
    db.prepare('UPDATE parent_invite_codes SET expires_at = ? WHERE id = ?').run(
      '2020-01-01T00:00:00.000Z',
      expiredInvite.data.inviteId
    );
    const expiredRedeem = await apiReq(srv.baseUrl, '/api/parent/link', {
      method: 'POST',
      token: parent1Token,
      body: { code: expiredInvite.data.code },
    });
    assert.equal(expiredRedeem.status, 400, 'Expired invite code must be rejected with 400');

    // 4. P1-AUTH: Concurrent double-redeem of single-use invite (strictly 1 succeeds, 1 fails)
    const freshInvite = await apiReq<{ inviteId: string; code: string }>(
      srv.baseUrl,
      '/api/student/invite-code',
      { method: 'POST', token: studentToken }
    );
    assert.equal(freshInvite.status, 201);

    const [r1, r2] = await Promise.all([
      apiReq<{ ok?: boolean; linkId?: string }>(srv.baseUrl, '/api/parent/link', {
        method: 'POST',
        token: parent1Token,
        body: { code: freshInvite.data.code },
      }),
      apiReq<{ ok?: boolean; linkId?: string }>(srv.baseUrl, '/api/parent/link', {
        method: 'POST',
        token: parent2Token,
        body: { code: freshInvite.data.code },
      }),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 400], 'Concurrent invite redeem must let strictly 1 parent succeed (201) and reject the other (400)');

    const winnerToken = r1.status === 201 ? parent1Token : parent2Token;
    const loserToken = r1.status === 201 ? parent2Token : parent1Token;
    const activeLinkId = (r1.status === 201 ? r1.data.linkId : r2.data.linkId)!;

    // 5. Replay attack on used invite fails
    const replayRes = await apiReq(srv.baseUrl, '/api/parent/link', {
      method: 'POST',
      token: loserToken,
      body: { code: freshInvite.data.code },
    });
    assert.equal(replayRes.status, 400, 'Replay of used invite code must return 400');

    // 6. Unlinked parent blocked (403 IDOR)
    const unlinkedRead = await apiReq(
      srv.baseUrl,
      '/api/parent/children/test_stu_auth/progress',
      { method: 'GET', token: loserToken }
    );
    assert.equal(unlinkedRead.status, 403, 'Unlinked parent progress read must return 403');
    const unlinkedGoal = await apiReq(
      srv.baseUrl,
      '/api/parent/children/test_stu_auth/goals',
      { method: 'PUT', token: loserToken, body: { dailyGoalQuestions: 50 } }
    );
    assert.equal(unlinkedGoal.status, 403, 'Unlinked parent goal update must return 403');

    // 7. Linked parent reads child + updates goals with effectiveFrom & BE->CE date normalization
    const linkedList = await apiReq<{ children: Array<{ studentId: string }> }>(
      srv.baseUrl,
      '/api/parent/children',
      { method: 'GET', token: winnerToken }
    );
    assert.equal(linkedList.status, 200);
    assert.equal(linkedList.data.children.length, 1);
    assert.equal(linkedList.data.children[0].studentId, 'test_stu_auth');

    const goalUpdate = await apiReq<{
      ok: boolean;
      profile: {
        dailyGoalQuestions: number;
        dailyGoalEffectiveFrom?: string;
        goalHistory?: Array<{ type: string; previousTarget: number; nextTarget: number; effectiveFrom: string }>;
      };
      studyPlan: { examDate: string };
    }>(srv.baseUrl, '/api/parent/children/test_stu_auth/goals', {
      method: 'PUT',
      token: winnerToken,
      body: {
        targetSchool: 'โรงเรียนเตรียมอุดมฯ',
        dailyGoalQuestions: 35,
        examDate: '2570-03-12', // Buddhist Era input
      },
    });
    assert.equal(goalUpdate.status, 200);
    assert.equal(goalUpdate.data.profile.dailyGoalQuestions, 35);
    assert.equal(goalUpdate.data.profile.dailyGoalEffectiveFrom, getBangkokDateKey());
    assert.equal(goalUpdate.data.profile.goalHistory?.length, 1);
    assert.equal(goalUpdate.data.profile.goalHistory?.[0].previousTarget, 20);
    assert.equal(goalUpdate.data.profile.goalHistory?.[0].nextTarget, 35);
    assert.equal(goalUpdate.data.studyPlan.examDate, '2027-03-12', 'Buddhist Era examDate must normalize to CE 2027-03-12');

    // 8. Revoke link immediately cuts off parent access
    const revokeRes = await apiReq(
      srv.baseUrl,
      `/api/links/${encodeURIComponent(activeLinkId)}`,
      { method: 'DELETE', token: studentToken }
    );
    assert.equal(revokeRes.status, 200);

    const postRevokeRead = await apiReq(
      srv.baseUrl,
      '/api/parent/children/test_stu_auth/progress',
      { method: 'GET', token: winnerToken }
    );
    assert.equal(postRevokeRead.status, 403, 'Revoked parent read must immediately return 403');
    const postRevokeGoal = await apiReq(
      srv.baseUrl,
      '/api/parent/children/test_stu_auth/goals',
      { method: 'PUT', token: winnerToken, body: { dailyGoalQuestions: 40 } }
    );
    assert.equal(postRevokeGoal.status, 403, 'Revoked parent goal update must immediately return 403');
    const postRevokeList = await apiReq<{ children: unknown[] }>(
      srv.baseUrl,
      '/api/parent/children',
      { method: 'GET', token: winnerToken }
    );
    assert.equal(postRevokeList.data.children.length, 0, 'Revoked child must disappear from /parent/children');

    console.log('[PASS][SQLITE-ONLY EXPRESS — NOT FIREBASE/FIRESTORE] Suite 5 (P1-AUTH & P1-VERSION): live bank version(636), self-promote blocked, expired invite(400), concurrent double-redeem(201+400), replay(400), unlinked IDOR(403), goal effectiveFrom+BE date, revoke cut-off(403)');
  } finally {
    await new Promise<void>((resolve) => srv.server.close(() => resolve()));
    db.close();
  }
}

async function main() {
  await runSuite1DateTests();
  await runSuite2MetricsEqualityTests();
  await runSuite3MockedSyncAndPaginationTests();
  await runSuite4SqliteServerExamTests();
  await runSuite5SqliteAuthAndVersionTests();
  console.log('\n=== SUMMARY ===');
  console.log('PASSED: Pure logic (P1-DATE, P1-DATA), Mocked sync/pagination adapter (P1-SYNC), SQLite-only Express routes (P1 Exam Flow, P1-AUTH invite/revoke/IDOR, P1-VERSION).');
  console.log('NOT TESTED BY THIS SCRIPT: Live Firebase Auth JWTs, Live Firestore Rules (`firestore.rules`), Live Parent Link Revocation on Firestore, Real Browser/Mobile PDF, Real UI ConfirmDialog clicks.');
}

main().catch((err) => {
  console.error('\n[FAIL] P1 verification failed:', err);
  process.exit(1);
});
