/** Modes7 tests: wordproblem/sciencevisual/dialogue/civics. npx tsx server/gameModes7.test.mjs */
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { registerGameModes7Routes, MODES7_RULES } from './gameModes7.ts';
import { WORD_PROBLEM_QUESTIONS, wordProblemPoolForGrade } from './wordProblemBank.ts';
import { SCIENCE_VISUAL_QUESTIONS, scienceVisualPoolForGrade } from './scienceVisualBank.ts';
import { DIALOGUE_QUESTIONS, dialoguePoolForGrade } from './dialogueBank.ts';
import { CIVICS_QUESTIONS, civicsPoolForGrade } from './civicsBank.ts';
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

function makeApp(startClock) {
  const db = new DatabaseSync(':memory:');
  let clock = startClock;
  const gateBlockedFor = new Set();
  const app = express(); app.use(express.json());
  const router = express.Router();
  registerGameModes7Routes(router, {
    db,
    requireVerifiedUser: () => (req, res, next) => {
      const uid = req.headers['x-test-uid'];
      if (!uid) return res.status(401).json({ error: 'no uid' });
      try { if (!db.prepare('SELECT uid FROM student_grades WHERE uid=?').get(uid)) setStudentGrade(db, uid, 'P6', 'test', clock); } catch {}
      req.verifiedPrincipal = { id: uid, role: 'STUDENT', status: req.headers['x-test-status'] || 'ACTIVE', displayName: uid };
      return next();
    },
    logAudit: () => {}, getClientIp: () => '127.0.0.1',
    nowFn: () => clock, rng: mulberry32(17),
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
const stateOf = (env, runId) => JSON.parse(env.db.prepare('SELECT state_json FROM game_modes7_runs WHERE id=?').get(runId).state_json);

/* datasets */
const bankCheck = (name, qs, min, poolFn) => {
  check(`${name} >=${min}`, qs.length >= min, String(qs.length));
  for (const g of ['P4', 'P5', 'P6']) check(`${name} ${g} >=${Math.floor(min / 3)}`, qs.filter((q) => q.grade === g).length >= Math.floor(min / 3), String(qs.filter((q) => q.grade === g).length));
  check(`${name} choices valid`, qs.every((q) => q.choices.length === 4 && new Set(q.choices).size === 4 && q.correctIndex >= 0 && q.correctIndex < 4 && q.explanationTh.length > 5));
  check(`${name} ids unique`, new Set(qs.map((q) => q.id)).size === qs.length);
  check(`${name} grade pools`, poolFn('P4').every((q) => q.grade === 'P4') && poolFn('P6').length === qs.length);
  const dist = [0, 1, 2, 3].map((i) => qs.filter((q) => q.correctIndex === i).length);
  check(`${name} answer positions balanced`, Math.max(...dist) - Math.min(...dist) <= Math.ceil(qs.length / 6), dist.join('/'));
};
bankCheck('wordproblem', WORD_PROBLEM_QUESTIONS, 90, wordProblemPoolForGrade);
check('wordproblem equations valid', WORD_PROBLEM_QUESTIONS.every((q) => q.equationChoices.length === 4 && new Set(q.equationChoices).size === 4 && q.equationCorrectIndex >= 0 && q.equationCorrectIndex < 4));
bankCheck('sciencevisual', SCIENCE_VISUAL_QUESTIONS, 60, scienceVisualPoolForGrade);
check('sciencevisual kinds mix', ['circuit', 'body', 'foodchain', 'watercycle'].every((k) => SCIENCE_VISUAL_QUESTIONS.some((q) => q.visualKind === k)));
check('sciencevisual visual present', SCIENCE_VISUAL_QUESTIONS.every((q) => q.visual && typeof q.visual === 'object'));
bankCheck('dialogue', DIALOGUE_QUESTIONS, 90, dialoguePoolForGrade);
check('dialogue has blank+situation', DIALOGUE_QUESTIONS.every((q) => q.dialogueEn.includes('____') && q.situationTh.length > 3));
bankCheck('civics', CIVICS_QUESTIONS, 90, civicsPoolForGrade);

const env = await makeApp(MON);

async function playRun(env2, uid, mode, correctCount) {
  const start = await call(env2, 'POST', '/game/modes7/runs', uid, { mode });
  if (start.status !== 200) return { start };
  const runId = start.data.runId;
  let last = null;
  for (let i = 0; i < MODES7_RULES[mode].rounds; i++) {
    const q = stateOf(env2, runId).queue[i];
    const wantCorrect = i < correctCount;
    if (mode === 'wordproblem') {
      env2.advance(1500);
      const phase1 = await call(env2, 'POST', `/game/modes7/runs/${runId}/answer`, uid,
        { index: i, phase: 0, choiceIndex: wantCorrect ? q.equationCorrectIndex : (q.equationCorrectIndex + 1) % 4 });
      if (i === 0) {
        check('wordproblem phase1 result', phase1.data.phaseResult === true && phase1.data.equationCorrect === wantCorrect && phase1.data.nextPrompt.phase === 1);
        check('wordproblem phase1 no final leak', !JSON.stringify(phase1.data).includes('correctIndex'));
      }
    }
    env2.advance(1500);
    last = await call(env2, 'POST', `/game/modes7/runs/${runId}/answer`, uid,
      { index: i, phase: mode === 'wordproblem' ? 1 : 0, choiceIndex: wantCorrect ? q.correctIndex : (q.correctIndex + 1) % 4 });
  }
  return { start, runId, last, summary: last.data.summary };
}

for (const mode of ['wordproblem', 'sciencevisual', 'dialogue', 'civics']) {
  const r = await playRun(env, `player-${mode}`, mode, 8);
  check(`${mode} run ok`, r.start.status === 200 && r.summary.correct === 8, JSON.stringify(r.start.data).slice(0, 200));
  check(`${mode} coins capped`, r.summary.coinsGranted > 0 && r.summary.coinsGranted <= 40);
  check(`${mode} no leak`, !JSON.stringify(r.start.data.prompt).includes('correctIndex'));
  if (mode === 'wordproblem') eq('wordproblem equation count', r.summary.equationCorrectCount, 8);
  if (mode === 'sciencevisual') check('sciencevisual visual in prompt', !!r.start.data.prompt.item.visualKind);
  if (mode === 'dialogue') check('dialogue text in prompt', !!r.start.data.prompt.item.dialogueEn);
}

/* anti-cheat */
const dup = await call(env, 'POST', '/game/modes7/runs', 'dup1', { mode: 'civics' });
env.advance(1500);
const q0 = stateOf(env, dup.data.runId).queue[0];
await call(env, 'POST', `/game/modes7/runs/${dup.data.runId}/answer`, 'dup1', { index: 0, phase: 0, choiceIndex: q0.correctIndex });
eq('duplicate answer 409', (await call(env, 'POST', `/game/modes7/runs/${dup.data.runId}/answer`, 'dup1', { index: 0, phase: 0, choiceIndex: q0.correctIndex })).status, 409);
const wpPhase = await call(env, 'POST', '/game/modes7/runs', 'wp1', { mode: 'wordproblem' });
env.advance(1500);
eq('wrong phase 409', (await call(env, 'POST', `/game/modes7/runs/${wpPhase.data.runId}/answer`, 'wp1', { index: 0, phase: 1, choiceIndex: 0 })).status, 409);
const fast = await call(env, 'POST', '/game/modes7/runs', 'fast1', { mode: 'dialogue' });
const fq = stateOf(env, fast.data.runId).queue[0];
const fastAns = await call(env, 'POST', `/game/modes7/runs/${fast.data.runId}/answer`, 'fast1', { index: 0, phase: 0, choiceIndex: fq.correctIndex });
check('fast answer flagged wrong', fastAns.data.flagged === true && fastAns.data.correct === false);
env.gateBlockedFor.add('gated1');
eq('gate blocks start', (await call(env, 'POST', '/game/modes7/runs', 'gated1', { mode: 'civics' })).status, 403);
eq('invalid mode 400', (await call(env, 'POST', '/game/modes7/runs', 'x1', { mode: 'spot' })).status, 400);

/* no-repeat seen */
for (const [uid, seenMode] of [['player-wordproblem', 'word_problem'], ['player-civics', 'civics']]) {
  const n = env.db.prepare('SELECT COUNT(*) AS n FROM practice_seen_questions WHERE uid=? AND mode=?').get(uid, seenMode).n;
  check(`${seenMode} seen tracked`, n >= 10, String(n));
}

/* missions + badges */
const mp = missionProgress(env.db, 'player-civics', bangkokDateKey(env.now()));
check('missions count modes7', mp.soloRuns >= 1 && mp.correct >= 8, JSON.stringify(mp));
check('badges catalog has modes7', ['wordproblem_master', 'sciencevisual_master', 'dialogue_master', 'civics_master'].every((id) => EXPANSION_BADGES.some((b) => b.id === id)));
const badgeSync = syncExpansionBadges(env.db, 'player-civics', env.now(), {});
check('civics badge earned', JSON.stringify(badgeSync).includes('civics_master'), JSON.stringify(badgeSync).slice(0, 300));

/* weekend x2 */
const envSat = await makeApp(SAT);
const sat = await playRun(envSat, 'sat1', 'dialogue', 10);
check('weekend multiplier applied', sat.summary.weekendMultiplier === 2 && sat.summary.coinsGranted <= 80, JSON.stringify(sat.summary).slice(0, 200));

for (const s of servers) s.close();
console.log(`\ngameModes7: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
