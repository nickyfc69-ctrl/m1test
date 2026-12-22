/**
 * Integration tests for modes3 (Thai map / sentence ordering / pet /
 * monthly season), missions/badges hooks. Run with:
 *   npx tsx server/gameModes3.test.mjs
 * In-memory SQLite + fake requireVerifiedUser + fake clock + seeded RNG.
 * Correct answers are read from server DB state (never from prompts).
 * Clock starts Mon 2026-12-21 12:00 Bangkok; season tests use Nov/Dec.
 */
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import {
  registerGameModes3Routes,
  buildMapQuestion,
  mapInstanceIds,
  shuffledTokens,
  isSentenceOrderCorrect,
  sentencePoolForGrade,
  computeModes3Reward,
  applyModes3Diminishing,
  petStageForLevel,
  decayedHappiness,
  seasonKeyFor,
  addMonthsKey,
  seasonLabelTh,
  claimSeasonReward,
  seasonDto,
  petDto,
  SEASON_TOP_REWARDS,
} from './gameModes3.ts';
import { THAI_PROVINCES, THAI_REGIONS } from './thaiProvinces.ts';
import { SENTENCE_BANK } from './sentenceBank.ts';
import {
  missionProgress,
  grantEconomyReward,
  ensureEconomyWallet,
} from './economyRoutes.ts';
import { recordGameEvent, syncExpansionBadges } from './gameExpansion.ts';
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
    rng: mulberry32(7),
    checkGate: (principal) => gateBlockedFor.has(principal.id)
      ? { blocked: true, body: { ok: false, error: 'gate blocked', code: 'DAILY_PRETEST_REQUIRED' } }
      : { blocked: false },
  };
  registerGameModes3Routes(router, deps);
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
  const row = env.db.prepare('SELECT state_json FROM game_modes3_runs WHERE id = ?').get(runId);
  return JSON.parse(row.state_json);
}

/** Play a full run answering correctly (reading secrets from DB). */
async function playFullRun(env, uid, mode, { correctCount = 10, stepMs = 2000 } = {}) {
  const start = await call(env, 'POST', `/game/modes3/${mode}/start`, uid, {});
  if (start.status !== 200) return { start };
  const runId = start.data.runId;
  let prompt = start.data.prompt;
  let last = null;
  for (let i = 0; i < 10; i++) {
    const state = runState(env, runId);
    env.advance(stepMs);
    let body;
    if (mode === 'map') {
      const correctIdx = state.current.correctIndex;
      const wrongIdx = (correctIdx + 1) % state.current.choices.length;
      body = { index: prompt.index, choice: i < correctCount ? correctIdx : wrongIdx };
    } else {
      const tokens = [...state.current.tokens];
      if (i >= correctCount) tokens.reverse();
      body = { index: prompt.index, tokens };
    }
    last = await call(env, 'POST', `/game/modes3/${mode}/${runId}/answer`, uid, body);
    if (last.data.finished) break;
    prompt = last.data.nextPrompt;
  }
  return { start, runId, last };
}

/* ============================ pure / data ============================ */

console.log('== data ==');
eq('77 provinces', THAI_PROVINCES.length, 77);
eq('6 regions', THAI_REGIONS.length, 6);
for (const region of THAI_REGIONS) {
  check(`region ${region} nonempty`, THAI_PROVINCES.some((p) => p.region === region));
}
{
  const names = new Set(THAI_PROVINCES.map((p) => p.name));
  eq('province names unique', names.size, 77);
  let neighborOk = true;
  let factLeak = 0;
  for (const p of THAI_PROVINCES) {
    if (!p.neighbors.length) neighborOk = false;
    for (const n of p.neighbors) if (!names.has(n) || n === p.name) neighborOk = false;
    if (p.fact.includes(p.name)) factLeak++;
  }
  check('all neighbors valid', neighborOk);
  eq('fact never contains own province name', factLeak, 0);
}
eq('map instances 231', mapInstanceIds().length, 231);
check('sentence bank >= 120', SENTENCE_BANK.length >= 120, `got ${SENTENCE_BANK.length}`);
{
  const ids = new Set(SENTENCE_BANK.map((s) => s.id));
  eq('sentence ids unique', ids.size, SENTENCE_BANK.length);
  let ok = true;
  for (const s of SENTENCE_BANK) {
    if (s.tokens.length < 5 || s.tokens.length > 9) ok = false;
    if (new Set(s.tokens).size !== s.tokens.length) ok = false;
  }
  check('sentence tokens 5-9 unique', ok);
  check('thai sentences >= 60', SENTENCE_BANK.filter((s) => s.lang === 'th').length >= 60);
  check('english sentences >= 60', SENTENCE_BANK.filter((s) => s.lang === 'en').length >= 60);
}
check('P4 pool only P4', sentencePoolForGrade('P4').every((s) => s.grade === 'P4'));
check('P6 pool all', sentencePoolForGrade('P6').length === SENTENCE_BANK.length);

console.log('== map question builder ==');
{
  const rng = mulberry32(1);
  let ok = true;
  for (const id of mapInstanceIds()) {
    const q = buildMapQuestion(id, rng);
    if (!q || q.choices.length !== 4 || new Set(q.choices).size !== 4) { ok = false; break; }
    if (q.correctIndex < 0 || q.correctIndex > 3) { ok = false; break; }
    if (q.type === 'region' && q.mapRegion !== null) { ok = false; break; }
    if (q.type !== 'region' && !q.mapRegion) { ok = false; break; }
  }
  check('all 231 instances build 4 unique choices, region type hides map highlight', ok);
  const regionQ = buildMapQuestion('เชียงใหม่:region', mulberry32(2));
  eq('Chiang Mai region answer', regionQ.choices[regionQ.correctIndex], 'ภาคเหนือ');
  const neighborQ = buildMapQuestion('ภูเก็ต:neighbor', mulberry32(3));
  eq('Phuket neighbor answer', neighborQ.choices[neighborQ.correctIndex], 'พังงา');
  eq('invalid instance null', buildMapQuestion('ไม่มี:region', rng), null);
}

console.log('== sentence helpers ==');
{
  const tokens = ['ฉัน', 'ไป', 'โรงเรียน', 'ทุก', 'วัน'];
  const shuffled = shuffledTokens(tokens, mulberry32(5));
  check('shuffled is permutation', [...shuffled].sort().join() === [...tokens].sort().join());
  check('shuffled differs from correct', shuffled.some((t, i) => t !== tokens[i]));
  check('correct order accepted', isSentenceOrderCorrect(tokens, [...tokens]));
  check('wrong order rejected', !isSentenceOrderCorrect(tokens, [...tokens].reverse()));
  check('non-array rejected', !isSentenceOrderCorrect(tokens, 'ฉันไปโรงเรียน'));
}

console.log('== reward math ==');
{
  const full = computeModes3Reward('map', { correct: 10, answered: 10, maxStreak: 10, flagged: 0, durationSec: 60, finishedAllRounds: true });
  eq('perfect run coins capped 40', full.coins, 40);
  eq('perfect run xp capped 60', full.xp, 60);
  check('perfect eligible', full.eligible);
  const few = computeModes3Reward('sentence', { correct: 2, answered: 10, maxStreak: 2, flagged: 0, durationSec: 60, finishedAllRounds: true });
  check('correct<3 ineligible', !few.eligible);
  const flagged = computeModes3Reward('map', { correct: 10, answered: 10, maxStreak: 10, flagged: 3, durationSec: 60, finishedAllRounds: true });
  check('flagged>=3 ineligible', !flagged.eligible);
  eq('diminishing run1 full', applyModes3Diminishing('map', 40, 60, 0).coins, 40);
  eq('diminishing run5 half', applyModes3Diminishing('map', 40, 60, 4).coins, 20);
  eq('diminishing run8 flat', applyModes3Diminishing('map', 40, 60, 7).coins, 8);
}

console.log('== pet / season pure ==');
eq('stage lv1', petStageForLevel(1).stage, 1);
eq('stage lv3', petStageForLevel(3).stage, 2);
eq('stage lv5', petStageForLevel(5).stage, 3);
eq('stage lv7', petStageForLevel(7).stage, 4);
eq('stage lv10', petStageForLevel(10).stage, 5);
eq('stage lv99', petStageForLevel(99).stage, 5);
eq('decay 4h = -2', decayedHappiness(70, 0, 4 * 3600e3), 68);
eq('decay floor 0', decayedHappiness(5, 0, 100 * 3600e3), 0);
eq('season key Dec', seasonKeyFor(MON), '2026-12');
eq('addMonths prev', addMonthsKey('2026-12', -1), '2026-11');
eq('addMonths year wrap', addMonthsKey('2026-01', -1), '2025-12');
check('season label Thai BE', seasonLabelTh('2026-12').includes('ธันวาคม') && seasonLabelTh('2026-12').includes('2569'));
eq('season rewards 10 tiers', SEASON_TOP_REWARDS.length, 10);

/* ============================ HTTP flows ============================ */

const env = await makeApp(MON);

console.log('== me / rules ==');
{
  const me = await call(env, 'GET', '/game/modes3/me', 'u1');
  eq('me 200', me.status, 200);
  eq('map pool 231', me.data.rules.map.poolSize, 231);
  eq('province count 77', me.data.rules.map.provinceCount, 77);
  check('sentence pool >=120', me.data.rules.sentence.poolSize >= 120);
  eq('pet default happiness 70', me.data.pet.happiness, 70);
  eq('pet stage 1 at lv1', me.data.pet.stage, 1);
  eq('season current Dec', me.data.season.seasonKey, '2026-12');
}

console.log('== map run full correct ==');
{
  const { start, last } = await playFullRun(env, 'map1', 'map');
  eq('start 200', start.status, 200);
  check('prompt has no correctIndex leak', !('correctIndex' in start.data.prompt));
  check('prompt choices 4', start.data.prompt.choices.length === 4);
  eq('finished', last.data.finished, true);
  eq('correct 10', last.data.summary.correct, 10);
  check('coins granted >0 <=40', last.data.summary.coinsGranted > 0 && last.data.summary.coinsGranted <= 40);
  check('xp granted >0 <=60', last.data.summary.xpGranted > 0 && last.data.summary.xpGranted <= 60);
  // idempotent finish replay
  const replay = await call(env, 'POST', `/game/modes3/map/${last.data.summary.runId}/finish`, 'map1', {});
  eq('finish replay same coins', replay.data.summary.coinsGranted, last.data.summary.coinsGranted);
  const ledger = env.db.prepare(
    "SELECT COUNT(*) AS n FROM economy_ledger WHERE uid='map1' AND source='arena_map'"
  ).get();
  eq('one ledger row', ledger.n, 1);
  const event = env.db.prepare("SELECT * FROM game_events WHERE uid='map1' AND mode='map'").get();
  check('game event recorded win', !!event && event.win === 1 && event.score_points > 0);
}

console.log('== sentence run + hint ==');
{
  const start = await call(env, 'POST', '/game/modes3/sentence/start', 'sen1', {});
  eq('sentence start 200', start.status, 200);
  const runId = start.data.runId;
  check('chips present, tokens not leaked as ordered list', Array.isArray(start.data.prompt.chips));
  const state0 = runState(env, runId);
  check('chips shuffled vs secret order', start.data.prompt.chips.some((t, i) => t !== state0.current.tokens[i]));
  env.advance(2000);
  const hint = await call(env, 'POST', `/game/modes3/sentence/${runId}/hint`, 'sen1', {});
  eq('hint 200', hint.status, 200);
  eq('hint first token correct', hint.data.firstToken, state0.current.tokens[0]);
  check('hint costs time', hint.data.prompt.timeLeftSec <= 30 - 2 - 5 + 1);
  const hint2 = await call(env, 'POST', `/game/modes3/sentence/${runId}/hint`, 'sen1', {});
  eq('second hint 409', hint2.status, 409);
  // answer remaining correctly
  let prompt = start.data.prompt;
  let last = null;
  for (let i = 0; i < 10; i++) {
    const state = runState(env, runId);
    env.advance(2000);
    last = await call(env, 'POST', `/game/modes3/sentence/${runId}/answer`, 'sen1',
      { index: prompt.index, tokens: [...state.current.tokens] });
    if (last.data.finished) break;
    prompt = last.data.nextPrompt;
  }
  eq('sentence correct 10', last.data.summary.correct, 10);
  check('sentence coins >0', last.data.summary.coinsGranted > 0);
}

console.log('== anti-cheat: flag / duplicate / timeout / gate ==');
{
  const start = await call(env, 'POST', '/game/modes3/map/start', 'cheat1', {});
  const runId = start.data.runId;
  const state = runState(env, runId);
  // instant answer (<300ms) flagged + wrong even if choice correct
  const fast = await call(env, 'POST', `/game/modes3/map/${runId}/answer`, 'cheat1',
    { index: 0, choice: state.current.correctIndex });
  eq('fast answer flagged', fast.data.flagged, true);
  eq('fast answer counted wrong', fast.data.correct, false);
  // duplicate index rejected
  const dup = await call(env, 'POST', `/game/modes3/map/${runId}/answer`, 'cheat1',
    { index: 0, choice: 0 });
  eq('duplicate index 409', dup.status, 409);
  // timeout: advance past 20s+grace
  env.advance(23000);
  const state2 = runState(env, runId);
  const slow = await call(env, 'POST', `/game/modes3/map/${runId}/answer`, 'cheat1',
    { index: 1, choice: state2.current.correctIndex });
  eq('timeout flagged as timeout', slow.data.timeout, true);
  eq('timeout counted wrong', slow.data.correct, false);
  // other user cannot touch run
  const other = await call(env, 'POST', `/game/modes3/map/${runId}/answer`, 'someone-else',
    { index: 2, choice: 0 });
  eq('foreign run 404', other.status, 404);
  // gate blocks start
  env.gateBlockedFor.add('gated1');
  const gated = await call(env, 'POST', '/game/modes3/map/start', 'gated1', {});
  eq('gate blocks start 403', gated.status, 403);
  const gatedSen = await call(env, 'POST', '/game/modes3/sentence/start', 'gated1', {});
  eq('gate blocks sentence 403', gatedSen.status, 403);
}

console.log('== no-repeat seen tracking ==');
{
  const seenBefore = env.db.prepare(
    "SELECT COUNT(*) AS n FROM practice_seen_questions WHERE uid='map1' AND mode='thai_map'"
  ).get().n;
  eq('10 map instances marked seen', seenBefore, 10);
  const { runId } = await playFullRun(env, 'map1', 'map');
  const state = runState(env, runId);
  eq('run used 10 unique instances', new Set(state.usedIds).size, 10);
  const seenAfter = env.db.prepare(
    "SELECT COUNT(*) AS n FROM practice_seen_questions WHERE uid='map1' AND mode='thai_map'"
  ).get().n;
  eq('20 seen after second run (no repeats)', seenAfter, 20);
}

console.log('== missions + badges hooks ==');
{
  const dateKey = '2026-12-21';
  const progress = missionProgress(env.db, 'map1', dateKey);
  check('missions soloRuns counts map runs', progress.soloRuns >= 2, JSON.stringify(progress));
  check('missions correct counts map correct', progress.correct >= 20);
  check('missions distinctModes includes map', progress.distinctModes >= 1);
  const badges = syncExpansionBadges(env.db, 'map1', env.now());
  const mapBadge = badges.badges.find((b) => b.id === 'first-win-map');
  check('first-win-map badge earned', mapBadge?.earned === true);
  const senBadges = syncExpansionBadges(env.db, 'sen1', env.now());
  check('first-win-sentence badge earned', senBadges.badges.find((b) => b.id === 'first-win-sentence')?.earned === true);
}

console.log('== pet care ==');
{
  const me = await call(env, 'GET', '/game/modes3/me', 'pet1');
  eq('pet feed left 3', me.data.pet.feedLeftToday, 3);
  const feed = await call(env, 'POST', '/game/pet/feed', 'pet1', {});
  eq('feed 200', feed.status, 200);
  eq('feed happiness +20', feed.data.pet.happiness, 90);
  eq('feed xp 5', feed.data.xpGranted, 5);
  await call(env, 'POST', '/game/pet/feed', 'pet1', {});
  await call(env, 'POST', '/game/pet/feed', 'pet1', {});
  const feed4 = await call(env, 'POST', '/game/pet/feed', 'pet1', {});
  eq('4th feed quota 409', feed4.status, 409);
  for (let i = 0; i < 5; i++) await call(env, 'POST', '/game/pet/play', 'pet1', {});
  const play6 = await call(env, 'POST', '/game/pet/play', 'pet1', {});
  eq('6th play quota 409', play6.status, 409);
  const rename = await call(env, 'POST', '/game/pet/rename', 'pet1', { name: 'เจ้าอ้วน' });
  eq('rename ok', rename.data.pet.name, 'เจ้าอ้วน');
  // equip unowned accessory rejected
  const equipBad = await call(env, 'POST', '/game/pet/equip', 'pet1', { accessoryId: 'scholar_cap' });
  eq('equip unowned 403', equipBad.status, 403);
  const equipInvalid = await call(env, 'POST', '/game/pet/equip', 'pet1', { accessoryId: 'nope' });
  eq('equip invalid 400', equipInvalid.status, 400);
  // grant ownership directly then equip
  env.db.prepare(
    "INSERT INTO economy_inventory (uid, item_type, item_id, qty, equipped) VALUES ('pet1','accessory','scholar_cap',1,0)"
  ).run();
  const equip = await call(env, 'POST', '/game/pet/equip', 'pet1', { accessoryId: 'scholar_cap' });
  eq('equip owned ok', equip.data.pet.equippedAccessory, 'scholar_cap');
  const unequip = await call(env, 'POST', '/game/pet/equip', 'pet1', { accessoryId: null });
  eq('unequip ok', unequip.data.pet.equippedAccessory, null);
  // decay: advance 10 hours, happiness drops 5 (was capped 100)
  env.advance(10 * 3600e3);
  const me2 = await call(env, 'GET', '/game/modes3/me', 'pet1');
  eq('happiness decayed -5 after 10h', me2.data.pet.happiness, 95);
  // evolution by level: give XP to reach level 5 (600 xp)
  grantEconomyReward(env.db, {
    uid: 'pet1', coins: 0, xp: 600, source: 'test', idempotencyKey: 'test-xp-pet1',
    now: env.now(), countTowardDailyCap: false,
  });
  const dto = petDto(env.db, 'pet1', env.now());
  check('level >=5', dto.level >= 5, `level=${dto.level}`);
  eq('stage 3 at level 5+', dto.stage, 3);
  // next day care counters reset
  env.setClock(Date.UTC(2026, 11, 22, 5, 0, 0));
  const me3 = await call(env, 'GET', '/game/modes3/me', 'pet1');
  eq('feed reset next day', me3.data.pet.feedLeftToday, 3);
}

console.log('== season ==');
{
  const senv = await makeApp(Date.UTC(2026, 11, 5, 5, 0, 0)); // 5 Dec 2026 Bangkok
  // November events for 12 players with descending scores
  const nov = Date.UTC(2026, 10, 15, 5, 0, 0);
  for (let i = 1; i <= 12; i++) {
    recordGameEvent(senv.db, {
      uid: `season-u${i}`, eventId: `nov-${i}`, mode: 'map',
      correct: 10, answered: 10, score: (13 - i) * 100, scorePoints: (13 - i) * 100,
      displayName: `ผู้เล่น${i}`, now: nov,
    });
  }
  // December event
  recordGameEvent(senv.db, {
    uid: 'season-u1', eventId: 'dec-1', mode: 'sentence',
    correct: 8, answered: 10, score: 900, scorePoints: 900, displayName: 'ผู้เล่น1', now: senv.now(),
  });
  const dto = seasonDto(senv.db, 'season-u1', senv.now());
  eq('current season Dec', dto.seasonKey, '2026-12');
  eq('my Dec score 900', dto.myScore, 900);
  eq('previous Nov rank 1', dto.previous.myRank, 1);
  eq('previous claimable', dto.previous.claimable, true);
  eq('previous reward 300', dto.previous.reward, 300);
  check('archive has Nov', dto.archive.some((a) => a.seasonKey === '2026-11'));
  check('archive badge earned', dto.archive.find((a) => a.seasonKey === '2026-11')?.badgeEarned === true);
  const badge = senv.db.prepare(
    "SELECT badge_id FROM economy_badges WHERE uid='season-u1' AND badge_id='season-top10'"
  ).get();
  check('season-top10 badge granted', !!badge);

  const claim = await call(senv, 'POST', '/game/season/claim', 'season-u1', { seasonKey: '2026-11' });
  eq('claim 200', claim.status, 200);
  eq('claim granted 300', claim.data.grantedCoins, 300);
  const claimAgain = await call(senv, 'POST', '/game/season/claim', 'season-u1', { seasonKey: '2026-11' });
  eq('claim replay no double pay', claimAgain.data.grantedCoins, 300);
  eq('claim replay flag', claimAgain.data.replayed, true);
  const wallet = ensureEconomyWallet(senv.db, 'season-u1', senv.now());
  // welcome 90 + first-win-map 30 + first-win-sentence 30 + season claim 300
eq('wallet coins = 90 welcome + 60 badges + 300 claim', wallet.coins, 450);
  // rank 11 not claimable
  const claim11 = await call(senv, 'POST', '/game/season/claim', 'season-u11', { seasonKey: '2026-11' });
  eq('rank11 claim 409', claim11.status, 409);
  // expired season
  const expired = claimSeasonReward(senv.db, 'season-u1', '2026-10', senv.now());
  eq('expired season code', expired.ok ? 'ok' : expired.code, 'SEASON_CLAIM_EXPIRED');
  // current season not claimable yet
  const early = claimSeasonReward(senv.db, 'season-u1', '2026-12', senv.now());
  eq('current season code', early.ok ? 'ok' : early.code, 'SEASON_NOT_CLAIMABLE');
  // cap: fill daily coins then claim rank2 -> trimmed inside 600 cap
  grantEconomyReward(senv.db, {
    uid: 'season-u2', coins: 500, xp: 0, source: 'test', idempotencyKey: 'fill-u2', now: senv.now(),
  });
  const claim2 = await call(senv, 'POST', '/game/season/claim', 'season-u2', { seasonKey: '2026-11' });
  eq('claim trimmed by daily cap to 100', claim2.data.grantedCoins, 100);
}

console.log('== weekend multiplier + per-mode cap ==');
{
  const wenv = await makeApp(SAT);
  const { last } = await playFullRun(wenv, 'wk1', 'map');
  eq('weekend multiplier 2', last.data.summary.weekendMultiplier, 2);
  check('weekend coins doubled but <=80', last.data.summary.coinsGranted > 40 && last.data.summary.coinsGranted <= 80,
    `coins=${last.data.summary.coinsGranted}`);
  // grind runs until per-mode daily cap 120 reached
  let total = last.data.summary.coinsGranted;
  for (let r = 0; r < 8 && total < 120; r++) {
    const run = await playFullRun(wenv, 'wk1', 'map');
    total += run.last.data.summary.coinsGranted;
  }
  check('per-mode daily cap 120 respected', total <= 120, `total=${total}`);
}

for (const s of servers) s.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
