/**
 * Tests for the env-gated Turso durable mirror. Run with:
 *   npx tsx server/durableMirror.test.mjs
 *
 * Local mode only: DURABLE_MIRROR=on + a file libSQL DB in a temp dir
 * (no Turso credentials, no network). Simulates Render restarts by
 * deleting the local SQLite file and booting a fresh one against the
 * same libSQL file.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'durable-mirror-test-'));
const tursoPath = path.join(tmpDir, 'turso-local.db');

// Start dark: no Turso env, no DURABLE_MIRROR.
delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
delete process.env.DURABLE_MIRROR;
process.env.TURSO_LOCAL_PATH = tursoPath;

const {
  DURABLE_TABLES,
  EXCLUDED_TABLES,
  bootDurableMirror,
  durableMirrorEnabled,
  flushDurableMirror,
  mutatedDurableTable,
  resetDurableMirrorStateForTests,
} = await import('./durableMirror.ts');
const { getAuthDatabase } = await import('./db.ts');

console.log('table classification');
{
  const serverDir = path.dirname(fileURLToPath(import.meta.url));
  const allTables = new Set();
  for (const file of fs.readdirSync(serverDir)) {
    if (!file.endsWith('.ts')) continue;
    const source = fs.readFileSync(path.join(serverDir, file), 'utf8');
    for (const match of source.matchAll(/CREATE TABLE IF NOT EXISTS ([a-z_0-9]+)/g)) {
      allTables.add(match[1]);
    }
  }
  const mirrored = new Set(DURABLE_TABLES.map((s) => s.table));
  const excluded = new Set(EXCLUDED_TABLES);
  // Tables that live only in Turso (defined in durableMirror.ts).
  const remoteOnly = new Set([
    'durable_snapshots',
    'durable_rows',
    'protected_question_overrides',
  ]);
  const unclassified = [...allTables].filter(
    (t) => !mirrored.has(t) && !excluded.has(t) && !remoteOnly.has(t)
  );
  eq('every local table is classified mirrored/excluded', unclassified.join(','), '');
  eq(
    'no table is both mirrored and excluded',
    [...mirrored].filter((t) => excluded.has(t)).join(','),
    ''
  );
  check('app_migrations is never mirrored', excluded.has('app_migrations') && !mirrored.has('app_migrations'));
  check('protected_questions uses overrides, not snapshots', !mirrored.has('protected_questions'));
  check('user_presence excluded (ephemeral)', excluded.has('user_presence'));
  console.log(`  (${allTables.size - remoteOnly.size} local tables: ${mirrored.size} mirrored, ${excluded.size} excluded)`);

  eq('mutation detection: insert users', mutatedDurableTable('INSERT INTO users (id) VALUES (?)'), 'users');
  eq('mutation detection: update wallet', mutatedDurableTable('UPDATE economy_wallets SET coins = ?'), 'economy_wallets');
  eq('mutation detection: questions not snapshot', mutatedDurableTable('UPDATE protected_questions SET qc_status = ?'), null);
  eq('mutation detection: app_migrations ignored', mutatedDurableTable('INSERT OR REPLACE INTO app_migrations (key) VALUES (?)'), null);
  eq('mutation detection: presence ignored', mutatedDurableTable('INSERT INTO user_presence (user_id) VALUES (?)'), null);
  eq('mutation detection: select ignored', mutatedDurableTable('SELECT * FROM users'), null);
}

console.log('dark mode (no env): inert, no early seeding');
{
  eq('disabled without env', durableMirrorEnabled(), false);
  const db = getAuthDatabase(path.join(tmpDir, 'dark.db'));
  const summary = await bootDurableMirror(db);
  eq('boot reports disabled', summary.enabled, false);
  const count = db.prepare('SELECT COUNT(*) AS c FROM protected_questions').get().c;
  eq('question bank NOT seeded early in dark mode', Number(count), 0);
  db.prepare(
    `INSERT INTO users (id, username, email, display_name, role, created_at, updated_at)
     VALUES ('dark-user', 'dark', 'dark@example.com', 'Dark', 'STUDENT', '2027-01-01', '2027-01-01')`
  ).run();
  await flushDurableMirror(db); // must be a no-op, not throw
  check('flush is a no-op in dark mode', true);
  check('no libSQL file created in dark mode', !fs.existsSync(tursoPath));
  db.close();
}

console.log('enabled local mode: boot, write, restart, restore');
process.env.DURABLE_MIRROR = 'on';
eq('enabled with DURABLE_MIRROR=on', durableMirrorEnabled(), true);

let seedCount;
let editedQuestionId;
let originalQcStatus;
let originalSubject;
const CUSTOM_ID = 'custom-question-durable-test';
{
  const db = getAuthDatabase(path.join(tmpDir, 'auth1.db'));
  const summary = await bootDurableMirror(db);
  eq('boot enabled', summary.enabled, true);
  eq('boot has no error', summary.error, null);
  seedCount = Number(db.prepare('SELECT COUNT(*) AS c FROM protected_questions').get().c);
  check('question bank seeded at boot when enabled', seedCount > 1000, `count=${seedCount}`);

  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  db.prepare(
    `INSERT INTO users (id, username, email, display_name, role, created_at, updated_at)
     VALUES ('student-1', 'student1', 's1@example.com', 'Student One', 'STUDENT', ?, ?)`
  ).run(nowIso, nowIso);
  db.prepare(
    `INSERT INTO sessions (id, token_hash, user_id, expires_at, created_at, last_seen_at)
     VALUES ('sess-1', 'hash-1', 'student-1', '2999-01-01', ?, ?)`
  ).run(nowIso, nowIso);
  db.prepare(
    `INSERT INTO economy_wallets (uid, coins, xp, created_at, updated_at)
     VALUES ('student-1', 777, 555, ?, ?)`
  ).run(nowMs, nowMs);
  db.prepare(
    `INSERT INTO daily_pretest_status (uid, date_key, attempts, best_score, passed_at, updated_at)
     VALUES ('student-1', '2027-01-01', 1, 18, ?, ?)`
  ).run(nowMs, nowMs);
  db.prepare(
    `INSERT INTO user_screen_snapshots (id, user_id, image_data_url, captured_at)
     VALUES ('snap-1', 'student-1', 'data:image/png;base64,AAAA', ?)`
  ).run(nowIso);
  // Ephemeral: must NOT come back after restart.
  db.prepare(
    `INSERT INTO user_presence (user_id, display_name, last_seen_at, updated_at)
     VALUES ('student-1', 'Student One', ?, ?)`
  ).run(nowIso, nowIso);

  // QC edit on a seeded question (diff override).
  const seedRow = db
    .prepare(
      "SELECT * FROM protected_questions WHERE qc_status != 'APPROVED' ORDER BY id LIMIT 1"
    )
    .get();
  check('found a non-APPROVED seed question to edit', Boolean(seedRow));
  editedQuestionId = seedRow.id;
  originalQcStatus = seedRow.qc_status;
  originalSubject = seedRow.subject;
  db.prepare('UPDATE protected_questions SET qc_status = ? WHERE id = ?').run(
    'APPROVED',
    editedQuestionId
  );
  // Human QC review row update (ai_qc_reviews snapshot).
  const aiRow = db.prepare('SELECT question_id FROM ai_qc_reviews LIMIT 1').get();
  check('ai_qc_reviews seeded', Boolean(aiRow));
  if (aiRow) {
    db.prepare('UPDATE ai_qc_reviews SET status = ?, reviewer = ? WHERE question_id = ?').run(
      'HUMAN_REVIEWED',
      'test-admin',
      aiRow.question_id
    );
  }
  // Admin-created custom question (full-row override).
  const custom = { ...seedRow, id: CUSTOM_ID, code: 'CUSTOM-DURABLE-1', question_text: 'คำถามที่แอดมินสร้างเอง (ทดสอบ durable)', source_tag: 'ADMIN_CUSTOM' };
  const columns = Object.keys(custom);
  db.prepare(
    `INSERT INTO protected_questions (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`
  ).run(...columns.map((c) => custom[c]));

  await flushDurableMirror(db);
  db.close();
  // Simulate Render ephemeral disk: local DB gone, libSQL file remains.
  for (const suffix of ['', '-wal', '-shm']) {
    fs.rmSync(path.join(tmpDir, `auth1.db${suffix}`), { force: true });
  }
  resetDurableMirrorStateForTests();
}

// Inspect what actually landed in the libSQL file.
{
  const { createClient } = await import('@libsql/client');
  const client = createClient({ url: `file:${tursoPath}` });
  const snapshots = await client.execute(
    'SELECT DISTINCT table_name FROM durable_snapshots ORDER BY table_name'
  );
  const snapshotTables = snapshots.rows.map((r) => String(r.table_name));
  check('wallet snapshot stored', snapshotTables.includes('economy_wallets'));
  check('users snapshot stored', snapshotTables.includes('users'));
  check('app_migrations NOT in snapshots', !snapshotTables.includes('app_migrations'));
  check('protected_questions NOT in snapshots', !snapshotTables.includes('protected_questions'));
  check('user_presence NOT in snapshots', !snapshotTables.includes('user_presence'));
  const overrides = await client.execute(
    'SELECT question_id, override_json FROM protected_question_overrides ORDER BY question_id'
  );
  eq('exactly 2 question overrides stored', overrides.rows.length, 2);
  const byId = new Map(overrides.rows.map((r) => [String(r.question_id), JSON.parse(String(r.override_json))]));
  check('custom question stored as full row', Boolean(byId.get(CUSTOM_ID)?.full));
  const editedPayload = byId.get(editedQuestionId);
  check(
    'seeded QC edit stored as changed fields only',
    editedPayload?.fields?.qc_status === 'APPROVED' && !('question_text' in (editedPayload.fields ?? {})),
    JSON.stringify(editedPayload)
  );
  client.close();
}

{
  const db = getAuthDatabase(path.join(tmpDir, 'auth2.db'));
  const summary = await bootDurableMirror(db);
  eq('restart boot has no error', summary.error, null);
  eq('users restored', summary.hydrate.restored.users, 1);
  eq('wallets restored', summary.hydrate.restored.economy_wallets, 1);

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get('student-1');
  eq('user restored after restart', user?.username, 'student1');
  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get('sess-1');
  eq('session restored (no forced logout)', session?.user_id, 'student-1');
  const wallet = db.prepare('SELECT * FROM economy_wallets WHERE uid = ?').get('student-1');
  eq('coins restored', wallet?.coins, 777);
  eq('xp restored', wallet?.xp, 555);
  const pretest = db
    .prepare('SELECT * FROM daily_pretest_status WHERE uid = ?')
    .get('student-1');
  eq('daily pretest pass restored', pretest?.best_score, 18);
  const snapshot = db.prepare('SELECT * FROM user_screen_snapshots WHERE id = ?').get('snap-1');
  eq('screenshot restored (per-row mirror)', snapshot?.user_id, 'student-1');
  const presenceCount = Number(
    db.prepare('SELECT COUNT(*) AS c FROM user_presence').get().c
  );
  eq('presence NOT restored (ephemeral)', presenceCount, 0);
  const humanReview = db
    .prepare("SELECT COUNT(*) AS c FROM ai_qc_reviews WHERE status = 'HUMAN_REVIEWED'")
    .get().c;
  eq('human QC review restored', Number(humanReview), 1);

  const total = Number(db.prepare('SELECT COUNT(*) AS c FROM protected_questions').get().c);
  eq('bank size = seed + 1 custom', total, seedCount + 1);
  const edited = db
    .prepare('SELECT * FROM protected_questions WHERE id = ?')
    .get(editedQuestionId);
  eq('QC status override re-applied', edited?.qc_status, 'APPROVED');
  eq('untouched seed column still from seed', edited?.subject, originalSubject);
  const custom = db.prepare('SELECT * FROM protected_questions WHERE id = ?').get(CUSTOM_ID);
  check('custom question restored', Boolean(custom));
  eq('custom question text intact', custom?.question_text, 'คำถามที่แอดมินสร้างเอง (ทดสอบ durable)');

  // Revert the QC edit back to the seed value: the override must be
  // deleted on sync (trusted baseline + overrides applied this boot).
  db.prepare('UPDATE protected_questions SET qc_status = ? WHERE id = ?').run(
    originalQcStatus,
    editedQuestionId
  );
  await flushDurableMirror(db);
  db.close();
  for (const suffix of ['', '-wal', '-shm']) {
    fs.rmSync(path.join(tmpDir, `auth2.db${suffix}`), { force: true });
  }
  resetDurableMirrorStateForTests();
}

{
  const db = getAuthDatabase(path.join(tmpDir, 'auth3.db'));
  const summary = await bootDurableMirror(db);
  eq('second restart boot has no error', summary.error, null);
  const edited = db
    .prepare('SELECT * FROM protected_questions WHERE id = ?')
    .get(editedQuestionId);
  eq('reverted QC status stays at seed value', edited?.qc_status, originalQcStatus);
  const custom = db.prepare('SELECT id FROM protected_questions WHERE id = ?').get(CUSTOM_ID);
  check('custom question still restored', Boolean(custom));
  const wallet = db.prepare('SELECT coins FROM economy_wallets WHERE uid = ?').get('student-1');
  eq('coins survive second restart', wallet?.coins, 777);
  db.close();
  resetDurableMirrorStateForTests();
}

console.log('DURABLE_MIRROR=off overrides Turso env');
{
  process.env.DURABLE_MIRROR = 'off';
  process.env.TURSO_DATABASE_URL = 'libsql://example.invalid';
  eq('off wins over URL', durableMirrorEnabled(), false);
  delete process.env.TURSO_DATABASE_URL;
  delete process.env.DURABLE_MIRROR;
  eq('dark again after env cleanup', durableMirrorEnabled(), false);
}

fs.rmSync(tmpDir, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
