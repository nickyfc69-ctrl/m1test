/**
 * Integration tests for modes2 (mental/sequence/vocab), weekend event,
 * classroom league, missions/badges hooks. Run with:
 *   npx tsx server/gameModes2.test.mjs
 * In-memory SQLite + fake requireVerifiedUser + fake clock + seeded RNG.
 * Correct answers are read from the server DB state (never from prompts).
 * Env1 clock starts Mon 2026-12-21 12:00 Bangkok; env2 Sat 2026-12-26.
 */
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import {
  registerGameModes2Routes,
  generateMentalQuestion,
  generateSequence,
  parseNumericAnswer,
  isVocabAnswerCorrect,
  computeModes2Reward,
  applyModes2Diminishing,
  vocabPairs,
} from './gameModes2.ts';
import {
  registerEconomyRoutes,
  grantEconomyReward,
  awardPvpMatchRewards,
  getWeekendEvent,
  setWeekendDoubleEnabled,
  missionProgress,
  bangkokDateKey,
} from './economyRoutes.ts';
import { registerGameExpansionRoutes, recordGameEvent } from './gameExpansion.ts';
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

const MON = Date.UTC(2026, 11, 21, 5, 0, 0); // Mon 2026-12-21 12:00 Bangkok
const SAT = Date.UTC(2026, 11, 26, 5, 0, 0); // Sat 2026-12-26 12:00 Bangkok
const SUN = Date.UTC(2026, 11, 27, 5, 0, 0);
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
  `);
  const insert = db.prepare(
    `INSERT INTO protected_questions
     (id, subject, question_text, choices_json, correct_index, explanation, hint, illustration_type)
     VALUES (?, 'math', ?, ?, 0, ?, ?, 'none')`
  );
  for (let i = 0; i < 60; i++) {
    insert.run(
      `math-${i}`,
      `คำถาม math ข้อที่ ${i}`,
      JSON.stringify([`ถูก-${i}`, `ลวงก-${i}`, `ลวงข-${i}`, `ลวงค-${i}`]),
      `เฉลยข้อ ${i}`,
      `คำใบ้ข้อ ${i}`
    );
  }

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
        id: uid,
        role,
        status: req.headers['x-test-status'] || 'ACTIVE',
        displayName: req.headers['x-test-name'] ? decodeURIComponent(req.headers['x-test-name']) : uid,
      };
      return next();
    },
    logAudit: () => {},
    getClientIp: () => '127.0.0.1',
    nowFn: () => clock,
    rng: mulberry32(42),
    checkGate: (principal) =>
      gateBlockedFor.has(principal.id)
        ? { blocked: true, body: { ok: false, error: 'gate', code: 'DAILY_PRETEST_REQUIRED' } }
        : { blocked: false },
  };
  registerEconomyRoutes(router, deps);
  registerGameExpansionRoutes(router, deps);
  registerGameModes2Routes(router, deps);
  registerArenaRunRoutes(router, deps);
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
        ...(headers['x-test-name']
          ? { 'x-test-name': encodeURIComponent(headers['x-test-name']) }
          : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  }
  const stateOf = (runId) =>
    JSON.parse(db.prepare('SELECT state_json FROM game_modes2_runs WHERE id = ?').get(runId).state_json);
  return {
    db,
    call,
    gateBlockedFor,
    stateOf,
    now: () => clock,
    advance: (ms) => { clock += ms; },
    setClock: (ms) => { clock = ms; },
  };
}

/** Answer the current mental prompt correctly (1s elapsed). */
async function answerMental(env, uid, runId, prompt, { advanceMs = 1000, wrong = false } = {}) {
  const answer = env.stateOf(runId).current.answer;
  env.advance(advanceMs);
  return env.call('POST', `/game/modes2/mental/${runId}/answer`, uid, {
    index: prompt.index,
    answer: String(wrong ? answer + 1 : answer),
  });
}

/** Play a full eligible mental run: 12 correct, finish after 21s. */
async function playMental12(env, uid) {
  const start = await env.call('POST', '/game/modes2/mental/start', uid, {});
  let prompt = start.json.prompt;
  let last;
  for (let i = 0; i < 12; i++) {
    last = await answerMental(env, uid, start.json.runId, prompt);
    prompt = last.json.nextPrompt;
  }
  env.advance(9000);
  const fin = await env.call('POST', `/game/modes2/mental/${start.json.runId}/finish`, uid, {});
  return { start, last, fin, runId: start.json.runId };
}

async function answerVocab(env, uid, runId, prompt, { advanceMs = 1000, raw = null } = {}) {
  const english = env.stateOf(runId).current.english;
  env.advance(advanceMs);
  return env.call('POST', `/game/modes2/vocab/${runId}/answer`, uid, {
    index: prompt.index,
    answer: raw ?? english,
  });
}

async function answerSequence(env, uid, runId, prompt, { correct = true, extraMs = 500 } = {}) {
  env.advance(prompt.showMs + extraMs);
  const values = prompt.sequence.map((item) => item.value);
  return env.call('POST', `/game/modes2/sequence/${runId}/answer`, uid, {
    round: prompt.round,
    sequence: correct ? values : values.map(() => 'ผิดแน่นอน'),
  });
}

try {
  /* ================= pure helpers ================= */
  console.log('pure helpers');
  eq('parse commas/spaces', parseNumericAnswer(' 1,234 '), 1234);
  eq('parse Thai digits', parseNumericAnswer('๔๒'), 42);
  eq('parse decimal', parseNumericAnswer('-3.50'), -3.5);
  eq('parse fraction', parseNumericAnswer('1/2'), 0.5);
  eq('parse invalid null', parseNumericAnswer('abc'), null);
  eq('parse empty null', parseNumericAnswer(''), null);
  check('vocab case/space tolerant', isVocabAnswerCorrect('environment', '  ENVIRONMENT '));
  check('vocab slash alternative', isVocabAnswerCorrect('big/large', 'Large'));
  check('vocab hyphen optional', isVocabAnswerCorrect('ice-cream', 'ice cream'));
  check('vocab wrong rejected', !isVocabAnswerCorrect('environment', 'environ'));
  eq('vocab deck 188', vocabPairs().length, 188);

  const rng = mulberry32(7);
  for (const grade of ['P4', 'P5', 'P6']) {
    let okGen = true;
    for (let i = 0; i < 300; i++) {
      const q = generateMentalQuestion(grade, i % 25, rng);
      if (!q.text || !Number.isFinite(q.answer)) okGen = false;
      if (grade === 'P4' && !Number.isInteger(q.answer)) okGen = false;
    }
    check(`mental generation ${grade} finite${grade === 'P4' ? ' integer' : ''}`, okGen);
  }
  const seq = generateSequence(10, 5, mulberry32(3));
  eq('sequence length', seq.length, 10);
  check('sequence item shape', seq.every((i) => i.value && i.label && i.color));
  check('sequence no adjacent dup', seq.every((v, i) => i === 0 || v.value !== seq[i - 1].value));

  const capReward = computeModes2Reward('mental', {
    correct: 30, answered: 30, maxStreak: 30, roundsCleared: 0, flagged: 0,
    durationSec: 60, expiredNaturally: true,
  });
  eq('mental per-run caps 40/60', `${capReward.coins}/${capReward.xp}`, '40/60');
  const seqReward = computeModes2Reward('sequence', {
    correct: 15, answered: 15, maxStreak: 15, roundsCleared: 15, flagged: 0,
    durationSec: 120, expiredNaturally: false,
  });
  eq('sequence per-run caps 40/60', `${seqReward.coins}/${seqReward.xp}`, '40/60');
  eq('diminishing half', applyModes2Diminishing('vocab', 35, 45, 3).coins, 17);
  eq('diminishing flat 8/12', (() => { const d = applyModes2Diminishing('mental', 39, 51, 6); return `${d.coins}/${d.xp}`; })(), '8/12');

  const weekendDb = new DatabaseSync(':memory:');
  eq('weekend Mon inactive', getWeekendEvent(weekendDb, MON).multiplier, 1);
  eq('weekend Sat x2', getWeekendEvent(weekendDb, SAT).multiplier, 2);
  eq('weekend Sun x2', getWeekendEvent(weekendDb, SUN).multiplier, 2);
  eq('weekend Sat isWeekend', getWeekendEvent(weekendDb, SAT).isWeekend, true);
  setWeekendDoubleEnabled(weekendDb, false, 'test', SAT);
  eq('weekend toggled off Sat x1', getWeekendEvent(weekendDb, SAT).multiplier, 1);
  eq('weekend toggled off enabled false', getWeekendEvent(weekendDb, SAT).enabled, false);
  setWeekendDoubleEnabled(weekendDb, true, 'test', SAT);
  eq('weekend toggled on Sat x2', getWeekendEvent(weekendDb, SAT).multiplier, 2);
  weekendDb.close();

  /* ================= env1: Monday ================= */
  const env = makeApp(MON);
  const { db, call } = env;

  console.log('me / auth / gate');
  let r = await call('GET', '/game/modes2/me', null);
  eq('no auth 401', r.status, 401);
  r = await call('GET', '/game/modes2/me', 'u-me');
  eq('me ok', r.json.ok, true);
  eq('me weekend Mon inactive', `${r.json.weekend.enabled}/${r.json.weekend.isWeekend}/${r.json.weekend.active}/${r.json.weekend.multiplier}`, 'true/false/false/1');
  eq('me rules mental', `${r.json.rules.mental.durationSec}/${r.json.rules.mental.maxCoinsPerRun}/${r.json.rules.mental.dailySourceCap}`, '60/40/120');
  eq('me rules sequence', `${r.json.rules.sequence.startLength}/${r.json.rules.sequence.lives}/${r.json.rules.sequence.roundCap}`, '3/3/15');
  eq('me rules vocab deck', r.json.rules.vocab.deckSize, 188);
  eq('me league empty', `${r.json.league.myTeam}/${r.json.league.teams.length}`, 'null/0');
  r = await call('POST', '/game/modes2/nope/start', 'u-me', {});
  eq('invalid mode 400', r.status, 400);
  env.gateBlockedFor.add('u-gated');
  for (const mode of ['mental', 'sequence', 'vocab']) {
    r = await call('POST', `/game/modes2/${mode}/start`, 'u-gated', {});
    eq(`gate blocks ${mode} start 403`, r.status, 403);
  }
  env.gateBlockedFor.delete('u-gated');

  console.log('mental flow: secret, streak/score, duplicate, reward, badge, idempotent finish');
  const m = await playMental12(env, 'u-mental');
  eq('mental start timeLeft 60', m.start.json.timeLeftSec, 60);
  eq('mental start grade P6', m.start.json.grade, 'P6');
  check('mental prompt shape', m.start.json.prompt.index === 0 && typeof m.start.json.prompt.text === 'string');
  check('mental prompt no answer leak', !('answer' in m.start.json.prompt) && !JSON.stringify(m.start.json).includes('"answer"'));
  eq('mental score streak bonus', m.last.json.score, 1850);
  eq('mental streak 12', m.last.json.streak, 12);
  eq('mental correctCount 12', m.last.json.correctCount, 12);
  eq('mental coins formula 39', m.fin.json.summary.coinsGranted, 39);
  eq('mental xp formula 51', m.fin.json.summary.xpGranted, 51);
  eq('mental eligible', m.fin.json.summary.eligible, true);
  eq('mental weekendMultiplier 1 Mon', m.fin.json.summary.weekendMultiplier, 1);
  eq('mental summary correct/answered', `${m.fin.json.summary.correct}/${m.fin.json.summary.answered}`, '12/12');
  r = await call('POST', `/game/modes2/mental/${m.runId}/finish`, 'u-mental', {});
  eq('mental finish replay same coins', r.json.summary.coinsGranted, 39);
  r = await call('POST', `/game/modes2/mental/${m.runId}/answer`, 'u-mental', { index: 12, answer: '1' });
  eq('mental answer after finish 409', r.status, 409);
  r = await call('POST', `/game/modes2/mental/${m.runId}/abandon`, 'u-mental', {});
  eq('mental abandon finished 409', r.status, 409);
  r = await call('GET', '/game/expansion/me', 'u-mental');
  eq('badge first-win-mental earned', r.json.badges.find((b) => b.id === 'first-win-mental').earned, true);
  eq('wallet 90+39+30 badge', r.json.wallet.coins, 159);

  // duplicate / out-of-order index
  r = await call('POST', '/game/modes2/mental/start', 'u-dup', {});
  const dupRun = r.json.runId;
  let prompt = r.json.prompt;
  const dupAns = await answerMental(env, 'u-dup', dupRun, prompt);
  eq('dup first answer correct', dupAns.json.correct, true);
  check('mental correctAnswer revealed after answer', typeof dupAns.json.correctAnswer === 'number');
  r = await call('POST', `/game/modes2/mental/${dupRun}/answer`, 'u-dup', { index: 0, answer: '1' });
  eq('duplicate index 409', r.status, 409);
  eq('duplicate code', r.json.code, 'DUPLICATE_ANSWER');
  r = await call('POST', `/game/modes2/mental/${dupRun}/answer`, 'u-dup', { index: 5, answer: '1' });
  eq('out-of-order index 409', r.status, 409);
  r = await call('POST', `/game/modes2/mental/${dupRun}/answer`, 'u-dup', { index: 1, answer: 'xyz' });
  eq('invalid numeric answer 400', r.status, 400);
  r = await call('POST', `/game/modes2/mental/${dupRun}/abandon`, 'u-dup', {});
  eq('abandon ok', r.json.abandoned, true);
  eq('abandon summary coins 0', r.json.summary.coinsGranted, 0);
  r = await call('POST', `/game/modes2/mental/${dupRun}/abandon`, 'u-dup', {});
  eq('abandon idempotent', r.json.abandoned, true);
  r = await call('POST', `/game/modes2/mental/${dupRun}/finish`, 'u-dup', {});
  eq('finish after abandon 409', r.status, 409);
  r = await call('POST', `/game/modes2/mental/${dupRun}/finish`, 'someone-else', {});
  eq('other user run 404', r.status, 404);

  console.log('mental flagged / early finish / timeout');
  r = await call('POST', '/game/modes2/mental/start', 'u-flag', {});
  const flagRun = r.json.runId;
  prompt = r.json.prompt;
  for (let i = 0; i < 3; i++) {
    const ans = await answerMental(env, 'u-flag', flagRun, prompt, { advanceMs: 0 });
    eq(`flagged answer ${i} flagged`, ans.json.flagged, true);
    eq(`flagged answer ${i} counts wrong`, ans.json.correct, false);
    prompt = ans.json.nextPrompt;
  }
  for (let i = 0; i < 4; i++) {
    const ans = await answerMental(env, 'u-flag', flagRun, prompt);
    prompt = ans.json.nextPrompt;
  }
  env.advance(20000);
  r = await call('POST', `/game/modes2/mental/${flagRun}/finish`, 'u-flag', {});
  eq('flagged>=3 ineligible', r.json.summary.eligible, false);
  eq('flagged>=3 coins 0', r.json.summary.coinsGranted, 0);

  r = await call('POST', '/game/modes2/mental/start', 'u-early', {});
  const earlyRun = r.json.runId;
  prompt = r.json.prompt;
  for (let i = 0; i < 3; i++) {
    const ans = await answerMental(env, 'u-early', earlyRun, prompt);
    prompt = ans.json.nextPrompt;
  }
  r = await call('POST', `/game/modes2/mental/${earlyRun}/finish`, 'u-early', {});
  eq('early finish <20s ineligible', r.json.summary.eligible, false);
  eq('early finish coins 0', r.json.summary.coinsGranted, 0);

  r = await call('POST', '/game/modes2/mental/start', 'u-timeout', {});
  const timeoutRun = r.json.runId;
  prompt = r.json.prompt;
  for (let i = 0; i < 3; i++) {
    const ans = await answerMental(env, 'u-timeout', timeoutRun, prompt);
    prompt = ans.json.nextPrompt;
  }
  env.advance(62000);
  r = await call('POST', `/game/modes2/mental/${timeoutRun}/answer`, 'u-timeout', {
    index: prompt.index, answer: '1',
  });
  eq('timeout answer flagged timeout', r.json.timeout, true);
  eq('timeout finished', r.json.finished, true);
  eq('timeout not counted answered 3', r.json.summary.answered, 3);
  eq('timeout natural expiry eligible', r.json.summary.eligible, true);
  eq('timeout coins 19', r.json.summary.coinsGranted, 19);
  eq('timeout xp 24', r.json.summary.xpGranted, 24);

  console.log('mental grade: P4 student, admin fallback P6');
  await call('GET', '/game/modes2/me', 'u-p4');
  setStudentGrade(db, 'u-p4', 'P4', 'test', env.now());
  r = await call('POST', '/game/modes2/mental/start', 'u-p4', {});
  eq('P4 grade used', r.json.grade, 'P4');
  await call('POST', `/game/modes2/mental/${r.json.runId}/abandon`, 'u-p4', {});
  r = await call('POST', '/game/modes2/mental/start', 'admin1', {}, { 'x-test-role': 'ADMIN' });
  eq('admin no grade fallback P6', r.json.grade, 'P6');
  await call('POST', `/game/modes2/mental/${r.json.runId}/abandon`, 'admin1', {}, { 'x-test-role': 'ADMIN' });

  console.log('vocab flow: secret, tolerant typing, reward, badge, seen');
  r = await call('POST', '/game/modes2/vocab/start', 'u-vocab', {});
  const vocabRun = r.json.runId;
  prompt = r.json.prompt;
  const firstEnglish = env.stateOf(vocabRun).current.english;
  check('vocab prompt shape', typeof prompt.thai === 'string' && prompt.wordLength === firstEnglish.length);
  check('vocab english secret', !JSON.stringify(prompt).toLowerCase().includes(firstEnglish.toLowerCase()));
  let lastVocab;
  for (let i = 0; i < 10; i++) {
    const english = env.stateOf(vocabRun).current.english;
    lastVocab = await answerVocab(env, 'u-vocab', vocabRun, prompt, {
      raw: i === 0 ? `  ${english.toUpperCase()}  ` : english,
    });
    if (i === 0) {
      eq('vocab tolerant uppercase/spaces correct', lastVocab.json.correct, true);
      eq('vocab correctAnswer revealed', lastVocab.json.correctAnswer, english);
    }
    prompt = lastVocab.json.nextPrompt;
  }
  eq('vocab correctCount 10', lastVocab.json.correctCount, 10);
  env.advance(11000);
  r = await call('POST', `/game/modes2/vocab/${vocabRun}/finish`, 'u-vocab', {});
  eq('vocab coins 35', r.json.summary.coinsGranted, 35);
  eq('vocab xp 45', r.json.summary.xpGranted, 45);
  const seenCount = db.prepare(
    "SELECT COUNT(*) AS n FROM practice_seen_questions WHERE uid = 'u-vocab' AND mode = 'vocab_typing' AND deck = 'english_onet'"
  ).get().n;
  eq('vocab seen marked 11 dealt', seenCount, 11);
  r = await call('GET', '/game/expansion/me', 'u-vocab');
  eq('badge first-win-vocab earned', r.json.badges.find((b) => b.id === 'first-win-vocab').earned, true);

  console.log('vocab no-repeat cycle reset excluding last 20');
  const pairs = vocabPairs();
  const markSeen = db.prepare(
    "INSERT OR REPLACE INTO practice_seen_questions (uid, mode, deck, question_id, seen_at) VALUES ('u-cycle', 'vocab_typing', 'english_onet', ?, ?)"
  );
  pairs.slice(3).forEach((pair, i) => markSeen.run(pair.id, env.now() + i));
  const last20 = new Set(pairs.slice(-20).map((p) => p.id));
  r = await call('POST', '/game/modes2/vocab/start', 'u-cycle', {});
  const cycleRun = r.json.runId;
  prompt = r.json.prompt;
  const usedIds = [];
  for (let i = 0; i < 3; i++) {
    usedIds.push(env.stateOf(cycleRun).current.pairId);
    const ans = await answerVocab(env, 'u-cycle', cycleRun, prompt);
    prompt = ans.json.nextPrompt;
  }
  check('cycle first 3 are the unseen pairs', usedIds.every((id) => pairs.slice(0, 3).some((p) => p.id === id)));
  const fourthId = env.stateOf(cycleRun).current.pairId;
  check('cycle reset excludes last 20', !last20.has(fourthId), fourthId);
  check('cycle reset no repeat in run', !usedIds.includes(fourthId));
  const cycleSeen = db.prepare(
    "SELECT COUNT(*) AS n FROM practice_seen_questions WHERE uid = 'u-cycle' AND mode = 'vocab_typing'"
  ).get().n;
  eq('cycle seen = keep20 + 1 dealt', cycleSeen, 21);
  await call('POST', `/game/modes2/vocab/${cycleRun}/abandon`, 'u-cycle', {});

  console.log('sequence flow: too-early, grow, duplicate, wrong loses life, reward, badge');
  r = await call('POST', '/game/modes2/sequence/start', 'u-seq', {});
  const seqRun = r.json.runId;
  prompt = r.json.prompt;
  eq('sequence start round/len/lives', `${prompt.round}/${prompt.sequence.length}/${prompt.lives}`, '1/3/3');
  eq('sequence showMs len3', prompt.showMs, 2800);
  eq('sequence recallSec 30', prompt.recallSec, 30);
  r = await call('POST', `/game/modes2/sequence/${seqRun}/answer`, 'u-seq', {
    round: 1, sequence: prompt.sequence.map((i) => i.value),
  });
  eq('sequence too-early 409', r.status, 409);
  eq('sequence too-early code', r.json.code, 'TOO_EARLY');
  let ans = await answerSequence(env, 'u-seq', seqRun, prompt);
  eq('sequence round1 correct', ans.json.correct, true);
  eq('sequence score len3 x10', ans.json.score, 30);
  prompt = ans.json.nextPrompt;
  eq('sequence grows to len4 round2', `${prompt.round}/${prompt.sequence.length}`, '2/4');
  r = await call('POST', `/game/modes2/sequence/${seqRun}/answer`, 'u-seq', {
    round: 1, sequence: ['x'],
  });
  eq('sequence duplicate round 409', r.status, 409);
  ans = await answerSequence(env, 'u-seq', seqRun, prompt, { correct: false });
  eq('sequence wrong order rejected', ans.json.correct, false);
  eq('sequence wrong loses life', ans.json.lives, 2);
  prompt = ans.json.nextPrompt;
  eq('sequence length drops to 3', prompt.sequence.length, 3);
  for (let i = 0; i < 4; i++) {
    ans = await answerSequence(env, 'u-seq', seqRun, prompt);
    prompt = ans.json.nextPrompt;
  }
  eq('sequence roundsCleared 5', ans.json.correctCount, 5);
  r = await call('POST', `/game/modes2/sequence/${seqRun}/finish`, 'u-seq', {});
  eq('sequence summary roundsCleared', r.json.summary.roundsCleared, 5);
  eq('sequence coins 23', r.json.summary.coinsGranted, 23);
  eq('sequence xp 28', r.json.summary.xpGranted, 28);
  eq('sequence score 210', r.json.summary.score, 210);
  r = await call('GET', '/game/expansion/me', 'u-seq');
  eq('badge first-win-sequence earned', r.json.badges.find((b) => b.id === 'first-win-sequence').earned, true);

  console.log('sequence lives end + recall timeout');
  r = await call('POST', '/game/modes2/sequence/start', 'u-seqfail', {});
  const failRun = r.json.runId;
  prompt = r.json.prompt;
  for (let i = 0; i < 3; i++) {
    ans = await answerSequence(env, 'u-seqfail', failRun, prompt, { correct: false });
    prompt = ans.json.nextPrompt;
  }
  eq('sequence lives 0 finished', `${ans.json.lives}/${ans.json.finished}`, '0/true');
  eq('sequence fail ineligible coins 0', ans.json.summary.coinsGranted, 0);
  eq('sequence fail eligible false', ans.json.summary.eligible, false);

  r = await call('POST', '/game/modes2/sequence/start', 'u-seqtimeout', {});
  const seqTimeoutRun = r.json.runId;
  prompt = r.json.prompt;
  env.advance(prompt.showMs + 33000);
  r = await call('POST', `/game/modes2/sequence/${seqTimeoutRun}/answer`, 'u-seqtimeout', {
    round: prompt.round, sequence: prompt.sequence.map((i) => i.value),
  });
  eq('sequence recall timeout', r.json.timeout, true);
  eq('sequence timeout counts wrong', r.json.correct, false);
  eq('sequence timeout loses life', r.json.lives, 2);
  await call('POST', `/game/modes2/sequence/${seqTimeoutRun}/abandon`, 'u-seqtimeout', {});

  console.log('sequence round cap 15 clears, per-run caps');
  r = await call('POST', '/game/modes2/sequence/start', 'u-seqcap', {});
  const capRun = r.json.runId;
  prompt = r.json.prompt;
  for (let i = 0; i < 15; i++) {
    ans = await answerSequence(env, 'u-seqcap', capRun, prompt);
    prompt = ans.json.nextPrompt;
  }
  eq('sequence cap finished', ans.json.finished, true);
  eq('sequence cap roundsCleared 15', ans.json.summary.roundsCleared, 15);
  eq('sequence cap score 1500', ans.json.summary.score, 1500);
  eq('sequence cap coins 40', ans.json.summary.coinsGranted, 40);
  eq('sequence cap xp 60', ans.json.summary.xpGranted, 60);

  console.log('diminishing + per-mode source cap');
  for (let i = 0; i < 3; i++) {
    grantEconomyReward(db, {
      uid: 'u-dim', coins: 1, xp: 1, source: 'arena_mental',
      idempotencyKey: `prefill-dim-${i}`, now: env.now(),
    });
  }
  const dim = await playMental12(env, 'u-dim');
  eq('diminishing run4 half coins 19', dim.fin.json.summary.coinsGranted, 19);
  eq('diminishing run4 half xp 25', dim.fin.json.summary.xpGranted, 25);
  for (let i = 0; i < 6; i++) {
    grantEconomyReward(db, {
      uid: 'u-flat', coins: 1, xp: 1, source: 'arena_mental',
      idempotencyKey: `prefill-flat-${i}`, now: env.now(),
    });
  }
  const flat = await playMental12(env, 'u-flat');
  eq('diminishing run7 flat coins 8', flat.fin.json.summary.coinsGranted, 8);
  eq('diminishing run7 flat xp 12', flat.fin.json.summary.xpGranted, 12);
  grantEconomyReward(db, {
    uid: 'u-sourcecap', coins: 115, xp: 0, source: 'arena_mental',
    idempotencyKey: 'prefill-sourcecap', now: env.now(),
  });
  const sourceCap = await playMental12(env, 'u-sourcecap');
  eq('source cap 120 clamps to remaining 5', sourceCap.fin.json.summary.coinsGranted, 5);
  check('source cap note Thai', sourceCap.fin.json.summary.rewardNoteTh.includes('เพดาน 120'));

  console.log('missions count modes2 runs');
  const mu = 'u-missions2';
  r = await call('POST', '/game/modes2/mental/start', mu, {});
  prompt = r.json.prompt;
  for (let i = 0; i < 4; i++) {
    ans = await answerMental(env, mu, r.json.runId, prompt);
    prompt = ans.json.nextPrompt;
  }
  await call('POST', `/game/modes2/mental/${r.json.runId}/finish`, mu, {});
  r = await call('POST', '/game/modes2/sequence/start', mu, {});
  prompt = r.json.prompt;
  for (let i = 0; i < 2; i++) {
    ans = await answerSequence(env, mu, r.json.runId, prompt);
    prompt = ans.json.nextPrompt;
  }
  await call('POST', `/game/modes2/sequence/${r.json.runId}/finish`, mu, {});
  r = await call('POST', '/game/modes2/vocab/start', mu, {});
  prompt = r.json.prompt;
  for (let i = 0; i < 4; i++) {
    ans = await answerVocab(env, mu, r.json.runId, prompt);
    prompt = ans.json.nextPrompt;
  }
  await call('POST', `/game/modes2/vocab/${r.json.runId}/finish`, mu, {});
  const progress = missionProgress(db, mu, bangkokDateKey(env.now()));
  eq('missions soloRuns 3 modes2', progress.soloRuns, 3);
  eq('missions matches 3 modes2', progress.matches, 3);
  eq('missions distinctModes 3', progress.distinctModes, 3);
  eq('missions correct 4+2+4', progress.correct, 10);
  r = await call('GET', '/game/expansion/me', mu);
  eq('mission solo1 claimable', r.json.missions.find((x) => x.id === 'solo1').claimable, true);
  check('solo1 label includes new modes', r.json.missions.find((x) => x.id === 'solo1').label.includes('คิดเลขไว'));

  console.log('classroom league');
  r = await call('POST', '/game/league/teams', 'u-student', { name: 'ห้อง ป.6/1' });
  eq('student cannot create team 403', r.status, 403);
  r = await call('POST', '/game/league/teams', 'teacher1', { name: 'x' }, { 'x-test-role': 'TEACHER' });
  eq('short team name 400', r.status, 400);
  r = await call('POST', '/game/league/teams', 'teacher1', { name: 'ห้อง ป.6/1' }, { 'x-test-role': 'TEACHER', 'x-test-name': 'ครูเอ' });
  eq('teacher creates team', r.json.ok, true);
  const teamA = r.json.team;
  check('team code 6 unambiguous chars', /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/.test(teamA.code), teamA.code);
  r = await call('POST', '/game/league/teams', 'admin1', { name: 'ห้อง ป.6/2' }, { 'x-test-role': 'ADMIN' });
  const teamB = r.json.team;
  eq('admin creates team', r.json.ok, true);

  env.gateBlockedFor.add('u-league1');
  r = await call('POST', '/game/league/join', 'u-league1', { code: teamA.code.toLowerCase() }, { 'x-test-name': 'น้องหนึ่ง' });
  eq('join league has no gate', r.json.ok, true);
  env.gateBlockedFor.delete('u-league1');
  eq('myTeam after join', r.json.myTeam.id, teamA.id);
  eq('myTeam code visible to member', r.json.myTeam.code, teamA.code);
  await call('POST', '/game/league/join', 'u-league2', { code: teamA.code }, { 'x-test-name': 'น้องสอง' });
  await call('POST', '/game/league/join', 'u-league3', { code: teamB.code }, { 'x-test-name': 'น้องสาม' });
  r = await call('POST', '/game/league/join', 'u-league1', { code: teamB.code });
  eq('join other team 409', r.status, 409);
  eq('join other team code', r.json.code, 'ALREADY_IN_TEAM');
  r = await call('POST', '/game/league/join', 'u-league1', { code: teamA.code });
  eq('join same team replay ok', r.json.ok, true);
  r = await call('POST', '/game/league/join', 'u-league9', { code: 'ZZZZZZ' });
  eq('join unknown code 404', r.status, 404);

  recordGameEvent(db, { uid: 'u-league1', eventId: 'league-e1', mode: 'mental', correct: 5, answered: 5, score: 500, now: env.now() });
  recordGameEvent(db, { uid: 'u-league2', eventId: 'league-e2', mode: 'vocab', correct: 3, answered: 5, score: 300, now: env.now() });
  recordGameEvent(db, { uid: 'u-league3', eventId: 'league-e3', mode: 'sequence', correct: 5, answered: 5, score: 1000, roundsCleared: 5, now: env.now() });

  r = await call('GET', '/game/league', 'u-league1');
  eq('league weekKey Monday', r.json.weekKey, '2026-12-21');
  eq('league myTeam weeklyScore sum 800', r.json.myTeam.weeklyScore, 800);
  eq('league myTeam memberCount 2', r.json.myTeam.memberCount, 2);
  eq('league myTeam rank 2', r.json.myTeam.rank, 2);
  eq('league members sorted with scores', r.json.myTeam.members.map((x) => `${x.name}:${x.weeklyScore}`).join(','), 'น้องหนึ่ง:500,น้องสอง:300');
  eq('league leaderboard B first 1000', `${r.json.teams[0].id === teamB.id}/${r.json.teams[0].weeklyScore}/${r.json.teams[0].rank}`, 'true/1000/1');
  eq('league other team code hidden', r.json.teams.find((t) => t.id === teamB.id).code, null);
  eq('league own team code shown', r.json.teams.find((t) => t.id === teamA.id).code, teamA.code);
  r = await call('GET', '/game/league', 'u-outsider');
  eq('outsider myTeam null', r.json.myTeam, null);
  check('outsider sees no codes', r.json.teams.every((t) => t.code === null));
  r = await call('GET', '/game/league', 'teacher1', undefined, { 'x-test-role': 'TEACHER' });
  eq('creator sees own team code', r.json.teams.find((t) => t.id === teamA.id).code, teamA.code);
  eq('creator not auto-joined', r.json.myTeam, null);
  r = await call('POST', '/game/league/leave', 'u-league2', {});
  eq('leave ok', `${r.json.left}/${r.json.myTeam}`, 'true/null');
  r = await call('POST', '/game/league/join', 'u-league2', { code: teamB.code });
  eq('join other team after leave ok', r.json.myTeam.id, teamB.id);
  r = await call('GET', '/game/modes2/me', 'u-league1');
  eq('me league myTeam', r.json.league.myTeam.id, teamA.id);
  eq('me league teams count', r.json.league.teams.length, 2);

  /* ================= env2: Saturday weekend ================= */
  console.log('weekend Saturday: modes2 double, caps, admin toggle');
  const env2 = makeApp(SAT);
  const db2 = env2.db;
  const call2 = env2.call;
  r = await call2('GET', '/game/modes2/me', 'w-me');
  eq('me weekend Sat active x2', `${r.json.weekend.isWeekend}/${r.json.weekend.active}/${r.json.weekend.multiplier}`, 'true/true/2');

  const wm = await playMental12(env2, 'w-mental');
  eq('weekend mental coins doubled 78', wm.fin.json.summary.coinsGranted, 78);
  eq('weekend mental xp not doubled 51', wm.fin.json.summary.xpGranted, 51);
  eq('weekend summary multiplier 2', wm.fin.json.summary.weekendMultiplier, 2);
  check('weekend note Thai', wm.fin.json.summary.rewardNoteTh.includes('สุดสัปดาห์'));

  grantEconomyReward(db2, {
    uid: 'w-sourcecap', coins: 100, xp: 0, source: 'arena_mental',
    idempotencyKey: 'prefill-w-sourcecap', now: env2.now(),
  });
  const wSource = await playMental12(env2, 'w-sourcecap');
  eq('weekend before source cap: 78 clamped to 20', wSource.fin.json.summary.coinsGranted, 20);

  grantEconomyReward(db2, {
    uid: 'w-globalcap', coins: 590, xp: 0, source: 'test_prefill',
    idempotencyKey: 'prefill-w-globalcap', now: env2.now(),
  });
  const wGlobal = await playMental12(env2, 'w-globalcap');
  eq('weekend still global cap 600: granted 10', wGlobal.fin.json.summary.coinsGranted, 10);

  r = await call2('GET', '/admin/game-event/weekend', 'w-student');
  eq('student weekend GET 403', r.status, 403);
  r = await call2('PUT', '/admin/game-event/weekend', 'w-student', { enabled: false });
  eq('student weekend PUT 403', r.status, 403);
  r = await call2('GET', '/admin/game-event/weekend', 'admin1', undefined, { 'x-test-role': 'ADMIN' });
  eq('admin weekend GET', `${r.json.enabled}/${r.json.active}/${r.json.multiplier}`, 'true/true/2');
  r = await call2('PUT', '/admin/game-event/weekend', 'admin1', { enabled: 'yes' }, { 'x-test-role': 'ADMIN' });
  eq('admin weekend PUT invalid 400', r.status, 400);
  r = await call2('PUT', '/admin/game-event/weekend', 'admin1', { enabled: false }, { 'x-test-role': 'SUPER_ADMIN' });
  eq('admin toggle off', `${r.json.enabled}/${r.json.active}/${r.json.multiplier}`, 'false/false/1');
  const wOff = await playMental12(env2, 'w-off');
  eq('toggle off Sat single coins 39', wOff.fin.json.summary.coinsGranted, 39);
  r = await call2('PUT', '/admin/game-event/weekend', 'admin1', { enabled: true }, { 'x-test-role': 'ADMIN' });
  eq('admin toggle back on', r.json.multiplier, 2);

  console.log('weekend Saturday: PvP / challenge / arena paths');
  const pvpSat = awardPvpMatchRewards(db2, {
    matchId: 'w-pvp-sat', mode: '1v1', botLevel: null,
    startedAt: SAT - 120000, finishedAt: SAT,
    winnerUids: ['w-pvp-win'], winningTeam: null,
    players: [
      { uid: 'w-pvp-win', isBot: false, team: null, correctCount: 5, currentIndex: 10, leftFlag: false, flaggedCount: 0, rank: 1 },
      { uid: 'w-pvp-lose', isBot: false, team: null, correctCount: 5, currentIndex: 10, leftFlag: false, flaggedCount: 0, rank: 2 },
    ],
  });
  eq('weekend PvP winner coins 70x2', pvpSat[0].grantedCoins, 140);
  eq('weekend PvP loser coins 30x2', pvpSat[1].grantedCoins, 60);
  const pvpMon = awardPvpMatchRewards(db2, {
    matchId: 'w-pvp-mon', mode: '1v1', botLevel: null,
    startedAt: MON - 120000, finishedAt: MON,
    winnerUids: ['w-pvp-win-mon'], winningTeam: null,
    players: [
      { uid: 'w-pvp-win-mon', isBot: false, team: null, correctCount: 5, currentIndex: 10, leftFlag: false, flaggedCount: 0, rank: 1 },
      { uid: 'w-pvp-lose-mon', isBot: false, team: null, correctCount: 5, currentIndex: 10, leftFlag: false, flaggedCount: 0, rank: 2 },
    ],
  });
  eq('Monday PvP winner coins 70 single', pvpMon[0].grantedCoins, 70);

  // Friend challenge on Saturday: winner 60x2, loser 20x2.
  r = await call2('POST', '/game/challenges', 'w-ch1', { subject: 'math' });
  const challengeCode = r.json.code;
  await call2('POST', `/game/challenges/${challengeCode}/join`, 'w-ch2', {});
  async function playChallenge(uid, advanceMs) {
    const start = await call2('POST', `/game/challenges/${challengeCode}/start`, uid, {});
    let question = start.json.question;
    let last;
    while (question) {
      env2.advance(advanceMs);
      last = await call2('POST', `/game/challenges/${challengeCode}/answer`, uid, {
        index: question.index, choice: 0,
      });
      question = last.json.nextQuestion;
      if (last.json.finished) break;
    }
    return last;
  }
  await playChallenge('w-ch1', 1000);
  const chLast = await playChallenge('w-ch2', 10000);
  eq('weekend challenge finished', chLast.json.challenge.status, 'finished');
  r = await call2('GET', '/game/expansion/me', 'w-ch1');
  eq('weekend challenge winner wallet 90+120', r.json.wallet.coins, 210);
  r = await call2('GET', '/game/expansion/me', 'w-ch2');
  eq('weekend challenge loser wallet 90+40', r.json.wallet.coins, 130);

  // Arena boss victory on Saturday: formula 37 doubled before source cap.
  r = await call2('POST', '/game/arena/runs', 'w-arena', { mode: 'boss', bossId: 'boss-math-dragon' });
  const arenaRun = r.json.runId;
  let arenaQ = r.json.question;
  async function arenaAnswer(selectedIndex) {
    env2.advance(6000);
    const ans = await call2('POST', `/game/arena/runs/${arenaRun}/answer`, 'w-arena', {
      questionId: arenaQ.id, selectedIndex,
    });
    if (ans.json.nextQuestion) {
      await call2('POST', `/game/arena/runs/${arenaRun}/next`, 'w-arena', {
        questionId: ans.json.nextQuestion.id,
      });
      arenaQ = ans.json.nextQuestion;
    }
    return ans;
  }
  await arenaAnswer(1);
  let arenaLast;
  for (let i = 0; i < 4; i++) arenaLast = await arenaAnswer(0);
  eq('weekend arena boss coins 37x2', arenaLast.json.summary.coinsGranted, 74);
  eq('weekend arena xp single 46', arenaLast.json.summary.xpGranted, 46);
  eq('weekend arena summary multiplier', arenaLast.json.summary.weekendMultiplier, 2);
  check('weekend arena note Thai', arenaLast.json.summary.rewardNoteTh.includes('สุดสัปดาห์'));
} finally {
  for (const s of servers) s.close();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
