/**
 * Tests for server-scored arena runs (Boss/Blitz/Tower/Match). Run with:
 *   npx tsx server/arenaRunRoutes.test.mjs
 * In-memory SQLite + fake requireVerifiedUser (x-test-uid header) + fake clock.
 * Seeded questions always have correct_index 0.
 */
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import {
  registerArenaRunRoutes,
  computeArenaReward,
  applyArenaDiminishing,
} from './arenaRunRoutes.ts';
import { ARENA_MATCH_DECKS } from './arenaMatchDecks.ts';
import { grantEconomyReward } from './economyRoutes.ts';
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
`);
const insert = db.prepare(
  `INSERT INTO protected_questions
   (id, subject, question_text, choices_json, correct_index, explanation, hint, illustration_type, illustration_data_json)
   VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)`
);
for (const subject of ['math', 'science', 'english', 'thai', 'social', 'aptitude']) {
  for (let i = 0; i < 60; i++) {
    insert.run(
      `${subject}-${i}`,
      subject,
      `คำถาม ${subject} ข้อที่ ${i}`,
      JSON.stringify([`ถูก-${i}`, `ลวงก-${i}`, `ลวงข-${i}`, `ลวงค-${i}`]),
      `เฉลยข้อ ${i}`,
      `คำใบ้ข้อ ${i}`,
      i === 0 ? 'geometry' : 'none',
      i === 0 ? JSON.stringify({ shape: 'triangle', correctIndex: 0, hint: 'leak' }) : null
    );
  }
}

// Fake clock: Mon 2026-12-21 12:00 Bangkok (weekday, so the weekend
// double-coins event stays off and exact-coin assertions hold).
let clock = Date.UTC(2026, 11, 21, 5, 0, 0);
const advance = (ms) => {
  clock += ms;
};

const app = express();
app.use(express.json());
const router = express.Router();
registerArenaRunRoutes(router, {
  db,
  requireVerifiedUser: () => (req, res, next) => {
    const uid = req.headers['x-test-uid'];
    if (!uid) return res.status(401).json({ error: 'no uid' });
    try { setStudentGrade(db, uid, 'P6', 'test', clock); } catch {}
    req.verifiedPrincipal = {
      id: uid,
      role: 'STUDENT',
      status: req.headers['x-test-status'] || 'ACTIVE',
    };
    next();
  },
  logAudit: () => {},
  getClientIp: () => '127.0.0.1',
  nowFn: () => clock,
});
app.use('/api', router);
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;

async function call(path, uid, body = {}, headers = {}) {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(uid ? { 'x-test-uid': uid } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}

/** Answer current question (correct_index is always 0), then activate next. */
async function answer(runId, uid, questionId, selectedIndex, advanceMs = 6000) {
  advance(advanceMs);
  const r = await call(`/game/arena/runs/${runId}/answer`, uid, { questionId, selectedIndex });
  if (r.json.nextQuestion) {
    const n = await call(`/game/arena/runs/${runId}/next`, uid, {
      questionId: r.json.nextQuestion.id,
    });
    if (!n.json.ok) throw new Error(`next failed: ${JSON.stringify(n.json)}`);
  }
  return r;
}

/** Eligible boss victory: 1 wrong + 4 correct (dmg 22+22+34+34=112 >= hp100), 30s. */
async function playBossVictory(uid) {
  const start = await call('/game/arena/runs', uid, { mode: 'boss', bossId: 'boss-math-dragon' });
  const runId = start.json.runId;
  let q = start.json.question;
  let r = await answer(runId, uid, q.id, 1);
  q = r.json.nextQuestion;
  for (let i = 0; i < 4; i++) {
    r = await answer(runId, uid, q.id, 0);
    q = r.json.nextQuestion;
  }
  return { start, last: r, runId };
}

try {
  /* ---------- deck data ---------- */
  eq('deck english_onet 188 pairs', ARENA_MATCH_DECKS.find((d) => d.id === 'english_onet').pairs.length, 188);
  eq('deck math_formulas 86 pairs', ARENA_MATCH_DECKS.find((d) => d.id === 'math_formulas').pairs.length, 86);
  eq('deck science_facts 86 pairs', ARENA_MATCH_DECKS.find((d) => d.id === 'science_facts').pairs.length, 86);

  /* ---------- per-run caps (pure) ---------- */
  const bossCap = computeArenaReward('boss', {
    correct: 15, answered: 15, maxCombo: 15, flagged: 0, durationSec: 120,
    victory: true, floorsCleared: 0, multiplier: 1, pairsMatched: 0, wavesCleared: 0,
  });
  eq('boss per-run coin cap 50', bossCap.coins, 50);
  eq('boss per-run xp cap 75', bossCap.xp, 75);
  const towerCap = computeArenaReward('tower', {
    correct: 30, answered: 30, maxCombo: 30, flagged: 0, durationSec: 300,
    victory: false, floorsCleared: 30, multiplier: 2, pairsMatched: 0, wavesCleared: 0,
  });
  eq('tower per-run coin cap 60', towerCap.coins, 60);
  eq('tower per-run xp cap 90', towerCap.xp, 90);
  const blitzCap = computeArenaReward('blitz', {
    correct: 30, answered: 30, maxCombo: 30, flagged: 0, durationSec: 60,
    victory: false, floorsCleared: 0, multiplier: 1, pairsMatched: 0, wavesCleared: 0,
  });
  eq('blitz per-run caps 40/60', `${blitzCap.coins}/${blitzCap.xp}`, '40/60');
  const matchCap = computeArenaReward('match', {
    correct: 0, answered: 0, maxCombo: 9, flagged: 0, durationSec: 60,
    victory: false, floorsCleared: 0, multiplier: 1, pairsMatched: 30, wavesCleared: 5,
  });
  eq('match per-run caps 40/60', `${matchCap.coins}/${matchCap.xp}`, '40/60');
  eq('diminishing run4 half floor', applyArenaDiminishing('boss', 37, 45, 3).coins, 18);
  eq('diminishing run7 flat boss 10/15', (() => { const d = applyArenaDiminishing('boss', 37, 45, 6); return `${d.coins}/${d.xp}`; })(), '10/15');
  eq('diminishing run7 flat blitz 8/12', (() => { const d = applyArenaDiminishing('blitz', 37, 45, 6); return `${d.coins}/${d.xp}`; })(), '8/12');

  /* ---------- auth ---------- */
  eq('no auth 401', (await call('/game/arena/runs', null, { mode: 'boss' })).status, 401);
  eq('non-ACTIVE 403', (await call('/game/arena/runs', 'u-pending', { mode: 'boss' }, { 'x-test-status': 'PENDING' })).status, 403);
  eq('bad mode 400', (await call('/game/arena/runs', 'u-x', { mode: 'nope' })).status, 400);
  eq('bad boss 400', (await call('/game/arena/runs', 'u-x', { mode: 'boss', bossId: 'nope' })).status, 400);

  /* ---------- boss victory flow + leaks + duplicate ---------- */
  const bv = await playBossVictory('boss-user');
  check('boss start no correctIndex/hint/explanation leak',
    !('correctIndex' in bv.start.json.question) && !('hint' in bv.start.json.question) &&
    !('explanation' in bv.start.json.question) && !JSON.stringify(bv.start.json).includes('correctIndex'));
  eq('boss rewardRules', `${bv.start.json.rewardRules.maxCoinsPerRun}/${bv.start.json.rewardRules.dailySourceCap}`, '50/150');
  eq('boss victory gameOver', bv.last.json.gameOver, true);
  eq('boss victory flag', bv.last.json.victory, true);
  eq('boss hp drained', bv.last.json.state.bossHp, 0);
  const bs = bv.last.json.summary;
  eq('boss summary correct/answered', `${bs.correct}/${bs.answered}`, '4/5');
  eq('boss coins formula 37', bs.coinsGranted, 37);
  eq('boss xp formula 46', bs.xpGranted, 46);
  eq('boss eligible', bs.eligible, true);
  check('boss wallet credited (90+37)', bs.wallet.coins === 127, `got ${bs.wallet.coins}`);
  const refinish = await call(`/game/arena/runs/${bv.runId}/finish`, 'boss-user', {});
  eq('idempotent finish same coins', refinish.json.summary.coinsGranted, 37);
  eq('answer after finish 409', (await call(`/game/arena/runs/${bv.runId}/answer`, 'boss-user', { questionId: 'x', selectedIndex: 0 })).status, 409);
  eq('other user cannot see run 404', (await call(`/game/arena/runs/${bv.runId}/finish`, 'someone-else', {})).status, 404);

  // duplicate / mismatch guards on a fresh run
  const dup = await call('/game/arena/runs', 'dup-user', { mode: 'boss', bossId: 'boss-math-dragon' });
  const dupQ = dup.json.question.id;
  eq('wrong questionId 409', (await call(`/game/arena/runs/${dup.json.runId}/answer`, 'dup-user', { questionId: 'nope', selectedIndex: 0 })).status, 409);
  advance(6000);
  const dupAns = await call(`/game/arena/runs/${dup.json.runId}/answer`, 'dup-user', { questionId: dupQ, selectedIndex: 0 });
  eq('first answer ok dmg 22 (16+crit6)', dupAns.json.damage, 22);
  eq('duplicate answer 409', (await call(`/game/arena/runs/${dup.json.runId}/answer`, 'dup-user', { questionId: dupQ, selectedIndex: 0 })).status, 409);
  eq('next mismatch 409', (await call(`/game/arena/runs/${dup.json.runId}/next`, 'dup-user', { questionId: 'nope' })).status, 409);
  eq('next ok', (await call(`/game/arena/runs/${dup.json.runId}/next`, 'dup-user', { questionId: dupAns.json.nextQuestion.id })).json.ok, true);
  // new run abandons prior same mode
  const dup2 = await call('/game/arena/runs', 'dup-user', { mode: 'boss', bossId: 'boss-math-dragon' });
  check('new run different id', dup2.json.runId !== dup.json.runId);
  eq('prior run abandoned 409', (await call(`/game/arena/runs/${dup.json.runId}/answer`, 'dup-user', { questionId: dupAns.json.nextQuestion.id, selectedIndex: 0 })).status, 409);
  eq('abandon ok', (await call(`/game/arena/runs/${dup2.json.runId}/abandon`, 'dup-user', {})).json.abandoned, true);
  eq('finish after abandon 409', (await call(`/game/arena/runs/${dup2.json.runId}/finish`, 'dup-user', {})).status, 409);

  /* ---------- boss defeat + flagged ---------- */
  const bd = await call('/game/arena/runs', 'defeat-user', { mode: 'boss', bossId: 'boss-math-dragon' });
  let q = bd.json.question;
  let r;
  for (let i = 0; i < 3; i++) {
    r = await answer(bd.json.runId, 'defeat-user', q.id, 1, 1000);
    q = r.json.nextQuestion;
  }
  eq('boss defeat gameOver hearts 0', `${r.json.gameOver}/${r.json.state.hearts}`, 'true/0');
  eq('boss defeat victory false', r.json.victory, false);
  eq('boss defeat ineligible 0 coins', r.json.summary.coinsGranted, 0);
  check('ineligible note Thai', r.json.summary.rewardNoteTh.includes('ไม่เข้าเงื่อนไข'));

  const fl = await call('/game/arena/runs', 'flag-user', { mode: 'boss', bossId: 'boss-math-dragon' });
  advance(100); // <300ms
  const flAns = await call(`/game/arena/runs/${fl.json.runId}/answer`, 'flag-user', {
    questionId: fl.json.question.id, selectedIndex: 0,
  });
  eq('flagged fast answer', flAns.json.flagged, true);
  eq('flagged counts wrong', flAns.json.correct, false);
  eq('flagged hearts 2', flAns.json.state.hearts, 2);
  await call(`/game/arena/runs/${fl.json.runId}/abandon`, 'flag-user', {});

  /* ---------- powerups ---------- */
  for (const item of ['fiftyFifty', 'hintRadar', 'heartTimeBoost']) {
    db.prepare(
      "INSERT INTO economy_inventory (uid, item_type, item_id, qty, equipped) VALUES ('power-user', 'arena_powerup', ?, 1, 0)"
    ).run(item);
  }
  const pw = await call('/game/arena/runs', 'power-user', { mode: 'boss', bossId: 'boss-math-dragon' });
  const fifty = await call(`/game/arena/runs/${pw.json.runId}/fifty`, 'power-user', { questionId: pw.json.question.id });
  eq('fifty eliminates 2', fifty.json.eliminatedIndices.length, 2);
  check('fifty never eliminates correct (0)', !fifty.json.eliminatedIndices.includes(0));
  eq('fifty twice 409', (await call(`/game/arena/runs/${pw.json.runId}/fifty`, 'power-user', { questionId: pw.json.question.id })).status, 409);
  const hint = await call(`/game/arena/runs/${pw.json.runId}/hint`, 'power-user', { questionId: pw.json.question.id });
  check('hint returns text', typeof hint.json.hintTh === 'string' && hint.json.hintTh.includes('คำใบ้'));
  const heart = await call(`/game/arena/runs/${pw.json.runId}/heart-boost`, 'power-user', {});
  eq('heart boost hearts 4', heart.json.state.hearts, 4);
  const qtyLeft = db.prepare(
    "SELECT COALESCE(SUM(qty),0) AS n FROM economy_inventory WHERE uid='power-user' AND item_type='arena_powerup'"
  ).get().n;
  eq('powerup inventory consumed', qtyLeft, 0);
  const noInv = await call('/game/arena/runs', 'noinv-user', { mode: 'boss', bossId: 'boss-math-dragon' });
  eq('fifty without inventory 409', (await call(`/game/arena/runs/${noInv.json.runId}/fifty`, 'noinv-user', { questionId: noInv.json.question.id })).status, 409);
  await call(`/game/arena/runs/${pw.json.runId}/abandon`, 'power-user', {});
  await call(`/game/arena/runs/${noInv.json.runId}/abandon`, 'noinv-user', {});

  /* ---------- blitz flow: combo time bonus + deadline finish ---------- */
  const bz = await call('/game/arena/runs', 'blitz-user', { mode: 'blitz', subject: 'math' });
  eq('blitz deadline +60s', bz.json.state.deadlineAt - clock, 60000);
  q = bz.json.question;
  for (let i = 0; i < 3; i++) {
    r = await answer(bz.json.runId, 'blitz-user', q.id, 0, 7000);
    q = r.json.nextQuestion;
  }
  eq('blitz combo3 deadline +5s', r.json.state.deadlineAt, bz.json.state.deadlineAt + 5000);
  eq('blitz correct 3', r.json.state.correct, 3);
  advance(70000); // past deadline + grace
  const bzLate = await call(`/game/arena/runs/${bz.json.runId}/answer`, 'blitz-user', {
    questionId: q.id, selectedIndex: 0,
  });
  eq('blitz late answer gameOver', bzLate.json.gameOver, true);
  eq('blitz late answer not counted', bzLate.json.summary.answered, 3);
  eq('blitz coins 19', bzLate.json.summary.coinsGranted, 19);
  eq('blitz xp 24', bzLate.json.summary.xpGranted, 24);

  const bzEarly = await call('/game/arena/runs', 'blitz-early', { mode: 'blitz', subject: 'math' });
  await answer(bzEarly.json.runId, 'blitz-early', bzEarly.json.question.id, 0, 3000);
  const bzEarlyFin = await call(`/game/arena/runs/${bzEarly.json.runId}/finish`, 'blitz-early', {});
  eq('blitz early finish ineligible', bzEarlyFin.json.summary.eligible, false);
  eq('blitz early finish 0 coins', bzEarlyFin.json.summary.coinsGranted, 0);

  /* ---------- tower flow: milestone push multiplier ---------- */
  const tw = await call('/game/arena/runs', 'tower-user', { mode: 'tower', subject: 'onet' });
  check('tower onet subjects only', ['math', 'thai', 'science', 'english'].includes(tw.json.question.subject));
  q = tw.json.question;
  r = await answer(tw.json.runId, 'tower-user', q.id, 1, 5000); // wrong: hearts 2, floor stays 1
  eq('tower wrong hearts/floor', `${r.json.state.hearts}/${r.json.state.floor}`, '2/1');
  q = r.json.nextQuestion;
  for (let i = 0; i < 5; i++) {
    r = await answer(tw.json.runId, 'tower-user', q.id, 0, 5000);
    q = r.json.nextQuestion;
  }
  eq('tower floorsCleared 5 milestone', `${r.json.state.floorsCleared}/${r.json.state.milestonePending}`, '5/true');
  const push = await call(`/game/arena/runs/${tw.json.runId}/push`, 'tower-user', {});
  eq('tower push multiplier 1.25', push.json.state.multiplier, 1.25);
  eq('tower push heart +1', push.json.state.hearts, 3);
  eq('tower push again 409', (await call(`/game/arena/runs/${tw.json.runId}/push`, 'tower-user', {})).status, 409);
  r = await answer(tw.json.runId, 'tower-user', q.id, 0, 5000);
  const twFin = await call(`/game/arena/runs/${tw.json.runId}/finish`, 'tower-user', {});
  eq('tower summary floors 6', twFin.json.summary.floorsCleared, 6);
  eq('tower coins with multiplier 38', twFin.json.summary.coinsGranted, 38);
  eq('tower xp with multiplier 43', twFin.json.summary.xpGranted, 43);

  /* ---------- match flow: mismatch/flagged/wave bonus/deadline ---------- */
  const deck = ARENA_MATCH_DECKS.find((d) => d.id === 'english_onet');
  const pairOfText = (text) => deck.pairs.find((p) => p.leftText === text || p.rightText === text);
  const findPairCards = (cards) => {
    const left = cards.find((c) => c.side === 'left' && !c.matched);
    const pair = pairOfText(left.text);
    const right = cards.find((c) => c.side === 'right' && !c.matched && c.text === pair.rightText);
    return [left, right];
  };
  const mt = await call('/game/arena/runs', 'match-user', { mode: 'match', deckId: 'english_onet' });
  eq('match board 12 cards', mt.json.cards.length, 12);
  check('match cards carry no pairId', !JSON.stringify(mt.json).includes('pairId'));
  const d0 = mt.json.state.deadlineAt;
  eq('match deadline +45s', d0 - clock, 45000);
  let cards = mt.json.cards;
  const twoLeft = cards.filter((c) => c.side === 'left').slice(0, 2);
  advance(1000);
  let att = await call(`/game/arena/runs/${mt.json.runId}/match-attempt`, 'match-user', {
    cardA: twoLeft[0].cardId, cardB: twoLeft[1].cardId,
  });
  eq('match mismatch', att.json.matched, false);
  eq('match mismatch -2s', att.json.deadlineAt, d0 - 2000);
  eq('match slim verdict no board payload', att.json.cards, null);
  eq('match slim verdict no nextCards payload', att.json.nextCards, null);
  cards = att.json.cards ?? cards;
  // flagged: immediate attempt (<300ms after resolve) with a true pair
  let [pa, pb] = findPairCards(cards);
  att = await call(`/game/arena/runs/${mt.json.runId}/match-attempt`, 'match-user', {
    cardA: pa.cardId, cardB: pb.cardId,
  });
  eq('match flagged fast attempt', att.json.flagged, true);
  eq('match flagged not matched', att.json.matched, false);
  eq('match flagged -2s more', att.json.deadlineAt, d0 - 4000);
  cards = att.json.cards ?? cards;
  for (let i = 0; i < 6; i++) {
    [pa, pb] = findPairCards(cards);
    advance(1000);
    att = await call(`/game/arena/runs/${mt.json.runId}/match-attempt`, 'match-user', {
      cardA: pa.cardId, cardB: pb.cardId,
    });
    if (i === 0) eq('match first pair score 25', att.json.score, 25);
    cards =
      att.json.cards ??
      cards.map((c) =>
        att.json.matched && (c.cardId === pa.cardId || c.cardId === pb.cardId)
          ? { ...c, matched: true }
          : c
      );
  }
  eq('match wave cleared', att.json.waveCleared, true);
  eq('match wavesCleared 1', att.json.wavesCleared, 1);
  eq('match wave bonus +8s net', att.json.deadlineAt, d0 + 4000);
  eq('match pairsMatched 6', att.json.pairsMatched, 6);
  check('match new wave cards no pairId', !JSON.stringify(att.json).includes('pairId'));
  [pa, pb] = findPairCards(cards);
  advance(1000);
  att = await call(`/game/arena/runs/${mt.json.runId}/match-attempt`, 'match-user', {
    cardA: pa.cardId, cardB: pb.cardId,
  });
  eq('match pairsMatched 7', att.json.pairsMatched, 7);
  advance(60000); // past deadline + grace
  cards = cards.map((c) =>
    c.cardId === pa.cardId || c.cardId === pb.cardId ? { ...c, matched: true } : c
  );
  [pa, pb] = findPairCards(cards);
  att = await call(`/game/arena/runs/${mt.json.runId}/match-attempt`, 'match-user', {
    cardA: pa.cardId, cardB: pb.cardId,
  });
  eq('match deadline gameOver', att.json.gameOver, true);
  eq('match summary pairs 7 waves 1', `${att.json.summary.pairsMatched}/${att.json.summary.wavesCleared}`, '7/1');
  eq('match coins 22', att.json.summary.coinsGranted, 22);
  eq('match xp 26', att.json.summary.xpGranted, 26);


  /* ---------- match pool size / dedupe / preload / seen no-repeat ---------- */
  const totalPairs = ARENA_MATCH_DECKS.reduce((n, d) => n + d.pairs.length, 0);
  check('match pool >= 300 pairs', totalPairs >= 300, `total=${totalPairs}`);
  for (const d of ARENA_MATCH_DECKS) {
    eq(`deck ${d.id} left unique`, new Set(d.pairs.map((x) => x.leftText)).size, d.pairs.length);
    eq(`deck ${d.id} right unique`, new Set(d.pairs.map((x) => x.rightText)).size, d.pairs.length);
    eq(`deck ${d.id} id unique`, new Set(d.pairs.map((x) => x.id)).size, d.pairs.length);
  }
  const pre1 = await call('/game/arena/runs', 'preload-user', { mode: 'match', deckId: 'english_onet' });
  eq('match preload next wave 12 cards', pre1.json.nextCards.length, 12);
  check('match preload no pairId', !JSON.stringify(pre1.json).includes('pairId'));
  const pre1Texts = new Set([...pre1.json.cards, ...pre1.json.nextCards].map((c) => c.text));
  eq('match preload current+next disjoint', pre1Texts.size, 24);
  check('match poolSize reported', pre1.json.poolSize >= 100, `pool=${pre1.json.poolSize}`);
  eq('match seenInCycle counts dealt+preloaded', pre1.json.seenInCycle, 12);
  const sync1 = await call(`/game/arena/runs/${pre1.json.runId}/sync`, 'preload-user', {});
  eq('match sync ok', sync1.json.ok, true);
  eq('match sync cards match board', sync1.json.cards.length, 12);
  await call(`/game/arena/runs/${pre1.json.runId}/abandon`, 'preload-user', {});
  const pre2 = await call('/game/arena/runs', 'preload-user', { mode: 'match', deckId: 'english_onet' });
  const pre2Texts = [...pre2.json.cards, ...pre2.json.nextCards].map((c) => c.text);
  check('match no repeat across games (server seen)', pre2Texts.every((t) => !pre1Texts.has(t)));
  eq('match seen grows across games', pre2.json.seenInCycle, 24);
  await call(`/game/arena/runs/${pre2.json.runId}/abandon`, 'preload-user', {});
  // Exhaustion: mark all but 6 english pairs seen; board must be exactly those 6.
  const engDeck = ARENA_MATCH_DECKS.find((d) => d.id === 'english_onet');
  const unseen6 = engDeck.pairs.slice(0, 6);
  const markSeen = db.prepare(
    "INSERT OR REPLACE INTO practice_seen_questions (uid, mode, deck, question_id, seen_at) VALUES ('exhaust-user', 'arena_match', 'english_onet', ?, ?)"
  );
  engDeck.pairs.slice(6).forEach((pair, i) => markSeen.run(pair.id, clock + i));
  const exh = await call('/game/arena/runs', 'exhaust-user', { mode: 'match', deckId: 'english_onet' });
  const exhLeft = exh.json.cards.filter((c) => c.side === 'left').map((c) => c.text).sort();
  eq('match exhaustion serves only unseen', JSON.stringify(exhLeft), JSON.stringify(unseen6.map((x) => x.leftText).sort()));
  await call(`/game/arena/runs/${exh.json.runId}/abandon`, 'exhaust-user', {});

  /* ---------- seen no-repeat + cycle reset ---------- */
  const seenStmt = db.prepare(
    "INSERT OR IGNORE INTO practice_seen_questions (uid, mode, deck, question_id, seen_at) VALUES ('seen-user', 'arena_blitz', 'math', ?, ?)"
  );
  for (let i = 0; i < 59; i++) seenStmt.run(`math-${i}`, clock + i);
  const seen1 = await call('/game/arena/runs', 'seen-user', { mode: 'blitz', subject: 'math' });
  eq('seen: only unseen question served', seen1.json.question.id, 'math-59');
  eq('seen: no cycle reset yet', seen1.json.cycleReset, false);
  await call(`/game/arena/runs/${seen1.json.runId}/abandon`, 'seen-user', {});
  const seen2 = await call('/game/arena/runs', 'seen-user', { mode: 'blitz', subject: 'math' });
  eq('seen: cycle reset on exhaustion', seen2.json.cycleReset, true);
  check('seen: reset avoids recent 20', seen2.json.question.id !== 'math-59');
  await call(`/game/arena/runs/${seen2.json.runId}/abandon`, 'seen-user', {});

  /* ---------- diminishing + per-source daily cap (boss 150) ---------- */
  const dimGrants = [];
  for (let i = 0; i < 6; i++) {
    const { last } = await playBossVictory('dim-user');
    dimGrants.push(last.json.summary.coinsGranted);
  }
  eq('diminishing+source cap sequence', dimGrants.join(','), '37,37,37,18,18,3');

  /* ---------- flat tier after 6 rewarded runs (prefilled via grants) ---------- */
  for (let i = 0; i < 6; i++) {
    grantEconomyReward(db, {
      uid: 'flat-user', coins: 1, xp: 1, source: 'arena_boss',
      idempotencyKey: `prefill-flat-${i}`, now: clock,
    });
  }
  const flat = await playBossVictory('flat-user');
  eq('flat tier coins 10', flat.last.json.summary.coinsGranted, 10);
  eq('flat tier xp 15', flat.last.json.summary.xpGranted, 15);
  check('flat note Thai', flat.last.json.summary.rewardNoteTh.includes('รอบที่ 7'));

  /* ---------- global 600/900 cap interaction ---------- */
  grantEconomyReward(db, {
    uid: 'global-user', coins: 590, xp: 890, source: 'test_prefill',
    idempotencyKey: 'prefill-global', now: clock,
  });
  const glob = await playBossVictory('global-user');
  eq('global cap coins granted 10 of 37', glob.last.json.summary.coinsGranted, 10);
  eq('global cap xp granted 10 of 46', glob.last.json.summary.xpGranted, 10);
  eq('global cap requested preserved', glob.last.json.summary.coinsRequested, 37);
  check('global cap note Thai', glob.last.json.summary.rewardNoteTh.includes('เพดานรวม'));

  /* ---------- batched match attempts + RUN_NOT_FOUND code ---------- */
  const bt = await call('/game/arena/runs', 'batch-user', { mode: 'match', deckId: 'english_onet' });
  let bcards = bt.json.cards;
  const batchAttempts = [];
  for (let i = 0; i < 3; i++) {
    const [ba, bb] = findPairCards(bcards);
    batchAttempts.push({
      cardA: ba.cardId,
      cardB: bb.cardId,
      clientAttemptAt: clock + (i + 1) * 1000,
    });
    bcards = bcards.map((c) =>
      c.cardId === ba.cardId || c.cardId === bb.cardId ? { ...c, matched: true } : c
    );
  }
  advance(4000);
  const bres = await call(`/game/arena/runs/${bt.json.runId}/match-attempts`, 'batch-user', {
    attempts: batchAttempts,
  });
  eq('batch ok', bres.json.ok, true);
  eq('batch verdict count', bres.json.verdicts.length, 3);
  check('batch all matched', bres.json.verdicts.every((v) => v.matched));
  eq('batch pairsMatched 3', bres.json.verdicts[2].pairsMatched, 3);
  eq('batch score accumulates', bres.json.verdicts[2].score, 25 + 30 + 35);
  check('batch slim payloads', bres.json.verdicts.every((v) => v.cards === null && v.nextCards === null));
  // duplicate attempt inside a batch -> individual ok:false, batch still ok
  const dupBatch = await call(`/game/arena/runs/${bt.json.runId}/match-attempts`, 'batch-user', {
    attempts: [batchAttempts[0]],
  });
  eq('batch duplicate verdict rejected', dupBatch.json.verdicts[0].ok, false);
  eq('batch duplicate status 409', dupBatch.json.verdicts[0].status, 409);
  const lost = await call('/game/arena/runs/arena_missing/match-attempts', 'batch-user', {
    attempts: batchAttempts,
  });
  eq('lost run 404', lost.status, 404);
  eq('lost run code RUN_NOT_FOUND', lost.json.code, 'RUN_NOT_FOUND');
  const lostFinish = await call('/game/arena/runs/arena_missing/finish', 'batch-user', {});
  eq('lost finish code RUN_NOT_FOUND', lostFinish.json.code, 'RUN_NOT_FOUND');
  await call(`/game/arena/runs/${bt.json.runId}/abandon`, 'batch-user', {});
} finally {
  server.close();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
