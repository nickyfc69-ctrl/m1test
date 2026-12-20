/**
 * Tests for grade selection + M.1 countdown + daily plan.
 * Run: npx tsx server/gradePlan.test.mjs
 * Fake clock: 2026-12-20 12:00 Bangkok = 05:00 UTC.
 * P6 exam default 2027-03-20 -> 90 days from 2026-12-20.
 */
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import {
  academicYearOfDateKey,
  daysBetweenDateKeys,
  effectiveGrade,
  examDateForGrade,
  getGradePlanStatus,
  planPhaseFor,
  pretestGradeMix,
  setStudentGrade,
} from './gradePlan.ts';
import { registerDailyPretestRoutes } from './dailyPretest.ts';
import { registerArenaRunRoutes } from './arenaRunRoutes.ts';

let passed = 0;
let failed = 0;
function check(name, cond, extra = '') {
  if (cond) {
    passed++;
    console.log(`  ok - ${name}`);
  } else {
    failed++;
    console.error(`  FAIL - ${name} ${extra}`);
  }
}
function eq(name, actual, expected) {
  check(name, actual === expected, `(expected ${expected}, got ${actual})`);
}

const db = new DatabaseSync(':memory:');
db.exec(`
  CREATE TABLE protected_questions (
    id TEXT PRIMARY KEY, subject TEXT NOT NULL, question_text TEXT NOT NULL,
    choices_json TEXT NOT NULL, correct_index INTEGER NOT NULL,
    explanation TEXT NOT NULL DEFAULT '', hint TEXT NOT NULL DEFAULT '',
    illustration_type TEXT, illustration_data_json TEXT,
    active INTEGER NOT NULL DEFAULT 1, qc_status TEXT NOT NULL DEFAULT 'APPROVED',
    question_type TEXT NOT NULL DEFAULT 'mcq', difficulty TEXT NOT NULL DEFAULT 'NORMAL',
    grade_level TEXT NOT NULL DEFAULT 'P6'
  );
  CREATE TABLE parent_student_links (
    id TEXT PRIMARY KEY, parent_id TEXT NOT NULL, student_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE', linked_at TEXT NOT NULL,
    revoked_at TEXT, revoked_by_user_id TEXT
  );
  INSERT INTO parent_student_links (id, parent_id, student_id, status, linked_at)
  VALUES ('link1', 'parent-1', 'kid-p6', 'ACTIVE', '2026-12-01');
`);
const insert = db.prepare(
  `INSERT INTO protected_questions
   (id, subject, question_text, choices_json, correct_index, explanation, grade_level, difficulty)
   VALUES (?, ?, ?, ?, 0, ?, ?, ?)`
);
for (const subject of ['math', 'science', 'english', 'thai', 'social', 'aptitude']) {
  for (const grade of ['P4', 'P5', 'P6']) {
    for (let i = 0; i < 40; i++) {
      insert.run(
        `${subject}-${grade}-${i}`,
        subject,
        `คำถาม ${subject} ${grade} ข้อที่ ${i}`,
        JSON.stringify(['ถูก', 'ลวงก', 'ลวงข', 'ลวงค']),
        `เฉลย ${i}`,
        grade,
        i % 3 === 0 ? 'HARD' : 'NORMAL'
      );
    }
  }
}

let clock = Date.UTC(2026, 11, 20, 5, 0, 0); // 2026-12-20 12:00 Bangkok
const app = express();
app.use(express.json());
const router = express.Router();
const deps = {
  db,
  requireVerifiedUser: () => (req, res, next) => {
    const uid = req.headers['x-test-uid'];
    if (!uid) return res.status(401).json({ error: 'no uid' });
    req.verifiedPrincipal = {
      id: uid,
      role: req.headers['x-test-role'] || 'STUDENT',
      status: 'ACTIVE',
    };
    next();
  },
  logAudit: () => {},
  getClientIp: () => '127.0.0.1',
  nowFn: () => clock,
};
registerDailyPretestRoutes(router, deps);
registerArenaRunRoutes(router, deps);
app.use('/api', router);
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
async function call(method, path, uid, body = {}, role) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(uid ? { 'x-test-uid': uid } : {}),
      ...(role ? { 'x-test-role': role } : {}),
    },
    body: method === 'GET' ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}
const startMatch = (uid, role) =>
  call('POST', '/game/arena/runs', uid, { mode: 'match', deckId: 'english_onet' }, role);

try {
  /* ---------- pure date/phase logic ---------- */
  eq('days 2026-12-20 -> 2027-03-20 = 90', daysBetweenDateKeys('2026-12-20', '2027-03-20'), 90);
  eq('P6 exam date', examDateForGrade('P6', '2027-03-20'), '2027-03-20');
  eq('P5 exam +1y', examDateForGrade('P5', '2027-03-20'), '2028-03-20');
  eq('P4 exam +2y', examDateForGrade('P4', '2027-03-20'), '2029-03-20');
  eq('AY Dec 2026 = 2026', academicYearOfDateKey('2026-12-20'), 2026);
  eq('AY Apr 2027 = 2026', academicYearOfDateKey('2027-04-30'), 2026);
  eq('AY May 2027 = 2027', academicYearOfDateKey('2027-05-01'), 2027);
  eq('phase 90 coverage', planPhaseFor('P6', 90), 'coverage');
  eq('phase 61 coverage', planPhaseFor('P6', 61), 'coverage');
  eq('phase 60 timed', planPhaseFor('P6', 60), 'timed_drills');
  eq('phase 31 timed', planPhaseFor('P6', 31), 'timed_drills');
  eq('phase 30 mock', planPhaseFor('P6', 30), 'mock_review');
  eq('phase 1 mock', planPhaseFor('P6', 1), 'mock_review');
  eq('phase 0 exam day', planPhaseFor('P6', 0), 'exam_day');
  eq('phase 91 foundation', planPhaseFor('P6', 91), 'foundation');
  eq('P5 always foundation', planPhaseFor('P5', 45), 'foundation');
  eq('mix P4 mostly P4', pretestGradeMix('P4').P4, 0.9);
  eq('mix P5 review P4', pretestGradeMix('P5').P4, 0.3);
  eq('mix P6 mostly P6', pretestGradeMix('P6').P6, 0.8);

  /* ---------- promotion ---------- */
  const may2027 = Date.UTC(2027, 4, 1, 5, 0, 0); // 2027-05-01 12:00 Bangkok
  eq('P4 -> P5 on 1 May', effectiveGrade('P4', 2026, may2027), 'P5');
  eq('P5 -> P6 on 1 May', effectiveGrade('P5', 2026, may2027), 'P6');
  eq('P6 -> graduated on 1 May', effectiveGrade('P6', 2026, may2027), null);
  eq('no promotion before May', effectiveGrade('P5', 2026, clock), 'P5');

  /* ---------- grade required gate ---------- */
  let r = await call('GET', '/grade-plan/me', 'kid-new');
  eq('new student needsGrade', r.json.needsGrade, true);
  let game = await startMatch('kid-new');
  eq('game blocked without grade', game.status, 403);
  eq('grade required code', game.json.code, 'GRADE_REQUIRED');
  r = await call('POST', '/daily-pretest/start', 'kid-new', {});
  eq('pretest blocked without grade', r.json.code, 'GRADE_REQUIRED');
  r = await call('POST', '/grade-plan/me', 'kid-new', { grade: 'P9' });
  eq('invalid grade rejected', r.status, 400);
  r = await call('POST', '/grade-plan/me', 'kid-new', { grade: 'P6' });
  eq('set grade ok', r.status, 200);
  eq('countdown 90 days', r.json.daysRemaining, 90);
  eq('exam date 2027-03-20', r.json.examDate, '2027-03-20');
  eq('phase coverage at 90', r.json.phase, 'coverage');
  check('plan has tasks', r.json.tasks.length >= 3);
  r = await call('POST', '/grade-plan/me', 'kid-new', { grade: 'P4' });
  eq('student cannot change grade after set', r.status, 409);
  game = await startMatch('kid-new');
  eq('game allowed after grade set (before 18:00)', game.status, 200);
  await call('POST', `/game/arena/runs/${game.json.runId}/abandon`, 'kid-new', {});

  /* ---------- countdown per grade ---------- */
  setStudentGrade(db, 'kid-p5', 'P5', 'test', clock);
  setStudentGrade(db, 'kid-p4', 'P4', 'test', clock);
  setStudentGrade(db, 'kid-p6', 'P6', 'test', clock);
  eq('P5 days', getGradePlanStatus(db, 'kid-p5', clock).daysRemaining, 456);
  eq('P5 exam 2028', getGradePlanStatus(db, 'kid-p5', clock).examDate, '2028-03-20');
  eq('P4 exam 2029', getGradePlanStatus(db, 'kid-p4', clock).examDate, '2029-03-20');
  eq('P4 phase foundation', getGradePlanStatus(db, 'kid-p4', clock).phase, 'foundation');

  /* ---------- pretest grade filtering ---------- */
  async function pretestGrades(uid) {
    const start = await call('POST', '/daily-pretest/start', uid, {});
    eq(`pretest start ${uid}`, start.status, 200);
    eq(`pretest 20 ${uid}`, start.json.questions.length, 20);
    const counts = { P4: 0, P5: 0, P6: 0 };
    for (const q of start.json.questions) {
      const g = q.id.split('-')[1];
      counts[g] = (counts[g] ?? 0) + 1;
    }
    return counts;
  }
  let counts = await pretestGrades('kid-p4');
  check('P4 pretest mostly P4 (>=16)', counts.P4 >= 16, JSON.stringify(counts));
  eq('P4 pretest no P6', counts.P6, 0);
  counts = await pretestGrades('kid-p5');
  check('P5 pretest mostly P5 (>=12)', counts.P5 >= 12, JSON.stringify(counts));
  check('P5 pretest has P4 review (>=3)', counts.P4 >= 3, JSON.stringify(counts));
  eq('P5 pretest no P6', counts.P6, 0);
  counts = await pretestGrades('kid-p6');
  check('P6 pretest mostly P6 (>=14)', counts.P6 >= 14, JSON.stringify(counts));
  eq('P6 pretest no P4', counts.P4, 0);

  /* ---------- parent children + admin ---------- */
  r = await call('GET', '/grade-plan/children', 'parent-1', {}, 'PARENT');
  eq('parent sees 1 child', r.json.children.length, 1);
  eq('child countdown 90', r.json.children[0].daysRemaining, 90);
  r = await call('GET', '/admin/grade-plan/overview', 'admin-1', {}, 'SUPER_ADMIN');
  eq('admin overview P6 count', r.json.counts.P6, 2);
  eq('admin overview default date', r.json.p6ExamDate, '2027-03-20');
  r = await call('PUT', '/admin/grade-plan/settings', 'admin-1', { p6ExamDate: '2027-03-27' }, 'SUPER_ADMIN');
  eq('admin sets exam date', r.json.p6ExamDate, '2027-03-27');
  eq('countdown shifts +7', getGradePlanStatus(db, 'kid-p6', clock).daysRemaining, 97);
  r = await call('PUT', '/admin/grade-plan/students/kid-p4', 'admin-1', { grade: 'P5' }, 'SUPER_ADMIN');
  eq('admin changes grade', r.json.grade, 'P5');
  r = await call('PUT', '/admin/grade-plan/settings', 'kid-p6', { p6ExamDate: '2027-03-20' });
  eq('student cannot set exam date', r.status, 403);
  // restore default for cleanliness
  await call('PUT', '/admin/grade-plan/settings', 'admin-1', { p6ExamDate: '2027-03-20' }, 'SUPER_ADMIN');

  /* ---------- graduated: no gate ---------- */
  clock = may2027;
  const grad = getGradePlanStatus(db, 'kid-p6', clock);
  eq('graduated after 1 May', grad.graduated, true);
  eq('graduated needsGrade false', grad.needsGrade, false);
  const promoted = getGradePlanStatus(db, 'kid-p5', clock);
  eq('P5 promoted to P6', promoted.grade, 'P6');
  eq('promoted exam 2028-03-20', promoted.examDate, '2028-03-20');
} finally {
  server.close();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
