import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { installDurableMirror } from './durableMirror.ts';

export type UserRole = 'STUDENT' | 'PARENT' | 'ADMIN' | 'SUPER_ADMIN';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'PENDING_APPROVAL';

export interface DbUserRow {
  id: string;
  username: string;
  email: string;
  display_name: string;
  role: UserRole;
  status: AccountStatus;
  auth_provider: string;
  google_sub: string | null;
  password_hash: string | null;
  password_salt: string | null;
  recovery_key_hash: string | null;
  email_verified: number;
  parental_consent_accepted: number;
  parental_consent_at: string | null;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

export interface PublicUserDto {
  id: string;
  username: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: AccountStatus;
  authProvider: string;
  emailVerified: boolean;
  parentalConsentAccepted: boolean;
  parentalConsentAt: string | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export function toPublicUser(row: DbUserRow): PublicUserDto {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    authProvider: row.auth_provider,
    emailVerified: Boolean(row.email_verified),
    parentalConsentAccepted: Boolean(row.parental_consent_accepted),
    parentalConsentAt: row.parental_consent_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at,
  };
}

let singletonDb: DatabaseSync | null = null;
let activeDbPath: string | null = null;

export function resolveAuthDbPath(customPath?: string): string {
  const candidate = (customPath ?? process.env.AUTH_DB_PATH ?? '').trim();
  if (candidate === ':memory:') return ':memory:';
  if (candidate.length > 0) {
    return path.resolve(process.cwd(), candidate);
  }
  return path.resolve(process.cwd(), 'data', 'auth.db');
}

export function getActiveAuthDbPath(): string {
  return activeDbPath ?? resolveAuthDbPath();
}

export function getAuthDatabase(customPath?: string): DatabaseSync {
  if (singletonDb && !customPath) {
    return singletonDb;
  }

  let dbPath = resolveAuthDbPath(customPath);
  let db: DatabaseSync;

  const openFileDb = (targetPath: string): DatabaseSync => {
    if (targetPath !== ':memory:') {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });

      // Non-destructive one-time preservation from legacy .data/smart_m1_v3.sqlite
      // ONLY when the configured target database file does not exist yet (never overwrites).
      const legacyPath = path.resolve(process.cwd(), '.data', 'smart_m1_v3.sqlite');
      if (
        !fs.existsSync(targetPath) &&
        targetPath !== legacyPath &&
        fs.existsSync(legacyPath)
      ) {
        fs.copyFileSync(legacyPath, targetPath);
        if (fs.existsSync(`${legacyPath}-wal`)) {
          fs.copyFileSync(`${legacyPath}-wal`, `${targetPath}-wal`);
        }
        if (fs.existsSync(`${legacyPath}-shm`)) {
          fs.copyFileSync(`${legacyPath}-shm`, `${targetPath}-shm`);
        }
      }
    }
    const instance = new DatabaseSync(targetPath);
    instance.exec('PRAGMA journal_mode = WAL;');
    // NORMAL (not FULL): with WAL this still survives process crashes and
    // deploys; only an OS crash/power loss can drop the last transactions.
    // FULL fsynced on every game flip and was a visible per-request cost
    // on Render's disk.
    instance.exec('PRAGMA synchronous = NORMAL;');
    instance.exec('PRAGMA cache_size = -8000;');
    instance.exec('PRAGMA temp_store = MEMORY;');
    instance.exec('PRAGMA foreign_keys = ON;');
    return instance;
  };

  try {
    db = openFileDb(dbPath);
  } catch (err) {
    if (customPath || dbPath === ':memory:') {
      throw err;
    }
    const fallbackPath = path.join(os.tmpdir(), 'smart_m1_auth.db');
    console.warn(
      `[db] Primary auth DB path (${dbPath}) unavailable, falling back to ${fallbackPath}:`,
      err instanceof Error ? err.message : String(err)
    );
    dbPath = fallbackPath;
    db = openFileDb(dbPath);
  }

  // Idempotent schema creation (never drops or overwrites existing tables/data)
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('STUDENT', 'PARENT', 'ADMIN', 'SUPER_ADMIN')),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'PENDING_APPROVAL')),
      auth_provider TEXT NOT NULL DEFAULT 'password',
      google_sub TEXT UNIQUE,
      password_hash TEXT,
      password_salt TEXT,
      recovery_key_hash TEXT,
      email_verified INTEGER NOT NULL DEFAULT 0,
      parental_consent_accepted INTEGER NOT NULL DEFAULT 0,
      parental_consent_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL,
      remember_me INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS verification_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      purpose TEXT NOT NULL CHECK (purpose IN ('email_verify', 'password_reset')),
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS parent_invite_codes (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      code_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      used_by_parent_id TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS parent_student_links (
      id TEXT PRIMARY KEY,
      parent_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED')),
      linked_at TEXT NOT NULL,
      revoked_at TEXT,
      revoked_by_user_id TEXT,
      FOREIGN KEY (parent_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS student_states (
      owner_user_id TEXT PRIMARY KEY,
      profile_json TEXT NOT NULL,
      active_sessions_json TEXT NOT NULL DEFAULT '[]',
      history_json TEXT NOT NULL DEFAULT '[]',
      wrong_book_json TEXT NOT NULL DEFAULT '{}',
      daily_pretest_json TEXT NOT NULL DEFAULT '{}',
      study_plan_json TEXT NOT NULL DEFAULT '{}',
      target_schools_json TEXT NOT NULL DEFAULT '[]',
      legacy_claimed_at TEXT,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS shared_questions (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      review_status TEXT NOT NULL DEFAULT 'approved' CHECK (review_status IN ('approved', 'pending_review', 'rejected')),
      data_json TEXT NOT NULL,
      created_by_user_id TEXT,
      approved_by_user_id TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      actor_user_id TEXT,
      actor_role TEXT,
      event_type TEXT NOT NULL,
      target_id TEXT,
      status TEXT NOT NULL CHECK (status IN ('SUCCESS', 'FAILURE', 'BLOCKED')),
      ip_address TEXT,
      detail TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS server_backups (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      created_by_user_id TEXT,
      reason TEXT NOT NULL,
      checksum TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS protected_questions (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      subject TEXT NOT NULL,
      topic TEXT NOT NULL,
      subtopic TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      grade_level TEXT NOT NULL DEFAULT 'P6',
      pool TEXT NOT NULL DEFAULT 'SECURE_EXAM',
      question_type TEXT NOT NULL DEFAULT 'mcq',
      question_text TEXT NOT NULL,
      choices_json TEXT NOT NULL,
      correct_index INTEGER NOT NULL CHECK (correct_index BETWEEN 0 AND 3),
      accepted_answers_json TEXT,
      explanation TEXT NOT NULL,
      hint TEXT NOT NULL,
      recommended_seconds INTEGER NOT NULL DEFAULT 60,
      active INTEGER NOT NULL DEFAULT 1,
      illustration_type TEXT NOT NULL DEFAULT 'none',
      illustration_data_json TEXT,
      explanation_illustration_data_json TEXT,
      qc_status TEXT NOT NULL DEFAULT 'REVIEW_REQUIRED' CHECK (qc_status IN ('DRAFT', 'AUTO_VALIDATED', 'REVIEW_REQUIRED', 'APPROVED', 'REJECTED', 'PUBLISHED')),
      qc_notes_json TEXT NOT NULL DEFAULT '[]',
      source_tag TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS secure_exam_sessions (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      mode TEXT NOT NULL,
      is_secure_mode INTEGER NOT NULL DEFAULT 1,
      title TEXT NOT NULL,
      subject_filter TEXT NOT NULL,
      question_ids_json TEXT NOT NULL,
      attempts_json TEXT NOT NULL,
      current_index INTEGER NOT NULL DEFAULT 0,
      elapsed_sec INTEGER NOT NULL DEFAULT 0,
      time_limit_sec INTEGER,
      per_question_target_sec INTEGER,
      is_paused INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
      score INTEGER NOT NULL DEFAULT 0,
      total_questions INTEGER NOT NULL,
      accuracy REAL NOT NULL DEFAULT 0,
      avg_time_per_question_sec REAL NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_at TEXT,
      choice_orders_json TEXT,
      integrity_json TEXT,
      adaptive_meta_json TEXT
    );

    CREATE TABLE IF NOT EXISTS user_presence (
      user_id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'STUDENT',
      current_module TEXT NOT NULL DEFAULT 'dashboard',
      current_label TEXT NOT NULL DEFAULT 'หน้าหลัก',
      activity_state TEXT NOT NULL DEFAULT 'ACTIVE',
      total_active_sec INTEGER NOT NULL DEFAULT 0,
      total_paused_sec INTEGER NOT NULL DEFAULT 0,
      total_game_runs INTEGER NOT NULL DEFAULT 0,
      total_pause_events INTEGER NOT NULL DEFAULT 0,
      game_profile_json TEXT,
      last_seen_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_activity_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      event_type TEXT NOT NULL,
      module_key TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      duration_sec INTEGER NOT NULL DEFAULT 0,
      paused_sec INTEGER NOT NULL DEFAULT 0,
      meta_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_game_runs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      game_mode TEXT NOT NULL,
      title TEXT NOT NULL,
      subject_filter TEXT NOT NULL DEFAULT 'all',
      victory INTEGER NOT NULL DEFAULT 0,
      score INTEGER NOT NULL DEFAULT 0,
      total_items INTEGER NOT NULL DEFAULT 0,
      accuracy REAL NOT NULL DEFAULT 0,
      max_combo INTEGER NOT NULL DEFAULT 0,
      floors_cleared INTEGER NOT NULL DEFAULT 0,
      stars_earned INTEGER NOT NULL DEFAULT 0,
      active_sec INTEGER NOT NULL DEFAULT 0,
      paused_sec INTEGER NOT NULL DEFAULT 0,
      coins_earned INTEGER NOT NULL DEFAULT 0,
      xp_earned INTEGER NOT NULL DEFAULT 0,
      meta_json TEXT,
      completed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_screen_snapshots (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      module_key TEXT NOT NULL DEFAULT '',
      screen_label TEXT NOT NULL DEFAULT '',
      activity_state TEXT NOT NULL DEFAULT 'ACTIVE',
      trigger_reason TEXT NOT NULL DEFAULT 'periodic',
      viewport_width INTEGER NOT NULL DEFAULT 0,
      viewport_height INTEGER NOT NULL DEFAULT 0,
      image_data_url TEXT NOT NULL,
      captured_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_coin_ledger (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      direction TEXT NOT NULL DEFAULT 'EARN',
      source_type TEXT NOT NULL,
      source_label TEXT NOT NULL,
      delta_coins INTEGER NOT NULL DEFAULT 0,
      delta_xp INTEGER NOT NULL DEFAULT 0,
      balance_after INTEGER NOT NULL DEFAULT 0,
      detail TEXT NOT NULL DEFAULT '',
      breakdown_json TEXT,
      related_run_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_links_parent ON parent_student_links(parent_id, status);
    CREATE INDEX IF NOT EXISTS idx_links_student ON parent_student_links(student_id, status);
    CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_logs(timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_pq_subject_diff_active ON protected_questions(subject, difficulty, active, pool);
    CREATE INDEX IF NOT EXISTS idx_pq_qc_status ON protected_questions(qc_status, subject);
    CREATE INDEX IF NOT EXISTS idx_pq_topic ON protected_questions(subject, topic);
    CREATE INDEX IF NOT EXISTS idx_pq_code ON protected_questions(code);
    CREATE INDEX IF NOT EXISTS idx_secure_sessions_owner ON secure_exam_sessions(owner_user_id, status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_activity_events_user_ts ON user_activity_events(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_activity_events_ts ON user_activity_events(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_game_runs_user_ts ON user_game_runs(user_id, completed_at DESC);
    CREATE INDEX IF NOT EXISTS idx_snapshots_user_ts ON user_screen_snapshots(user_id, captured_at DESC);
    CREATE INDEX IF NOT EXISTS idx_coin_ledger_user_ts ON user_coin_ledger(user_id, created_at DESC);
  `);

  // Idempotent non-destructive migration for existing secure_exam_sessions tables
  const sessionCols = db
    .prepare('PRAGMA table_info(secure_exam_sessions)')
    .all() as Array<{ name: string }>;
  const colNames = new Set(sessionCols.map((c) => c.name));
  if (!colNames.has('choice_orders_json')) {
    db.exec('ALTER TABLE secure_exam_sessions ADD COLUMN choice_orders_json TEXT;');
  }
  if (!colNames.has('integrity_json')) {
    db.exec('ALTER TABLE secure_exam_sessions ADD COLUMN integrity_json TEXT;');
  }
  if (!colNames.has('adaptive_meta_json')) {
    db.exec('ALTER TABLE secure_exam_sessions ADD COLUMN adaptive_meta_json TEXT;');
  }

  // Idempotent non-destructive migration for grade_level (P4 / P5 / P6) on existing protected_questions tables
  const pqCols = db
    .prepare('PRAGMA table_info(protected_questions)')
    .all() as Array<{ name: string }>;
  const pqColNames = new Set(pqCols.map((c) => c.name));
  if (!pqColNames.has('grade_level')) {
    db.exec("ALTER TABLE protected_questions ADD COLUMN grade_level TEXT NOT NULL DEFAULT 'P6';");
  }
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_pq_grade_level ON protected_questions(grade_level, subject, active);'
  );

  // Turso durable mirror write hook. Completely inert unless
  // TURSO_DATABASE_URL is set or DURABLE_MIRROR=on (see durableMirror.ts);
  // bootDurableMirror() in server.ts hydrates before routes are mounted.
  installDurableMirror(db);

  if (!customPath) {
    singletonDb = db;
    activeDbPath = dbPath;
  }
  return db;
}

export function checkpointAndCloseAuthDb(): void {
  if (!singletonDb) return;
  try {
    singletonDb.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // ignore if memory db or already closed
  }
  try {
    singletonDb.close();
  } finally {
    singletonDb = null;
    activeDbPath = null;
  }
}

export function resetSingletonDbForTests(): void {
  checkpointAndCloseAuthDb();
}
