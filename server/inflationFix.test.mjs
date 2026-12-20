/**
 * Regression tests for inflated practice-mode rewards (2026-12-20 incident:
 * one Bomb Defusal game granted +7,572 coins / +5,077 XP, Lv.97).
 * Run: npx tsx server/inflationFix.test.mjs
 */
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { ensureEconomySchema, ensureEconomyWallet, clampInflatedWallets } from './economyRoutes.ts';
import { createActivityMonitorRouter } from './activityMonitorRoutes.ts';

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => {
  if (cond) { passed++; console.log(`  ok - ${name}`); }
  else { failed++; console.error(`  FAIL - ${name} ${extra}`); }
};

const db = new DatabaseSync(':memory:');
db.exec(`
  CREATE TABLE user_presence (user_id TEXT PRIMARY KEY, display_name TEXT NOT NULL,
    email TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'STUDENT',
    current_module TEXT NOT NULL DEFAULT 'dashboard', current_label TEXT NOT NULL DEFAULT '',
    activity_state TEXT NOT NULL DEFAULT 'ACTIVE', total_active_sec INTEGER NOT NULL DEFAULT 0,
    total_paused_sec INTEGER NOT NULL DEFAULT 0, total_game_runs INTEGER NOT NULL DEFAULT 0,
    total_pause_events INTEGER NOT NULL DEFAULT 0, game_profile_json TEXT,
    last_seen_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE user_activity_events (id TEXT PRIMARY KEY, user_id TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '', category TEXT NOT NULL, event_type TEXT NOT NULL,
    module_key TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
    duration_sec INTEGER NOT NULL DEFAULT 0, paused_sec INTEGER NOT NULL DEFAULT 0,
    meta_json TEXT, created_at TEXT NOT NULL);
  CREATE TABLE user_game_runs (id TEXT PRIMARY KEY, user_id TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '', game_mode TEXT NOT NULL, title TEXT NOT NULL,
    subject_filter TEXT NOT NULL DEFAULT 'all', victory INTEGER NOT NULL DEFAULT 0,
    score INTEGER NOT NULL DEFAULT 0, total_items INTEGER NOT NULL DEFAULT 0,
    accuracy REAL NOT NULL DEFAULT 0, max_combo INTEGER NOT NULL DEFAULT 0,
    floors_cleared INTEGER NOT NULL DEFAULT 0, stars_earned INTEGER NOT NULL DEFAULT 0,
    active_sec INTEGER NOT NULL DEFAULT 0, paused_sec INTEGER NOT NULL DEFAULT 0,
    coins_earned INTEGER NOT NULL DEFAULT 0, xp_earned INTEGER NOT NULL DEFAULT 0,
    meta_json TEXT, completed_at TEXT NOT NULL);
  CREATE TABLE user_coin_ledger (id TEXT PRIMARY KEY, user_id TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '', direction TEXT NOT NULL DEFAULT 'EARN',
    source_type TEXT NOT NULL, source_label TEXT NOT NULL,
    delta_coins INTEGER NOT NULL DEFAULT 0, delta_xp INTEGER NOT NULL DEFAULT 0,
    balance_after INTEGER NOT NULL DEFAULT 0, detail TEXT NOT NULL DEFAULT '',
    breakdown_json TEXT, related_run_id TEXT, created_at TEXT NOT NULL);
`);
ensureEconomySchema(db);

// Inflated wallet like the incident: 13,930 coins, XP for Lv.97 (96*150=14400)
db.prepare(`INSERT INTO economy_wallets (uid, coins, xp, legacy_imported_at, created_at, updated_at)
            VALUES ('mali', 13930, 14400, 1, 1, 1)`).run();
const clamped = clampInflatedWallets(db);
check('clamp migration clamps inflated wallet', clamped === 1, `clamped=${clamped}`);
let w = db.prepare('SELECT coins, xp FROM economy_wallets WHERE uid=?').get('mali');
check('coins clamped to 1000', w.coins === 1000, JSON.stringify(w));
check('xp clamped to 1500 (Lv.11)', w.xp === 1500, JSON.stringify(w));
const adj = db.prepare(
  "SELECT coins_delta, xp_delta FROM economy_ledger WHERE uid='mali' AND idempotency_key='inflation_clamp_2026'"
).get();
check('ledger adjustment recorded', adj && adj.coins_delta === -12930 && adj.xp_delta === -12900,
  JSON.stringify(adj));
check('clamp idempotent (second run no-op)', clampInflatedWallets(db) === 0);
// Legit growth past cap after one-time clamp is allowed
db.prepare("UPDATE economy_wallets SET coins=2500 WHERE uid='mali'").run();
check('post-clamp legit balance not re-clamped', clampInflatedWallets(db) === 0 &&
  db.prepare("SELECT coins FROM economy_wallets WHERE uid='mali'").get().coins === 2500);
db.prepare("UPDATE economy_wallets SET coins=1000 WHERE uid='mali'").run();

// Activity router with fake principal
const app = express();
app.use(express.json());
app.use('/api', createActivityMonitorRouter(db, {
  sessionCookieName: 'sid',
  firebasePrincipalResolver: async () => ({
    id: 'mali', email: 'mali@m.com', displayName: 'พี่มะลิ ป.6/2',
    role: 'STUDENT', status: 'ACTIVE', authSource: 'firebase',
  }),
}));
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer a.b.c' };

// Forged perfect bomb game exactly like the incident
let res = await fetch(`${base}/api/activity/game-run`, {
  method: 'POST', headers,
  body: JSON.stringify({
    gameMode: 'bomb_defusal', title: 'กู้ระเบิดถูก-ผิด: ภาษาไทย & ภาษาอังกฤษ',
    victory: true, score: 232, totalItems: 241, accuracy: 96, maxCombo: 138,
    activeSec: 450, coinsEarned: 7572, xpEarned: 5077, balanceAfter: 13930,
    coinBreakdown: [{ label: 'โบนัสคอมโบ', coins: 2974 }],
    gameProfile: { xp: 14400, level: 97, coins: 13930, petName: 'x' },
  }),
});
check('game-run accepted as practice log', res.status === 200, `status=${res.status}`);
const run = db.prepare('SELECT coins_earned, xp_earned FROM user_game_runs WHERE user_id=?').get('mali');
check('practice run grants 0 coins / 0 XP', run.coins_earned === 0 && run.xp_earned === 0,
  JSON.stringify(run));
check('no client coin-ledger row written',
  db.prepare('SELECT COUNT(*) n FROM user_coin_ledger').get().n === 0);
const presence = JSON.parse(
  db.prepare('SELECT game_profile_json FROM user_presence WHERE user_id=?').get('mali').game_profile_json);
check('presence profile overridden by server wallet (not Lv.97/13930)',
  presence.coins === 1000 && presence.xp === 1500 && presence.level === 11,
  JSON.stringify(presence));

// Forged direct coin-ledger post is skipped
res = await fetch(`${base}/api/activity/coin-ledger`, {
  method: 'POST', headers,
  body: JSON.stringify({ sourceType: 'bomb_defusal', deltaCoins: 7572, deltaXp: 5077, balanceAfter: 13930 }),
});
const body = await res.json();
check('coin-ledger POST skipped', body.skipped === true, JSON.stringify(body));
check('still no client ledger rows',
  db.prepare('SELECT COUNT(*) n FROM user_coin_ledger').get().n === 0);

// Self ledger reflects server economy only (clamp adjustment, no +7572)
res = await fetch(`${base}/api/activity/my-ledger`, { headers });
const ledger = await res.json();
check('my-ledger has no inflated grant',
  !ledger.coinLedger.some((e) => e.deltaCoins === 7572) &&
  ledger.coinLedger.some((e) => e.sourceType === 'inflation_clamp_2026'),
  JSON.stringify(ledger.coinLedger.map((e) => [e.sourceType, e.deltaCoins])));
check('my-ledger game run shows 0 rewards',
  ledger.gameRuns[0].coinsEarned === 0 && ledger.gameRuns[0].xpEarned === 0);

server.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
