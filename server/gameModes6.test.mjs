/** Modes6 tests: remedial/chart/geometry/idiom. npx tsx server/gameModes6.test.mjs */
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import {
  registerGameModes6Routes, buildGeometryQuestion, parseTypedNumber,
  weaknessProfile, recordWeaknessAnswer, MODES6_RULES,
} from './gameModes6.ts';
import { CHART_QUESTIONS, chartPoolForGrade } from './chartBank.ts';
import { IDIOM_QUESTIONS, idiomPoolForGrade } from './idiomBank.ts';
import { missionProgress, bangkokDateKey } from './economyRoutes.ts';
import { syncExpansionBadges, EXPANSION_BADGES } from './gameExpansion.ts';
import { setStudentGrade } from './gradePlan.ts';

let passed = 0, failed = 0;
const check = (n, c, x = '') => { if (c) { passed++; console.log(`  ok - ${n}`); } else { failed++; console.error(`  FAIL - ${n} ${x}`); } };
const eq = (n, a, b) => check(n, a === b, `(expected ${b}, got ${a})`);
const MON = Date.UTC(2026, 11, 21, 5, 0, 0);
const SAT = Date.UTC(2026, 11, 26, 5, 0, 0);
const servers = [];
function mulberry32(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function seedQuestions(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS protected_questions (
    id TEXT PRIMARY KEY, subject TEXT, topic TEXT, question_text TEXT, choices_json TEXT,
    correct_index INTEGER, explanation TEXT, active INTEGER DEFAULT 1,
    qc_status TEXT DEFAULT 'APPROVED', question_type TEXT DEFAULT 'mcq', difficulty TEXT DEFAULT 'NORMAL');
  CREATE TABLE IF NOT EXISTS secure_exam_sessions (
    id TEXT PRIMARY KEY, owner_user_id TEXT, status TEXT, attempts_json TEXT, completed_at TEXT);`);
  const ins = db.prepare('INSERT INTO protected_questions (id,subject,topic,question_text,choices_json,correct_index,explanation) VALUES (?,?,?,?,?,?,?)');
  for (const subject of ['math', 'thai', 'english', 'science', 'social', 'aptitude']) {
    for (let i = 0; i < 30; i++) {
      ins.run(`${subject}-${i}`, subject, i % 2 ? 'หัวข้อ ก' : 'หัวข้อ ข',
        `โจทย์ ${subject} ข้อ ${i} คืออะไร`, JSON.stringify(['ก', 'ข', 'ค', 'ง']), i % 4, `เฉลย ${subject} ${i}`);
    }
  }
}
function makeApp(startClock) {
  const db = new DatabaseSync(':memory:');
  seedQuestions(db);
  let clock = startClock;
  const gateBlockedFor = new Set();
  const app = express(); app.use(express.json());
  const router = express.Router();
  registerGameModes6Routes(router, {
    db,
    requireVerifiedUser: () => (req, res, next) => {
      const uid = req.headers['x-test-uid'];
      if (!uid) return res.status(401).json({ error: 'no uid' });
      try { if (!db.prepare('SELECT uid FROM student_grades WHERE uid=?').get(uid)) setStudentGrade(db, uid, 'P6', 'test', clock); } catch {}
      req.verifiedPrincipal = { id: uid, role: 'STUDENT', status: req.headers['x-test-status'] || 'ACTIVE', displayName: uid };
      return next();
    },
    logAudit: () => {}, getClientIp: () => '127.0.0.1',
    nowFn: () => clock, rng: mulberry32(11),
    checkGate: (p) => gateBlockedFor.has(p.id)
      ? { blocked: true, body: { ok: false, error: 'gate', code: 'DAILY_PRETEST_REQUIRED' } } : { blocked: false },
  });
  app.use('/api', router);
  return new Promise((resolve) => {
    const server = app.listen(0, () => { servers.push(server); resolve({
      db, gateBlockedFor, base: `http://127.0.0.1:${server.address().port}/api`,
      advance: (ms) => { clock += ms; }, now: () => clock,
    }); });
  });
}
async function call(env, method, path, uid, body) {
  const res = await fetch(env.base + path, { method, headers: { 'Content-Type': 'application/json', 'x-test-uid': uid }, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const stateOf = (env, runId) => JSON.parse(env.db.prepare('SELECT state_json FROM game_modes6_runs WHERE id=?').get(runId).state_json);

/* datasets */
check('chart >=60', CHART_QUESTIONS.length >= 60, String(CHART_QUESTIONS.length));
check('chart kinds mix', ['bar', 'line', 'pie', 'table'].every((k) => CHART_QUESTIONS.some((q) => q.chart.kind === k)));
check('chart choices valid', CHART_QUESTIONS.every((q) => q.choices.length === 4 && new Set(q.choices).size === 4 && q.correctIndex >= 0 && q.correctIndex < 4));
check('chart pie sums 100', CHART_QUESTIONS.filter((q) => q.chart.kind === 'pie').every((q) => q.chart.values.reduce((a, b) => a + b, 0) === 100));
check('chart grade pools', chartPoolForGrade('P4').every((q) => q.grade === 'P4') && chartPoolForGrade('P6').length === CHART_QUESTIONS.length);
check('idiom >=120', IDIOM_QUESTIONS.length >= 120, String(IDIOM_QUESTIONS.length));
check('idiom kinds mix', ['meaning', 'usage', 'cloze'].every((k) => IDIOM_QUESTIONS.some((q) => q.kind === k)));
check('idiom choices valid', IDIOM_QUESTIONS.every((q) => q.choices.length === 4 && new Set(q.choices).size === 4 && q.correctIndex >= 0 && q.correctIndex < 4));
check('idiom ids unique', new Set(IDIOM_QUESTIONS.map((q) => q.id)).size === IDIOM_QUESTIONS.length);
check('idiom grade pools', idiomPoolForGrade('P4').every((q) => q.grade === 'P4') && idiomPoolForGrade('P6').length === IDIOM_QUESTIONS.length);
eq('parse typed thai digits', parseTypedNumber('๔๒ องศา'), 42);
eq('parse typed invalid', parseTypedNumber('abc'), null);
for (let i = 0; i < 12; i++) {
  const q = buildGeometryQuestion(i, 'P6', mulberry32(i + 3));
  check(`geometry ${i} valid`, q.questionTh.length > 5 && (q.answerType === 'typed' || q.choices[q.correctIndex] === q.correctAnswerTh));
}

const env = await makeApp(MON);

/* weakness profile from exam attempts + remedial tracking */
env.db.prepare('INSERT INTO secure_exam_sessions (id,owner_user_id,status,attempts_json,completed_at) VALUES (?,?,?,?,?)')
  .run('s1', 'weak1', 'completed', JSON.stringify({
    'math-0': { isCorrect: false }, 'math-1': { isCorrect: false }, 'math-2': { isCorrect: false }, 'math-3': { isCorrect: true },
    'thai-0': { isCorrect: true }, 'thai-1': { isCorrect: true }, 'thai-2': { isCorrect: true }, 'thai-3': { isCorrect: true },
  }), new Date(MON).toISOString());
let prof = weaknessProfile(env.db, 'weak1');
eq('weakest subject is math', prof.subjects[0].subject, 'math');
eq('math accuracy 25%', Math.round(prof.subjects[0].accuracy * 100), 25);
check('weakest topics present', prof.weakestTopics.length > 0);
recordWeaknessAnswer(env.db, 'weak1', 'math', 'หัวข้อ ก', true, MON);
prof = weaknessProfile(env.db, 'weak1');
check('remedial tracking merges', prof.subjects.find((s) => s.subject === 'math').attempts === 5);
const profApi = await call(env, 'GET', '/game/weakness/profile', 'weak1');
check('profile endpoint ok', profApi.status === 200 && profApi.data.hasData === true);

/* play helper: answer correctly using server state (test only) */
async function playRun(env2, uid, mode, correctCount) {
  const start = await call(env2, 'POST', '/game/modes6/runs', uid, { mode });
  if (start.status !== 200) return { start };
  const runId = start.data.runId;
  let prompt = start.data.prompt, last = null;
  for (let i = 0; i < MODES6_RULES[mode].rounds; i++) {
    const q = stateOf(env2, runId).queue[i];
    env2.advance(1500);
    const wantCorrect = i < correctCount;
    const body = q.answerType === 'typed'
      ? { index: i, text: String(wantCorrect ? q.typedAnswer : q.typedAnswer + 7) }
      : { index: i, choiceIndex: wantCorrect ? q.correctIndex : (q.correctIndex + 1) % q.choices.length };
    last = await call(env2, 'POST', `/game/modes6/runs/${runId}/answer`, uid, body);
    prompt = last.data.nextPrompt;
  }
  return { start, runId, last, summary: last.data.summary };
}

/* remedial targets weakest */
const rem = await playRun(env, 'weak1', 'remedial', 10);
check('remedial start ok', rem.start.status === 200, JSON.stringify(rem.start.data));
check('remedial targets math', (rem.start.data.prompt.targetedSubjectsTh ?? []).includes('คณิตศาสตร์'));
check('remedial no answer leak', !JSON.stringify(rem.start.data.prompt).includes('correctIndex'));
eq('remedial all correct', rem.summary.correct, 10);
check('remedial improvement shown', Array.isArray(rem.summary.improvement) && rem.summary.improvement.length >= 1);
check('remedial coins granted', rem.summary.coinsGranted > 0 && rem.summary.coinsGranted <= 40);
prof = weaknessProfile(env.db, 'weak1');
check('weakness improved after remedial', prof.subjects.find((s) => s.subject === 'math').accuracy > 0.25);

/* chart / geometry / idiom full runs */
for (const mode of ['chart', 'geometry', 'idiom']) {
  const r = await playRun(env, `player-${mode}`, mode, 8);
  check(`${mode} run ok`, r.start.status === 200 && r.summary.correct === 8, JSON.stringify(r.start.data).slice(0, 200));
  check(`${mode} coins capped`, r.summary.coinsGranted > 0 && r.summary.coinsGranted <= 40);
  check(`${mode} no leak`, !JSON.stringify(r.start.data.prompt).includes('correctIndex') && !JSON.stringify(r.start.data.prompt).includes('typedAnswer'));
}

/* anti-cheat: duplicate, flag, gate, invalid mode */
const dup = await call(env, 'POST', '/game/modes6/runs', 'dup1', { mode: 'idiom' });
env.advance(1500);
const q0 = stateOf(env, dup.data.runId).queue[0];
await call(env, 'POST', `/game/modes6/runs/${dup.data.runId}/answer`, 'dup1', { index: 0, choiceIndex: q0.correctIndex });
const dup2 = await call(env, 'POST', `/game/modes6/runs/${dup.data.runId}/answer`, 'dup1', { index: 0, choiceIndex: q0.correctIndex });
eq('duplicate answer 409', dup2.status, 409);
const fast = await call(env, 'POST', '/game/modes6/runs', 'fast1', { mode: 'chart' });
const fq = stateOf(env, fast.data.runId).queue[0];
const fastAns = await call(env, 'POST', `/game/modes6/runs/${fast.data.runId}/answer`, 'fast1', { index: 0, choiceIndex: fq.correctIndex });
check('fast answer flagged wrong', fastAns.data.flagged === true && fastAns.data.correct === false);
env.gateBlockedFor.add('gated1');
const gated = await call(env, 'POST', '/game/modes6/runs', 'gated1', { mode: 'geometry' });
eq('gate blocks start', gated.status, 403);
eq('invalid mode 400', (await call(env, 'POST', '/game/modes6/runs', 'x1', { mode: 'spot' })).status, 400);

/* no-repeat chart across runs */
const seenBefore = env.db.prepare("SELECT COUNT(*) AS n FROM practice_seen_questions WHERE uid='player-chart' AND mode='chart_reading'").get().n;
check('chart seen tracked', seenBefore >= 10, String(seenBefore));

/* missions + badges */
const mp = missionProgress(env.db, 'player-chart', bangkokDateKey(env.now()));
check('missions count modes6', mp.soloRuns >= 1 && mp.correct >= 8, JSON.stringify(mp));
check('badges catalog has modes6', ['remedial_hero', 'chart_reader', 'geometry_master', 'idiom_master'].every((id) => EXPANSION_BADGES.some((b) => b.id === id)));
const badgeSync = syncExpansionBadges(env.db, 'player-chart', env.now(), {});
check('chart badge earned', JSON.stringify(badgeSync).includes('chart_reader'), JSON.stringify(badgeSync).slice(0, 300));

/* weekend x2 still capped per mode */
const envSat = await makeApp(SAT);
const sat = await playRun(envSat, 'sat1', 'geometry', 10);
check('weekend multiplier applied', sat.summary.weekendMultiplier === 2 && sat.summary.coinsGranted <= 80, JSON.stringify(sat.summary).slice(0, 200));

for (const s of servers) s.close();
console.log(`\ngameModes6: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
