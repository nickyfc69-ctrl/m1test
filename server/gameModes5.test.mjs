/** Modes5 tests: reading/fraction/history/quest. npx tsx server/gameModes5.test.mjs */
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import {
  registerGameModes5Routes, buildFractionQuestion, parseFractionText,
  questStageInfo, questProgressDto, computeModes5Reward, applyModes5Diminishing, MODES5_RULES,
} from './gameModes5.ts';
import { READING_PASSAGES, readingPoolForGrade } from './readingBank.ts';
import { HISTORY_SETS, historyPoolForGrade } from './historyBank.ts';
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
    id TEXT PRIMARY KEY, subject TEXT, question_text TEXT, choices_json TEXT,
    correct_index INTEGER, active INTEGER DEFAULT 1, qc_status TEXT DEFAULT 'APPROVED',
    question_type TEXT DEFAULT 'mcq', difficulty TEXT DEFAULT 'NORMAL')`);
  const ins = db.prepare('INSERT INTO protected_questions (id,subject,question_text,choices_json,correct_index,difficulty) VALUES (?,?,?,?,?,?)');
  for (const subject of ['math', 'thai', 'english', 'science', 'social', 'aptitude']) {
    for (let i = 0; i < 30; i++) {
      ins.run(`${subject}-${i}`, subject, `โจทย์ ${subject} ข้อ ${i} คืออะไร`, JSON.stringify(['ก', 'ข', 'ค', 'ง']), i % 4, i % 3 === 0 ? 'ADVANCED' : 'NORMAL');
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
  registerGameModes5Routes(router, {
    db,
    requireVerifiedUser: () => (req, res, next) => {
      const uid = req.headers['x-test-uid'];
      if (!uid) return res.status(401).json({ error: 'no uid' });
      try { if (!db.prepare('SELECT uid FROM student_grades WHERE uid=?').get(uid)) setStudentGrade(db, uid, 'P6', 'test', clock); } catch {}
      req.verifiedPrincipal = { id: uid, role: 'STUDENT', status: req.headers['x-test-status'] || 'ACTIVE', displayName: uid };
      return next();
    },
    logAudit: () => {}, getClientIp: () => '127.0.0.1',
    nowFn: () => clock, rng: mulberry32(7),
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
const stateOf = (env, runId) => JSON.parse(env.db.prepare('SELECT state_json FROM game_modes5_runs WHERE id=?').get(runId).state_json);

/* datasets */
check('reading >=60', READING_PASSAGES.length >= 60, String(READING_PASSAGES.length));
check('reading th/en balanced', READING_PASSAGES.filter(p => p.lang === 'th').length >= 30 && READING_PASSAGES.filter(p => p.lang === 'en').length >= 30);
check('reading 3q x4 choices valid', READING_PASSAGES.every(p => p.questions.length === 3 && p.questions.every(q => q.choices.length === 4 && q.correctIndex >= 0 && q.correctIndex < 4 && new Set(q.choices).size === 4)));
check('reading ids unique', new Set(READING_PASSAGES.map(p => p.id)).size === READING_PASSAGES.length);
check('reading grade pools', readingPoolForGrade('P4').every(p => p.grade === 'P4') && readingPoolForGrade('P6').length === READING_PASSAGES.length);
check('history >=40', HISTORY_SETS.length >= 40, String(HISTORY_SETS.length));
check('history sets 4-5 events unique ids', HISTORY_SETS.every(s => s.events.length >= 4 && s.events.length <= 5 && new Set(s.events.map(e => e.id)).size === s.events.length));
check('history grade pools', historyPoolForGrade('P4').every(s => s.grade === 'P4'));
eq('parse fraction simplify', JSON.stringify(parseFractionText('6/8')), '[3,4]');
eq('parse thai digits', JSON.stringify(parseFractionText('๓/๔')), '[3,4]');
eq('parse invalid', parseFractionText('abc'), null);
for (let i = 0; i < 10; i++) {
  const q = buildFractionQuestion(i, 'P6', mulberry32(i + 1));
  check(`fraction q${i} valid`, q.answer[1] > 0 && (q.answerType === 'typed' || q.choices[q.correctIndex] === q.correctAnswerTh));
}
eq('quest stage 1 math', questStageInfo(1).subject, 'math');
check('quest stage 5 boss', questStageInfo(5).boss === true);
eq('quest stage 30 aptitude boss', questStageInfo(30).subject + questStageInfo(30).boss, 'aptitudetrue');
check('reward cap', computeModes5Reward(10, 10, 10, 0, 60, 10).coins <= 40);
check('diminishing tiers', applyModes5Diminishing(40, 60, 3).coins === 20 && applyModes5Diminishing(40, 60, 6).coins === 8);
check('badges include modes5', ['reading_master', 'fraction_master', 'history_master', 'quest_hero'].every(id => EXPANSION_BADGES.some(b => b.id === id)));

const env = await makeApp(MON);

/* gate + invalid */
env.gateBlockedFor.add('gated');
eq('gate blocks start', (await call(env, 'POST', '/game/modes5/runs', 'gated', { mode: 'fraction' })).status, 403);
eq('invalid mode 400', (await call(env, 'POST', '/game/modes5/runs', 'u1', { mode: 'nope' })).status, 400);

/* fraction full run, answer leak check */
async function playFraction(uid, correctCount = 10) {
  const start = await call(env, 'POST', '/game/modes5/runs', uid, { mode: 'fraction' });
  const runId = start.data.runId;
  check('fraction prompt no answer leak', !JSON.stringify(start.data.prompt).includes('correctIndex') && !('answer' in (start.data.prompt.fraction ?? {})));
  let last;
  for (let i = 0; i < 10; i++) {
    const st = stateOf(env, runId); const cur = st.current;
    const body = { index: st.index };
    if (cur.answerType === 'typed') body.text = i < correctCount ? `${cur.answer[0]}/${cur.answer[1]}` : '1/99';
    else body.choiceIndex = i < correctCount ? cur.correctIndex : (cur.correctIndex + 1) % cur.choices.length;
    env.advance(2000);
    last = await call(env, 'POST', `/game/modes5/runs/${runId}/answer`, uid, body);
    if (last.data.finished) break;
  }
  return { runId, last };
}
const fr = await playFraction('u-frac');
eq('fraction finished correct 10', fr.last.data.summary.correct, 10);
check('fraction coins granted <=40', fr.last.data.summary.coinsGranted > 0 && fr.last.data.summary.coinsGranted <= 40);
eq('duplicate answer after finish idempotent summary', (await call(env, 'POST', `/game/modes5/runs/${fr.runId}/answer`, 'u-frac', { index: 0, choiceIndex: 0 })).data.summary.coinsGranted, fr.last.data.summary.coinsGranted);

/* flagged fast answer */
{
  const start = await call(env, 'POST', '/game/modes5/runs', 'u-fast', { mode: 'fraction' });
  const st = stateOf(env, start.data.runId);
  const body = { index: 0 };
  if (st.current.answerType === 'typed') body.text = `${st.current.answer[0]}/${st.current.answer[1]}`; else body.choiceIndex = st.current.correctIndex;
  env.advance(100);
  const r = await call(env, 'POST', `/game/modes5/runs/${start.data.runId}/answer`, 'u-fast', body);
  check('fast answer flagged wrong', r.data.flagged === true && r.data.correct === false);
  eq('out of order 409', (await call(env, 'POST', `/game/modes5/runs/${start.data.runId}/answer`, 'u-fast', { index: 0, choiceIndex: 0 })).status, 409);
}

/* reading run: min read, 3 passages x3 */
{
  const start = await call(env, 'POST', '/game/modes5/runs', 'u-read', { mode: 'reading' });
  const runId = start.data.runId;
  eq('reading starts read phase', start.data.prompt.reading.phase, 'read');
  check('reading prompt no correctIndex', !JSON.stringify(start.data.prompt).includes('correctIndex'));
  eq('advance too early 409', (await call(env, 'POST', `/game/modes5/runs/${runId}/advance`, 'u-read', { index: 0 })).status, 409);
  let last, passages = new Set();
  for (let step = 0; step < 30; step++) {
    const st = stateOf(env, runId);
    if (st.current.phase === 'read') {
      passages.add(st.current.passageId);
      env.advance(6000);
      const adv = await call(env, 'POST', `/game/modes5/runs/${runId}/advance`, 'u-read', { index: st.index });
      eq('advance after min read ok', adv.status, 200);
      continue;
    }
    const q = st.current.questions[st.current.qIndex];
    env.advance(2000);
    last = await call(env, 'POST', `/game/modes5/runs/${runId}/answer`, 'u-read', { index: st.index, choiceIndex: q.correctIndex });
    if (last.data.finished) break;
  }
  eq('reading 3 passages', passages.size, 3);
  eq('reading correct 9', last.data.summary.correct, 9);
  check('reading coins >0', last.data.summary.coinsGranted > 0);
}

/* history run + partial + invalid order */
{
  const start = await call(env, 'POST', '/game/modes5/runs', 'u-hist', { mode: 'history' });
  const runId = start.data.runId;
  check('history prompt hides years/order', !JSON.stringify(start.data.prompt).includes('correctOrder') && !JSON.stringify(start.data.prompt).includes('พ.ศ.'));
  eq('invalid order 400', (await call(env, 'POST', `/game/modes5/runs/${runId}/answer`, 'u-hist', { index: 0, order: ['x'] })).status, 400);
  let last;
  for (let i = 0; i < 8; i++) {
    const st = stateOf(env, runId);
    env.advance(3000);
    last = await call(env, 'POST', `/game/modes5/runs/${runId}/answer`, 'u-hist', { index: st.index, order: st.current.correctOrder });
    if (last.data.finished) break;
  }
  eq('history correct 8', last.data.summary.correct, 8);
}

/* quest: locked, pass unlock, fail no unlock, replay */
{
  eq('quest locked stage 403', (await call(env, 'POST', '/game/modes5/runs', 'u-quest', { mode: 'quest', stage: 2 })).status, 403);
  const map0 = await call(env, 'GET', '/game/quest/map', 'u-quest');
  eq('quest map 30 stages', map0.data.stages.length, 30);
  async function playQuest(uid, stage, correctCount) {
    const start = await call(env, 'POST', '/game/modes5/runs', uid, { mode: 'quest', stage });
    if (start.status !== 200) return { start };
    const runId = start.data.runId;
    check('quest prompt no correctIndex', !JSON.stringify(start.data.prompt).includes('correctIndex'));
    let last;
    for (let i = 0; i < 5; i++) {
      const st = stateOf(env, runId);
      const q = st.readingQueue[st.index];
      env.advance(2000);
      last = await call(env, 'POST', `/game/modes5/runs/${runId}/answer`, uid,
        { index: st.index, choiceIndex: i < correctCount ? q.correctIndex : (q.correctIndex + 1) % 4 });
      if (last.data.finished) break;
    }
    return { start, last };
  }
  const failRun = await playQuest('u-quest', 1, 3);
  check('quest fail no pass', failRun.last.data.summary.quest.passed === false);
  eq('quest fail no unlock', questProgressDto(env.db, 'u-quest').unlockedStage, 1);
  eq('quest fail no coins', failRun.last.data.summary.coinsGranted, 0);
  const passRun = await playQuest('u-quest', 1, 5);
  check('quest pass unlocks stage2', passRun.last.data.summary.quest.passed === true && questProgressDto(env.db, 'u-quest').unlockedStage === 2);
  check('quest pass coins >0', passRun.last.data.summary.coinsGranted > 0);
  const replay = await playQuest('u-quest', 1, 5);
  check('quest replay allowed cleared', replay.last.data.summary.quest.passed === true);
  // boss stage: unlock manually to 5 then play
  env.db.prepare("UPDATE game_quest_progress SET unlocked_stage=5 WHERE uid='u-quest'").run();
  const boss = await playQuest('u-quest', 5, 4);
  check('boss pass at 4/5 unlocks 6', boss.last.data.summary.quest.passed === true && questProgressDto(env.db, 'u-quest').unlockedStage === 6);
}

/* missions + badges hooks */
{
  const mp = missionProgress(env.db, 'u-frac', bangkokDateKey(env.now()));
  check('mission counts fraction solo', mp.soloRuns >= 1 && mp.correct >= 10, JSON.stringify(mp));
  const { badges } = syncExpansionBadges(env.db, 'u-frac', env.now(), {});
  check('fraction badge earned', badges.find(b => b.id === 'fraction_master')?.earned === true);
  const rb = syncExpansionBadges(env.db, 'u-read', env.now(), {}).badges;
  check('reading badge earned', rb.find(b => b.id === 'reading_master')?.earned === true);
}

/* weekend double inside caps */
{
  const env2 = await makeApp(SAT);
  const start = await call(env2, 'POST', '/game/modes5/runs', 'u-sat', { mode: 'fraction' });
  let last;
  for (let i = 0; i < 10; i++) {
    const st = stateOf(env2, start.data.runId); const cur = st.current;
    const body = { index: st.index };
    if (cur.answerType === 'typed') body.text = `${cur.answer[0]}/${cur.answer[1]}`; else body.choiceIndex = cur.correctIndex;
    env2.advance(2000);
    last = await call(env2, 'POST', `/game/modes5/runs/${start.data.runId}/answer`, 'u-sat', body);
    if (last.data.finished) break;
  }
  eq('weekend multiplier 2', last.data.summary.weekendMultiplier, 2);
  check('weekend coins <= daily mode cap', last.data.summary.coinsGranted <= MODES5_RULES.fraction.rounds * 12);
}

for (const s of servers) s.close();
console.log(`\nmodes5: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
