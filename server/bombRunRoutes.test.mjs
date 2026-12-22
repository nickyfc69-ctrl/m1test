/**
 * Tests for server-scored Bomb Defusal runs. Run with:
 *   npx tsx server/bombRunRoutes.test.mjs
 * In-memory SQLite + fake requireVerifiedUser (x-test-uid header).
 * Correct answers are read from the server DB (bomb_runs.current_is_true);
 * DB timestamps are backdated to simulate elapsed fuse / run duration.
 */
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { registerBombRunRoutes, getBombFuseSec } from './bombRunRoutes.ts';
import { registerPracticeGameRoutes, serveBombBatch } from './practiceGameRoutes.ts';
import { ensureEconomySchema, grantEconomyReward, bangkokDateKey, setWeekendDoubleEnabled } from './economyRoutes.ts';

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

/* ---------- pure helpers ---------- */
check('fuse bomb1 = 12', getBombFuseSec(0) === 12);
check('fuse bomb3 = 12', getBombFuseSec(2) === 12);
check('fuse bomb4 = 11.2', getBombFuseSec(3) === 11.2);
check('fuse bomb21 = 7.2', getBombFuseSec(20) === 7.2);
check('fuse floor 6.5', getBombFuseSec(100) === 6.5);

/* ---------- economy_daily bomb_coins migration on a pre-existing DB ---------- */
{
  const old = new DatabaseSync(':memory:');
  old.exec(`
    CREATE TABLE economy_daily (
      uid TEXT NOT NULL, date_key TEXT NOT NULL,
      coins_earned INTEGER NOT NULL DEFAULT 0, xp_earned INTEGER NOT NULL DEFAULT 0,
      ai_coins INTEGER NOT NULL DEFAULT 0, exam_coins INTEGER NOT NULL DEFAULT 0,
      exam_xp INTEGER NOT NULL DEFAULT 0, chest_opens INTEGER NOT NULL DEFAULT 0,
      pet_treats INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (uid, date_key)
    );
    INSERT INTO economy_daily (uid, date_key, coins_earned) VALUES ('mig', '2026-01-01', 10);
  `);
  ensureEconomySchema(old);
  const cols = old.prepare('PRAGMA table_info(economy_daily)').all().map((c) => c.name);
  check('migration adds bomb_coins column', cols.includes('bomb_coins'));
  const g = grantEconomyReward(old, {
    uid: 'mig', coins: 500, xp: 10, source: 'bomb_run',
    idempotencyKey: 'bomb:mig1', subCaps: { bombCoins: 180 },
  });
  check('bomb sub-cap clamps grant to 180', g.grantedCoins === 180, `got ${g.grantedCoins}`);
  const daily = old.prepare('SELECT bomb_coins FROM economy_daily WHERE uid = ? AND date_key = ?')
    .get('mig', bangkokDateKey());
  check('bomb_coins counter updated', daily.bomb_coins === 180, `got ${daily?.bomb_coins}`);
  old.close();
}

/* ---------- main fixture ---------- */
const db = new DatabaseSync(':memory:');
db.exec(`
  CREATE TABLE protected_questions (
    id TEXT PRIMARY KEY, subject TEXT NOT NULL, question_text TEXT NOT NULL,
    choices_json TEXT NOT NULL, correct_index INTEGER NOT NULL,
    explanation TEXT NOT NULL DEFAULT '', illustration_type TEXT,
    illustration_data_json TEXT, active INTEGER NOT NULL DEFAULT 1,
    qc_status TEXT NOT NULL DEFAULT 'APPROVED', question_type TEXT NOT NULL DEFAULT 'mcq',
    difficulty TEXT NOT NULL DEFAULT 'NORMAL'
  );
`);
const insert = db.prepare(
  `INSERT INTO protected_questions
   (id, subject, question_text, choices_json, correct_index, explanation, illustration_type, illustration_data_json)
   VALUES (?, ?, ?, ?, ?, ?, 'none', NULL)`
);
for (const subject of ['math', 'science', 'english', 'thai', 'social', 'aptitude']) {
  for (let i = 0; i < 90; i++) {
    insert.run(
      `${subject}-${i}`, subject,
      `คำถาม ${subject} ข้อที่ ${i} คำตอบคือข้อใด`,
      JSON.stringify([`ถูก-${i}`, `ลวงก-${i}`, `ลวงข-${i}`, `ลวงค-${i}`]),
      0, `เฉลยข้อ ${i}`
    );
  }
}

/* single-statement serving is ~50% true (not always false) */
{
  let trueCount = 0;
  for (let i = 0; i < 200; i++) {
    const b = serveBombBatch(db, `mix-${i}`, 'math', 1, [], Math.random, { randomTrueFlags: true });
    if (b.statements[0].isTrue) trueCount++;
  }
  check('single statement ~50% true', trueCount > 65 && trueCount < 135, `true=${trueCount}/200`);
}

const app = express();
app.use(express.json());
const router = express.Router();
const deps = {
  db,
  requireVerifiedUser: () => (req, res, next) => {
    const uid = req.headers['x-test-uid'];
    if (!uid) return res.status(401).json({ ok: false, error: 'unauth' });
    req.verifiedPrincipal = { id: String(uid), status: 'ACTIVE' };
    next();
  },
  logAudit: () => {},
  getClientIp: () => '127.0.0.1',
};
registerPracticeGameRoutes(router, deps);
registerBombRunRoutes(router, deps);
// Real clock: disable the weekend double-coins event so exact-coin
// assertions hold even when the suite runs on Sat/Sun.
setWeekendDoubleEnabled(db, false, 'test');
app.use('/api', router);
const server = app.listen(0);
const port = server.address().port;
const base = `http://127.0.0.1:${port}/api`;

async function post(uid, path, body = {}) {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(uid ? { 'x-test-uid': uid } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}
const runRow = (runId) => db.prepare('SELECT * FROM bomb_runs WHERE id = ?').get(runId);
const truthOf = (runId) => runRow(runId).current_is_true === 1;
const backdateCurrent = (runId, msAgo) =>
  db.prepare('UPDATE bomb_runs SET current_started_at = ? WHERE id = ?').run(Date.now() - msAgo, runId);
const backdateRunStart = (runId, msAgo) =>
  db.prepare('UPDATE bomb_runs SET started_at = ? WHERE id = ?').run(Date.now() - msAgo, runId);
const ledgerRows = (uid, source = 'bomb_run') =>
  db.prepare('SELECT * FROM economy_ledger WHERE uid = ? AND source = ? ORDER BY created_at').all(uid, source);

function noLeak(stmt) {
  return stmt && !('isTrue' in stmt) && !('explanationTh' in stmt) && !('correctIndex' in stmt);
}

/** Start a run and defuse `count` bombs correctly (1s elapsed each). */
async function playCorrect(uid, count, deck = 'math') {
  const start = await post(uid, '/game/bomb/runs', { deck });
  if (start.status !== 200) throw new Error(`start failed ${JSON.stringify(start)}`);
  let stmt = start.data.statement;
  const seenIds = [stmt.id];
  let last = null;
  for (let i = 0; i < count; i++) {
    backdateCurrent(start.data.runId, 1000);
    const ans = await post(uid, `/game/bomb/runs/${start.data.runId}/answer`, {
      questionId: stmt.id, answer: truthOf(start.data.runId),
    });
    if (ans.status !== 200 || ans.data.outcome !== 'defused') {
      throw new Error(`answer ${i} failed ${JSON.stringify(ans)}`);
    }
    last = ans.data;
    if (ans.data.nextStatement) {
      seenIds.push(ans.data.nextStatement.id);
      const nxt = await post(uid, `/game/bomb/runs/${start.data.runId}/next`, {
        questionId: ans.data.nextStatement.id,
      });
      if (nxt.status !== 200) throw new Error(`next failed ${JSON.stringify(nxt)}`);
      stmt = ans.data.nextStatement;
    }
  }
  return { start: start.data, last, seenIds };
}

try {
  /* ---------- auth + validation ---------- */
  check('unauthenticated start 401', (await post(null, '/game/bomb/runs', { deck: 'math' })).status === 401);
  check('invalid deck 400', (await post('v1', '/game/bomb/runs', { deck: 'nope' })).status === 400);

  /* ---------- full flow, no leak, formula, idempotent finish ---------- */
  {
    const uid = 'flow';
    const start = await post(uid, '/game/bomb/runs', { deck: 'math' });
    check('start ok', start.status === 200 && start.data.ok === true);
    check('start statement no truth leak', noLeak(start.data.statement));
    check('start fuse 12 shields 3', start.data.fuseSec === 12 && start.data.shields === 3);
    check(
      'rewardRules',
      start.data.rewardRules.maxCoinsPerRun === 60 &&
        start.data.rewardRules.maxXpPerRun === 90 &&
        start.data.rewardRules.bombCoinDailyCap === 180 &&
        start.data.rewardRules.minDefused === 5
    );
    const runId = start.data.runId;
    let stmt = start.data.statement;

    check('wrong owner answer 404',
      (await post('intruder', `/game/bomb/runs/${runId}/answer`, { questionId: stmt.id, answer: true })).status === 404);
    check('mismatched questionId 409',
      (await post(uid, `/game/bomb/runs/${runId}/answer`, { questionId: 'math-999', answer: true })).status === 409);
    check('invalid answer 400',
      (await post(uid, `/game/bomb/runs/${runId}/answer`, { questionId: stmt.id, answer: 'yes' })).status === 400);

    for (let i = 0; i < 10; i++) {
      backdateCurrent(runId, 1000);
      const ans = await post(uid, `/game/bomb/runs/${runId}/answer`, {
        questionId: stmt.id, answer: truthOf(runId),
      });
      check(`answer ${i + 1} defused`, ans.data.outcome === 'defused' && ans.data.correct === true);
      check(`answer ${i + 1} explanation revealed`, typeof ans.data.explanationTh === 'string' && ans.data.explanationTh.length > 0);
      check(`answer ${i + 1} nextStatement no leak`, noLeak(ans.data.nextStatement));
      check(`answer ${i + 1} summary null mid-run`, ans.data.summary === null && ans.data.gameOver === false);
      if (i === 0) {
        check('answer before next activation 409',
          (await post(uid, `/game/bomb/runs/${runId}/answer`, {
            questionId: ans.data.nextStatement.id, answer: true,
          })).status === 409);
        check('next wrong questionId 409',
          (await post(uid, `/game/bomb/runs/${runId}/next`, { questionId: 'nope' })).status === 409);
      }
      const nxt = await post(uid, `/game/bomb/runs/${runId}/next`, { questionId: ans.data.nextStatement.id });
      check(`next ${i + 1} activates with fuse`, nxt.status === 200 && nxt.data.fuseSec > 0);
      stmt = ans.data.nextStatement;
      if (i === 9) {
        check('wavesCleared 2 at 10 defused', ans.data.wavesCleared === 2, `got ${ans.data.wavesCleared}`);
        check('speedDefuses 10 (1s answers)', ans.data.speedDefuses === 10, `got ${ans.data.speedDefuses}`);
        check('maxCombo 10', ans.data.maxCombo === 10);
      }
    }

    backdateRunStart(runId, 60_000);
    const fin = await post(uid, `/game/bomb/runs/${runId}/finish`, {});
    const s = fin.data.summary;
    check('finish ok eligible', fin.status === 200 && s.eligible === true, JSON.stringify(s));
    // defused 10/10, maxCombo 10: coins 20+10+5=35, xp 30+15+10=55
    check('formula coins 35 xp 55', s.coinsGranted === 35 && s.xpGranted === 55, JSON.stringify(s));
    check('requested = granted (no cap)', s.coinsRequested === 35 && s.xpRequested === 55);
    check('accuracy 100 (percent)', s.accuracy === 100);
    check('durationSec >= 60', s.durationSec >= 60, `got ${s.durationSec}`);
    check('wallet includes welcome 90 + 35', s.wallet.coins === 125 && s.wallet.xp === 55, JSON.stringify(s.wallet));
    check('rewardNoteTh mentions grant', s.rewardNoteTh.includes('+35') && s.rewardNoteTh.includes('+55'));

    const fin2 = await post(uid, `/game/bomb/runs/${runId}/finish`, {});
    check('idempotent finish same summary',
      fin2.status === 200 && fin2.data.summary.coinsGranted === 35 && fin2.data.summary.wallet.coins === 125);
    check('only one bomb_run ledger row', ledgerRows(uid).length === 1);
    check('answer after finish 409',
      (await post(uid, `/game/bomb/runs/${runId}/answer`, { questionId: stmt.id, answer: true })).status === 409);
    check('abandon after finish reports alreadyFinished',
      (await post(uid, `/game/bomb/runs/${runId}/abandon`, {})).data.alreadyFinished === true);
  }

  /* ---------- seen no-repeat across runs ---------- */
  {
    const uid = 'seen';
    const r1 = await playCorrect(uid, 6);
    await post(uid, `/game/bomb/runs/${r1.start.runId}/abandon`, {});
    const r2 = await playCorrect(uid, 6);
    const overlap = r2.seenIds.filter((id) => r1.seenIds.includes(id));
    check('no statement repeat across runs', overlap.length === 0, `overlap=${overlap}`);
    await post(uid, `/game/bomb/runs/${r2.start.runId}/abandon`, {});
  }

  /* ---------- flagged fast answers ---------- */
  {
    const uid = 'flaggy';
    const start = await post(uid, '/game/bomb/runs', { deck: 'math' });
    const runId = start.data.runId;
    let stmt = start.data.statement;
    for (let i = 0; i < 3; i++) {
      // No backdating: answer immediately (<300ms) even with the right truth.
      const ans = await post(uid, `/game/bomb/runs/${runId}/answer`, {
        questionId: stmt.id, answer: truthOf(runId),
      });
      check(`fast answer ${i + 1} flagged wrong`,
        ans.data.flagged === true && ans.data.outcome === 'wrong' && ans.data.correct === false,
        JSON.stringify(ans.data));
      check(`fast answer ${i + 1} shield loss`, ans.data.shields === 2 - i);
      if (ans.data.nextStatement) {
        await post(uid, `/game/bomb/runs/${runId}/next`, { questionId: ans.data.nextStatement.id });
        stmt = ans.data.nextStatement;
      }
    }
    // Shields hit 0 on the 3rd flagged answer -> game over + summary, no reward.
    const row = runRow(runId);
    check('flagged run finished by game over', row.status === 'finished' && row.flagged_count === 3);
    const summary = JSON.parse(row.summary_json);
    check('flagged>=3 ineligible, 0 granted',
      summary.eligible === false && summary.coinsGranted === 0 && summary.xpGranted === 0);
    check('flagged note explains', summary.rewardNoteTh.includes('เร็วผิดปกติ'), summary.rewardNoteTh);
    check('ineligible still writes 0 ledger entry',
      ledgerRows(uid).length === 1 && ledgerRows(uid)[0].coins_delta === 0);
  }

  /* ---------- timeout: past fuse+grace, and client-sent timeout ---------- */
  {
    const uid = 'slow';
    const start = await post(uid, '/game/bomb/runs', { deck: 'science' });
    const runId = start.data.runId;
    backdateCurrent(runId, 20_000); // fuse 12s + 2s grace exceeded
    const ans = await post(uid, `/game/bomb/runs/${runId}/answer`, {
      questionId: start.data.statement.id, answer: truthOf(runId),
    });
    check('late correct answer counts timeout',
      ans.data.outcome === 'timeout' && ans.data.correct === false && ans.data.shields === 2);
    await post(uid, `/game/bomb/runs/${runId}/next`, { questionId: ans.data.nextStatement.id });
    backdateCurrent(runId, 1000);
    const ans2 = await post(uid, `/game/bomb/runs/${runId}/answer`, {
      questionId: ans.data.nextStatement.id, answer: 'timeout',
    });
    check('client timeout shield loss', ans2.data.outcome === 'timeout' && ans2.data.shields === 1);
    // Within grace (fuse+1s) a correct answer still defuses.
    await post(uid, `/game/bomb/runs/${runId}/next`, { questionId: ans2.data.nextStatement.id });
    const fuseSec = runRow(runId).current_fuse_sec;
    backdateCurrent(runId, fuseSec * 1000 + 1000);
    const ans3 = await post(uid, `/game/bomb/runs/${runId}/answer`, {
      questionId: ans2.data.nextStatement.id, answer: truthOf(runId),
    });
    check('correct within grace defuses', ans3.data.outcome === 'defused', JSON.stringify(ans3.data));
    check('grace defuse is not speed', ans3.data.speedBonus === false);
    await post(uid, `/game/bomb/runs/${runId}/abandon`, {});
  }

  /* ---------- game over by wrong answers ---------- */
  {
    const uid = 'boom';
    const start = await post(uid, '/game/bomb/runs', { deck: 'lang' });
    const runId = start.data.runId;
    let stmt = start.data.statement;
    let last = null;
    for (let i = 0; i < 3; i++) {
      backdateCurrent(runId, 1000);
      const ans = await post(uid, `/game/bomb/runs/${runId}/answer`, {
        questionId: stmt.id, answer: !truthOf(runId),
      });
      last = ans.data;
      if (ans.data.nextStatement) {
        await post(uid, `/game/bomb/runs/${runId}/next`, { questionId: ans.data.nextStatement.id });
        stmt = ans.data.nextStatement;
      }
    }
    check('game over at 0 shields', last.gameOver === true && last.shields === 0);
    check('game over summary in answer', last.summary !== null && last.nextStatement === null);
    check('game over defused 0 ineligible', last.summary.defused === 0 && last.summary.eligible === false);
  }

  /* ---------- per-run reward cap 60/90 ---------- */
  {
    const uid = 'caprun';
    const { start } = await playCorrect(uid, 30);
    backdateRunStart(start.runId, 300_000);
    const fin = await post(uid, `/game/bomb/runs/${start.runId}/finish`, {});
    const s = fin.data.summary;
    // defused 30/30 maxCombo 30: coins min(60,40+10+10)=60 xp min(90,60+15+15)=90
    check('per-run cap 60 coins / 90 xp', s.coinsGranted === 60 && s.xpGranted === 90, JSON.stringify(s));
  }

  /* ---------- diminishing tiers 1-3 full, 4-6 half, 7+ flat ---------- */
  {
    const uid = 'dim';
    // defused 5/5 maxCombo 5: coins 10+10+2=22, xp 15+15+5=35
    const expected = [
      [22, 35], [22, 35], [22, 35],
      [11, 17], [11, 17], [11, 17],
      [10, 15], [10, 15],
    ];
    for (let r = 0; r < expected.length; r++) {
      const { start } = await playCorrect(uid, 5);
      backdateRunStart(start.runId, 60_000);
      const fin = await post(uid, `/game/bomb/runs/${start.runId}/finish`, {});
      const s = fin.data.summary;
      check(`diminishing run ${r + 1} grants ${expected[r][0]}c/${expected[r][1]}xp`,
        s.coinsGranted === expected[r][0] && s.xpGranted === expected[r][1] &&
          s.coinsRequested === expected[r][0] && s.xpRequested === expected[r][1],
        JSON.stringify(s));
      if (r === 3) check('half note explains', s.rewardNoteTh.includes('ครึ่งหนึ่ง'), s.rewardNoteTh);
      if (r === 6) check('flat note explains', s.rewardNoteTh.includes('คงที่'), s.rewardNoteTh);
    }
  }

  /* ---------- daily bomb coin cap 180 ---------- */
  {
    const uid = 'bombcap';
    db.prepare(
      'INSERT INTO economy_daily (uid, date_key, coins_earned, xp_earned, bomb_coins) VALUES (?, ?, 175, 0, 175)'
    ).run(uid, bangkokDateKey());
    const { start } = await playCorrect(uid, 10); // requested 35c/55xp
    backdateRunStart(start.runId, 60_000);
    const fin = await post(uid, `/game/bomb/runs/${start.runId}/finish`, {});
    const s = fin.data.summary;
    check('bomb daily cap trims coins to 5', s.coinsGranted === 5 && s.coinsRequested === 35, JSON.stringify(s));
    check('xp unaffected by bomb coin cap', s.xpGranted === 55);
    check('cap note names 180/day', s.rewardNoteTh.includes('180'), s.rewardNoteTh);
    const daily = db.prepare('SELECT bomb_coins FROM economy_daily WHERE uid = ? AND date_key = ?')
      .get(uid, bangkokDateKey());
    check('bomb_coins counter at cap', daily.bomb_coins === 180, `got ${daily.bomb_coins}`);
  }

  /* ---------- global daily caps still apply ---------- */
  {
    const uid = 'globalcap';
    db.prepare(
      'INSERT INTO economy_daily (uid, date_key, coins_earned, xp_earned, bomb_coins) VALUES (?, ?, 590, 890, 0)'
    ).run(uid, bangkokDateKey());
    const { start } = await playCorrect(uid, 10); // requested 35c/55xp
    backdateRunStart(start.runId, 60_000);
    const s = (await post(uid, `/game/bomb/runs/${start.runId}/finish`, {})).data.summary;
    check('global caps trim to 10c/10xp', s.coinsGranted === 10 && s.xpGranted === 10, JSON.stringify(s));
    check('global cap note', s.rewardNoteTh.includes('600') && s.rewardNoteTh.includes('900'), s.rewardNoteTh);
  }

  /* ---------- ineligible: min defused / min duration ---------- */
  {
    const uid = 'short1';
    const { start } = await playCorrect(uid, 4);
    backdateRunStart(start.runId, 60_000);
    const s = (await post(uid, `/game/bomb/runs/${start.runId}/finish`, {})).data.summary;
    check('defused 4 ineligible', s.eligible === false && s.coinsGranted === 0 && s.xpGranted === 0);
    check('min defused note', s.rewardNoteTh.includes('อย่างน้อย 5'), s.rewardNoteTh);
  }
  {
    const uid = 'short2';
    const { start } = await playCorrect(uid, 5); // wall duration only a few seconds
    const s = (await post(uid, `/game/bomb/runs/${start.runId}/finish`, {})).data.summary;
    check('duration <20s ineligible', s.eligible === false && s.coinsGranted === 0, JSON.stringify(s));
    check('min duration note', s.rewardNoteTh.includes('20 วินาที'), s.rewardNoteTh);
  }

  /* ---------- abandon: no reward; new run abandons prior ---------- */
  {
    const uid = 'quitter';
    const { start } = await playCorrect(uid, 6);
    backdateRunStart(start.runId, 60_000);
    const ab = await post(uid, `/game/bomb/runs/${start.runId}/abandon`, {});
    check('abandon ok', ab.data.ok === true && ab.data.abandoned === true);
    check('abandon again idempotent', (await post(uid, `/game/bomb/runs/${start.runId}/abandon`, {})).data.abandoned === true);
    check('finish after abandon 409', (await post(uid, `/game/bomb/runs/${start.runId}/finish`, {})).status === 409);
    check('abandon writes no ledger reward', ledgerRows(uid).length === 0);

    const a = await post(uid, '/game/bomb/runs', { deck: 'math' });
    const b = await post(uid, '/game/bomb/runs', { deck: 'math' });
    check('prior run abandoned by new start', runRow(a.data.runId).status === 'abandoned');
    check('answer on abandoned prior 409',
      (await post(uid, `/game/bomb/runs/${a.data.runId}/answer`, {
        questionId: a.data.statement.id, answer: true,
      })).status === 409);
    backdateCurrent(b.data.runId, 1000);
    const ansB = await post(uid, `/game/bomb/runs/${b.data.runId}/answer`, {
      questionId: b.data.statement.id, answer: truthOf(b.data.runId),
    });
    check('new run playable', ansB.data.outcome === 'defused');
    await post(uid, `/game/bomb/runs/${b.data.runId}/abandon`, {});
  }

  /* ---------- idle expiry >30min ---------- */
  {
    const uid = 'idle';
    const start = await post(uid, '/game/bomb/runs', { deck: 'math' });
    db.prepare('UPDATE bomb_runs SET last_activity_at = ? WHERE id = ?')
      .run(Date.now() - 31 * 60 * 1000, start.data.runId);
    const ans = await post(uid, `/game/bomb/runs/${start.data.runId}/answer`, {
      questionId: start.data.statement.id, answer: true,
    });
    check('idle run answer 409', ans.status === 409);
    check('idle run abandoned in DB', runRow(start.data.runId).status === 'abandoned');
    check('idle run no reward ledger', ledgerRows(uid).length === 0);
  }

  /* ---------- old practice batch endpoint still works ---------- */
  {
    const res = await post('legacy', '/game/bomb/statements', { deck: 'math', count: 10 });
    check('practice batch still ok', res.status === 200 && res.data.statements.length === 10);
    check('practice batch keeps truth (0-reward mode)',
      res.data.statements.every((s) => typeof s.isTrue === 'boolean'));
  }
} finally {
  server.close();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
