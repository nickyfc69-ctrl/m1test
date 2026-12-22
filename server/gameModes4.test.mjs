/**
 * Integration tests for modes4 (science lab / listening / spot-the-change)
 * + guilds with collective weekly missions, missions/badges/weekly hooks.
 * Run with:  npx tsx server/gameModes4.test.mjs
 * In-memory SQLite + fake requireVerifiedUser + fake clock + seeded RNG.
 * Correct answers are read from server DB state (never from prompts).
 * Clock starts Mon 2026-12-21 12:00 Bangkok.
 */
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import {
  registerGameModes4Routes,
  listeningPool,
  buildSpotRound,
  spotGridSizeFor,
  spotShowMsFor,
  normalizeSpelling,
  computeModes4Reward,
  applyModes4Diminishing,
  containsBlockedText,
  GUILD_MISSIONS,
  MODES4_RULES,
} from './gameModes4.ts';
import { SCIENCE_LAB_BANK, sciencePoolForGrade } from './scienceLabBank.ts';
import { missionProgress, grantEconomyReward, bangkokDateKey } from './economyRoutes.ts';
import {
  recordGameEvent,
  recordGuildProgress,
  syncExpansionBadges,
  EXPANSION_BADGES,
} from './gameExpansion.ts';
import { setStudentGrade } from './gradePlan.ts';

let passed = 0;
let failed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  ok - ${name}`); }
  else { failed++; console.error(`  FAIL - ${name} ${extra}`); }
}
function eq(name, actual, expected) {
  check(name, actual === expected, `(expected ${expected}, got ${actual})`);
}

const MON = Date.UTC(2026, 11, 21, 5, 0, 0); // Mon 2026-12-21 12:00 Bangkok
const SAT = Date.UTC(2026, 11, 26, 5, 0, 0); // Sat 2026-12-26 12:00 Bangkok
const servers = [];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeApp(startClock) {
  const db = new DatabaseSync(':memory:');
  let clock = startClock;
  const gateBlockedFor = new Set();
  const app = express();
  app.use(express.json());
  const router = express.Router();
  const deps = {
    db,
    requireVerifiedUser: () => (req, res, next) => {
      const uid = req.headers['x-test-uid'];
      if (!uid) return res.status(401).json({ error: 'no uid' });
      const role = req.headers['x-test-role'] || 'STUDENT';
      if (role === 'STUDENT') {
        try {
          const row = db.prepare('SELECT uid FROM student_grades WHERE uid = ?').get(uid);
          if (!row) setStudentGrade(db, uid, 'P6', 'test', clock);
        } catch { /* grade table created lazily */ }
      }
      req.verifiedPrincipal = {
        id: uid, role,
        status: req.headers['x-test-status'] || 'ACTIVE',
        displayName: req.headers['x-test-name'] ? decodeURIComponent(req.headers['x-test-name']) : uid,
      };
      return next();
    },
    logAudit: () => {},
    getClientIp: () => '127.0.0.1',
    nowFn: () => clock,
    rng: mulberry32(11),
    checkGate: (principal) => gateBlockedFor.has(principal.id)
      ? { blocked: true, body: { ok: false, error: 'gate blocked', code: 'DAILY_PRETEST_REQUIRED' } }
      : { blocked: false },
  };
  registerGameModes4Routes(router, deps);
  app.use('/api', router);
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      servers.push(server);
      resolve({
        db, gateBlockedFor,
        base: `http://127.0.0.1:${server.address().port}/api`,
        advance: (ms) => { clock += ms; },
        setClock: (ms) => { clock = ms; },
        now: () => clock,
      });
    });
  });
}

async function call(env, method, path, uid, body) {
  const res = await fetch(env.base + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-test-uid': uid },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function runState(env, runId) {
  const row = env.db.prepare('SELECT state_json FROM game_modes4_runs WHERE id = ?').get(runId);
  return JSON.parse(row.state_json);
}

/** Answer the current prompt (reading secrets from DB). Returns response. */
async function answerCurrent(env, uid, runId, mode, { correct = true, stepMs = 2000 } = {}) {
  const state = runState(env, runId);
  const cur = state.current;
  let body = { index: state.index };
  if (mode === 'science') {
    body.choiceIndex = correct ? cur.correctIndex : (cur.correctIndex + 1) % cur.choices.length;
  } else if (mode === 'listening') {
    if (cur.answerType === 'meaning') {
      body.choiceIndex = correct ? cur.correctIndex : (cur.correctIndex + 1) % cur.choices.length;
    } else {
      body.text = correct ? cur.word.toUpperCase() : 'zzzzwrong';
    }
  } else {
    // spot: wait out memorize phase, advance, then answer in find phase
    env.advance(cur.showMs + 100);
    const adv = await call(env, 'POST', `/game/modes4/runs/${runId}/advance`, uid, { index: state.index });
    if (adv.status !== 200) return adv;
    const wrongCell = cur.gridB.find((c) => c.id !== cur.changedCellId);
    body.cellId = correct ? cur.changedCellId : wrongCell.id;
  }
  env.advance(stepMs);
  return call(env, 'POST', `/game/modes4/runs/${runId}/answer`, uid, body);
}

async function playFullRun(env, uid, mode, { correctCount = 10 } = {}) {
  const start = await call(env, 'POST', '/game/modes4/runs', uid, { mode });
  if (start.status !== 200) return { start };
  const runId = start.data.runId;
  let last = null;
  for (let i = 0; i < 10; i++) {
    last = await answerCurrent(env, uid, runId, mode, { correct: i < correctCount });
    if (last.data.finished) break;
  }
  return { start, runId, last, summary: last?.data?.summary };
}

/* ============================ unit: datasets ============================ */

console.log('dataset / unit');
check('science bank >= 60', SCIENCE_LAB_BANK.length >= 60, `got ${SCIENCE_LAB_BANK.length}`);
for (const g of ['P4', 'P5', 'P6']) {
  check(`science ${g} >= 20`, SCIENCE_LAB_BANK.filter((s) => s.grade === g).length >= 20);
}
eq('science ids unique', new Set(SCIENCE_LAB_BANK.map((s) => s.id)).size, SCIENCE_LAB_BANK.length);
check('science choices 4 unique + valid correctIndex + explanation', SCIENCE_LAB_BANK.every(
  (s) => s.choices.length === 4 && new Set(s.choices).size === 4 &&
    s.correctIndex >= 0 && s.correctIndex < 4 && s.explanationTh.length > 0 &&
    s.variablesTh.length >= 2 && s.scenarioTh.length > 0 && s.questionTh.length > 0
));
check('science kinds cover variable/predict/conclusion',
  ['variable', 'predict', 'conclusion'].every((k) => SCIENCE_LAB_BANK.some((s) => s.kind === k)));
eq('science pool P4 = own grade only', sciencePoolForGrade('P4').every((s) => s.grade === 'P4'), true);
check('science pool grows with grade',
  sciencePoolForGrade('P4').length < sciencePoolForGrade('P5').length &&
  sciencePoolForGrade('P5').length < sciencePoolForGrade('P6').length);

const pool = listeningPool();
check('listening pool >= 100', pool.length >= 100, `got ${pool.length}`);
eq('listening words unique', new Set(pool.map((w) => w.word.toLowerCase())).size, pool.length);
eq('listening meanings unique', new Set(pool.map((w) => w.meaningTh)).size, pool.length);
eq('normalizeSpelling', normalizeSpelling('  Ice   Cream '), 'ice cream');

eq('spot size ramp', [0, 2, 3, 5, 6, 9].map(spotGridSizeFor).join(','), '3,3,4,4,5,5');
eq('spot showMs generous 6s/9s/12s by grid', [0, 3, 6].map(spotShowMsFor).join(','), '6000,9000,12000');
check('spot showMs round1 at least 6s', spotShowMsFor(0) >= 6000);
{
  const rng = mulberry32(3);
  let allOk = true;
  let visiblyDifferent = true;
  for (let round = 0; round < 200; round++) {
    const i = round % 10;
    const r = buildSpotRound(i, rng);
    const diffs = r.gridA.filter((c, j) => c.shape !== r.gridB[j].shape || c.color !== r.gridB[j].color);
    const combos = new Set(r.gridA.map((c) => `${c.shape}/${c.color}`));
    if (diffs.length !== 1 || diffs[0].id !== r.changedCellId) allOk = false;
    if (r.gridA.length !== r.gridSize * r.gridSize) allOk = false;
    if (combos.size !== r.gridA.length) allOk = false;
    if (r.gridA.some((c) => !c.id || !c.shape || !c.color)) allOk = false;
    // Changed cell must differ in BOTH shape and color (never same-looking).
    const before = r.gridA.find((c) => c.id === r.changedCellId);
    const after = r.gridB.find((c) => c.id === r.changedCellId);
    if (!before || !after || before.shape === after.shape || before.color === after.color) {
      visiblyDifferent = false;
    }
  }
  check('spot grids: exactly one cell changes, unique combos, sizes ramp', allOk);
  check('spot changed cell differs in both shape and color (200 rounds)', visiblyDifferent);
}

{
  const full = computeModes4Reward('science', { correct: 10, answered: 10, maxStreak: 10, flagged: 0, durationSec: 60, finishedAllRounds: true });
  eq('reward per-run coin cap 40', full.coins, 40);
  eq('reward per-run xp cap 60', full.xp, 60);
  eq('reward eligible', full.eligible, true);
  const few = computeModes4Reward('spot', { correct: 2, answered: 10, maxStreak: 1, flagged: 0, durationSec: 60, finishedAllRounds: true });
  eq('reward correct<3 ineligible', few.eligible, false);
  eq('diminishing run1 full', applyModes4Diminishing('science', 40, 60, 0).tier, 'full');
  eq('diminishing run4 half coins', applyModes4Diminishing('science', 40, 60, 3).coins, 20);
  eq('diminishing run7 flat 8/12', applyModes4Diminishing('science', 40, 60, 6).coins, 8);
  eq('diminishing run7 flat xp', applyModes4Diminishing('science', 40, 60, 6).xp, 12);
  eq('rules caps 120/day each mode',
    Object.values(MODES4_RULES).every((r) => r.dailySourceCap === 120 && r.maxCoinsPerRun === 40 && r.maxXpPerRun === 60), true);
}
check('blocked text: link', containsBlockedText('ดูที่ www.example.com นะ'));
check('blocked text: profanity', containsBlockedText('ไอ้เหี้ย'));
eq('blocked text: clean thai ok', containsBlockedText('ทีมนักเรียนเก่งมาก'), false);
eq('guild missions targets 200/30/10', GUILD_MISSIONS.map((m) => m.target).join(','), '200,30,10');
check('badges catalog has modes4 badges',
  ['science_lab', 'listening_ear', 'spot_master'].every((id) => EXPANSION_BADGES.some((b) => b.id === id)));

/* ============================ science run ============================ */

console.log('science run');
const env = await makeApp(MON);
{
  const bad = await call(env, 'POST', '/game/modes4/runs', 'u-sci', { mode: 'nope' });
  eq('invalid mode 400', bad.status, 400);

  const start = await call(env, 'POST', '/game/modes4/runs', 'u-sci', { mode: 'science' });
  eq('science start ok', start.status, 200);
  const p = start.data.prompt;
  check('science prompt shape', p.index === 0 && p.totalRounds === 10 && p.lives === 3 &&
    p.perQuestionSec === 30 && p.science && typeof p.science.titleTh === 'string' &&
    Array.isArray(p.science.variablesTh) && p.science.choices.length === 4);
  const raw = JSON.stringify(start.data);
  check('science prompt no answer leak', !raw.includes('correctIndex') && !raw.includes('explanationTh') && !raw.includes('correctAnswerTh'));

  // invalid choice does not consume the question
  env.advance(2000);
  const invalid = await call(env, 'POST', `/game/modes4/runs/${start.data.runId}/answer`, 'u-sci', { index: 0, choiceIndex: 99 });
  eq('invalid choice 400', invalid.status, 400);

  const first = await answerCurrent(env, 'u-sci', start.data.runId, 'science');
  eq('science answer correct', first.data.correct, true);
  check('science answer has correctAnswerTh+explanationTh',
    first.data.correctAnswerTh.length > 0 && first.data.explanationTh.length > 0);
  check('science nextPrompt present', !!first.data.nextPrompt && first.data.nextPrompt.index === 1);

  // duplicate / out-of-order
  const dup = await call(env, 'POST', `/game/modes4/runs/${start.data.runId}/answer`, 'u-sci', { index: 0, choiceIndex: 0 });
  eq('duplicate answer 409', dup.status, 409);
  const skip = await call(env, 'POST', `/game/modes4/runs/${start.data.runId}/answer`, 'u-sci', { index: 5, choiceIndex: 0 });
  eq('skip answer 409', skip.status, 409);

  // finish the run correctly
  let last = first;
  for (let i = 1; i < 10; i++) last = await answerCurrent(env, 'u-sci', start.data.runId, 'science');
  eq('science finished', last.data.finished, true);
  const s = last.data.summary;
  check('science summary shape (modes3-like)', s.mode === 'science' && s.correct === 10 && s.answered === 10 &&
    s.totalRounds === 10 && s.coinsGranted === 40 && s.xpGranted === 60 && s.eligible === true &&
    typeof s.rewardNoteTh === 'string' && !!s.wallet && s.weekendMultiplier === 1, JSON.stringify(s));

  // missions + weekly + badge hooks
  const progress = missionProgress(env.db, 'u-sci', bangkokDateKey(env.now()));
  check('missions hook soloRuns/correct/distinctModes', progress.soloRuns >= 1 && progress.correct >= 10 && progress.distinctModes >= 1,
    JSON.stringify(progress));
  const ev = env.db.prepare("SELECT score_points, week_key FROM game_events WHERE uid='u-sci' AND mode='science'").get();
  check('weekly event recorded', !!ev && ev.score_points > 0 && ev.week_key === '2026-12-21', JSON.stringify(ev));
  const badges = syncExpansionBadges(env.db, 'u-sci', env.now()).badges;
  eq('science_lab badge earned (correct>=7)', badges.find((b) => b.id === 'science_lab')?.earned, true);
}

console.log('grade filter + no-repeat');
{
  await call(env, 'GET', '/game/guild/me', 'u-p4'); // creates grade row
  setStudentGrade(env.db, 'u-p4', 'P4', 'test', env.now());
  const run1 = await playFullRun(env, 'u-p4', 'science');
  const used1 = runState(env, run1.runId).usedIds;
  check('P4 science only P4 items', used1.every((id) => id.startsWith('sci-p4-')), used1.join(','));
  const run2 = await playFullRun(env, 'u-p4', 'science');
  const used2 = runState(env, run2.runId).usedIds;
  eq('science no-repeat across runs', used1.filter((id) => used2.includes(id)).length, 0);

  const l1 = await playFullRun(env, 'u-norepeat', 'listening');
  const l2 = await playFullRun(env, 'u-norepeat', 'listening');
  const lu1 = runState(env, l1.runId).usedIds;
  const lu2 = runState(env, l2.runId).usedIds;
  eq('listening no-repeat across runs', lu1.filter((id) => lu2.includes(id)).length, 0);
  eq('listening_ear badge earned', syncExpansionBadges(env.db, 'u-norepeat', env.now())
    .badges.find((b) => b.id === 'listening_ear')?.earned, true);
}

console.log('flag / timeout / gate / abandon');
{
  const start = await call(env, 'POST', '/game/modes4/runs', 'u-flag', { mode: 'science' });
  const state = runState(env, start.data.runId);
  // answer instantly (<300ms of fake clock) with the correct choice
  const flagged = await call(env, 'POST', `/game/modes4/runs/${start.data.runId}/answer`, 'u-flag',
    { index: 0, choiceIndex: state.current.correctIndex });
  eq('flagged <300ms', flagged.data.flagged, true);
  eq('flagged counts wrong', flagged.data.correct, false);

  const start2 = await call(env, 'POST', '/game/modes4/runs', 'u-timeout', { mode: 'science' });
  const st2 = runState(env, start2.data.runId);
  env.advance(33_000);
  const timed = await call(env, 'POST', `/game/modes4/runs/${start2.data.runId}/answer`, 'u-timeout',
    { index: 0, choiceIndex: st2.current.correctIndex });
  eq('timeout flagged as timeout', timed.data.timeout, true);
  eq('timeout counts wrong', timed.data.correct, false);

  env.gateBlockedFor.add('u-gated');
  for (const mode of ['science', 'listening', 'spot']) {
    const gated = await call(env, 'POST', '/game/modes4/runs', 'u-gated', { mode });
    eq(`gate blocks ${mode} start`, gated.status, 403);
  }
  const guildMe = await call(env, 'GET', '/game/guild/me', 'u-gated');
  eq('guild me not gated', guildMe.status, 200);

  const start3 = await call(env, 'POST', '/game/modes4/runs', 'u-abandon', { mode: 'listening' });
  const ab = await call(env, 'POST', `/game/modes4/runs/${start3.data.runId}/abandon`, 'u-abandon', {});
  eq('abandon ok', ab.data.ok, true);
  const after = await call(env, 'POST', `/game/modes4/runs/${start3.data.runId}/answer`, 'u-abandon', { index: 0, choiceIndex: 0 });
  eq('answer after abandon 409', after.status, 409);
  const other = await call(env, 'POST', `/game/modes4/runs/${start3.data.runId}/abandon`, 'u-sci', {});
  eq('other user run 404', other.status, 404);
}

/* ============================ listening ============================ */

console.log('listening run');
{
  const start = await call(env, 'POST', '/game/modes4/runs', 'u-listen', { mode: 'listening' });
  const p = start.data.prompt;
  check('listening prompt shape', p.listening.answerType === 'meaning' && p.listening.choices.length === 4 &&
    p.listening.replaysLeft === 3 && typeof p.listening.speakWord === 'string' && p.listening.speakWord.length > 0);
  check('listening prompt no correct index leak', !JSON.stringify(start.data).includes('correctIndex'));

  // replay limit: 3 ok, 4th 409
  for (let i = 0; i < 3; i++) {
    const r = await call(env, 'POST', `/game/modes4/runs/${start.data.runId}/replay`, 'u-listen', { index: 0 });
    eq(`replay ${i + 1} ok replaysLeft=${2 - i}`, r.data.replaysLeft, 2 - i);
    check('replay returns speakWord', typeof r.data.speakWord === 'string');
  }
  const over = await call(env, 'POST', `/game/modes4/runs/${start.data.runId}/replay`, 'u-listen', { index: 0 });
  eq('replay 4th 409', over.status, 409);
  const wrongIndex = await call(env, 'POST', `/game/modes4/runs/${start.data.runId}/replay`, 'u-listen', { index: 3 });
  eq('replay wrong index 409', wrongIndex.status, 409);

  // answer round 0 (meaning), round 1 must be spelling with empty choices
  const a0 = await answerCurrent(env, 'u-listen', start.data.runId, 'listening');
  eq('listening meaning correct', a0.data.correct, true);
  check('listening alternates to spelling', a0.data.nextPrompt.listening.answerType === 'spelling' &&
    a0.data.nextPrompt.listening.choices.length === 0 && a0.data.nextPrompt.listening.replaysLeft === 3);
  const a1 = await answerCurrent(env, 'u-listen', start.data.runId, 'listening');
  eq('listening spelling correct (case-insensitive)', a1.data.correct, true);
  check('listening alternates back to meaning', a1.data.nextPrompt.listening.answerType === 'meaning');

  // replay on science run -> 400
  const sci = await call(env, 'POST', '/game/modes4/runs', 'u-listen', { mode: 'science' });
  const badReplay = await call(env, 'POST', `/game/modes4/runs/${sci.data.runId}/replay`, 'u-listen', { index: 0 });
  eq('replay on science 400', badReplay.status, 400);
  const badAdvance = await call(env, 'POST', `/game/modes4/runs/${sci.data.runId}/advance`, 'u-listen', { index: 0 });
  eq('advance on science 400', badAdvance.status, 400);
}

/* ============================ spot ============================ */

console.log('spot run');
{
  const start = await call(env, 'POST', '/game/modes4/runs', 'u-spot', { mode: 'spot' });
  const p = start.data.prompt;
  check('spot prompt memorize shape', p.spot.phase === 'memorize' && p.spot.gridSize === 3 &&
    p.spot.grid.length === 9 && p.spot.showMs > 0 && p.lives === 3);
  check('spot cells have id/shape/color only',
    p.spot.grid.every((c) => Object.keys(c).sort().join(',') === 'color,id,shape'));
  check('spot prompt no changed-cell leak', !JSON.stringify(start.data).includes('changedCellId'));

  const early = await call(env, 'POST', `/game/modes4/runs/${start.data.runId}/advance`, 'u-spot', { index: 0 });
  eq('advance too early 409 TOO_EARLY', early.status, 409);
  eq('advance too early code', early.data.code, 'TOO_EARLY');
  const earlyAnswer = await call(env, 'POST', `/game/modes4/runs/${start.data.runId}/answer`, 'u-spot',
    { index: 0, cellId: p.spot.grid[0].id });
  eq('answer during memorize 409', earlyAnswer.status, 409);

  env.advance(p.spot.showMs + 50);
  const adv = await call(env, 'POST', `/game/modes4/runs/${start.data.runId}/advance`, 'u-spot', { index: 0 });
  eq('advance ok', adv.status, 200);
  check('advance prompt find phase', adv.data.prompt.spot.phase === 'find' && adv.data.prompt.spot.showMs === 0);
  const diffs = p.spot.grid.filter((c, i) => c.shape !== adv.data.prompt.spot.grid[i].shape || c.color !== adv.data.prompt.spot.grid[i].color);
  eq('find grid differs in exactly one cell', diffs.length, 1);

  const badCell = await call(env, 'POST', `/game/modes4/runs/${start.data.runId}/answer`, 'u-spot',
    { index: 0, cellId: 'c999' });
  eq('invalid cellId 400', badCell.status, 400);

  // wrong answer loses a life
  const state = runState(env, start.data.runId);
  const wrongCell = state.current.gridB.find((c) => c.id !== state.current.changedCellId);
  env.advance(2000);
  const wrong = await call(env, 'POST', `/game/modes4/runs/${start.data.runId}/answer`, 'u-spot',
    { index: 0, cellId: wrongCell.id });
  eq('spot wrong answer', wrong.data.correct, false);
  eq('spot lives 3 -> 2', wrong.data.lives, 2);
  check('spot explanation describes change', wrong.data.explanationTh.length > 0);
  check('spot answer reveals before/after grids',
    wrong.data.spotReveal?.beforeGrid?.length === 9 &&
    wrong.data.spotReveal?.afterGrid?.length === 9 &&
    wrong.data.spotReveal?.changedCellId === state.current.changedCellId &&
    wrong.data.spotReveal?.selectedCellId === wrongCell.id);
  check('spot reveal before grid equals memorized grid',
    JSON.stringify(wrong.data.spotReveal.beforeGrid) === JSON.stringify(p.spot.grid));
  check('spot reveal changed cell differs shape+color', (() => {
    const b = wrong.data.spotReveal.beforeGrid.find((c) => c.id === wrong.data.spotReveal.changedCellId);
    const a = wrong.data.spotReveal.afterGrid.find((c) => c.id === wrong.data.spotReveal.changedCellId);
    return b.shape !== a.shape && b.color !== a.color;
  })());

  // two more wrong answers -> lives out, run finishes early
  const w2 = await answerCurrent(env, 'u-spot', start.data.runId, 'spot', { correct: false });
  eq('spot lives 2 -> 1', w2.data.lives, 1);
  const w3 = await answerCurrent(env, 'u-spot', start.data.runId, 'spot', { correct: false });
  eq('spot lives out finishes run', w3.data.finished, true);
  eq('spot lives 0', w3.data.lives, 0);
  eq('spot early finish answered 3', w3.data.summary.answered, 3);

  const full = await playFullRun(env, 'u-spot-full', 'spot');
  eq('spot full run correct 10', full.summary.correct, 10);
  eq('spot full run lives kept', full.summary.lives, 3);
  eq('spot_master badge earned', syncExpansionBadges(env.db, 'u-spot-full', env.now())
    .badges.find((b) => b.id === 'spot_master')?.earned, true);
  // grid ramp visible in state across a run is covered by unit test; check last round size via new run state progression
}

/* ============================ rewards: diminishing / weekend / caps ============================ */

console.log('rewards diminishing/weekend/caps');
{
  const xpSeq = [];
  const coinSeq = [];
  for (let i = 0; i < 7; i++) {
    const r = await playFullRun(env, 'u-diminish', 'science');
    xpSeq.push(r.summary.xpGranted);
    coinSeq.push(r.summary.coinsGranted);
  }
  eq('diminishing xp 60,60,60,30,30,30,12', xpSeq.join(','), '60,60,60,30,30,30,12');
  eq('per-mode daily coin cap 120 (40x3 then 0)', coinSeq.join(','), '40,40,40,0,0,0,0');

  const envSat = await makeApp(SAT);
  const satRun = await playFullRun(envSat, 'u-weekend', 'science');
  eq('weekend multiplier x2 before mode cap', satRun.summary.coinsGranted, 80);
  eq('weekend multiplier reported', satRun.summary.weekendMultiplier, 2);
  const satRun2 = await playFullRun(envSat, 'u-weekend', 'science');
  eq('weekend second run trimmed by 120 mode cap', satRun2.summary.coinsGranted, 40);

  // global 600 cap: prefill 590, run reward trimmed to 10
  grantEconomyReward(env.db, {
    uid: 'u-capped', coins: 590, xp: 0, source: 'test_prefill',
    idempotencyKey: 'test-prefill:u-capped', now: env.now(),
  });
  const cappedRun = await playFullRun(env, 'u-capped', 'listening');
  eq('global 600 cap trims run coins to 10', cappedRun.summary.coinsGranted, 10);
}

/* ============================ guild ============================ */

console.log('guild');
{
  const me0 = await call(env, 'GET', '/game/guild/me', 'u-leader');
  eq('guild me null before create', me0.data.guild, null);
  check('guild me shape', Array.isArray(me0.data.members) && Array.isArray(me0.data.missions) &&
    Array.isArray(me0.data.leaderboard) && me0.data.missions.length === 3);

  const badName = await call(env, 'POST', '/game/guild', 'u-leader', { name: 'x' });
  eq('guild name too short 400', badName.status, 400);
  const linkName = await call(env, 'POST', '/game/guild', 'u-leader', { name: 'ดู www.example.com' });
  eq('guild name with link 400', linkName.status, 400);

  const created = await call(env, 'POST', '/game/guild', 'u-leader', { name: 'ทีมดาวเหนือ' });
  eq('guild create ok', created.status, 200);
  check('guild code 6 chars', /^[A-Z0-9]{6}$/.test(created.data.guild.code), created.data.guild.code);
  eq('creator is leader', created.data.guild.isLeader, true);
  eq('memberCount 1', created.data.guild.memberCount, 1);
  const code = created.data.guild.code;

  const again = await call(env, 'POST', '/game/guild', 'u-leader', { name: 'กิลด์สอง' });
  eq('create second guild 409 (one guild per user)', again.status, 409);

  const wrongJoin = await call(env, 'POST', '/game/guild/join', 'u-member', { code: 'ZZZZZZ' });
  eq('join wrong code 404', wrongJoin.status, 404);
  const joined = await call(env, 'POST', '/game/guild/join', 'u-member', { code: code.toLowerCase() });
  eq('join ok (code case-insensitive)', joined.status, 200);
  eq('memberCount 2', joined.data.guild.memberCount, 2);
  eq('joiner not leader', joined.data.guild.isLeader, false);
  check('members list shape', joined.data.members.length === 2 &&
    joined.data.members.every((m) => 'name' in m && 'weeklyScore' in m && 'isLeader' in m));
  const joinAgain = await call(env, 'POST', '/game/guild/join', 'u-member', { code });
  eq('join while in guild 409', joinAgain.status, 409);

  // announcement: leader only
  const memberAnn = await call(env, 'POST', '/game/guild/announcement', 'u-member', { text: 'สวัสดี' });
  eq('announcement non-leader 403', memberAnn.status, 403);
  const longAnn = await call(env, 'POST', '/game/guild/announcement', 'u-leader', { text: 'ก'.repeat(201) });
  eq('announcement too long 400', longAnn.status, 400);
  const linkAnn = await call(env, 'POST', '/game/guild/announcement', 'u-leader', { text: 'เข้า https://example.com เลย' });
  eq('announcement link rejected 400', linkAnn.status, 400);
  const profaneAnn = await call(env, 'POST', '/game/guild/announcement', 'u-leader', { text: 'ไอ้เหี้ย' });
  eq('announcement profanity rejected 400', profaneAnn.status, 400);
  const ann = await call(env, 'POST', '/game/guild/announcement', 'u-leader', { text: 'สัปดาห์นี้ช่วยกันทำภารกิจกิลด์นะ' });
  eq('announcement leader ok', ann.status, 200);
  eq('announcement stored', ann.data.guild.announcement, 'สัปดาห์นี้ช่วยกันทำภารกิจกิลด์นะ');
  check('announcementAt set', typeof ann.data.guild.announcementAt === 'number');

  // guild mission progress hooks via recordGameEvent (all modes) + pretest
  recordGameEvent(env.db, { uid: 'u-member', eventId: 'test:guild:1', mode: 'science', correct: 8, answered: 10, score: 900, now: env.now() });
  recordGameEvent(env.db, { uid: 'u-leader', eventId: 'test:guild:2', mode: 'map', correct: 7, answered: 10, score: 700, now: env.now() });
  recordGameEvent(env.db, { uid: 'u-member', eventId: 'pretest:u-member:2026-12-21', mode: 'pretest', correct: 15, answered: 20, win: true, now: env.now() });
  // ineligible event must not count
  recordGameEvent(env.db, { uid: 'u-member', eventId: 'test:guild:flagged', mode: 'spot', correct: 10, answered: 10, eligible: false, now: env.now() });
  // replay same eventId must not double count
  recordGameEvent(env.db, { uid: 'u-member', eventId: 'test:guild:1', mode: 'science', correct: 8, answered: 10, score: 900, now: env.now() });

  const me = await call(env, 'GET', '/game/guild/me', 'u-leader');
  const mission = (id) => me.data.missions.find((m) => m.id === id);
  eq('guild correct progress 8+7+15', mission('guild_correct_200').progress, 30);
  eq('guild games progress (pretest excluded)', mission('guild_games_30').progress, 2);
  eq('guild pretest progress', mission('guild_pretest_10').progress, 1);
  check('guild leaderboard has guild with weekly score',
    me.data.leaderboard.some((g) => g.name === 'ทีมดาวเหนือ' && g.memberCount === 2 && g.weeklyScore >= 1600),
    JSON.stringify(me.data.leaderboard));
  check('member weeklyScore summed', me.data.members.every((m) => m.weeklyScore > 0));

  // modes4 finish also feeds guild (member plays science)
  const before = mission('guild_games_30').progress;
  await playFullRun(env, 'u-member', 'science');
  const me2 = await call(env, 'GET', '/game/guild/me', 'u-leader');
  eq('modes4 finish increments guild games', me2.data.missions.find((m) => m.id === 'guild_games_30').progress, before + 1);

  // claim before completion -> 409
  const earlyClaim = await call(env, 'POST', '/game/guild/missions/claim', 'u-leader', { missionId: 'guild_correct_200' });
  eq('claim incomplete mission 409', earlyClaim.status, 409);
  const badClaim = await call(env, 'POST', '/game/guild/missions/claim', 'u-leader', { missionId: 'nope' });
  eq('claim unknown mission 400', badClaim.status, 400);
  const noGuildClaim = await call(env, 'POST', '/game/guild/missions/claim', 'u-outsider', { missionId: 'guild_correct_200' });
  eq('claim without guild 409', noGuildClaim.status, 409);

  // top up collective progress, then claim once per member
  recordGuildProgress(env.db, 'u-member', 'correct', 500, 'test:topup:correct', env.now());
  const claim = await call(env, 'POST', '/game/guild/missions/claim', 'u-leader', { missionId: 'guild_correct_200' });
  eq('claim ok', claim.status, 200);
  eq('claim coinsGranted = reward 100', claim.data.coinsGranted, 100);
  eq('claim marks mission claimed', claim.data.missions.find((m) => m.id === 'guild_correct_200').claimed, true);
  const claimAgain = await call(env, 'POST', '/game/guild/missions/claim', 'u-leader', { missionId: 'guild_correct_200' });
  eq('claim twice same member/week 409', claimAgain.status, 409);
  const memberClaim = await call(env, 'POST', '/game/guild/missions/claim', 'u-member', { missionId: 'guild_correct_200' });
  eq('other member can claim same mission', memberClaim.data.coinsGranted, 100);

  // claim inside global 600 cap
  grantEconomyReward(env.db, {
    uid: 'u-member', coins: 550, xp: 0, source: 'test_prefill',
    idempotencyKey: 'test-prefill:u-member', now: env.now(),
  });
  recordGuildProgress(env.db, 'u-leader', 'games', 100, 'test:topup:games', env.now());
  const cappedClaim = await call(env, 'POST', '/game/guild/missions/claim', 'u-member', { missionId: 'guild_games_30' });
  eq('guild claim trimmed to 0 by 600 cap (40 run + 100 claim + 460 prefill = 600)', cappedClaim.data.coinsGranted, 0);

  // leave: leader transfer, then last member deletes guild
  const leaveLeader = await call(env, 'POST', '/game/guild/leave', 'u-leader', {});
  eq('leader leave ok, guild null for leaver', leaveLeader.data.guild, null);
  const meMember = await call(env, 'GET', '/game/guild/me', 'u-member');
  eq('leadership transferred to remaining member', meMember.data.guild.isLeader, true);
  const leaveAgain = await call(env, 'POST', '/game/guild/leave', 'u-leader', {});
  eq('leave without guild 409', leaveAgain.status, 409);
  await call(env, 'POST', '/game/guild/leave', 'u-member', {});
  const meAfter = await call(env, 'GET', '/game/guild/me', 'u-member');
  eq('guild gone after last member leaves', meAfter.data.guild, null);
  check('leaderboard no longer lists deleted guild',
    !meAfter.data.leaderboard.some((g) => g.name === 'ทีมดาวเหนือ'));
}

for (const s of servers) s.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
