/**
 * Integration tests for the server economy. Run with:
 *   npx tsx server/economyRoutes.test.mjs
 * Uses an in-memory SQLite DB + fake requireVerifiedUser (x-test-uid header).
 */
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import {
  registerEconomyRoutes,
  grantEconomyReward,
  grantExamReward,
  awardPvpMatchRewards,
  consumeMatchPowerup,
  applyAiWinDiminishing,
  applySameOpponentDiminishing,
  applyDailyCap,
  getEconomyLevelInfo,
  bangkokDateKey,
  setWeekendDoubleEnabled,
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

const db = new DatabaseSync(':memory:');
// Minimal PvP tables the economy reads for missions/badges/answered counts.
db.exec(`
  CREATE TABLE pvp_matches (
    id TEXT PRIMARY KEY, mode TEXT NOT NULL, room_code TEXT, subject TEXT NOT NULL,
    host_uid TEXT NOT NULL, status TEXT NOT NULL, questions_json TEXT NOT NULL,
    bot_level TEXT, roster_json TEXT, created_at INTEGER NOT NULL,
    started_at INTEGER, finished_at INTEGER, expires_at INTEGER NOT NULL
  );
  CREATE TABLE pvp_match_players (
    match_id TEXT NOT NULL, uid TEXT NOT NULL, display_name TEXT NOT NULL, team TEXT,
    is_bot INTEGER NOT NULL DEFAULT 0, score INTEGER NOT NULL DEFAULT 0,
    correct_count INTEGER NOT NULL DEFAULT 0, current_index INTEGER NOT NULL DEFAULT 0,
    finished INTEGER NOT NULL DEFAULT 0, left_flag INTEGER NOT NULL DEFAULT 0,
    question_started_at INTEGER, deadline_extension_sec INTEGER NOT NULL DEFAULT 0,
    fifty_used INTEGER NOT NULL DEFAULT 0, time_used INTEGER NOT NULL DEFAULT 0,
    flagged_count INTEGER NOT NULL DEFAULT 0, stats_recorded INTEGER NOT NULL DEFAULT 0,
    joined_at INTEGER NOT NULL, PRIMARY KEY (match_id, uid)
  );
  CREATE TABLE pvp_match_answers (
    match_id TEXT NOT NULL, uid TEXT NOT NULL, question_index INTEGER NOT NULL,
    choice_index INTEGER NOT NULL, correct INTEGER NOT NULL, points INTEGER NOT NULL,
    answered_at INTEGER NOT NULL, response_ms INTEGER NOT NULL,
    flagged INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (match_id, uid, question_index)
  );
  CREATE TABLE pvp_player_stats (
    uid TEXT PRIMARY KEY, display_name TEXT NOT NULL, wins INTEGER NOT NULL DEFAULT 0,
    losses INTEGER NOT NULL DEFAULT 0, draws INTEGER NOT NULL DEFAULT 0,
    matches INTEGER NOT NULL DEFAULT 0, points INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  );
`);

const audits = [];
// Real clock: disable the weekend double-coins event so exact-coin
// PvP/AI assertions hold even when the suite runs on Sat/Sun.
setWeekendDoubleEnabled(db, false, 'test');
const app = express();
app.use(express.json());
const router = express.Router();
registerEconomyRoutes(router, {
  db,
  requireVerifiedUser: () => (req, res, next) => {
    const uid = req.headers['x-test-uid'];
    if (!uid) return res.status(401).json({ error: 'no uid' });
    req.verifiedPrincipal = {
      id: uid,
      role: req.headers['x-test-role'] || 'STUDENT',
      status: 'ACTIVE',
    };
    return next();
  },
  logAudit: (p) => audits.push(p),
  getClientIp: () => 'test',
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
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}

try {
  console.log('pure helpers');
  eq('level xp0', getEconomyLevelInfo(0).level, 1);
  eq('level xp150', getEconomyLevelInfo(150).level, 2);
  eq('level xpInto', getEconomyLevelInfo(170).xpIntoLevel, 20);
  eq('cap clamp', applyDailyCap(100, 550, 600), 50);
  eq('cap exhausted', applyDailyCap(100, 600, 600), 0);
  eq('ai dim full', applyAiWinDiminishing(90, 65, 2).coins, 90);
  eq('ai dim half', applyAiWinDiminishing(90, 65, 3).coins, 45);
  eq('ai dim floor', applyAiWinDiminishing(90, 65, 6).coins, 5);
  eq('same-opp half', applySameOpponentDiminishing(80, 50, 4).coins, 40);
  eq('same-opp floor', applySameOpponentDiminishing(80, 50, 6).coins, 10);

  console.log('welcome + me shape');
  let r = await call('GET', '/economy/me', 'u-welcome');
  eq('me ok', r.json.ok, true);
  eq('welcome coins', r.json.wallet.coins, 90);
  eq('welcome xp', r.json.wallet.xp, 0);
  eq('default skin equipped', r.json.inventory.equippedSkin, 'skin-cat-student');
  eq('default frame equipped', r.json.inventory.equippedFrame, 'frame-basic');
  eq('caps dateKey', r.json.caps.dateKey, bangkokDateKey());
  eq('chest no free open', r.json.chest.freeAvailable, false);
  eq('chest nextCost 80 from first open', r.json.chest.nextCost, 80);
  eq('chest maxOpens', r.json.chest.maxOpens, 3);
  check('catalog skins', r.json.catalog.skins.length === 9);
  check('missions listed', r.json.missions.length === 8);
  check('legacy mission ids kept', ['play1','correct10','play3'].every((id) => r.json.missions.some((m) => m.id === id)));
  r = await call('GET', '/economy/me', 'u-welcome');
  eq('welcome not double-granted', r.json.wallet.coins, 90);
  eq('welcome not in daily cap', r.json.caps.coinsEarnedToday, 0);

  console.log('purchase: price tamper ignored, insufficient, replay, conflict');
  r = await call('POST', '/economy/purchase', 'u-buy', {
    itemType: 'skin', itemId: 'skin-owl', idempotencyKey: 'buy-owl-0001', price: 1,
  });
  eq('tamper purchase ok', r.json.ok, true);
  eq('catalog price charged (90-60)', r.json.wallet.coins, 30);
  check('tamper audited', audits.some((a) => a.eventType === 'ECONOMY_PRICE_TAMPER_FIELD'));
  check('skin owned', r.json.inventory.ownedSkins.includes('skin-owl'));
  r = await call('POST', '/economy/purchase', 'u-buy', {
    itemType: 'skin', itemId: 'skin-owl', idempotencyKey: 'buy-owl-0001',
  });
  eq('replay ok', r.json.ok, true);
  eq('replay flagged', r.json.replayed, true);
  eq('replay no double charge', r.json.wallet.coins, 30);
  r = await call('POST', '/economy/purchase', 'u-buy', {
    itemType: 'frame', itemId: 'frame-ocean', idempotencyKey: 'buy-owl-0001',
  });
  eq('key reuse different item 409', r.status, 409);
  eq('conflict code', r.json.code, 'IDEMPOTENCY_CONFLICT');
  r = await call('POST', '/economy/purchase', 'u-buy', {
    itemType: 'skin', itemId: 'skin-dragon', idempotencyKey: 'buy-dragon-01',
  });
  eq('insufficient 409', r.status, 409);
  eq('insufficient code', r.json.code, 'INSUFFICIENT_COINS');
  eq('insufficient no charge', r.json.wallet.coins, 30);
  r = await call('POST', '/economy/purchase', 'u-buy', {
    itemType: 'skin', itemId: 'skin-owl', idempotencyKey: 'buy-owl-0002',
  });
  eq('already owned 409', r.json.code, 'ALREADY_OWNED');
  r = await call('POST', '/economy/purchase', 'u-buy', {
    itemType: 'powerup', itemId: 'fifty', idempotencyKey: 'buy-fifty-01',
  });
  eq('powerup purchase 30-30', r.json.wallet.coins, 0);
  eq('powerup qty', r.json.inventory.powerups.fifty, 1);

  console.log('equip');
  r = await call('POST', '/economy/equip', 'u-buy', { itemType: 'skin', itemId: 'skin-fox' });
  eq('equip unowned 409', r.status, 409);
  eq('equip unowned code', r.json.code, 'NOT_OWNED');
  r = await call('POST', '/economy/equip', 'u-buy', { itemType: 'skin', itemId: 'skin-owl' });
  eq('equip owned ok', r.json.inventory.equippedSkin, 'skin-owl');
  r = await call('POST', '/economy/equip', 'u-buy', { itemType: 'accessory', itemId: null });
  eq('unequip accessory ok', r.json.ok, true);
  eq('accessory null', r.json.inventory.equippedAccessory, null);

  console.log('legacy import once + caps + catalog validation');
  r = await call('POST', '/economy/legacy-import', 'u-legacy', {
    coins: 99999, xp: 99999,
    ownedSkins: ['skin-fox', 'skin-hacked'],
    ownedFrames: ['frame-gold'],
    powerups: { fifty: 99, extraTime: 3 },
    ownedAccessories: ['hero_cape', 'nope'],
    equippedSkin: 'skin-fox', equippedFrame: 'frame-gold', equippedAccessory: 'hero_cape',
    arenaPowerups: { fiftyFifty: 99, hintRadar: 2 },
  });
  eq('legacy ok', r.json.ok, true);
  eq('legacy coins capped 500', r.json.importedCoins, 500);
  eq('legacy xp capped 1000', r.json.importedXp, 1000);
  eq('legacy wallet 90+500', r.json.wallet.coins, 590);
  eq('legacy powerup capped 5', r.json.inventory.powerups.fifty, 5);
  eq('legacy arena capped 5', r.json.inventory.arenaPowerups.fiftyFifty, 5);
  check('invalid skin filtered', !r.json.inventory.ownedSkins.includes('skin-hacked'));
  eq('legacy equipped skin', r.json.inventory.equippedSkin, 'skin-fox');
  r = await call('POST', '/economy/legacy-import', 'u-legacy', { coins: 500, xp: 0 });
  eq('legacy second 409', r.status, 409);
  eq('legacy second code', r.json.code, 'ALREADY_IMPORTED');
  eq('legacy second no grant', r.json.wallet.coins, 590);

  console.log('powerup consume (match hook)');
  eq('consume fifty', consumeMatchPowerup(db, { uid: 'u-legacy', matchId: 'm1', type: 'fifty' }), true);
  eq('consume replay same match', consumeMatchPowerup(db, { uid: 'u-legacy', matchId: 'm1', type: 'fifty' }), true);
  r = await call('GET', '/economy/me', 'u-legacy');
  eq('fifty decremented once', r.json.inventory.powerups.fifty, 4);
  eq('consume empty inventory', consumeMatchPowerup(db, { uid: 'u-welcome', matchId: 'm1', type: 'fifty' }), false);

  console.log('daily cap enforcement (grant engine)');
  const big = grantEconomyReward(db, {
    uid: 'u-cap', coins: 1000, xp: 2000, source: 'test', idempotencyKey: 'cap-test-1',
  });
  eq('coins capped at 600', big.grantedCoins, 600);
  eq('xp capped at 900', big.grantedXp, 900);
  const after = grantEconomyReward(db, {
    uid: 'u-cap', coins: 50, xp: 50, source: 'test', idempotencyKey: 'cap-test-2',
  });
  eq('cap exhausted coins 0', after.grantedCoins, 0);
  eq('cap exhausted xp 0', after.grantedXp, 0);
  const replay = grantEconomyReward(db, {
    uid: 'u-cap', coins: 1000, xp: 2000, source: 'test', idempotencyKey: 'cap-test-1',
  });
  eq('grant replay flag', replay.replayed, true);
  eq('grant replay amounts', replay.grantedCoins, 600);

  console.log('exam reward + sub-caps + idempotency');
  const exam = grantExamReward(db, { uid: 'u-exam', sessionId: 's1', score: 10, totalQuestions: 10 });
  eq('exam coins min(50,20)', exam.grantedCoins, 20);
  eq('exam xp 50', exam.grantedXp, 50);
  const examReplay = grantExamReward(db, { uid: 'u-exam', sessionId: 's1', score: 10, totalQuestions: 10 });
  eq('exam replay', examReplay.replayed, true);
  eq('exam too short null', grantExamReward(db, { uid: 'u-exam', sessionId: 's2', score: 4, totalQuestions: 4 }), null);
  let examCoins = 20;
  for (let i = 0; i < 10; i++) {
    examCoins += grantExamReward(db, {
      uid: 'u-exam', sessionId: `sx${i}`, score: 30, totalQuestions: 30,
    }).grantedCoins;
  }
  eq('exam coin sub-cap 150/day', examCoins, 150);

  console.log('AI diminishing through match awards');
  const now = Date.now();
  const aiCoins = [];
  for (let i = 0; i < 7; i++) {
    const matchId = `ai-match-${i}`;
    db.prepare(
      `INSERT INTO pvp_matches (id, mode, subject, host_uid, status, questions_json, bot_level, created_at, started_at, finished_at, expires_at)
       VALUES (?, 'ai', 'all', 'u-ai', 'finished', '[]', 'easy', ?, ?, ?, ?)`
    ).run(matchId, now - 120000, now - 120000, now, now + 60000);
    for (let q = 0; q < 10; q++) {
      db.prepare(
        `INSERT INTO pvp_match_answers (match_id, uid, question_index, choice_index, correct, points, answered_at, response_ms)
         VALUES (?, 'u-ai', ?, 0, ?, 100, ?, 5000)`
      ).run(matchId, q, q < 5 ? 1 : 0, now - 60000 + q * 5000);
    }
    const [res] = awardPvpMatchRewards(db, {
      matchId, mode: 'ai', botLevel: 'easy',
      startedAt: now - 120000, finishedAt: now,
      winnerUids: ['u-ai'], winningTeam: null,
      players: [
        { uid: 'u-ai', isBot: false, team: null, correctCount: 5, currentIndex: 10, leftFlag: false, flaggedCount: 0, rank: 1 },
        { uid: `bot:${matchId}`, isBot: true, team: null, correctCount: 2, currentIndex: 10, leftFlag: false, flaggedCount: 0, rank: 2 },
      ],
    });
    aiCoins.push(res.grantedCoins);
  }
  eq('ai wins diminishing sequence', aiCoins.join(','), '25,25,25,12,12,12,5');

  console.log('PvP eligibility gates');
  const short = awardPvpMatchRewards(db, {
    matchId: 'gate-short', mode: '1v1', botLevel: null,
    startedAt: now - 10000, finishedAt: now,
    winnerUids: ['u-gate'], winningTeam: null,
    players: [
      { uid: 'u-gate', isBot: false, team: null, correctCount: 10, currentIndex: 10, leftFlag: false, flaggedCount: 0, rank: 1 },
      { uid: 'u-opp', isBot: false, team: null, correctCount: 0, currentIndex: 10, leftFlag: false, flaggedCount: 0, rank: 2 },
    ],
  });
  eq('duration<30s or answered<5 pays 0', short[0].grantedCoins, 0);
  eq('ineligible flagged', short[0].eligible, false);

  console.log('missions from server match tables + claim replay');
  const mNow = Date.now();
  db.prepare(
    `INSERT INTO pvp_matches (id, mode, subject, host_uid, status, questions_json, created_at, started_at, finished_at, expires_at)
     VALUES ('mission-match', 'ai', 'all', 'u-mission', 'finished', '[]', ?, ?, ?, ?)`
  ).run(mNow - 120000, mNow - 120000, mNow, mNow + 60000);
  db.prepare(
    `INSERT INTO pvp_match_players (match_id, uid, display_name, joined_at) VALUES ('mission-match', 'u-mission', 'M', ?)`
  ).run(mNow - 120000);
  for (let q = 0; q < 10; q++) {
    db.prepare(
      `INSERT INTO pvp_match_answers (match_id, uid, question_index, choice_index, correct, points, answered_at, response_ms)
       VALUES ('mission-match', 'u-mission', ?, 0, 1, 100, ?, 5000)`
    ).run(q, mNow - 60000 + q * 5000);
  }
  r = await call('GET', '/economy/me', 'u-mission');
  const play1 = r.json.missions.find((m) => m.id === 'play1');
  eq('mission play1 progress', play1.progress, 1);
  eq('mission play1 claimable', play1.claimable, true);
  eq('mission correct10 claimable', r.json.missions.find((m) => m.id === 'correct10').claimable, true);
  r = await call('POST', '/economy/missions/play1/claim', 'u-mission', { idempotencyKey: 'claim-play1-a' });
  eq('claim reward 30', r.json.reward, 30);
  eq('claim wallet 90+30', r.json.wallet.coins, 120);
  r = await call('POST', '/economy/missions/play1/claim', 'u-mission', { idempotencyKey: 'claim-play1-b' });
  eq('claim replay flag', r.json.replayed, true);
  eq('claim replay no double grant', r.json.wallet.coins, 120);
  r = await call('POST', '/economy/missions/play3/claim', 'u-mission', { idempotencyKey: 'claim-play3-a' });
  eq('incomplete mission 409', r.status, 409);
  eq('incomplete code', r.json.code, 'MISSION_INCOMPLETE');

  console.log('chest paid-only quota + replay');
  r = await call('POST', '/economy/legacy-import', 'u-chest', { coins: 500, xp: 0 });
  const chestStartCoins = r.json.wallet.coins;
  const opens = [];
  for (let i = 0; i < 3; i++) {
    r = await call('POST', '/economy/chest/open', 'u-chest', { idempotencyKey: `chest-open-${i}` });
    opens.push(r);
    eq(`chest open ${i + 1} ok`, r.json.ok, true);
    check(`chest reward shape ${i + 1}`, typeof r.json.reward.id === 'string' && typeof r.json.reward.coinsAwarded === 'number');
  }
  eq('chest first open charged 80 (no free)', opens[0].json.wallet.coins, chestStartCoins - 80 + opens[0].json.reward.coinsAwarded);
  eq('chest freeAvailable false after first open', opens[0].json.chest.freeAvailable, false);
  eq('chest nextCost still 80 after first open', opens[0].json.chest.nextCost, 80);
  eq('chest opensToday 3', opens[2].json.chest.opensToday, 3);
  eq('chest free gone', opens[2].json.chest.freeAvailable, false);
  r = await call('POST', '/economy/chest/open', 'u-chest', { idempotencyKey: 'chest-open-3' });
  eq('chest 4th 409', r.status, 409);
  eq('chest quota code', r.json.code, 'CHEST_QUOTA_REACHED');
  const coinsBeforeReplay = r.json.wallet.coins;
  r = await call('POST', '/economy/chest/open', 'u-chest', { idempotencyKey: 'chest-open-0' });
  eq('chest replay ok', r.json.ok, true);
  eq('chest replay same reward', r.json.reward.id, opens[0].json.reward.id);
  eq('chest replay no charge', r.json.wallet.coins, coinsBeforeReplay);

  console.log('pet treat cost/quota');
  for (let i = 0; i < 3; i++) {
    r = await call('POST', '/economy/pet/treat', 'u-pet', { idempotencyKey: `pet-treat-${i}` });
    eq(`pet treat ${i + 1} ok`, r.json.ok, true);
  }
  eq('pet wallet 90-75', r.json.wallet.coins, 15);
  eq('pet treat cosmetic: xp 0 (no XP reward)', r.json.wallet.xp, 0);
  r = await call('POST', '/economy/pet/treat', 'u-pet', { idempotencyKey: 'pet-treat-3' });
  eq('pet 4th 409', r.status, 409);
  eq('pet quota code', r.json.code, 'PET_TREAT_QUOTA_REACHED');

  console.log('admin ledger authorization');
  r = await call('GET', '/economy/admin/ledger?uid=u-buy', 'u-buy');
  eq('student ledger 403', r.status, 403);
  r = await call('GET', '/economy/admin/ledger?uid=u-buy&limit=5', 'admin1', undefined, 'ADMIN');
  eq('admin ledger ok', r.json.ok, true);
  check('admin ledger entries', r.json.entries.length > 0 && r.json.entries.every((e) => e.uid === 'u-buy'));
  r = await call('GET', '/economy/admin/ledger', 'admin2', undefined, 'super_admin');
  eq('super_admin (lowercase) ok', r.json.ok, true);

  console.log('rate limit strict bucket');
  let limited = false;
  for (let i = 0; i < 12; i++) {
    r = await call('POST', '/economy/purchase', 'u-spam', {
      itemType: 'powerup', itemId: 'fifty', idempotencyKey: `spam-buy-${i}`,
    });
    if (r.status === 429) limited = true;
  }
  check('strict rate limit 429 within 12 posts', limited);
} finally {
  server.close();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
