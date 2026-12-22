/**
 * Integration tests for game expansion (missions counting, badges,
 * weekly leaderboard, friend challenges). Run with:
 *   npx tsx server/gameExpansion.test.mjs
 * In-memory SQLite + fake requireVerifiedUser + fake clock.
 * Seeded questions always have correct_index 0.
 * Fake clock starts Mon 2026-12-21 12:00 Asia/Bangkok.
 */
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import {
  registerGameExpansionRoutes,
  recordGameEvent,
  claimWeeklyRewardForWeek,
  weekKeyFor,
} from './gameExpansion.ts';
import {
  registerEconomyRoutes,
  grantEconomyReward,
  missionProgress,
  bangkokDateKey,
} from './economyRoutes.ts';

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

const MON = Date.UTC(2026, 11, 21, 5, 0, 0); // Mon 2026-12-21 12:00 Bangkok
const servers = [];

function makeApp() {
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
    CREATE TABLE arena_runs (
      id TEXT PRIMARY KEY, uid TEXT NOT NULL, mode TEXT NOT NULL, status TEXT NOT NULL,
      state_json TEXT NOT NULL DEFAULT '{}', summary_json TEXT, finished_at INTEGER
    );
    CREATE TABLE bomb_runs (
      id TEXT PRIMARY KEY, uid TEXT NOT NULL, status TEXT NOT NULL,
      defused INTEGER NOT NULL DEFAULT 0, attempted INTEGER NOT NULL DEFAULT 0,
      waves_cleared INTEGER NOT NULL DEFAULT 0, flagged_count INTEGER NOT NULL DEFAULT 0,
      finished_at INTEGER
    );
    CREATE TABLE daily_pretest_status (
      uid TEXT NOT NULL, date_key TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
      best_score INTEGER NOT NULL DEFAULT 0, last_score INTEGER, passed_at INTEGER,
      last_question_ids_json TEXT NOT NULL DEFAULT '[]', updated_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (uid, date_key)
    );
    CREATE TABLE secure_exam_sessions (
      id TEXT PRIMARY KEY, owner_user_id TEXT NOT NULL, status TEXT NOT NULL,
      score INTEGER NOT NULL DEFAULT 0, total_questions INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT
    );
  `);
  const insert = db.prepare(
    `INSERT INTO protected_questions
     (id, subject, question_text, choices_json, correct_index, illustration_type)
     VALUES (?, ?, ?, ?, 0, 'none')`
  );
  for (const subject of ['math', 'science', 'english', 'thai', 'social', 'aptitude']) {
    for (let i = 0; i < 40; i++) {
      insert.run(
        `${subject}-${i}`,
        subject,
        `คำถาม ${subject} ข้อที่ ${i}`,
        JSON.stringify([`ถูก-${i}`, `ลวงก-${i}`, `ลวงข-${i}`, `ลวงค-${i}`])
      );
    }
  }

  let clock = MON;
  const gateBlockedFor = new Set();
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
        role: 'STUDENT',
        status: req.headers['x-test-status'] || 'ACTIVE',
        displayName: req.headers['x-test-name'] || uid,
      };
      return next();
    },
    logAudit: () => {},
    getClientIp: () => '127.0.0.1',
    nowFn: () => clock,
    checkGate: (principal) =>
      gateBlockedFor.has(principal.id)
        ? { blocked: true, body: { ok: false, error: 'gate', code: 'DAILY_PRETEST_REQUIRED' } }
        : { blocked: false },
  };
  registerEconomyRoutes(router, deps);
  registerGameExpansionRoutes(router, deps);
  app.use('/api', router);
  const server = app.listen(0);
  servers.push(server);
  const base = `http://127.0.0.1:${server.address().port}/api`;

  async function call(method, path, uid, body, headers = {}) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(uid ? { 'x-test-uid': uid } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  }
  return {
    db,
    call,
    gateBlockedFor,
    now: () => clock,
    advance: (ms) => {
      clock += ms;
    },
    setClock: (ms) => {
      clock = ms;
    },
  };
}

try {
  const env = makeApp();
  const { db, call } = env;
  eq('weekKey Monday', weekKeyFor(MON), '2026-12-21');
  eq('weekKey Sunday same week', weekKeyFor(Date.UTC(2026, 11, 27, 5)), '2026-12-21');
  eq('bangkok date', bangkokDateKey(MON), '2026-12-21');

  console.log('auth');
  let r = await call('GET', '/game/expansion/me', null);
  eq('no auth 401', r.status, 401);
  r = await call('GET', '/game/expansion/me', 'u-susp', undefined, { 'x-test-status': 'SUSPENDED' });
  eq('suspended 403', r.status, 403);

  console.log('missions count solo runs + pretest pass + exam submit');
  const now = env.now();
  db.prepare(
    `INSERT INTO arena_runs (id, uid, mode, status, state_json, summary_json, finished_at)
     VALUES ('a1', 'u-mission', 'boss', 'finished', ?, ?, ?)`
  ).run(JSON.stringify({ flagged: 0 }), JSON.stringify({ correct: 6, answered: 10, victory: false }), now);
  // Flagged run must not count.
  db.prepare(
    `INSERT INTO arena_runs (id, uid, mode, status, state_json, summary_json, finished_at)
     VALUES ('a2', 'u-mission', 'blitz', 'finished', ?, ?, ?)`
  ).run(JSON.stringify({ flagged: 5 }), JSON.stringify({ correct: 9, answered: 12 }), now);
  db.prepare(
    `INSERT INTO bomb_runs (id, uid, status, defused, attempted, waves_cleared, flagged_count, finished_at)
     VALUES ('b1', 'u-mission', 'finished', 5, 8, 1, 0, ?)`
  ).run(now);
  db.prepare(
    `INSERT INTO daily_pretest_status (uid, date_key, attempts, best_score, passed_at)
     VALUES ('u-mission', '2026-12-21', 1, 16, ?)`
  ).run(now);
  db.prepare(
    `INSERT INTO secure_exam_sessions (id, owner_user_id, status, score, total_questions, completed_at)
     VALUES ('e1', 'u-mission', 'completed', 8, 10, ?)`
  ).run(new Date(now).toISOString());

  const progress = missionProgress(db, 'u-mission', '2026-12-21');
  eq('matches = boss+bomb+pretest+exam', progress.matches, 4);
  eq('soloRuns = boss+bomb', progress.soloRuns, 2);
  eq('correct = 6+5+16+8 (flagged excluded)', progress.correct, 35);
  eq('pretestPass', progress.pretestPass, 1);
  eq('examSubmits', progress.examSubmits, 1);
  eq('distinctModes', progress.distinctModes, 4);

  r = await call('GET', '/game/expansion/me', 'u-mission');
  eq('me ok', r.json.ok, true);
  const mission = (id) => r.json.missions.find((m) => m.id === id);
  eq('play3 claimable via solo+pretest+exam', mission('play3').claimable, true);
  eq('solo1 claimable', mission('solo1').claimable, true);
  eq('pretest1 claimable', mission('pretest1').claimable, true);
  eq('exam1 claimable', mission('exam1').claimable, true);
  eq('modes3 claimable', mission('modes3').claimable, true);
  eq('correct25 claimable', mission('correct25').claimable, true);
  check('badges shape', r.json.badges.length === 14 && r.json.badges.every((b) => 'earned' in b && 'reward' in b));
  check('weekly shape', r.json.weekly.weekKey === '2026-12-21' && Array.isArray(r.json.weekly.top));
  check('challenges shape', Array.isArray(r.json.challenges));

  // Economy claim endpoint uses the real clock; mirror today's solo run
  // at real now so the claim path (not just progress) is exercised.
  db.prepare(
    `INSERT INTO arena_runs (id, uid, mode, status, state_json, summary_json, finished_at)
     VALUES ('a1-real', 'u-mission', 'boss', 'finished', ?, ?, ?)`
  ).run(JSON.stringify({ flagged: 0 }), JSON.stringify({ correct: 6, answered: 10 }), Date.now());
  r = await call('POST', '/economy/missions/solo1/claim', 'u-mission', { idempotencyKey: 'claim-solo1-01' });
  eq('solo1 claim reward', r.json.reward, 30);
  r = await call('POST', '/economy/missions/solo1/claim', 'u-mission', { idempotencyKey: 'claim-solo1-02' });
  eq('solo1 claim replay no double', r.json.replayed, true);
  eq('wallet 90 + first-win-bomb badge 30 + solo1 30', r.json.wallet.coins, 150);

  console.log('badges: first win each mode, streak, correct tiers, perfects');
  for (let i = 0; i < 7; i++) {
    const dateKey = `2026-12-${15 + i}`;
    db.prepare(
      `INSERT OR REPLACE INTO daily_pretest_status (uid, date_key, attempts, best_score, passed_at)
       VALUES ('u-badge', ?, 1, 15, ?)`
    ).run(dateKey, now);
  }
  const rec = (input) => recordGameEvent(db, { now: env.now(), ...input });
  rec({ uid: 'u-badge', eventId: 't-pvp', mode: 'pvp', correct: 10, answered: 10, score: 1400, win: true });
  rec({ uid: 'u-badge', eventId: 't-bomb', mode: 'bomb', correct: 5, answered: 8, wavesCleared: 1 });
  rec({ uid: 'u-badge', eventId: 't-boss', mode: 'boss', correct: 10, answered: 12, win: true });
  rec({ uid: 'u-badge', eventId: 't-blitz', mode: 'blitz', correct: 8, answered: 15 });
  rec({ uid: 'u-badge', eventId: 't-tower', mode: 'tower', correct: 20, answered: 23, floorsCleared: 20 });
  rec({ uid: 'u-badge', eventId: 't-match', mode: 'match', correct: 12, answered: 12, pairsMatched: 12, wavesCleared: 2, mismatches: 0, score: 600 });
  rec({ uid: 'u-badge', eventId: 't-bomb-perfect', mode: 'bomb', correct: 10, answered: 10, wavesCleared: 2, perfect: true });
  const dup = rec({ uid: 'u-badge', eventId: 't-boss', mode: 'boss', correct: 10, answered: 12, win: true });
  eq('record idempotent', dup.recorded, false);

  r = await call('GET', '/game/expansion/me', 'u-badge');
  const badge = (id) => r.json.badges.find((b) => b.id === id);
  for (const id of [
    'first-win', 'first-win-bomb', 'first-win-boss', 'first-win-blitz',
    'first-win-tower', 'first-win-match', 'pretest-streak-7', 'correct-100',
    'perfect-bomb', 'tower-floor-20', 'match-perfect',
  ]) {
    eq(`badge earned ${id}`, badge(id).earned, true);
    check(`badge earnedAt ${id}`, typeof badge(id).earnedAt === 'number');
  }
  eq('correct-500 not yet', badge('correct-500').earned, false);
  eq('wins-10 not yet', badge('wins-10').earned, false);
  // Total badge rewards 610 > 600 daily cap: remainder stays pending today.
  const grantedToday = r.json.badges.reduce((s, b) => s + b.rewardGranted, 0);
  eq('badge rewards capped at 600 today', grantedToday, 600);
  eq('wallet 90 welcome + 600 capped', r.json.wallet.coins, 690);
  const coinsBefore = r.json.wallet.coins;
  r = await call('GET', '/game/expansion/me', 'u-badge');
  eq('badge sync idempotent same day', r.json.wallet.coins, coinsBefore);

  // PvP 10 wins badge on a fresh user.
  for (let i = 0; i < 10; i++) {
    rec({ uid: 'u-pvp10', eventId: `t-pvp10-${i}`, mode: 'pvp', correct: 6, answered: 10, score: 800, win: true });
  }
  r = await call('GET', '/game/expansion/me', 'u-pvp10');
  eq('wins-10 earned', r.json.badges.find((b) => b.id === 'wins-10').earned, true);
  eq('first-win + wins-10 rewards 50+100', r.json.wallet.coins, 90 + 150);

  console.log('weekly leaderboard: previous week top3 claim, expiry, cap');
  const prevWeekNow = Date.UTC(2026, 11, 18, 5, 0, 0); // Fri of previous week
  const seedWeekly = (uid, score, at, eventId) =>
    recordGameEvent(db, {
      uid, eventId, mode: 'pvp', correct: 10, answered: 10, score, win: false,
      displayName: `ชื่อ-${uid}`, now: at,
    });
  seedWeekly('u-w1', 1400, prevWeekNow, 'w-prev-1');
  seedWeekly('u-w2', 1200, prevWeekNow, 'w-prev-2');
  seedWeekly('u-w3', 1000, prevWeekNow, 'w-prev-3');
  seedWeekly('u-w4', 500, prevWeekNow, 'w-prev-4');
  seedWeekly('u-w2', 300, env.now(), 'w-cur-2');
  seedWeekly('u-old', 1000, Date.UTC(2026, 11, 10, 5), 'w-old-1'); // week of Dec 7

  r = await call('GET', '/game/expansion/me', 'u-w1');
  eq('weekly previous rank1', r.json.weekly.previous.myRank, 1);
  eq('weekly previous claimable', r.json.weekly.previous.claimable, true);
  eq('weekly previous reward', r.json.weekly.previous.reward, 150);
  eq('weekly current myScore 0', r.json.weekly.myScore, 0);
  eq('weekly current myRank null', r.json.weekly.myRank, null);
  r = await call('GET', '/game/expansion/me', 'u-w2');
  eq('weekly current myScore 300', r.json.weekly.myScore, 300);
  check('weekly top carries display name', r.json.weekly.top.some((t) => t.uid === 'u-w2' && t.name === 'ชื่อ-u-w2'));

  r = await call('POST', '/game/expansion/weekly/claim', 'u-w1', {});
  eq('weekly claim granted 150', r.json.grantedCoins, 150);
  eq('weekly claim wallet 90+150', r.json.wallet.coins, 240);
  r = await call('POST', '/game/expansion/weekly/claim', 'u-w1', {});
  eq('weekly claim replay', r.json.replayed, true);
  eq('weekly claim no double', r.json.wallet.coins, 240);
  eq('weekly previous claimed', r.json.weekly.previous.claimed, true);
  eq('weekly previous not claimable after claim', r.json.weekly.previous.claimable, false);

  r = await call('POST', '/game/expansion/weekly/claim', 'u-w4', {});
  eq('rank4 claim 409', r.status, 409);
  eq('rank4 code', r.json.code, 'WEEKLY_NOT_CLAIMABLE');

  const expired = claimWeeklyRewardForWeek(db, 'u-old', '2026-12-07', env.now());
  eq('two-weeks-ago claim expired', expired.ok, false);
  eq('expired code', expired.code, 'WEEKLY_CLAIM_EXPIRED');

  // Claim inside daily cap: fill u-w3 cap first, then claim rank3 (60).
  grantEconomyReward(db, {
    uid: 'u-w3', coins: 600, xp: 0, source: 'test', idempotencyKey: 'fill-cap-w3', now: env.now(),
  });
  r = await call('POST', '/game/expansion/weekly/claim', 'u-w3', {});
  eq('weekly claim capped to 0', r.json.grantedCoins, 0);
  eq('weekly claim still marked claimed', r.json.weekly.previous.claimed, true);

  console.log('friend challenge: flow, secret scores, flag, duplicate, rewards');
  r = await call('POST', '/game/challenges', 'u-c1', { subject: 'nope' });
  eq('invalid subject 400', r.status, 400);
  env.gateBlockedFor.add('u-gated');
  r = await call('POST', '/game/challenges', 'u-gated', {});
  eq('gate blocks create 403', r.status, 403);
  env.gateBlockedFor.delete('u-gated');

  r = await call('POST', '/game/challenges', 'u-c1', { subject: 'math' }, { 'x-test-name': 'Creator' });
  eq('create ok', r.json.ok, true);
  const code = r.json.code;
  check('code 6 chars', /^[A-Z2-9]{6}$/.test(code), code);
  eq('expires +48h', r.json.expiresAt - env.now(), 48 * 3600 * 1000);

  r = await call('GET', `/game/challenges/${code}`, 'u-c2');
  eq('friend sees waiting', r.json.challenge.status, 'waiting');
  eq('opponent score secret', r.json.challenge.opponentScore, null);
  r = await call('POST', `/game/challenges/${code}/join`, 'u-c1', {});
  eq('creator cannot join 409', r.status, 409);
  r = await call('POST', `/game/challenges/${code}/start`, 'u-c3', {});
  eq('non-participant start 403', r.status, 403);
  env.gateBlockedFor.add('u-c2');
  r = await call('POST', `/game/challenges/${code}/join`, 'u-c2', {});
  eq('gate blocks join 403', r.status, 403);
  env.gateBlockedFor.delete('u-c2');
  r = await call('POST', `/game/challenges/${code}/join`, 'u-c2', {}, { 'x-test-name': 'Friend' });
  eq('friend join ok', r.json.challenge.status, 'active');
  r = await call('POST', `/game/challenges/${code}/join`, 'u-c3', {});
  eq('third join full 409', r.status, 409);

  async function playAttempt(uid, advancePerAnswer, choice = 0, opts = {}) {
    let start = await call('POST', `/game/challenges/${codeRef.current}/start`, uid, {});
    if (!start.json.ok) return start;
    let question = start.json.question;
    const answers = [];
    while (question) {
      if (opts.flagSecond && question.index === 1) {
        // answer instantly: <300ms flagged wrong
      } else {
        env.advance(advancePerAnswer);
      }
      const ans = await call('POST', `/game/challenges/${codeRef.current}/answer`, uid, {
        index: question.index,
        choice,
      });
      answers.push(ans);
      if (!ans.json.ok) return { start, answers, last: ans };
      question = ans.json.nextQuestion;
      if (ans.json.finished) return { start, answers, last: ans };
    }
    return { start, answers };
  }
  const codeRef = { current: code };

  // Creator: q0 correct, q1 flagged, rest correct (1s each).
  let start = await call('POST', `/game/challenges/${code}/start`, 'u-c1', {});
  eq('start question index0', start.json.question.index, 0);
  eq('start total 10', start.json.question.total, 10);
  check('question has stem/choices', !!start.json.question.stem && start.json.question.choices.length === 4);
  check('no correctIndex leaked', !('correctIndex' in start.json.question));
  eq('timeLeftSec 20', start.json.timeLeftSec, 20);
  env.advance(1000);
  r = await call('POST', `/game/challenges/${code}/answer`, 'u-c1', { index: 0, choice: 0 });
  eq('q0 correct', r.json.correct, true);
  eq('q0 points 148', r.json.points, 148);
  r = await call('POST', `/game/challenges/${code}/answer`, 'u-c1', { index: 0, choice: 0 });
  eq('duplicate answer 409', r.status, 409);
  eq('duplicate code', r.json.code, 'DUPLICATE_ANSWER');
  r = await call('POST', `/game/challenges/${code}/answer`, 'u-c1', { index: 1, choice: 0 });
  eq('fast answer flagged', r.json.flagged, true);
  eq('flagged marked wrong', r.json.correct, false);
  eq('flagged points 0', r.json.points, 0);
  let q = r.json.nextQuestion;
  while (q) {
    env.advance(1000);
    r = await call('POST', `/game/challenges/${code}/answer`, 'u-c1', { index: q.index, choice: 0 });
    q = r.json.nextQuestion;
  }
  eq('creator finished', r.json.finished, true);
  eq('creator score 148*9', r.json.score, 1332);
  eq('challenge still active (friend pending)', r.json.challenge.status, 'active');
  eq('opponent score still secret', r.json.challenge.opponentScore, null);
  r = await call('POST', `/game/challenges/${code}/start`, 'u-c1', {});
  eq('one attempt only 409', r.status, 409);

  // Friend: all correct but slow (10s each = 125 pts each).
  const friendPlay = await playAttempt('u-c2', 10000);
  eq('friend finished', friendPlay.last.json.finished, true);
  eq('friend score 1250', friendPlay.last.json.score, 1250);
  eq('challenge finished', friendPlay.last.json.challenge.status, 'finished');
  eq('friend result loss', friendPlay.last.json.challenge.result, 'loss');
  eq('opponent score revealed after finish', friendPlay.last.json.challenge.opponentScore, 1332);

  r = await call('GET', '/game/expansion/me', 'u-c1');
  eq('creator reward 60 (90+60)', r.json.wallet.coins, 150);
  const listed = r.json.challenges.find((c) => c.code === code);
  eq('listed result win', listed.result, 'win');
  eq('listed opponentScore', listed.opponentScore, 1250);
  r = await call('GET', '/game/expansion/me', 'u-c1');
  eq('challenge reward idempotent', r.json.wallet.coins, 150);
  r = await call('GET', '/game/expansion/me', 'u-c2');
  eq('loser reward 20 (90+20)', r.json.wallet.coins, 110);

  console.log('challenge tie-break by total time + timeout answer');
  r = await call('POST', '/game/challenges', 'u-t1', {});
  codeRef.current = r.json.code;
  await call('POST', `/game/challenges/${codeRef.current}/join`, 'u-t2', {});
  const tieA = await playAttempt('u-t1', 2000); // 145 pts/q
  const tieB = await playAttempt('u-t2', 2100); // also 145 pts/q, slower
  eq('tie scores equal', tieA.last.json.score, tieB.last.json.score);
  eq('faster player wins tie', tieB.last.json.challenge.result, 'loss');
  r = await call('GET', `/game/challenges/${codeRef.current}`, 'u-t1');
  eq('tie winner result win', r.json.challenge.result, 'win');

  r = await call('POST', '/game/challenges', 'u-to1', { subject: 'thai' });
  codeRef.current = r.json.code;
  await call('POST', `/game/challenges/${codeRef.current}/start`, 'u-to1', {});
  env.advance(23000);
  r = await call('POST', `/game/challenges/${codeRef.current}/answer`, 'u-to1', { index: 0, choice: 0 });
  eq('timeout marked wrong', r.json.correct, false);
  eq('timeout flag', r.json.timeout, true);

  console.log('challenge reward inside daily cap');
  grantEconomyReward(db, {
    uid: 'u-cap1', coins: 600, xp: 0, source: 'test', idempotencyKey: 'fill-cap-c1', now: env.now(),
  });
  r = await call('POST', '/game/challenges', 'u-cap1', {});
  codeRef.current = r.json.code;
  await call('POST', `/game/challenges/${codeRef.current}/join`, 'u-cap2', {});
  await playAttempt('u-cap1', 1000);
  const capPlay = await playAttempt('u-cap2', 10000);
  eq('capped winner challenge finished', capPlay.last.json.challenge.status, 'finished');
  r = await call('GET', '/game/expansion/me', 'u-cap1');
  eq('winner reward capped (90+600, +0)', r.json.wallet.coins, 690);
  eq('rewardGranted recorded 0', r.json.challenges.find((c) => c.code === codeRef.current).rewardGranted, 0);

  console.log('challenge no-repeat vs creator recently seen');
  for (let i = 0; i < 25; i++) {
    db.prepare(
      `INSERT OR REPLACE INTO practice_seen_questions (uid, mode, deck, question_id, seen_at)
       VALUES ('u-norepeat', 'arena_boss', 'math', ?, ?)`
    ).run(`math-${i}`, env.now() - i);
  }
  r = await call('POST', '/game/challenges', 'u-norepeat', { subject: 'math' });
  const picked = JSON.parse(
    db.prepare('SELECT questions_json FROM friend_challenges WHERE code = ?').get(r.json.code).questions_json
  );
  check(
    'picked questions exclude recently seen',
    picked.every((qq) => Number(qq.id.split('-')[1]) >= 25),
    picked.map((qq) => qq.id).join(',')
  );

  console.log('challenge expiry: lone finisher wins, nobody finished expires');
  r = await call('POST', '/game/challenges', 'u-x1', {});
  codeRef.current = r.json.code;
  await call('POST', `/game/challenges/${codeRef.current}/join`, 'u-x2', {});
  await playAttempt('u-x1', 1000);
  env.advance(49 * 3600 * 1000);
  r = await call('GET', `/game/challenges/${codeRef.current}`, 'u-x1');
  eq('lone finisher wins at expiry', r.json.challenge.status, 'finished');
  eq('lone finisher result win', r.json.challenge.result, 'win');
  r = await call('GET', '/game/expansion/me', 'u-x1');
  eq('forfeit winner reward 60', r.json.wallet.coins, 150);
  r = await call('POST', `/game/challenges/${codeRef.current}/start`, 'u-x2', {});
  eq('start after expiry resolved 409', r.status, 409);

  r = await call('POST', '/game/challenges', 'u-y1', {});
  const expiredCode = r.json.code;
  env.advance(49 * 3600 * 1000);
  r = await call('GET', `/game/challenges/${expiredCode}`, 'u-y1');
  eq('nobody finished -> expired', r.json.challenge.status, 'expired');
  eq('expired result null', r.json.challenge.result, null);
  r = await call('POST', `/game/challenges/${expiredCode}/join`, 'u-y2', {});
  eq('join expired 409', r.status, 409);
  eq('join expired code', r.json.code, 'CHALLENGE_EXPIRED');

  r = await call('POST', '/game/challenges', 'u-z1', {});
  codeRef.current = r.json.code;
  await playAttempt('u-z1', 1000);
  env.advance(49 * 3600 * 1000);
  r = await call('GET', `/game/challenges/${codeRef.current}`, 'u-z1');
  eq('creator alone at expiry -> expired, no forfeit win', r.json.challenge.status, 'expired');
  r = await call('GET', '/game/expansion/me', 'u-z1');
  eq('creator alone gets no winner reward', r.json.wallet.coins, 90);

  console.log('badge reward cap: pending remainder paid next day');
  const env2 = makeApp();
  grantEconomyReward(env2.db, {
    uid: 'u-capbadge', coins: 600, xp: 0, source: 'test',
    idempotencyKey: 'fill-cap-badge', now: env2.now(),
  });
  recordGameEvent(env2.db, {
    uid: 'u-capbadge', eventId: 'cap-boss', mode: 'boss',
    correct: 10, answered: 12, win: true, now: env2.now(),
  });
  let r2 = await env2.call('GET', '/game/expansion/me', 'u-capbadge');
  const bossBadge = r2.json.badges.find((b) => b.id === 'first-win-boss');
  eq('badge earned on capped day', bossBadge.earned, true);
  eq('badge reward pending 40', bossBadge.rewardPending, 40);
  eq('wallet 90+600', r2.json.wallet.coins, 690);
  env2.advance(24 * 3600 * 1000);
  r2 = await env2.call('GET', '/game/expansion/me', 'u-capbadge');
  eq('pending badge reward paid next day', r2.json.wallet.coins, 730);
  eq('badge reward granted 40', r2.json.badges.find((b) => b.id === 'first-win-boss').rewardGranted, 40);
  r2 = await env2.call('GET', '/game/expansion/me', 'u-capbadge');
  eq('badge reward not double-paid', r2.json.wallet.coins, 730);
} finally {
  for (const s of servers) s.close();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
