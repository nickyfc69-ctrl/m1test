import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { Client } from '@libsql/client';

/**
 * Durable mirror to Turso (libSQL) — env-gated, DARK BY DEFAULT.
 *
 * The local SQLite file (node:sqlite DatabaseSync) stays the synchronous
 * working store; no call site changes. When enabled, this module:
 *   1. wraps db.prepare/db.exec so every write to a mirrored table
 *      schedules a debounced async snapshot of that table (JSON chunks,
 *      1 chunk = 1 row) into Turso `durable_snapshots`
 *      (`durable_rows` per-row for large screenshot rows),
 *   2. hydrates mirrored tables back from Turso on boot, before routes
 *      are mounted (only empty local tables are restored; a non-empty
 *      local table is treated as newer and mirrored back up),
 *   3. keeps only the admin difference from the code seed for
 *      `protected_questions` in `protected_question_overrides`
 *      (changed columns for seeded questions, full row for
 *      admin-created/dynamic questions) and re-applies it after seeding.
 *
 * Enabled when DURABLE_MIRROR=on, or when TURSO_DATABASE_URL is set
 * (DURABLE_MIRROR=off forces it off). With neither, this module is
 * completely inert: no client is created, @libsql/client is never
 * imported at runtime (dynamic import below), and boot does not seed
 * the question bank early — behaviour is identical to before.
 *
 * Local test mode: DURABLE_MIRROR=on with no TURSO_DATABASE_URL uses a
 * local libSQL file (TURSO_LOCAL_PATH, default data/turso-local.db).
 * Secrets come only from env (TURSO_DATABASE_URL / TURSO_AUTH_TOKEN);
 * never hardcode them.
 *
 * Ported from upstream tursoDurableStore.ts + tursoQuestionQcStore.ts +
 * the durable part of tursoDb.ts, with the table list adapted to this
 * clone's 65 tables. Upstream production lessons kept: `connection:
 * close` on every remote request (pooled socket dies after ~1.9 MB),
 * paged override restore (50 rows/page, retry, client rotation).
 */

/* ------------------------------------------------------------------ */
/* Table classification: every local table is exactly one of these.    */
/* ------------------------------------------------------------------ */

export interface DurableTableSpec {
  table: string;
  /** ORDER BY clause used when applying the row cap (latest first). */
  orderBy?: string;
  /** Keep at most this many rows in the snapshot (latest first). */
  maxRows?: number;
  /** Large-row tables: mirror row by row, writing only changed rows. */
  perRow?: boolean;
  /** Debounce before snapshotting after a write (ms). */
  debounceMs?: number;
}

const DEFAULT_DEBOUNCE_MS = 1200;

/**
 * Mirrored tables, in hydrate order (FK parents first: users ->
 * sessions/links/student_states -> everything else; most other tables
 * carry uid as plain TEXT with no FK). Frequent/large tables get caps
 * and longer debounces so full-table snapshots cannot stall the event
 * loop on Render's free CPU (upstream hit proxy 502s from this).
 */
export const DURABLE_TABLES: DurableTableSpec[] = [
  // Accounts first (FK parents)
  { table: 'users' },
  { table: 'sessions', orderBy: 'created_at DESC', maxRows: 5000 },
  { table: 'parent_student_links' },
  { table: 'parent_invite_codes', orderBy: 'created_at DESC', maxRows: 2000 },
  { table: 'student_states' },
  { table: 'shared_questions' },
  // Governance / settings
  { table: 'admin_announcement' },
  { table: 'curfew_settings' },
  { table: 'curfew_parent_codes' },
  { table: 'curfew_unlocks', orderBy: 'unlocked_at DESC', maxRows: 2000 },
  { table: 'daily_pretest_settings' },
  { table: 'daily_pretest_status' },
  { table: 'daily_pretest_sessions', orderBy: 'started_at DESC', maxRows: 5000 },
  { table: 'grade_plan_settings' },
  { table: 'student_grades' },
  { table: 'game_event_settings' },
  // Economy (coins/XP must survive deploys)
  { table: 'economy_wallets' },
  { table: 'economy_ledger', orderBy: 'created_at DESC', maxRows: 10000, debounceMs: 5000 },
  { table: 'economy_inventory' },
  { table: 'economy_daily', orderBy: 'date_key DESC', maxRows: 20000, debounceMs: 5000 },
  { table: 'economy_badges' },
  { table: 'user_coin_ledger', orderBy: 'created_at DESC', maxRows: 5000, debounceMs: 5000 },
  // Exam sessions / audit / activity
  { table: 'secure_exam_sessions', orderBy: 'updated_at DESC', maxRows: 2000, debounceMs: 5000 },
  { table: 'audit_logs', orderBy: 'timestamp DESC', maxRows: 5000, debounceMs: 10000 },
  { table: 'user_activity_events', orderBy: 'created_at DESC', maxRows: 2000, debounceMs: 20000 },
  { table: 'user_game_runs', orderBy: 'completed_at DESC', maxRows: 2000, debounceMs: 10000 },
  // Screenshots are large rows: per-row mirror, latest 40 only.
  { table: 'user_screen_snapshots', orderBy: 'captured_at DESC', maxRows: 40, perRow: true, debounceMs: 30000 },
  // QC work in progress
  { table: 'qc_batch_reviews', orderBy: 'created_at DESC', maxRows: 2000 },
  { table: 'qc_guided_sample' },
  { table: 'ai_qc_reviews' },
  // Game expansion: events, challenges, guilds, seen-question history
  { table: 'game_events', orderBy: 'created_at DESC', maxRows: 10000, debounceMs: 10000 },
  { table: 'game_badge_rewards' },
  { table: 'game_weekly_claims' },
  { table: 'friend_challenges', orderBy: 'created_at DESC', maxRows: 2000 },
  { table: 'challenge_attempts', orderBy: 'started_at DESC', maxRows: 5000 },
  { table: 'challenge_answers', orderBy: 'answered_at DESC', maxRows: 10000, debounceMs: 5000 },
  { table: 'practice_seen_questions', orderBy: 'seen_at DESC', maxRows: 50000, debounceMs: 10000 },
  { table: 'game_guilds' },
  { table: 'game_guild_members' },
  { table: 'guild_events', orderBy: 'created_at DESC', maxRows: 5000, debounceMs: 10000 },
  { table: 'game_guild_mission_claims' },
  { table: 'league_teams' },
  { table: 'league_members' },
  { table: 'game_pet_state' },
  { table: 'game_season_claims' },
  { table: 'game_quest_progress' },
  { table: 'game_weakness_stats' },
  // Game-mode runs (in-progress state + idempotent finish audit)
  { table: 'arena_runs', orderBy: 'created_at DESC', maxRows: 1000, debounceMs: 5000 },
  { table: 'bomb_runs', orderBy: 'started_at DESC', maxRows: 1000, debounceMs: 5000 },
  { table: 'game_modes2_runs', orderBy: 'created_at DESC', maxRows: 1000, debounceMs: 5000 },
  { table: 'game_modes3_runs', orderBy: 'created_at DESC', maxRows: 1000, debounceMs: 5000 },
  { table: 'game_modes4_runs', orderBy: 'created_at DESC', maxRows: 1000, debounceMs: 5000 },
  { table: 'game_modes5_runs', orderBy: 'last_activity_at DESC', maxRows: 1000, debounceMs: 5000 },
  { table: 'game_modes6_runs', orderBy: 'last_activity_at DESC', maxRows: 1000, debounceMs: 5000 },
  { table: 'game_modes7_runs', orderBy: 'last_activity_at DESC', maxRows: 1000, debounceMs: 5000 },
  // PvP
  { table: 'pvp_matches', orderBy: 'created_at DESC', maxRows: 1000, debounceMs: 5000 },
  { table: 'pvp_match_players', orderBy: 'joined_at DESC', maxRows: 5000, debounceMs: 5000 },
  { table: 'pvp_match_answers', orderBy: 'answered_at DESC', maxRows: 10000, debounceMs: 5000 },
  { table: 'pvp_player_stats' },
];

/**
 * Tables that must NEVER be snapshot-mirrored:
 * - protected_questions: seeded from code; only the admin diff is kept
 *   (protected_question_overrides, below).
 * - app_migrations: CRITICAL — hydrating seed keys before seeding would
 *   make the seeder believe the bank exists while the table is empty.
 * - user_presence: ephemeral heartbeat; restoring stale presence is wrong.
 * - server_backups: large payloads, already a backup in itself.
 * - verification_tokens / curfew_code_attempts: short-lived, safe to lose.
 */
export const EXCLUDED_TABLES: readonly string[] = [
  'protected_questions',
  'app_migrations',
  'user_presence',
  'server_backups',
  'verification_tokens',
  'curfew_code_attempts',
];

const DURABLE_TABLE_NAMES = new Set(DURABLE_TABLES.map((s) => s.table));
const CHUNK_MAX_CHARS = 400_000;

export function durableMirrorEnabled(): boolean {
  if (process.env.DURABLE_MIRROR === 'off') return false;
  if (process.env.DURABLE_MIRROR === 'on') return true;
  return Boolean((process.env.TURSO_DATABASE_URL || '').trim());
}

/* ------------------------------------------------------------------ */
/* Turso client (dynamic import: dark mode never loads @libsql/client) */
/* ------------------------------------------------------------------ */

let client: Client | null = null;
let clientPromise: Promise<Client> | null = null;
let remoteSchemaReady: Promise<void> | null = null;

async function getClient(): Promise<Client> {
  if (client) return client;
  if (!clientPromise) {
    clientPromise = (async () => {
      const { createClient } = await import('@libsql/client');
      const url = (process.env.TURSO_DATABASE_URL || '').trim();
      const authToken = (process.env.TURSO_AUTH_TOKEN || '').trim();
      if (url && !url.startsWith('file:')) {
        // Force a fresh socket per request: the pooled Turso socket dies
        // after ~1.9 MB read, which broke boot-time override restore
        // upstream (rev.15-17).
        const closeFetch = (input: never, init?: RequestInit) => {
          const req = input as unknown as Request;
          const headers = new Headers(init?.headers ?? req.headers);
          headers.set('connection', 'close');
          return fetch(new Request(req, { ...init, headers }));
        };
        client = createClient(
          authToken ? { url, authToken, fetch: closeFetch } : { url, fetch: closeFetch }
        );
      } else if (url) {
        client = createClient({ url });
      } else {
        // Local test mode (DURABLE_MIRROR=on, no Turso env): file DB.
        const localPath = (process.env.TURSO_LOCAL_PATH || 'data/turso-local.db').trim();
        if (localPath !== ':memory:') {
          fs.mkdirSync(path.dirname(path.resolve(process.cwd(), localPath)), {
            recursive: true,
          });
        }
        client = createClient({ url: `file:${localPath}` });
      }
      return client;
    })().catch((err) => {
      clientPromise = null;
      throw err;
    });
  }
  return clientPromise;
}

function resetClient(): void {
  try {
    client?.close();
  } catch {
    // ignore
  }
  client = null;
  clientPromise = null;
}

const REMOTE_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS durable_snapshots (
    table_name TEXT NOT NULL,
    chunk_index INTEGER NOT NULL,
    rows_json TEXT NOT NULL,
    row_count INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT,
    PRIMARY KEY (table_name, chunk_index)
  )`,
  `CREATE TABLE IF NOT EXISTS durable_rows (
    table_name TEXT NOT NULL,
    row_key TEXT NOT NULL,
    row_hash TEXT NOT NULL,
    row_json TEXT NOT NULL,
    updated_at TEXT,
    PRIMARY KEY (table_name, row_key)
  )`,
  `CREATE TABLE IF NOT EXISTS protected_question_overrides (
    question_id TEXT PRIMARY KEY,
    override_json TEXT NOT NULL,
    override_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
];

function ensureRemoteSchema(): Promise<void> {
  if (!remoteSchemaReady) {
    remoteSchemaReady = (async () => {
      const c = await getClient();
      await c.batch(REMOTE_SCHEMA_STATEMENTS, 'write');
    })().catch((err) => {
      remoteSchemaReady = null;
      throw err;
    });
  }
  return remoteSchemaReady;
}

type Row = Record<string, unknown>;

/** Execute with retry + client rotation (socket-death lesson). */
async function executeWithRetry(sql: string, args: unknown[]): Promise<Row[]> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const c = await getClient();
      const rs = await c.execute({ sql, args: args as never[] });
      return rs.rows as unknown as Row[];
    } catch (err) {
      lastErr = err;
      resetClient();
      if (attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
      }
    }
  }
  throw lastErr;
}

/* ------------------------------------------------------------------ */
/* Value encoding (blobs/bigints survive JSON)                         */
/* ------------------------------------------------------------------ */

function encodeValue(value: unknown): unknown {
  if (value instanceof Uint8Array) {
    return { __blob: Buffer.from(value).toString('base64') };
  }
  if (typeof value === 'bigint') return { __bigint: value.toString() };
  return value;
}

function decodeValue(value: unknown): unknown {
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    if (typeof rec.__blob === 'string') return Buffer.from(rec.__blob, 'base64');
    if (typeof rec.__bigint === 'string') return BigInt(rec.__bigint);
  }
  return value;
}

function encodeRow(row: Row): Row {
  const encoded: Row = {};
  for (const [key, value] of Object.entries(row)) encoded[key] = encodeValue(value);
  return encoded;
}

const yieldEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve));

function localTableExists(db: DatabaseSync, table: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?")
    .get(table) as { name: string } | undefined;
  return Boolean(row);
}

/* ------------------------------------------------------------------ */
/* Snapshot write path                                                 */
/* ------------------------------------------------------------------ */

/**
 * Scheduling is suspended from install until bootDurableMirror finishes
 * hydrating. Without this, lazy-schema cleanup/default writes during
 * boot could snapshot near-empty local tables over good Turso data
 * before hydration reads it. Tables whose hydrate read failed stay
 * blocked for the whole boot for the same reason.
 */
let suspended = true;
const hydrateFailedTables = new Set<string>();

let mirrorQueue: Promise<void> = Promise.resolve();
const pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();
const mirrorActive = new Set<string>();
const mirrorDirtyAgain = new Set<string>();

function enqueueMirror(db: DatabaseSync, spec: DurableTableSpec): void {
  if (mirrorActive.has(spec.table)) {
    mirrorDirtyAgain.add(spec.table);
    return;
  }
  mirrorActive.add(spec.table);
  mirrorQueue = mirrorQueue
    .then(() => mirrorTableNow(db, spec))
    .catch((err) => {
      console.error(
        `[durable] mirror ${spec.table} failed:`,
        err instanceof Error ? err.message : err
      );
    })
    .finally(() => {
      mirrorActive.delete(spec.table);
      if (mirrorDirtyAgain.delete(spec.table)) enqueueMirror(db, spec);
    });
}

async function mirrorTableNow(db: DatabaseSync, spec: DurableTableSpec): Promise<void> {
  if (hydrateFailedTables.has(spec.table)) return;
  if (!localTableExists(db, spec.table)) return;
  await ensureRemoteSchema();
  const order = spec.orderBy ? ` ORDER BY ${spec.orderBy}` : '';
  const limit = spec.maxRows ? ` LIMIT ${spec.maxRows}` : '';
  const rows = db.prepare(`SELECT * FROM ${spec.table}${order}${limit}`).all() as Row[];

  if (spec.perRow) {
    await mirrorTablePerRow(spec, rows);
    return;
  }

  const chunks: string[] = [];
  let current: string[] = [];
  let currentChars = 2;
  let rowsSinceYield = 0;
  for (const row of rows) {
    if (++rowsSinceYield >= 200) {
      rowsSinceYield = 0;
      await yieldEventLoop();
    }
    const json = JSON.stringify(encodeRow(row));
    if (current.length > 0 && currentChars + json.length + 1 > CHUNK_MAX_CHARS) {
      chunks.push(`[${current.join(',')}]`);
      current = [];
      currentChars = 2;
    }
    current.push(json);
    currentChars += json.length + 1;
  }
  chunks.push(`[${current.join(',')}]`);

  const now = new Date().toISOString();
  const c = await getClient();
  await c.batch(
    [
      { sql: 'DELETE FROM durable_snapshots WHERE table_name = ?', args: [spec.table] },
      ...chunks.map((rowsJson, index) => ({
        sql: 'INSERT INTO durable_snapshots (table_name, chunk_index, rows_json, row_count, updated_at) VALUES (?, ?, ?, ?, ?)',
        args: [spec.table, index, rowsJson, rows.length, now],
      })),
    ] as never,
    'write'
  );
}

async function mirrorTablePerRow(spec: DurableTableSpec, rows: Row[]): Promise<void> {
  const c = await getClient();
  // Screenshot rows are immutable once written (keyed by id): fetch
  // existing keys first and only stringify/hash rows Turso lacks.
  // Re-hashing all rows synchronously stalled the event loop upstream.
  const existingRows = await executeWithRetry(
    'SELECT row_key, row_hash FROM durable_rows WHERE table_name = ?',
    [spec.table]
  );
  const existing = new Map(
    existingRows.map((r) => [String(r.row_key), String(r.row_hash)])
  );
  const encodedRows: Array<{ rowKey: string; rowHash: string; json: string }> = [];
  for (const row of rows) {
    const rowKey = row.id != null ? String(row.id) : null;
    if (rowKey && existing.has(rowKey)) {
      encodedRows.push({ rowKey, rowHash: existing.get(rowKey) as string, json: '' });
      continue;
    }
    const json = JSON.stringify(encodeRow(row));
    const rowHash = crypto.createHash('sha256').update(json).digest('hex');
    encodedRows.push({ rowKey: rowKey ?? rowHash, rowHash, json });
    await yieldEventLoop();
  }
  const now = new Date().toISOString();
  const statements: Array<{ sql: string; args: unknown[] }> = [];
  const currentKeys = new Set(encodedRows.map((r) => r.rowKey));
  for (const key of existing.keys()) {
    if (!currentKeys.has(key)) {
      statements.push({
        sql: 'DELETE FROM durable_rows WHERE table_name = ? AND row_key = ?',
        args: [spec.table, key],
      });
    }
  }
  for (const row of encodedRows) {
    if (existing.get(row.rowKey) === row.rowHash) continue;
    statements.push({
      sql: `INSERT INTO durable_rows (table_name, row_key, row_hash, row_json, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(table_name, row_key) DO UPDATE SET
              row_hash = excluded.row_hash, row_json = excluded.row_json,
              updated_at = excluded.updated_at`,
      args: [spec.table, row.rowKey, row.rowHash, row.json, now],
    });
  }
  if (statements.length > 0) await c.batch(statements as never, 'write');
}

/** Schedule a debounced snapshot of one table; writes coalesce. */
export function scheduleDurableMirror(db: DatabaseSync, table: string): void {
  if (!durableMirrorEnabled() || suspended) return;
  if (!DURABLE_TABLE_NAMES.has(table) || hydrateFailedTables.has(table)) return;
  const spec = DURABLE_TABLES.find((s) => s.table === table);
  if (!spec) return;
  const existing = pendingTimers.get(table);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    pendingTimers.delete(table);
    enqueueMirror(db, spec);
  }, spec.debounceMs ?? DEFAULT_DEBOUNCE_MS);
  if (typeof timer.unref === 'function') timer.unref();
  pendingTimers.set(table, timer);
}

/** Flush all pending snapshots + question overrides (shutdown/tests). */
export async function flushDurableMirror(db: DatabaseSync): Promise<void> {
  if (!durableMirrorEnabled()) return;
  for (const [table, timer] of pendingTimers) {
    clearTimeout(timer);
    const spec = DURABLE_TABLES.find((s) => s.table === table);
    if (spec) enqueueMirror(db, spec);
  }
  pendingTimers.clear();
  // A table dirtied while its mirror ran re-enqueues from .finally, so
  // keep awaiting until the queue stops growing.
  for (;;) {
    const queue = mirrorQueue;
    await queue;
    if (queue === mirrorQueue && mirrorActive.size === 0) break;
  }
  await flushQuestionOverrideSync(db);
}

/* ------------------------------------------------------------------ */
/* Write interception (sync call sites unchanged)                      */
/* ------------------------------------------------------------------ */

const MUTATION_RE =
  /^\s*(?:insert(?:\s+or\s+\w+)?\s+into|replace\s+into|update(?:\s+or\s+\w+)?|delete\s+from)\s+["`[]?([a-zA-Z_][a-zA-Z0-9_]*)["`\]]?/i;

function mutatedTableName(sql: string): string | null {
  const match = MUTATION_RE.exec(sql);
  return match ? match[1].toLowerCase() : null;
}

export function mutatedDurableTable(sql: string): string | null {
  const table = mutatedTableName(sql);
  return table && DURABLE_TABLE_NAMES.has(table) ? table : null;
}

const installedDbs = new WeakSet<DatabaseSync>();

/**
 * Wrap prepare/exec so every write to a mirrored table schedules a
 * Turso snapshot, and every write to protected_questions schedules an
 * override diff sync. Reads pass through untouched. No-op when the
 * mirror is disabled. Safe to call once per db handle.
 */
export function installDurableMirror(db: DatabaseSync): void {
  if (!durableMirrorEnabled() || installedDbs.has(db)) return;
  installedDbs.add(db);

  const originalPrepare = db.prepare.bind(db);
  const originalExec = db.exec.bind(db);

  (db as { prepare: unknown }).prepare = (sql: string) => {
    const statement = originalPrepare(sql) as unknown as Record<string, unknown>;
    const mutated = mutatedTableName(sql);
    const table = mutated && DURABLE_TABLE_NAMES.has(mutated) ? mutated : null;
    const isQuestionWrite = mutated === 'protected_questions';
    if (!table && !isQuestionWrite) return statement;
    const originalRun = (statement.run as (...args: unknown[]) => unknown).bind(statement);
    statement.run = (...args: unknown[]) => {
      const result = originalRun(...args);
      if (table) scheduleDurableMirror(db, table);
      // No-op until the seed baseline is captured, so seeding writes
      // themselves never schedule a sync.
      if (isQuestionWrite) scheduleQuestionOverrideSync(db);
      return result;
    };
    return statement;
  };

  (db as { exec: unknown }).exec = (sql: string) => {
    const result = originalExec(sql);
    for (const part of sql.split(';')) {
      const mutated = mutatedTableName(part);
      if (mutated && DURABLE_TABLE_NAMES.has(mutated)) scheduleDurableMirror(db, mutated);
      if (mutated === 'protected_questions') scheduleQuestionOverrideSync(db);
    }
    return result;
  };
}

/* ------------------------------------------------------------------ */
/* Local schema registration (lazy ensure*Schema functions)            */
/* ------------------------------------------------------------------ */

/**
 * Create every mirrored table before hydration. This clone creates
 * tables lazily per module; without this step a not-yet-created table
 * would be silently skipped at hydrate time and its snapshot lost.
 * Dynamic imports keep dark mode (and db.ts) free of these modules.
 */
async function ensureAllLocalSchemas(db: DatabaseSync): Promise<void> {
  const [
    economy,
    curfew,
    dailyPretest,
    gameExpansion,
    gameModes2,
    gameModes3,
    gameModes4,
    gameModes5,
    gameModes6,
    gameModes7,
    arena,
    bomb,
    qcBatch,
    gradePlan,
    adminOverview,
    practice,
  ] = await Promise.all([
    import('./economyRoutes.ts'),
    import('./curfew.ts'),
    import('./dailyPretest.ts'),
    import('./gameExpansion.ts'),
    import('./gameModes2.ts'),
    import('./gameModes3.ts'),
    import('./gameModes4.ts'),
    import('./gameModes5.ts'),
    import('./gameModes6.ts'),
    import('./gameModes7.ts'),
    import('./arenaRunRoutes.ts'),
    import('./bombRunRoutes.ts'),
    import('./qcBatchRoutes.ts'),
    import('./gradePlan.ts'),
    import('./adminOverviewRoutes.ts'),
    import('./practiceGameRoutes.ts'),
  ]);
  economy.ensureEconomySchema(db);
  curfew.ensureCurfewSchema(db);
  dailyPretest.ensureDailyPretestSchema(db);
  gameExpansion.ensureGameExpansionSchema(db);
  gameModes2.ensureGameModes2Schema(db);
  gameModes3.ensureGameModes3Schema(db);
  gameModes4.ensureGameModes4Schema(db);
  gameModes5.ensureGameModes5Schema(db);
  gameModes6.ensureGameModes6Schema(db);
  gameModes7.ensureGameModes7Schema(db);
  arena.ensureArenaSchema(db);
  bomb.ensureBombRunSchema(db);
  qcBatch.ensureQcBatchSchema(db);
  gradePlan.ensureGradePlanSchema(db);
  adminOverview.ensureAnnouncementSchema(db);
  practice.ensurePracticeSeenTable(db);
  // PvP tables are created inline by registerPvpMatchRoutes (no exported
  // ensure function); replicate that DDL verbatim so they exist before
  // hydration. Keep in sync with server/pvpMatchRoutes.ts.
  db.exec(`
    CREATE TABLE IF NOT EXISTS pvp_matches (
      id TEXT PRIMARY KEY,
      mode TEXT NOT NULL,
      room_code TEXT,
      subject TEXT NOT NULL,
      host_uid TEXT NOT NULL,
      status TEXT NOT NULL,
      questions_json TEXT NOT NULL,
      bot_level TEXT,
      roster_json TEXT,
      created_at INTEGER NOT NULL,
      started_at INTEGER,
      finished_at INTEGER,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pvp_match_players (
      match_id TEXT NOT NULL,
      uid TEXT NOT NULL,
      display_name TEXT NOT NULL,
      team TEXT,
      is_bot INTEGER NOT NULL DEFAULT 0,
      score INTEGER NOT NULL DEFAULT 0,
      correct_count INTEGER NOT NULL DEFAULT 0,
      current_index INTEGER NOT NULL DEFAULT 0,
      finished INTEGER NOT NULL DEFAULT 0,
      left_flag INTEGER NOT NULL DEFAULT 0,
      question_started_at INTEGER,
      deadline_extension_sec INTEGER NOT NULL DEFAULT 0,
      fifty_used INTEGER NOT NULL DEFAULT 0,
      time_used INTEGER NOT NULL DEFAULT 0,
      flagged_count INTEGER NOT NULL DEFAULT 0,
      stats_recorded INTEGER NOT NULL DEFAULT 0,
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (match_id, uid)
    );
    CREATE TABLE IF NOT EXISTS pvp_match_answers (
      match_id TEXT NOT NULL,
      uid TEXT NOT NULL,
      question_index INTEGER NOT NULL,
      choice_index INTEGER NOT NULL,
      correct INTEGER NOT NULL,
      points INTEGER NOT NULL,
      answered_at INTEGER NOT NULL,
      response_ms INTEGER NOT NULL,
      flagged INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (match_id, uid, question_index)
    );
    CREATE TABLE IF NOT EXISTS pvp_player_stats (
      uid TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      wins INTEGER NOT NULL DEFAULT 0,
      losses INTEGER NOT NULL DEFAULT 0,
      draws INTEGER NOT NULL DEFAULT 0,
      matches INTEGER NOT NULL DEFAULT 0,
      points INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
  `);
}

/* ------------------------------------------------------------------ */
/* Hydration on boot                                                   */
/* ------------------------------------------------------------------ */

export interface HydrateSummary {
  restored: Record<string, number>;
  skippedNonEmpty: string[];
  missingSnapshot: string[];
  failed: string[];
}

/** Read one table's snapshot rows, chunk by chunk (never one huge read). */
async function readSnapshotRows(spec: DurableTableSpec): Promise<Row[] | null> {
  const rows: Row[] = [];
  if (spec.perRow) {
    const keys = await executeWithRetry(
      'SELECT row_key FROM durable_rows WHERE table_name = ? ORDER BY row_key',
      [spec.table]
    );
    if (keys.length === 0) return null;
    for (const keyRow of keys) {
      const found = await executeWithRetry(
        'SELECT row_json FROM durable_rows WHERE table_name = ? AND row_key = ?',
        [spec.table, String(keyRow.row_key)]
      );
      if (found.length === 0) continue;
      try {
        rows.push(JSON.parse(String(found[0].row_json)) as Row);
      } catch {
        console.error(`[durable] hydrate ${spec.table}: corrupt row skipped`);
      }
    }
    return rows;
  }
  const chunkIndexRows = await executeWithRetry(
    'SELECT chunk_index FROM durable_snapshots WHERE table_name = ? ORDER BY chunk_index ASC',
    [spec.table]
  );
  if (chunkIndexRows.length === 0) return null;
  let read = 0;
  for (const chunkRow of chunkIndexRows) {
    const found = await executeWithRetry(
      'SELECT rows_json FROM durable_snapshots WHERE table_name = ? AND chunk_index = ?',
      [spec.table, Number(chunkRow.chunk_index)]
    );
    if (found.length === 0) continue;
    try {
      const parsed = JSON.parse(String(found[0].rows_json)) as Row[] | Row;
      if (Array.isArray(parsed)) rows.push(...parsed);
      else rows.push(parsed);
    } catch {
      console.error(`[durable] hydrate ${spec.table}: corrupt chunk skipped`);
    }
    read += 1;
    // Rotate the client periodically so no connection carries the
    // whole snapshot (socket-death lesson).
    if (read % 10 === 0) resetClient();
  }
  return rows;
}

/**
 * Restore mirrored tables from Turso into the (fresh) local SQLite
 * file. Only empty local tables are restored; a non-empty local table
 * is treated as the newer source and mirrored back up after boot.
 */
export async function hydrateDurableTables(db: DatabaseSync): Promise<HydrateSummary> {
  const summary: HydrateSummary = {
    restored: {},
    skippedNonEmpty: [],
    missingSnapshot: [],
    failed: [],
  };
  if (!durableMirrorEnabled()) return summary;

  for (const spec of DURABLE_TABLES) {
    if (!localTableExists(db, spec.table)) {
      console.error(`[durable] hydrate ${spec.table}: local table missing, skipped`);
      summary.failed.push(spec.table);
      hydrateFailedTables.add(spec.table);
      continue;
    }
    const countRow = db.prepare(`SELECT COUNT(*) AS c FROM ${spec.table}`).get() as {
      c: number;
    };
    if (Number(countRow.c) > 0) {
      summary.skippedNonEmpty.push(spec.table);
      continue;
    }
    let rows: Row[] | null;
    try {
      rows = await readSnapshotRows(spec);
    } catch (err) {
      console.error(
        `[durable] hydrate ${spec.table} read failed (mirror blocked for this table this boot):`,
        err instanceof Error ? err.message : err
      );
      summary.failed.push(spec.table);
      hydrateFailedTables.add(spec.table);
      continue;
    }
    if (rows === null) {
      summary.missingSnapshot.push(spec.table);
      continue;
    }
    if (rows.length === 0) {
      summary.restored[spec.table] = 0;
      continue;
    }
    const localColumns = (
      db.prepare(`PRAGMA table_info(${spec.table})`).all() as Array<{ name: string }>
    ).map((c) => c.name);
    const presentKeys = new Set<string>();
    for (const row of rows) for (const key of Object.keys(row)) presentKeys.add(key);
    const columns = localColumns.filter((col) => presentKeys.has(col));
    if (columns.length === 0) continue;
    const placeholders = columns.map(() => '?').join(', ');
    const insert = db.prepare(
      `INSERT OR IGNORE INTO ${spec.table} (${columns.join(', ')}) VALUES (${placeholders})`
    );
    let inserted = 0;
    db.exec('BEGIN');
    try {
      for (const row of rows) {
        const values = columns.map((col) => decodeValue(row[col] ?? null));
        const result = insert.run(...(values as never[])) as { changes: number };
        inserted += Number(result.changes || 0);
      }
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      console.error(
        `[durable] hydrate ${spec.table} insert failed (mirror blocked for this table this boot):`,
        err instanceof Error ? err.message : err
      );
      summary.failed.push(spec.table);
      hydrateFailedTables.add(spec.table);
      continue;
    }
    summary.restored[spec.table] = inserted;
  }
  const restoredTables = Object.entries(summary.restored).filter(([, n]) => n > 0);
  if (restoredTables.length > 0) {
    console.log(
      '[durable] restored from Turso:',
      restoredTables.map(([t, n]) => `${t}=${n}`).join(' ')
    );
  }
  return summary;
}

/* ------------------------------------------------------------------ */
/* Question-bank overrides (diff vs code seed)                         */
/* ------------------------------------------------------------------ */

const QUESTION_TABLE = 'protected_questions';
const QUESTION_DEBOUNCE_MS = 1200;
/** Cap on persisted auto-generated questions (latest first). */
const MAX_PERSISTED_DYNAMIC_QUESTIONS = 3000;
/** Volatile timestamps never count as an admin edit. */
const IGNORED_QUESTION_COLUMNS = new Set(['created_at', 'updated_at']);
const OVERRIDE_PAGE_SIZE = 50;

function isDynamicQuestion(row: Row): boolean {
  return String(row.source_tag ?? '').startsWith('DYNAMIC');
}

interface OverridePayload {
  /** Full row for admin-created questions (not present in the seed). */
  full?: Row;
  /** Changed columns only, for seeded questions. */
  fields?: Row;
}

let questionBaseline: Map<string, Row> | null = null;
/**
 * False when the local table already held rows before seeding
 * (persistent dev DB): the baseline may already contain admin edits,
 * so sync must never delete overrides in that case.
 */
let baselineTrusted = false;
/** True only after overrides were read from Turso and applied this boot. */
let overridesApplied = false;

function readAllQuestions(db: DatabaseSync): Row[] {
  if (!localTableExists(db, QUESTION_TABLE)) return [];
  return db.prepare(`SELECT * FROM ${QUESTION_TABLE}`).all() as Row[];
}

/**
 * Capture the pure-seed state. Call right after
 * ensureProtectedQuestionBankSeeded and before applyQuestionOverrides.
 * `preExistingRows` is the row count from before seeding.
 */
export function captureQuestionBaseline(db: DatabaseSync, preExistingRows: number): void {
  if (questionBaseline) return;
  questionBaseline = new Map(
    readAllQuestions(db).map((row) => [String(row.id), { ...row }])
  );
  baselineTrusted = preExistingRows === 0;
}

async function readOverrides(): Promise<
  Map<string, { payload: OverridePayload; hash: string }>
> {
  await ensureRemoteSchema();
  // Page through overrides (50 rows/page, retry, rotate client every
  // 10 pages): a single-query payload is several MB once thousands of
  // overrides exist and the Turso socket repeatedly closed mid-read
  // upstream, leaving the bank at seed size.
  const rows: Row[] = [];
  for (let offset = 0; ; offset += OVERRIDE_PAGE_SIZE) {
    const page = await executeWithRetry(
      `SELECT question_id, override_json, override_hash
       FROM protected_question_overrides
       ORDER BY question_id LIMIT ? OFFSET ?`,
      [OVERRIDE_PAGE_SIZE, offset]
    );
    rows.push(...page);
    if ((offset / OVERRIDE_PAGE_SIZE) % 10 === 9) resetClient();
    if (page.length < OVERRIDE_PAGE_SIZE) break;
  }
  const map = new Map<string, { payload: OverridePayload; hash: string }>();
  for (const row of rows) {
    try {
      map.set(String(row.question_id), {
        payload: JSON.parse(String(row.override_json)) as OverridePayload,
        hash: String(row.override_hash),
      });
    } catch {
      console.error(
        `[qc-durable] corrupt override for ${String(row.question_id)} skipped`
      );
    }
  }
  return map;
}

export interface ApplyOverridesSummary {
  applied: number;
  inserted: number;
  skippedMissingSeed: number;
}

/**
 * Apply stored admin overrides on top of the freshly seeded bank.
 * Must run after captureQuestionBaseline so the baseline stays pure seed.
 */
export async function applyQuestionOverrides(
  db: DatabaseSync
): Promise<ApplyOverridesSummary> {
  const summary: ApplyOverridesSummary = { applied: 0, inserted: 0, skippedMissingSeed: 0 };
  if (!durableMirrorEnabled() || !localTableExists(db, QUESTION_TABLE)) return summary;

  const overrides = await readOverrides();
  overridesApplied = true;
  if (overrides.size === 0) return summary;

  const localColumns = new Set(
    (db.prepare(`PRAGMA table_info(${QUESTION_TABLE})`).all() as Array<{ name: string }>).map(
      (c) => c.name
    )
  );
  const existsStmt = db.prepare(`SELECT id FROM ${QUESTION_TABLE} WHERE id = ?`);

  db.exec('BEGIN');
  try {
    for (const [questionId, { payload }] of overrides) {
      const exists = Boolean(existsStmt.get(questionId));
      if (payload.full) {
        const columns = Object.keys(payload.full).filter((c) => localColumns.has(c));
        if (columns.length === 0) continue;
        if (exists) {
          const updateColumns = columns.filter((c) => c !== 'id');
          const sets = updateColumns.map((c) => `${c} = ?`).join(', ');
          db.prepare(`UPDATE ${QUESTION_TABLE} SET ${sets} WHERE id = ?`).run(
            ...(updateColumns.map((c) => payload.full![c] ?? null) as never[]),
            questionId as never
          );
          summary.applied += 1;
        } else {
          db.prepare(
            `INSERT OR IGNORE INTO ${QUESTION_TABLE} (${columns.join(', ')}) VALUES (${columns
              .map(() => '?')
              .join(', ')})`
          ).run(...(columns.map((c) => payload.full![c] ?? null) as never[]));
          summary.inserted += 1;
        }
      } else if (payload.fields) {
        if (!exists) {
          // Seed question removed in a newer code version; keep the
          // override stored (a withdrawal must not resurrect as active).
          summary.skippedMissingSeed += 1;
          continue;
        }
        const columns = Object.keys(payload.fields).filter(
          (c) => localColumns.has(c) && c !== 'id'
        );
        if (columns.length === 0) continue;
        const sets = columns.map((c) => `${c} = ?`).join(', ');
        db.prepare(`UPDATE ${QUESTION_TABLE} SET ${sets} WHERE id = ?`).run(
          ...(columns.map((c) => payload.fields![c] ?? null) as never[]),
          questionId as never
        );
        summary.applied += 1;
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }
  if (summary.applied + summary.inserted > 0) {
    console.log(
      `[qc-durable] applied admin overrides: edited=${summary.applied} custom=${summary.inserted}` +
        (summary.skippedMissingSeed
          ? ` skippedMissingSeed=${summary.skippedMissingSeed}`
          : '')
    );
  }
  return summary;
}

function diffAgainstBaseline(row: Row): OverridePayload | null {
  const seed = questionBaseline?.get(String(row.id));
  if (!seed) {
    const full: Row = {};
    for (const [key, value] of Object.entries(row)) full[key] = value ?? null;
    return { full };
  }
  const fields: Row = {};
  for (const [key, value] of Object.entries(row)) {
    if (IGNORED_QUESTION_COLUMNS.has(key)) continue;
    if (!Object.is(value ?? null, seed[key] ?? null)) fields[key] = value ?? null;
  }
  return Object.keys(fields).length > 0 ? { fields } : null;
}

async function syncOverridesNow(db: DatabaseSync): Promise<void> {
  if (!questionBaseline || !localTableExists(db, QUESTION_TABLE)) return;
  const existing = await readOverrides();
  const now = new Date().toISOString();
  const statements: Array<{ sql: string; args: unknown[] }> = [];

  const allRows = readAllQuestions(db);
  const persistedDynamicIds = new Set(
    allRows
      .filter((row) => !questionBaseline?.has(String(row.id)) && isDynamicQuestion(row))
      .sort((a, b) =>
        String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''))
      )
      .slice(0, MAX_PERSISTED_DYNAMIC_QUESTIONS)
      .map((row) => String(row.id))
  );

  for (const row of allRows) {
    const questionId = String(row.id);
    if (
      !questionBaseline.has(questionId) &&
      isDynamicQuestion(row) &&
      !persistedDynamicIds.has(questionId)
    ) {
      // Beyond the cap: stop persisting the oldest generated questions.
      if (existing.has(questionId) && baselineTrusted && overridesApplied) {
        statements.push({
          sql: 'DELETE FROM protected_question_overrides WHERE question_id = ?',
          args: [questionId],
        });
      }
      continue;
    }
    const payload = diffAgainstBaseline(row);
    if (!payload) {
      // Back to pure seed: drop the override, but only when this boot
      // captured a trusted baseline AND applied stored overrides.
      // Otherwise a failed boot-time apply would wipe other admins' edits.
      if (existing.has(questionId) && baselineTrusted && overridesApplied) {
        statements.push({
          sql: 'DELETE FROM protected_question_overrides WHERE question_id = ?',
          args: [questionId],
        });
      }
      continue;
    }
    const json = JSON.stringify(payload);
    const hash = crypto.createHash('sha256').update(json).digest('hex');
    if (existing.get(questionId)?.hash === hash) continue;
    statements.push({
      sql: `INSERT INTO protected_question_overrides (question_id, override_json, override_hash, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(question_id) DO UPDATE SET
              override_json = excluded.override_json,
              override_hash = excluded.override_hash,
              updated_at = excluded.updated_at`,
      args: [questionId, json, hash, now],
    });
  }
  // Overrides whose question is absent locally are kept as-is: they may
  // be admin-created questions from a boot whose apply step failed, or
  // seed questions removed from code. Deleting could lose a withdrawal.

  if (statements.length > 0) {
    const c = await getClient();
    // Idempotent upserts/deletes in bounded batches; a partial failure
    // is completed by the next sync's hash comparison.
    for (let i = 0; i < statements.length; i += 200) {
      await c.batch(statements.slice(i, i + 200) as never, 'write');
    }
    console.log(
      `[qc-durable] synced ${statements.length} admin override change(s) to Turso`
    );
  }
}

let overrideSyncQueue: Promise<void> = Promise.resolve();
let overridePendingTimer: ReturnType<typeof setTimeout> | null = null;

/** Schedule a debounced diff sync; called by the write hook. */
export function scheduleQuestionOverrideSync(db: DatabaseSync): void {
  if (!durableMirrorEnabled() || suspended || !questionBaseline) return;
  if (overridePendingTimer) clearTimeout(overridePendingTimer);
  overridePendingTimer = setTimeout(() => {
    overridePendingTimer = null;
    overrideSyncQueue = overrideSyncQueue
      .then(() => syncOverridesNow(db))
      .catch((err) => {
        console.error(
          '[qc-durable] override sync failed:',
          err instanceof Error ? err.message : err
        );
      });
  }, QUESTION_DEBOUNCE_MS);
  if (typeof overridePendingTimer.unref === 'function') overridePendingTimer.unref();
}

/** Flush any pending override sync (graceful shutdown / tests). */
export async function flushQuestionOverrideSync(db: DatabaseSync): Promise<void> {
  if (overridePendingTimer) {
    clearTimeout(overridePendingTimer);
    overridePendingTimer = null;
    overrideSyncQueue = overrideSyncQueue
      .then(() => syncOverridesNow(db))
      .catch((err) => {
        console.error(
          '[qc-durable] override sync failed:',
          err instanceof Error ? err.message : err
        );
      });
  }
  await overrideSyncQueue;
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

export interface DurableBootSummary {
  enabled: boolean;
  hydrate: HydrateSummary | null;
  overrides: ApplyOverridesSummary | null;
  /** Set when remote init failed; mirror stays suspended this boot. */
  error: string | null;
}

/**
 * Boot sequence (call before mounting routes / serving):
 *   remote schema -> create all local schemas -> hydrate tables ->
 *   seed question bank -> capture baseline -> apply overrides ->
 *   unsuspend mirroring (and mirror back any non-empty local tables).
 * When disabled this returns immediately and changes nothing (in
 * particular it does NOT seed the question bank early).
 * Failures never block serving: the app continues on local state, with
 * mirroring suspended/blocked where continuing could overwrite Turso.
 */
export async function bootDurableMirror(db: DatabaseSync): Promise<DurableBootSummary> {
  const summary: DurableBootSummary = {
    enabled: durableMirrorEnabled(),
    hydrate: null,
    overrides: null,
    error: null,
  };
  if (!summary.enabled) return summary;

  suspended = true;
  try {
    await ensureRemoteSchema();
  } catch (err) {
    summary.error = err instanceof Error ? err.message : String(err);
    console.error(
      '[durable] Turso schema init failed; serving local state, mirror suspended this boot:',
      summary.error
    );
    return summary;
  }

  try {
    await ensureAllLocalSchemas(db);
    summary.hydrate = await hydrateDurableTables(db);
  } catch (err) {
    summary.error = err instanceof Error ? err.message : String(err);
    console.error(
      '[durable] hydrate failed; serving local state, mirror suspended this boot:',
      summary.error
    );
    return summary;
  }

  try {
    const preExisting = db
      .prepare(`SELECT COUNT(*) AS c FROM ${QUESTION_TABLE}`)
      .get() as { c: number };
    const { ensureProtectedQuestionBankSeeded } = await import(
      './secureQuestionStore.ts'
    );
    ensureProtectedQuestionBankSeeded(db);
    captureQuestionBaseline(db, Number(preExisting.c));
    summary.overrides = await applyQuestionOverrides(db);
  } catch (err) {
    // Table mirroring can still proceed; override deletes stay blocked
    // because overridesApplied/baseline guards were not satisfied.
    console.error(
      '[qc-durable] seed/override apply failed; continuing with local bank:',
      err instanceof Error ? err.message : err
    );
  }

  suspended = false;
  // Non-empty local tables (persistent disk) are the newer source:
  // mirror them back up now that hydration is done.
  for (const table of summary.hydrate.skippedNonEmpty) {
    scheduleDurableMirror(db, table);
  }
  console.log('[durable] mirror active (Turso)');
  return summary;
}

/** Test hook: forget all module state so a simulated restart can re-boot. */
export function resetDurableMirrorStateForTests(): void {
  for (const timer of pendingTimers.values()) clearTimeout(timer);
  pendingTimers.clear();
  if (overridePendingTimer) clearTimeout(overridePendingTimer);
  overridePendingTimer = null;
  mirrorQueue = Promise.resolve();
  overrideSyncQueue = Promise.resolve();
  mirrorActive.clear();
  mirrorDirtyAgain.clear();
  hydrateFailedTables.clear();
  suspended = true;
  questionBaseline = null;
  baselineTrusted = false;
  overridesApplied = false;
  remoteSchemaReady = null;
  resetClient();
}
