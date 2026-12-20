/**
 * Integration tests for Admin Overview + admin tools. Run with:
 *   npx tsx server/adminOverviewRoutes.test.mjs
 * In-memory SQLite + fake requireVerifiedUser (x-test-uid / x-test-role),
 * fake clock Monday 2026-12-21 12:00 Asia/Bangkok (= 05:00 UTC).
 */
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { registerAdminOverviewRoutes } from './adminOverviewRoutes.ts';
import { setStudentGrade } from './gradePlan.ts';

process.env.GEMINI_API_KEY = 'test-gemini-key-do-not-leak';
delete process.env.RENDER_GIT_COMMIT;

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

const clock = Date.UTC(2026, 11, 21, 5, 0, 0); // 2026-12-21 12:00 Bangkok
const TODAY = '2026-12-21';

const db = new DatabaseSync(':memory:');
db.exec(`
  CREATE TABLE users (
    id TEXT PRIMARY KEY, username TEXT, email TEXT, display_name TEXT,
    role TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ACTIVE'
  );
  CREATE TABLE user_presence (
    user_id TEXT PRIMARY KEY, display_name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'STUDENT'
  );
  CREATE TABLE protected_questions (
    id TEXT PRIMARY KEY, code TEXT NOT NULL, subject TEXT NOT NULL,
    topic TEXT NOT NULL DEFAULT '', subtopic TEXT NOT NULL DEFAULT '',
    difficulty TEXT NOT NULL DEFAULT 'NORMAL',
    grade_level TEXT NOT NULL DEFAULT 'P6', pool TEXT NOT NULL DEFAULT 'SECURE_EXAM',
    question_type TEXT NOT NULL DEFAULT 'mcq', question_text TEXT NOT NULL,
    choices_json TEXT NOT NULL, correct_index INTEGER NOT NULL DEFAULT 0,
    explanation TEXT NOT NULL DEFAULT '', hint TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    qc_status TEXT NOT NULL DEFAULT 'REVIEW_REQUIRED',
    qc_notes_json TEXT NOT NULL DEFAULT '[]', source_tag TEXT,
    created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE audit_logs (
    id TEXT PRIMARY KEY, timestamp TEXT NOT NULL, actor_user_id TEXT,
    actor_role TEXT, event_type TEXT NOT NULL, target_id TEXT,
    status TEXT NOT NULL, ip_address TEXT, detail TEXT NOT NULL
  );
  CREATE TABLE pvp_matches (
    id TEXT PRIMARY KEY, mode TEXT NOT NULL, room_code TEXT, subject TEXT NOT NULL,
    host_uid TEXT NOT NULL, status TEXT NOT NULL, questions_json TEXT NOT NULL DEFAULT '[]',
    bot_level TEXT, roster_json TEXT, created_at INTEGER NOT NULL,
    started_at INTEGER, finished_at INTEGER, expires_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE pvp_match_players (
    match_id TEXT NOT NULL, uid TEXT NOT NULL, display_name TEXT NOT NULL,
    PRIMARY KEY (match_id, uid)
  );
  CREATE TABLE pvp_match_answers (
    match_id TEXT NOT NULL, uid TEXT NOT NULL, question_index INTEGER NOT NULL,
    choice_index INTEGER NOT NULL, correct INTEGER NOT NULL, points INTEGER NOT NULL,
    answered_at INTEGER NOT NULL, response_ms INTEGER NOT NULL,
    flagged INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (match_id, uid, question_index)
  );
  CREATE TABLE arena_runs (
    id TEXT PRIMARY KEY, uid TEXT NOT NULL, mode TEXT NOT NULL,
    subject_key TEXT NOT NULL DEFAULT 'all', status TEXT NOT NULL,
    created_at INTEGER NOT NULL, finished_at INTEGER
  );
  CREATE TABLE bomb_runs (
    id TEXT PRIMARY KEY, uid TEXT NOT NULL, deck TEXT NOT NULL DEFAULT 'all',
    status TEXT NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER
  );
  INSERT INTO users (id, username, email, display_name, role) VALUES
    ('admin-1', 'admin', 'a@x', 'แอดมิน', 'SUPER_ADMIN'),
    ('s1', 's1', 's1@x', 'เด็กหนึ่ง', 'STUDENT'),
    ('s2', 's2', 's2@x', 'เด็กสอง', 'STUDENT'),
    ('s3', 's3', 's3@x', 'เด็กสาม', 'STUDENT');
  -- Firebase-only student: no users row, only presence.
  INSERT INTO user_presence (user_id, display_name, role) VALUES ('s5', 'เด็กห้า', 'STUDENT');
`);

const auditLog = [];
const app = express();
app.use(express.json());
const router = express.Router();
registerAdminOverviewRoutes(router, {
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
});
app.use('/api', router);
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;

async function call(method, path, uid, body, role) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(uid ? { 'x-test-uid': uid } : {}),
      ...(role ? { 'x-test-role': role } : {}),
    },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
  return { status: res.status, json: await res.json() };
}
const admin = (method, path, body) => call(method, path, 'admin-1', body, 'SUPER_ADMIN');

/* ---------- seed domain data (schemas ensured by registration) ---------- */
setStudentGrade(db, 's1', 'P6', 'test', clock);
setStudentGrade(db, 's2', 'P4', 'test', clock);
// s4 graduated: P6 set in an old academic year, no users/presence row.
db.prepare(
  'INSERT INTO student_grades (uid, grade, base_academic_year, set_at) VALUES (?, ?, ?, ?)'
).run('s4', 'P6', 2020, clock);
// Known students = s1,s2,s3 (users) + s5 (presence) + s4 (grades) = 5
// grades: P6=1 (s1), P4=1 (s2), graduated=1 (s4), unset=2 (s3,s5)

db.prepare(
  `INSERT INTO daily_pretest_status (uid, date_key, attempts, best_score, last_score, passed_at, updated_at)
   VALUES (?, ?, ?, ?, ?, ?, ?)`
).run('s1', TODAY, 2, 16, 16, clock - 1000, clock);
db.prepare(
  `INSERT INTO daily_pretest_status (uid, date_key, attempts, best_score, last_score, passed_at, updated_at)
   VALUES (?, ?, ?, ?, ?, NULL, ?)`
).run('s2', TODAY, 1, 9, 9, clock);
db.prepare(
  `INSERT INTO daily_pretest_sessions (id, uid, date_key, question_ids_json, status, score, started_at, submitted_at)
   VALUES ('sess-s1', 's1', ?, '[]', 'submitted', 16, ?, ?)`
).run(TODAY, clock - 2000, clock - 1000);
// pretestToday: passed=1 failed=1 attempts=3 notDone=5-2=3

db.prepare(
  'INSERT INTO curfew_unlocks (uid, date_key, unlocked_at, source, unlocked_by) VALUES (?, ?, ?, ?, ?)'
).run('s1', TODAY, clock, 'parent_button', 'parent-1');
db.prepare(
  'INSERT INTO curfew_unlocks (uid, date_key, unlocked_at, source, unlocked_by) VALUES (?, ?, ?, ?, ?)'
).run('s2', '2026-12-20', clock - 86400000, 'admin_code', null);

const insertQ = db.prepare(
  `INSERT INTO protected_questions
     (id, code, subject, topic, grade_level, question_text, choices_json, correct_index, explanation, active, qc_status, updated_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
);
insertQ.run('q1', 'MATH-1', 'math', 'เศษส่วน', 'P6', '1/2 + 1/4 เท่ากับเท่าไร', JSON.stringify(['3/4', '2/6', '1/8', '2/4']), 0, 'ทำตัวส่วนเท่ากัน', 1, 'REVIEW_REQUIRED', '2026-12-20T00:00:00Z');
insertQ.run('q2', 'MATH-2', 'math', 'เรขาคณิต', 'P5', 'มุมฉากมีกี่องศา', JSON.stringify(['90', '45', '180', '360']), 0, '', 1, 'APPROVED', '2026-12-19T00:00:00Z');
insertQ.run('q3', 'ENG-1', 'english', 'vocab', 'P6', 'Choose the synonym of rapid', JSON.stringify(['fast', 'slow', 'weak', 'late']), 0, '', 1, 'REVIEW_REQUIRED', '2026-12-18T00:00:00Z');
insertQ.run('q4', 'THAI-1', 'thai', 'คำไวพจน์', 'P4', 'คำไวพจน์ของ ดวงจันทร์', JSON.stringify(['จันทรา', 'สุริยา', 'ดารา', 'เมฆา']), 0, '', 0, 'REJECTED', '2026-12-17T00:00:00Z');

db.prepare(
  'INSERT INTO economy_wallets (uid, coins, xp, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
).run('s1', 200, 450, clock, clock);
db.prepare(
  'INSERT INTO economy_wallets (uid, coins, xp, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
).run('s2', 50, 900, clock, clock);
db.prepare(
  `INSERT INTO economy_ledger (id, uid, idempotency_key, source, coins_delta, xp_delta, balance_after, xp_after, meta_json, date_key, created_at)
   VALUES ('led-1', 's1', 'welcome', 'welcome_bonus', 90, 0, 90, 0, '{"welcome":1}', ?, ?)`
).run(TODAY, clock - 5000);

db.prepare(
  `INSERT INTO pvp_matches (id, mode, subject, host_uid, status, created_at, finished_at)
   VALUES ('m1', '1v1', 'math', 's1', 'finished', ?, ?)`
).run(clock - 60000, clock - 30000);
db.prepare('INSERT INTO pvp_match_players (match_id, uid, display_name) VALUES (?, ?, ?)')
  .run('m1', 's2', 'เด็กสอง');
db.prepare(
  `INSERT INTO pvp_match_answers (match_id, uid, question_index, choice_index, correct, points, answered_at, response_ms, flagged)
   VALUES ('m1', 's2', 3, 0, 0, 0, ?, 120, 1)`
).run(clock - 40000);
db.prepare(
  `INSERT INTO arena_runs (id, uid, mode, subject_key, status, created_at, finished_at)
   VALUES ('a1', 's1', 'boss', 'science', 'finished', ?, ?)`
).run(clock - 20000, clock - 10000);
db.prepare(
  `INSERT INTO bomb_runs (id, uid, deck, status, started_at, finished_at)
   VALUES ('b1', 's3', 'all', 'playing', ?, NULL)`
).run(clock - 5000);
db.prepare(
  `INSERT INTO audit_logs (id, timestamp, actor_user_id, actor_role, event_type, target_id, status, detail)
   VALUES ('aud-1', ?, 's3', 'STUDENT', 'BOMB_RUN_ANSWER_FLAGGED', 'b1', 'BLOCKED', 'Bomb answer flagged elapsedMs=90')`
).run(new Date(clock - 4000).toISOString());

try {
  console.log('auth: admin-only + announcement for verified users');
  let r = await call('GET', '/admin/overview', 's1');
  eq('student overview 403', r.status, 403);
  r = await call('GET', '/admin/questions', 's1');
  eq('student questions 403', r.status, 403);
  r = await call('PUT', '/admin/announcement', 's1', { text: 'แฮก', enabled: true });
  eq('student announcement PUT 403', r.status, 403);
  r = await call('GET', '/announcement', 's1');
  eq('student announcement GET ok', r.json.ok, true);
  eq('announcement initially disabled', r.json.enabled, false);
  check('deny audited', auditLog.some((a) => a.eventType === 'ADMIN_API_DENIED'));

  console.log('overview shape + counts');
  r = await admin('GET', '/admin/overview');
  eq('overview ok', r.json.ok, true);
  eq('dateKey Bangkok', r.json.dateKey, TODAY);
  eq('pretest passed', r.json.pretestToday.passed, 1);
  eq('pretest failed', r.json.pretestToday.failed, 1);
  eq('pretest attempts', r.json.pretestToday.attempts, 3);
  eq('pretest notDone (5 known - 2)', r.json.pretestToday.notDone, 3);
  eq('curfewUnlocksToday', r.json.curfewUnlocksToday, 1);
  eq('grades P4/P5/P6/grad/unset',
    [r.json.grades.P4, r.json.grades.P5, r.json.grades.P6, r.json.grades.graduated, r.json.grades.unset].join(','),
    '1,0,1,1,2');
  eq('questions total', r.json.questions.total, 4);
  eq('bySubject math', r.json.questions.bySubject.math, 2);
  eq('byStatus REVIEW_REQUIRED', r.json.questions.byStatus.REVIEW_REQUIRED, 2);
  eq('byStatus REJECTED', r.json.questions.byStatus.REJECTED, 1);
  eq('byGrade P6', r.json.questions.byGrade.P6, 2);
  eq('economy wallets', r.json.economy.wallets, 2);
  eq('economy totalCoins', r.json.economy.totalCoins, 250);
  eq('economy totalXp', r.json.economy.totalXp, 1350);
  eq('leaderboard top is s2 (xp 900)', r.json.economy.topLeaderboard[0].uid, 's2');
  eq('leaderboard displayName', r.json.economy.topLeaderboard[0].displayName, 'เด็กสอง');
  eq('recentMatches merged 3 sources', r.json.recentMatches.length, 3);
  eq('recentMatches newest first (bomb)', r.json.recentMatches[0].source, 'bomb');
  eq('flaggedAnswers pvp+bomb', r.json.flaggedAnswers.length, 2);
  check('flagged has pvp entry', r.json.flaggedAnswers.some((f) => f.source === 'pvp' && f.responseMs === 120));
  check('flagged has bomb entry', r.json.flaggedAnswers.some((f) => f.source === 'bomb'));
  eq('settings pretest gateHour default', r.json.settings.pretest.gateHour, 18);
  eq('settings curfew hour default', r.json.settings.curfew.hour, 20);
  eq('settings examDate default', r.json.settings.examDate, '2027-03-20');
  eq('settings announcement shape', r.json.settings.announcement.enabled, false);
  eq('health version', r.json.health.version, '3.3.0');
  eq('health geminiConfigured true', r.json.health.geminiConfigured, true);
  eq('health dbOk', r.json.health.dbOk, true);
  check('gemini key never leaked', !JSON.stringify(r.json).includes('test-gemini-key'));

  console.log('curfew unlock + pretest reset');
  r = await admin('POST', '/admin/users/s3/curfew-unlock', {});
  eq('curfew unlock ok', r.json.unlockedTonight, true);
  eq('curfew unlock source', r.json.source, 'admin_button');
  const unlockRow = db.prepare('SELECT source, unlocked_by FROM curfew_unlocks WHERE uid = ? AND date_key = ?')
    .get('s3', TODAY);
  eq('unlock row source in DB', unlockRow.source, 'admin_button');
  eq('unlock row by admin', unlockRow.unlocked_by, 'admin-1');
  check('curfew unlock audited', auditLog.some((a) => a.eventType === 'CURFEW_UNLOCKED' && a.detail.includes('admin_button')));

  r = await admin('POST', '/admin/users/s1/pretest-reset', {});
  eq('pretest reset ok', r.json.ok, true);
  eq('reset deleted status row', r.json.deleted.statusRows, 1);
  eq('reset deleted session row', r.json.deleted.sessionRows, 1);
  const left = db.prepare('SELECT COUNT(*) AS n FROM daily_pretest_status WHERE uid = ? AND date_key = ?')
    .get('s1', TODAY);
  eq('status row gone', left.n, 0);
  check('reset audited', auditLog.some((a) => a.eventType === 'DAILY_PRETEST_RESET_BY_ADMIN'));

  console.log('wallet + economy adjust');
  r = await admin('GET', '/admin/users/s1/wallet');
  eq('wallet coins', r.json.wallet.coins, 200);
  eq('wallet level (xp450)', r.json.wallet.level, 4);
  eq('wallet exists', r.json.exists, true);
  eq('ledger entries', r.json.ledger.length, 1);
  eq('ledger source', r.json.ledger[0].source, 'welcome_bonus');
  r = await admin('GET', '/admin/users/ghost/wallet');
  eq('unknown wallet exists=false', r.json.exists, false);
  eq('unknown wallet coins 0', r.json.wallet.coins, 0);
  const ghostRow = db.prepare('SELECT COUNT(*) AS n FROM economy_wallets WHERE uid = ?').get('ghost');
  eq('viewing unknown uid mints nothing', ghostRow.n, 0);

  r = await admin('POST', '/admin/users/s1/economy-adjust', { coins: 100, xp: 50, reason: '' });
  eq('reason required 400', r.status, 400);
  r = await admin('POST', '/admin/users/s1/economy-adjust', { coins: 1001, xp: 0, reason: 'x' });
  eq('coins over limit 400', r.status, 400);
  r = await admin('POST', '/admin/users/s1/economy-adjust', { coins: 0, xp: -1501, reason: 'x' });
  eq('xp over limit 400', r.status, 400);
  r = await admin('POST', '/admin/users/s1/economy-adjust', { coins: 0, xp: 0, reason: 'x' });
  eq('zero adjust 400', r.status, 400);
  r = await admin('POST', '/admin/users/s1/economy-adjust', { coins: 100, xp: 50, reason: 'รางวัลกิจกรรมห้องเรียน' });
  eq('adjust ok', r.json.ok, true);
  eq('adjust applied coins', r.json.appliedCoins, 100);
  eq('adjust wallet coins 300', r.json.wallet.coins, 300);
  eq('adjust wallet xp 500', r.json.wallet.xp, 500);
  check('adjust ledger written', Boolean(
    db.prepare("SELECT id FROM economy_ledger WHERE uid = 's1' AND source = 'admin_adjust'").get()
  ));
  check('adjust audited with reason', auditLog.some(
    (a) => a.eventType === 'ADMIN_ECONOMY_ADJUST' && a.detail.includes('รางวัลกิจกรรมห้องเรียน')
  ));
  // Over-deduction clamps at zero, never negative.
  r = await admin('POST', '/admin/users/s2/economy-adjust', { coins: -1000, xp: -1500, reason: 'แก้ยอดผิด' });
  eq('clamp flag', r.json.clamped, true);
  eq('clamped applied coins -50', r.json.appliedCoins, -50);
  eq('clamped applied xp -900', r.json.appliedXp, -900);
  eq('balance never negative coins', r.json.wallet.coins, 0);
  eq('balance never negative xp', r.json.wallet.xp, 0);
  r = await admin('GET', '/admin/users/s1/wallet');
  eq('ledger newest first is admin_adjust', r.json.ledger[0].source, 'admin_adjust');
  eq('ledger reason surfaced', r.json.ledger[0].reason, 'รางวัลกิจกรรมห้องเรียน');

  console.log('question search + review');
  r = await admin('GET', '/admin/questions?status=REVIEW_REQUIRED&limit=30');
  eq('search by status total', r.json.total, 2);
  eq('questions alias items', r.json.items.length, 2);
  check('dto has stem/grade/qcStatus', r.json.questions.every((q) => q.stem && q.grade && q.qcStatus));
  r = await admin('GET', '/admin/questions?subject=math&grade=P6');
  eq('filter subject+grade', r.json.total, 1);
  eq('filtered id q1', r.json.questions[0].id, 'q1');
  r = await admin('GET', `/admin/questions?search=${encodeURIComponent('synonym')}`);
  eq('search text', r.json.total, 1);
  r = await admin('GET', '/admin/questions?status=BOGUS');
  eq('invalid status 400', r.status, 400);
  r = await admin('GET', '/admin/questions?limit=1');
  eq('limit honoured', r.json.questions.length, 1);
  eq('total ignores limit', r.json.total, 4);

  r = await admin('POST', '/admin/questions/q1/review', {
    action: 'approve',
    edits: { stem: '1/2 + 1/4 = ?', choices: ['3/4', '2/6', '1/8', '1/2'], correctIndex: 0, explanation: '1/2 = 2/4 รวมเป็น 3/4' },
  });
  eq('approve ok', r.json.ok, true);
  eq('approve qcStatus', r.json.question.qcStatus, 'APPROVED');
  eq('approve active', r.json.question.active, true);
  eq('edit applied stem', r.json.question.stem, '1/2 + 1/4 = ?');
  eq('edit applied choice', r.json.question.choices[3], '1/2');
  r = await admin('POST', '/admin/questions/q3/review', { action: 'reject' });
  eq('reject qcStatus', r.json.question.qcStatus, 'REJECTED');
  eq('reject inactive', r.json.question.active, false);
  r = await admin('POST', '/admin/questions/q2/review', { action: 'maybe' });
  eq('invalid action 400', r.status, 400);
  r = await admin('POST', '/admin/questions/q2/review', { action: 'approve', edits: { choices: ['ก', 'ข'] } });
  eq('invalid choices 400', r.status, 400);
  r = await admin('POST', '/admin/questions/q2/review', { action: 'approve', edits: { correctIndex: 9 } });
  eq('invalid correctIndex 400', r.status, 400);
  const q2 = db.prepare('SELECT qc_status FROM protected_questions WHERE id = ?').get('q2');
  eq('failed edits wrote nothing', q2.qc_status, 'APPROVED');
  r = await admin('POST', '/admin/questions/nope/review', { action: 'approve' });
  eq('missing question 404', r.status, 404);
  check('review audited', auditLog.some((a) => a.eventType === 'ADMIN_QUESTION_REVIEWED'));

  console.log('announcement write/read');
  r = await admin('PUT', '/admin/announcement', { text: 'พรุ่งนี้สอบจำลอง 09:00 น.', enabled: true });
  eq('announcement saved', r.json.enabled, true);
  r = await call('GET', '/announcement', 's1');
  eq('student sees announcement text', r.json.text, 'พรุ่งนี้สอบจำลอง 09:00 น.');
  eq('student sees enabled', r.json.enabled, true);
  r = await admin('PUT', '/admin/announcement', { text: '', enabled: true });
  eq('enabled with empty text 400', r.status, 400);
  r = await admin('PUT', '/admin/announcement', { text: 'x'.repeat(501), enabled: false });
  eq('too long 400', r.status, 400);
  r = await admin('GET', '/admin/overview');
  eq('overview announcement reflects save', r.json.settings.announcement.text, 'พรุ่งนี้สอบจำลอง 09:00 น.');
  check('announcement audited', auditLog.some((a) => a.eventType === 'ADMIN_ANNOUNCEMENT_UPDATED'));
} finally {
  server.close();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
