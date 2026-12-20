/**
 * Tests for Daily Pretest gate + weekday curfew. Run with:
 *   npx tsx server/dailyPretest.test.mjs
 * Fake clock (Bangkok = UTC+7): 2026-12-21 is Monday, 2026-12-26 Saturday.
 * Seeded questions always have correct_index 0.
 */
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { registerDailyPretestRoutes } from './dailyPretest.ts';
import { registerCurfewRoutes } from './curfew.ts';
import { registerArenaRunRoutes } from './arenaRunRoutes.ts';
import { setStudentGrade } from './gradePlan.ts';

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
  VALUES ('link1', 'parent-1', 'student-1', 'ACTIVE', '2026-12-01');
`);
const insert = db.prepare(
  `INSERT INTO protected_questions
   (id, subject, question_text, choices_json, correct_index, explanation)
   VALUES (?, ?, ?, ?, 0, ?)`
);
for (const subject of ['math', 'science', 'english', 'thai', 'social', 'aptitude']) {
  for (let i = 0; i < 40; i++) {
    insert.run(
      `${subject}-${i}`,
      subject,
      `คำถาม ${subject} ข้อที่ ${i}`,
      JSON.stringify(['ถูก', 'ลวงก', 'ลวงข', 'ลวงค']),
      `เฉลย ${i}`
    );
  }
}

// Monday 2026-12-21 17:00 Bangkok = 10:00 UTC.
let clock = Date.UTC(2026, 11, 21, 10, 0, 0);
const setBangkok = (day, hour, minute = 0) => {
  clock = Date.UTC(2026, 11, day, hour - 7, minute, 0);
};

const auditLog = [];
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
  logAudit: (p) => auditLog.push(p),
  getClientIp: () => '127.0.0.1',
  nowFn: () => clock,
};
setStudentGrade(db, 'student-1', 'P6', 'test', clock);
setStudentGrade(db, 'student-2', 'P6', 'test', clock);
setStudentGrade(db, 'student-9', 'P6', 'test', clock);
registerDailyPretestRoutes(router, deps);
registerCurfewRoutes(router, deps);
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

async function doPretest(uid, correctCount) {
  const start = await call('POST', '/daily-pretest/start', uid, {});
  const answers = {};
  start.json.questions.forEach((q, i) => {
    answers[q.id] = i < correctCount ? 0 : 1;
  });
  const submit = await call(
    'POST',
    `/daily-pretest/sessions/${start.json.sessionId}/submit`,
    uid,
    { answers }
  );
  return { start, submit };
}

try {
  /* ---------- before 18:00 Monday: no gate ---------- */
  setBangkok(21, 17, 0);
  let st = await call('GET', '/daily-pretest/status', 'student-1');
  eq('status attempts 0', st.json.attempts, 0);
  eq('before gate not blocked', st.json.blocked, false);
  eq('curfew not active 17:00', st.json.curfew.active, false);
  let game = await startMatch('student-1');
  eq('game allowed before 18:00', game.status, 200);
  await call('POST', `/game/arena/runs/${game.json.runId}/abandon`, 'student-1', {});

  /* ---------- distribution 4/4/3/3/3/3, answers secret ---------- */
  const first = await doPretest('student-1', 10); // fail (<14)
  eq('pretest 20 questions', first.start.json.questions.length, 20);
  const dist = {};
  for (const q of first.start.json.questions) dist[q.subject] = (dist[q.subject] ?? 0) + 1;
  eq(
    'distribution math4 eng4 sci3 thai3 soc3 apt3',
    [dist.math, dist.english, dist.science, dist.thai, dist.social, dist.aptitude].join(','),
    '4,4,3,3,3,3'
  );
  check('no correctIndex leaked', !JSON.stringify(first.start.json).includes('correctIndex'));
  eq('fail score 10', first.submit.json.score, 10);
  eq('fail not passed', first.submit.json.passed, false);
  eq('fail no reward', first.submit.json.reward, null);

  /* ---------- after 18:00, not passed: gate blocks games ---------- */
  setBangkok(21, 18, 30);
  st = await call('GET', '/daily-pretest/status', 'student-1');
  eq('after gate blocked', st.json.blocked, true);
  eq('status attempts 1 best 10', `${st.json.attempts}/${st.json.bestScore}`, '1/10');
  game = await startMatch('student-1');
  eq('game blocked 403 after 18:00', game.status, 403);
  eq('gate code', game.json.code, 'DAILY_PRETEST_REQUIRED');
  check('gate Thai message', game.json.error.includes('Daily Pretest'));

  /* ---------- admin/parent exempt ---------- */
  game = await startMatch('admin-1', 'SUPER_ADMIN');
  eq('admin exempt from gate', game.status, 200);
  await call('POST', `/game/arena/runs/${game.json.runId}/abandon`, 'admin-1', {}, 'SUPER_ADMIN');
  game = await startMatch('parent-1', 'PARENT');
  eq('parent exempt from gate', game.status, 200);
  await call('POST', `/game/arena/runs/${game.json.runId}/abandon`, 'parent-1', {}, 'PARENT');

  /* ---------- retake = fresh set, pass unlocks + reward (no on-time bonus) ---------- */
  const second = await doPretest('student-1', 14);
  const firstIds = new Set(first.start.json.questions.map((q) => q.id));
  check(
    'retake set does not repeat previous attempt',
    second.start.json.questions.every((q) => !firstIds.has(q.id))
  );
  eq('pass at 14/20', second.submit.json.passed, true);
  eq('pass reward coins 30 (after gate, no bonus)', second.submit.json.reward.coinsGranted, 30);
  eq('pass reward xp 45', second.submit.json.reward.xpGranted, 45);
  eq('onTimeBonus false after 18:00', second.submit.json.reward.onTimeBonus, false);
  game = await startMatch('student-1');
  eq('game unlocked after pass', game.status, 200);
  await call('POST', `/game/arena/runs/${game.json.runId}/abandon`, 'student-1', {});

  /* ---------- on-time bonus before 18:00 (another student) ---------- */
  setBangkok(21, 17, 30);
  const early = await doPretest('student-2', 20);
  eq('on-time reward coins 40', early.submit.json.reward.coinsGranted, 40);
  eq('on-time reward xp 60', early.submit.json.reward.xpGranted, 60);
  eq('onTimeBonus true', early.submit.json.reward.onTimeBonus, true);

  /* ---------- curfew warning 19:30-20:00 Mon ---------- */
  setBangkok(21, 19, 45);
  st = await call('GET', '/daily-pretest/status', 'student-1');
  eq('curfew warning at 19:45', st.json.curfew.warning, true);
  eq('not yet curfew-blocked', st.json.curfew.blocked, false);

  /* ---------- curfew 20:30 Mon: locked even though pretest passed ---------- */
  setBangkok(21, 20, 30);
  game = await startMatch('student-1');
  eq('curfew blocks game 403', game.status, 403);
  eq('curfew code', game.json.code, 'CURFEW_LOCKED');
  // Daily Pretest still available during curfew.
  const duringCurfew = await call('POST', '/daily-pretest/start', 'student-1', {});
  eq('pretest allowed during curfew', duringCurfew.status, 200);
  // Admin exempt from curfew.
  game = await startMatch('admin-1', 'ADMIN');
  eq('admin exempt from curfew', game.status, 200);
  await call('POST', `/game/arena/runs/${game.json.runId}/abandon`, 'admin-1', {}, 'ADMIN');

  /* ---------- unlock codes: admin global + parent own ---------- */
  let r = await call('PUT', '/admin/curfew/settings', 'admin-1', { code: 'admin1234' }, 'SUPER_ADMIN');
  eq('admin sets code', r.json.settings.adminCodeSet, true);
  check('code never returned', !JSON.stringify(r.json).includes('admin1234'));
  r = await call('PUT', '/curfew/children/student-1/code', 'parent-1', { code: 'parent99' }, 'PARENT');
  eq('parent sets own code', r.json.codeSet, true);
  r = await call('PUT', '/curfew/children/student-2/code', 'parent-1', { code: 'xxxx' }, 'PARENT');
  eq('parent cannot set code for unlinked child', r.status, 403);

  // Wrong codes rate-limit: 5 wrong -> cooldown.
  for (let i = 0; i < 5; i++) {
    r = await call('POST', '/curfew/unlock', 'student-1', { code: 'wrong' });
  }
  eq('5th wrong code still 403', r.status, 403);
  r = await call('POST', '/curfew/unlock', 'student-1', { code: 'parent99' });
  eq('cooldown blocks even correct code', r.status, 429);
  // Cooldown expires after 10 minutes; parent code unlocks.
  setBangkok(21, 20, 45);
  r = await call('POST', '/curfew/unlock', 'student-1', { code: 'parent99' });
  eq('parent code unlocks', r.json.ok, true);
  eq('unlock source parent_code', r.json.source, 'parent_code');
  check(
    'audit log records parent_code source',
    auditLog.some((a) => a.eventType === 'CURFEW_UNLOCKED' && a.detail.includes('parent_code'))
  );
  game = await startMatch('student-1');
  eq('game allowed after unlock', game.status, 200);
  await call('POST', `/game/arena/runs/${game.json.runId}/abandon`, 'student-1', {});

  /* ---------- unlock expires at midnight (Tue 20:30 locked again) ---------- */
  setBangkok(22, 20, 30);
  // Pass Tuesday pretest first (allowed during curfew) to isolate curfew.
  await doPretest('student-1', 20);
  game = await startMatch('student-1');
  eq('curfew locked again next evening', game.json.code, 'CURFEW_LOCKED');
  // Admin code unlocks too.
  r = await call('POST', '/curfew/unlock', 'student-1', { code: 'admin1234' });
  eq('admin code unlocks', r.json.source, 'admin_code');
  game = await startMatch('student-1');
  eq('game allowed after admin unlock', game.status, 200);
  await call('POST', `/game/arena/runs/${game.json.runId}/abandon`, 'student-1', {});

  /* ---------- parent unlock-for-tonight button (Wed) ---------- */
  setBangkok(23, 20, 30);
  await doPretest('student-1', 20);
  game = await startMatch('student-1');
  eq('Wed curfew locked', game.json.code, 'CURFEW_LOCKED');
  r = await call('POST', '/curfew/children/student-1/unlock-tonight', 'parent-1', {}, 'PARENT');
  eq('parent button unlocks', r.json.unlockedTonight, true);
  check(
    'audit log records parent_button',
    auditLog.some((a) => a.eventType === 'CURFEW_UNLOCKED' && a.detail.includes('parent_button'))
  );
  game = await startMatch('student-1');
  eq('game allowed after parent button', game.status, 200);
  await call('POST', `/game/arena/runs/${game.json.runId}/abandon`, 'student-1', {});

  /* ---------- Saturday: no curfew, pretest gate still applies after 18:00 ---------- */
  setBangkok(26, 20, 30);
  st = await call('GET', '/daily-pretest/status', 'student-1');
  eq('Saturday curfew inactive', st.json.curfew.active, false);
  game = await startMatch('student-1');
  eq('Saturday blocked only by pretest gate', game.json.code, 'DAILY_PRETEST_REQUIRED');
  await doPretest('student-1', 15);
  game = await startMatch('student-1');
  eq('Saturday game allowed after pretest pass', game.status, 200);
  await call('POST', `/game/arena/runs/${game.json.runId}/abandon`, 'student-1', {});

  /* ---------- admin can disable gate/curfew ---------- */
  setBangkok(28, 20, 30); // Monday
  await call('PUT', '/admin/daily-pretest/settings', 'admin-1', { enabled: false }, 'SUPER_ADMIN');
  await call('PUT', '/admin/curfew/settings', 'admin-1', { enabled: false }, 'SUPER_ADMIN');
  game = await startMatch('student-9');
  eq('disabled gate+curfew allows game', game.status, 200);
  await call('POST', `/game/arena/runs/${game.json.runId}/abandon`, 'student-9', {});
} finally {
  server.close();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
