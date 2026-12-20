import crypto from 'node:crypto';
import express from 'express';
import type { NextFunction, Request, Response, Router } from 'express';
import { DatabaseSync } from 'node:sqlite';
import type { DbUserRow, UserRole } from './db.ts';
import { sanitizeText, sha256Hex } from './authCrypto.ts';
import { verifyFirebaseGoogleIdToken } from './googleTokenVerify.ts';
import { resolveFirebaseBearerPrincipal } from './firebaseFirestoreAuthCheck.ts';
import type { VerifiedExamPrincipal } from './firebaseFirestoreAuthCheck.ts';

interface ActivityRequest extends Request {
  verifiedPrincipal?: VerifiedExamPrincipal;
}

export interface ActivityMonitorRouterOptions {
  sessionCookieName: string;
  googleTokenVerifier?: typeof verifyFirebaseGoogleIdToken;
  firebasePrincipalResolver?: typeof resolveFirebaseBearerPrincipal;
}

const VALID_CATEGORIES = new Set([
  'NAV',
  'EXAM',
  'GAME',
  'PAUSE',
  'INTEGRITY',
  'AUTH',
  'SYSTEM',
]);

const VALID_ACTIVITY_STATES = new Set([
  'ACTIVE',
  'PAUSED',
  'IN_EXAM',
  'IN_GAME',
  'IDLE',
]);

const VALID_GAME_MODES = new Set([
  'boss_battle',
  'tower_climb',
  'match_blitz',
  'speed_blitz',
  'bomb_defusal',
]);

const VALID_COIN_SOURCES = new Set([
  'boss_battle',
  'tower_climb',
  'match_blitz',
  'speed_blitz',
  'bomb_defusal',
  'quest_claim',
  'treasure_chest',
  'pet_feed',
  'shop_accessory',
  'shop_powerup',
  'evo_bonus',
  'system_reward',
]);

const SNAPSHOT_DATA_URL_REGEX = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/;
const MAX_SNAPSHOT_CHARS = 480_000; // ~360 KB cap for compressed JPEG/WebP
const MAX_SNAPSHOTS_PER_USER = 8;
const MAX_EVENTS_PER_USER = 500;
const MAX_LEDGER_PER_USER = 500;
const MIN_PERIODIC_SNAPSHOT_INTERVAL_MS = 4_000;

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function clampNonNegativeInt(val: unknown, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(max, Math.round(n));
}

export function createActivityMonitorRouter(
  db: DatabaseSync,
  options: ActivityMonitorRouterOptions
): Router {
  const router = express.Router();
  const resolveFirebasePrincipal =
    options.firebasePrincipalResolver ?? resolveFirebaseBearerPrincipal;
  const lastPeriodicSnapshotAt = new Map<string, number>();

  const requireVerifiedUser = async (
    req: ActivityRequest,
    res: Response,
    next: NextFunction
  ) => {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    // 1) Try Firebase Bearer ID token first (primary production auth)
    if (bearer && bearer.split('.').length === 3) {
      try {
        const principal = await resolveFirebasePrincipal(bearer, {
          tokenVerifier: options.googleTokenVerifier,
        });
        if (principal.status !== 'ACTIVE') {
          return res.status(403).json({ error: 'Account is not active' });
        }
        req.verifiedPrincipal = principal;
        return next();
      } catch {
        // Fall through to SQLite session token check if not a Firebase JWT
      }
    }

    // 2) Fallback: SQLite opaque session cookie or Bearer token
    const cookies = parseCookies(req.headers.cookie);
    const rawToken = bearer || cookies[options.sessionCookieName] || '';
    if (!rawToken) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const tokenHash = sha256Hex(rawToken);
    const sessionRow = db
      .prepare('SELECT id, user_id, expires_at, revoked_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as
      | { id: string; user_id: string; expires_at: string; revoked_at: string | null }
      | undefined;

    if (
      !sessionRow ||
      sessionRow.revoked_at ||
      new Date(sessionRow.expires_at).getTime() <= Date.now()
    ) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    const userRow = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(sessionRow.user_id) as unknown as DbUserRow | undefined;

    if (!userRow || userRow.status !== 'ACTIVE') {
      return res.status(403).json({ error: 'Account is not active' });
    }

    req.verifiedPrincipal = {
      id: userRow.id,
      email: userRow.email,
      displayName: userRow.display_name,
      role: userRow.role,
      status: userRow.status,
      authSource: 'sqlite_session',
    };
    return next();
  };

  const requireAdminRole = (
    req: ActivityRequest,
    res: Response,
    next: NextFunction
  ) => {
    const principal = req.verifiedPrincipal;
    if (!principal) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const allowed: UserRole[] = ['ADMIN', 'SUPER_ADMIN'];
    if (!allowed.includes(principal.role)) {
      try {
        db.prepare(
          `INSERT INTO audit_logs (id, timestamp, actor_user_id, actor_role, event_type, target_id, status, ip_address, detail)
           VALUES (?, ?, ?, ?, 'RBAC_DENIED', ?, 'BLOCKED', ?, ?)`
        ).run(
          `aud_${crypto.randomUUID()}`,
          new Date().toISOString(),
          principal.id,
          principal.role,
          req.path,
          String(req.ip || 'unknown').slice(0, 64),
          `Non-admin role ${principal.role} attempted ${req.method} ${req.path}`
        );
      } catch {
        // ignore audit write error
      }
      return res.status(403).json({ error: 'Admin privileges required' });
    }
    return next();
  };

  const upsertPresence = (
    principal: VerifiedExamPrincipal,
    patch: {
      currentModule?: string;
      currentLabel?: string;
      activityState?: string;
      addActiveSec?: number;
      addPausedSec?: number;
      addGameRuns?: number;
      addPauseEvents?: number;
      gameProfileJson?: string | null;
    }
  ) => {
    const nowIso = new Date().toISOString();
    const existing = db
      .prepare('SELECT * FROM user_presence WHERE user_id = ?')
      .get(principal.id) as Record<string, unknown> | undefined;

    const safeModule = sanitizeText(
      patch.currentModule || String(existing?.current_module || 'dashboard'),
      48
    );
    const safeLabel = sanitizeText(
      patch.currentLabel || String(existing?.current_label || 'หน้าหลัก'),
      120
    );
    const safeState =
      patch.activityState && VALID_ACTIVITY_STATES.has(patch.activityState)
        ? patch.activityState
        : String(existing?.activity_state || 'ACTIVE');

    if (!existing) {
      db.prepare(
        `INSERT INTO user_presence (
          user_id, display_name, email, role, current_module, current_label,
          activity_state, total_active_sec, total_paused_sec, total_game_runs,
          total_pause_events, game_profile_json, last_seen_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        principal.id,
        sanitizeText(principal.displayName || principal.email || 'ผู้ใช้งาน', 80),
        sanitizeText(principal.email || '', 160),
        principal.role,
        safeModule,
        safeLabel,
        safeState,
        clampNonNegativeInt(patch.addActiveSec, 86_400),
        clampNonNegativeInt(patch.addPausedSec, 86_400),
        clampNonNegativeInt(patch.addGameRuns, 100),
        clampNonNegativeInt(patch.addPauseEvents, 100),
        patch.gameProfileJson ?? null,
        nowIso,
        nowIso
      );
      return;
    }

    db.prepare(
      `UPDATE user_presence
       SET display_name = ?,
           email = ?,
           role = ?,
           current_module = ?,
           current_label = ?,
           activity_state = ?,
           total_active_sec = total_active_sec + ?,
           total_paused_sec = total_paused_sec + ?,
           total_game_runs = total_game_runs + ?,
           total_pause_events = total_pause_events + ?,
           game_profile_json = COALESCE(?, game_profile_json),
           last_seen_at = ?,
           updated_at = ?
       WHERE user_id = ?`
    ).run(
      sanitizeText(principal.displayName || principal.email || String(existing.display_name || 'ผู้ใช้งาน'), 80),
      sanitizeText(principal.email || String(existing.email || ''), 160),
      principal.role,
      safeModule,
      safeLabel,
      safeState,
      clampNonNegativeInt(patch.addActiveSec, 3_600),
      clampNonNegativeInt(patch.addPausedSec, 3_600),
      clampNonNegativeInt(patch.addGameRuns, 10),
      clampNonNegativeInt(patch.addPauseEvents, 10),
      patch.gameProfileJson ?? null,
      nowIso,
      nowIso,
      principal.id
    );
  };

  const insertActivityEvent = (
    principal: VerifiedExamPrincipal,
    params: {
      category: string;
      eventType: string;
      moduleKey?: string;
      title: string;
      detail?: string;
      durationSec?: number;
      pausedSec?: number;
      meta?: Record<string, unknown> | null;
    }
  ): string => {
    const id = `evt_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const safeCategory = VALID_CATEGORIES.has(params.category) ? params.category : 'SYSTEM';
    const safeEventType = sanitizeText(params.eventType || 'EVENT', 64);
    const safeModule = sanitizeText(params.moduleKey || '', 48);
    const safeTitle = sanitizeText(params.title || safeEventType, 180);
    const safeDetail = sanitizeText(params.detail || '', 400);
    const metaJson = params.meta ? JSON.stringify(params.meta).slice(0, 2000) : null;

    db.prepare(
      `INSERT INTO user_activity_events (
        id, user_id, display_name, category, event_type, module_key,
        title, detail, duration_sec, paused_sec, meta_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      principal.id,
      sanitizeText(principal.displayName || principal.email || 'ผู้ใช้งาน', 80),
      safeCategory,
      safeEventType,
      safeModule,
      safeTitle,
      safeDetail,
      clampNonNegativeInt(params.durationSec, 86_400),
      clampNonNegativeInt(params.pausedSec, 86_400),
      metaJson,
      nowIso
    );

    // Keep storage bounded to latest MAX_EVENTS_PER_USER per user
    db.prepare(
      `DELETE FROM user_activity_events
       WHERE user_id = ?
         AND id NOT IN (
           SELECT id FROM user_activity_events
           WHERE user_id = ?
           ORDER BY created_at DESC
           LIMIT ?
         )`
    ).run(principal.id, principal.id, MAX_EVENTS_PER_USER);

    return id;
  };

  const sanitizeBreakdownList = (
    raw: unknown
  ): Array<{ label: string; coins: number }> | null => {
    if (!Array.isArray(raw)) return null;
    const cleaned = raw
      .slice(0, 12)
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const obj = item as { label?: unknown; coins?: unknown };
        const label = sanitizeText(String(obj.label ?? ''), 80);
        const coinsNum = Number(obj.coins);
        if (!label || !Number.isFinite(coinsNum)) return null;
        const clamped = Math.max(-100_000, Math.min(100_000, Math.round(coinsNum)));
        return { label, coins: clamped };
      })
      .filter((x): x is { label: string; coins: number } => x !== null);
    return cleaned.length > 0 ? cleaned : null;
  };

  const insertCoinLedgerEntry = (
    principal: VerifiedExamPrincipal,
    params: {
      sourceType: string;
      sourceLabel: string;
      deltaCoins: number;
      deltaXp?: number;
      balanceAfter?: number;
      detail?: string;
      breakdown?: Array<{ label: string; coins: number }> | null;
      relatedRunId?: string | null;
    }
  ): string => {
    const id = `coin_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const safeSource = VALID_COIN_SOURCES.has(params.sourceType)
      ? params.sourceType
      : 'system_reward';
    const safeLabel = sanitizeText(params.sourceLabel || safeSource, 140);
    const safeDeltaCoins = Math.max(
      -100_000,
      Math.min(100_000, Math.round(Number(params.deltaCoins) || 0))
    );
    const direction = safeDeltaCoins < 0 ? 'SPEND' : 'EARN';
    const safeDeltaXp = clampNonNegativeInt(params.deltaXp, 100_000);
    const safeBalance = clampNonNegativeInt(params.balanceAfter, 10_000_000);
    const safeDetail = sanitizeText(params.detail || '', 300);
    const safeRelated = params.relatedRunId ? sanitizeText(params.relatedRunId, 80) : null;
    const breakdownJson = params.breakdown ? JSON.stringify(params.breakdown).slice(0, 2000) : null;

    db.prepare(
      `INSERT INTO user_coin_ledger (
        id, user_id, display_name, direction, source_type, source_label,
        delta_coins, delta_xp, balance_after, detail, breakdown_json, related_run_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      principal.id,
      sanitizeText(principal.displayName || principal.email || 'ผู้ใช้งาน', 80),
      direction,
      safeSource,
      safeLabel,
      safeDeltaCoins,
      safeDeltaXp,
      safeBalance,
      safeDetail,
      breakdownJson,
      safeRelated,
      nowIso
    );

    db.prepare(
      `DELETE FROM user_coin_ledger
       WHERE user_id = ?
         AND id NOT IN (
           SELECT id FROM user_coin_ledger
           WHERE user_id = ?
           ORDER BY created_at DESC
           LIMIT ?
         )`
    ).run(principal.id, principal.id, MAX_LEDGER_PER_USER);

    return id;
  };

  const mapLedgerRowsAndSummary = (rows: Array<Record<string, unknown>>) => {
    let totalEarned = 0;
    let totalSpent = 0;
    const earnedBySource: Record<string, number> = {};

    const ledger = rows.map((r) => {
      const deltaCoins = Number(r.delta_coins || 0);
      const sourceType = String(r.source_type || 'system_reward');
      if (deltaCoins > 0) {
        totalEarned += deltaCoins;
        earnedBySource[sourceType] = (earnedBySource[sourceType] ?? 0) + deltaCoins;
      } else if (deltaCoins < 0) {
        totalSpent += Math.abs(deltaCoins);
      }
      return {
        id: String(r.id),
        userId: String(r.user_id),
        displayName: String(r.display_name || r.user_id),
        direction: (deltaCoins < 0 ? 'SPEND' : 'EARN') as 'EARN' | 'SPEND',
        sourceType,
        sourceLabel: String(r.source_label || sourceType),
        deltaCoins,
        deltaXp: Number(r.delta_xp || 0),
        balanceAfter: Number(r.balance_after || 0),
        detail: String(r.detail || ''),
        breakdown: safeJsonParse<Array<{ label: string; coins: number }> | null>(
          r.breakdown_json,
          null
        ),
        relatedRunId: r.related_run_id ? String(r.related_run_id) : null,
        createdAt: String(r.created_at),
      };
    });

    return {
      coinLedger: ledger,
      coinSummary: {
        totalEarned,
        totalSpent,
        netCoins: totalEarned - totalSpent,
        transactionCount: ledger.length,
        earnedBySource,
      },
    };
  };

  /* ==================== USER ACTIVITY TELEMETRY ENDPOINTS ==================== */

  // 1. Lightweight heartbeat tracking active play time vs pause/break time
  router.post('/activity/heartbeat', requireVerifiedUser, (req: ActivityRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const currentModule =
      typeof req.body?.currentModule === 'string' ? req.body.currentModule : undefined;
    const currentLabel =
      typeof req.body?.currentLabel === 'string' ? req.body.currentLabel : undefined;
    const activityState =
      typeof req.body?.activityState === 'string' ? req.body.activityState : 'ACTIVE';
    const deltaActiveSec = clampNonNegativeInt(req.body?.deltaActiveSec, 120);
    const deltaPausedSec = clampNonNegativeInt(req.body?.deltaPausedSec, 120);
    const gameProfile =
      req.body?.gameProfile && typeof req.body.gameProfile === 'object'
        ? JSON.stringify(req.body.gameProfile).slice(0, 4000)
        : null;

    upsertPresence(principal, {
      currentModule,
      currentLabel,
      activityState,
      addActiveSec: deltaActiveSec,
      addPausedSec: deltaPausedSec,
      gameProfileJson: gameProfile,
    });

    return res.json({ ok: true, recordedAt: new Date().toISOString() });
  });

  // 2. Log any granular activity event (navigation, pause, resume, exam, game, integrity)
  router.post('/activity/event', requireVerifiedUser, (req: ActivityRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const category = typeof req.body?.category === 'string' ? req.body.category.toUpperCase() : 'SYSTEM';
    const eventType = typeof req.body?.eventType === 'string' ? req.body.eventType : 'ACTIVITY';
    const moduleKey = typeof req.body?.moduleKey === 'string' ? req.body.moduleKey : '';
    const screenLabel = typeof req.body?.screenLabel === 'string' ? req.body.screenLabel : '';
    const activityState =
      typeof req.body?.activityState === 'string' && VALID_ACTIVITY_STATES.has(req.body.activityState)
        ? req.body.activityState
        : undefined;
    const title = typeof req.body?.title === 'string' ? req.body.title : eventType;
    const detail = typeof req.body?.detail === 'string' ? req.body.detail : '';
    const durationSec = clampNonNegativeInt(req.body?.durationSec, 86_400);
    const pausedSec = clampNonNegativeInt(req.body?.pausedSec, 86_400);
    const meta =
      req.body?.meta && typeof req.body.meta === 'object'
        ? (req.body.meta as Record<string, unknown>)
        : null;

    const eventId = insertActivityEvent(principal, {
      category,
      eventType,
      moduleKey,
      title,
      detail,
      durationSec,
      pausedSec,
      meta,
    });

    const isPauseStart =
      eventType === 'EXAM_PAUSED' ||
      eventType === 'EXAM_SAVE_EXIT' ||
      eventType === 'GAME_PAUSED' ||
      eventType === 'TAB_HIDDEN_BREAK' ||
      eventType === 'BREAK_STARTED';

    upsertPresence(principal, {
      currentModule: moduleKey || undefined,
      currentLabel: screenLabel || undefined,
      activityState,
      addPauseEvents: isPauseStart ? 1 : 0,
    });

    return res.json({ ok: true, eventId });
  });

  // 3. Log structured Game Arena run completion + synced Game Arena profile
  router.post('/activity/game-run', requireVerifiedUser, (req: ActivityRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const rawMode = typeof req.body?.gameMode === 'string' ? req.body.gameMode : 'boss_battle';
    const gameMode = VALID_GAME_MODES.has(rawMode) ? rawMode : 'boss_battle';
    const title = sanitizeText(String(req.body?.title || 'Game Arena Run'), 160);
    const subjectFilter = sanitizeText(String(req.body?.subjectFilter || 'all'), 40);
    const victory = req.body?.victory ? 1 : 0;
    const score = clampNonNegativeInt(req.body?.score, 100_000);
    const totalItems = clampNonNegativeInt(req.body?.totalItems, 10_000);
    const accuracyRaw = Number(req.body?.accuracy);
    const accuracy = Number.isFinite(accuracyRaw)
      ? Math.max(0, Math.min(100, Math.round(accuracyRaw * 10) / 10))
      : 0;
    const maxCombo = clampNonNegativeInt(req.body?.maxCombo, 1000);
    const floorsCleared = clampNonNegativeInt(req.body?.floorsCleared, 1000);
    const starsEarned = clampNonNegativeInt(req.body?.starsEarned, 3);
    const activeSec = clampNonNegativeInt(req.body?.activeSec, 86_400);
    const pausedSec = clampNonNegativeInt(req.body?.pausedSec, 86_400);
    const coinsEarned = clampNonNegativeInt(req.body?.coinsEarned, 100_000);
    const xpEarned = clampNonNegativeInt(req.body?.xpEarned, 100_000);
    const meta =
      req.body?.meta && typeof req.body.meta === 'object'
        ? (req.body.meta as Record<string, unknown>)
        : null;
    const gameProfileJson =
      req.body?.gameProfile && typeof req.body.gameProfile === 'object'
        ? JSON.stringify(req.body.gameProfile).slice(0, 4000)
        : null;

    const runId = `grun_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO user_game_runs (
        id, user_id, display_name, game_mode, title, subject_filter,
        victory, score, total_items, accuracy, max_combo, floors_cleared,
        stars_earned, active_sec, paused_sec, coins_earned, xp_earned,
        meta_json, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      runId,
      principal.id,
      sanitizeText(principal.displayName || principal.email || 'ผู้ใช้งาน', 80),
      gameMode,
      title,
      subjectFilter,
      victory,
      score,
      totalItems,
      accuracy,
      maxCombo,
      floorsCleared,
      starsEarned,
      activeSec,
      pausedSec,
      coinsEarned,
      xpEarned,
      meta ? JSON.stringify(meta).slice(0, 2000) : null,
      nowIso
    );

    const modeLabelMap: Record<string, string> = {
      boss_battle: 'ปราบบอส',
      tower_climb: 'หอคอยนักปราชญ์',
      match_blitz: 'จับคู่สายฟ้า',
      speed_blitz: 'Speed Blitz 60 วิ',
      bomb_defusal: 'กู้ระเบิดถูก-ผิด',
    };

    const coinBreakdown = sanitizeBreakdownList(req.body?.coinBreakdown);
    const balanceAfter = clampNonNegativeInt(
      req.body?.balanceAfter ?? (req.body?.gameProfile as { coins?: unknown } | null)?.coins,
      10_000_000
    );

    if (coinsEarned > 0 || xpEarned > 0) {
      insertCoinLedgerEntry(principal, {
        sourceType: gameMode,
        sourceLabel: `${modeLabelMap[gameMode] || gameMode}: ${title}`,
        deltaCoins: coinsEarned,
        deltaXp: xpEarned,
        balanceAfter,
        detail: `คะแนน ${score}${totalItems > 0 ? `/${totalItems}` : ''} · แม่นยำ ${accuracy}% · คอมโบ x${maxCombo}`,
        breakdown: coinBreakdown,
        relatedRunId: runId,
      });
    }

    insertActivityEvent(principal, {
      category: 'GAME',
      eventType: `GAME_RUN_${gameMode.toUpperCase()}`,
      moduleKey: 'game_arena',
      title: `จบเกม ${modeLabelMap[gameMode] || gameMode}: ${title}`,
      detail: `คะแนน ${score}${totalItems > 0 ? `/${totalItems}` : ''} · คอมโบ x${maxCombo} · +${coinsEarned} เหรียญ · +${xpEarned} XP`,
      durationSec: activeSec,
      pausedSec,
      meta: { runId, gameMode, victory: Boolean(victory), floorsCleared, starsEarned },
    });

    upsertPresence(principal, {
      currentModule: 'game_arena',
      currentLabel: `Game Arena · ${modeLabelMap[gameMode] || gameMode}`,
      activityState: 'ACTIVE',
      addGameRuns: 1,
      gameProfileJson,
    });

    return res.json({ ok: true, runId });
  });

  // 3b. Record any detailed coin earn/spend movement (quest claim, chest, pet treat, shop purchase)
  router.post('/activity/coin-ledger', requireVerifiedUser, (req: ActivityRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const sourceType =
      typeof req.body?.sourceType === 'string' ? req.body.sourceType : 'system_reward';
    const sourceLabel =
      typeof req.body?.sourceLabel === 'string' ? req.body.sourceLabel : sourceType;
    const deltaCoinsRaw = Number(req.body?.deltaCoins);
    const deltaCoins = Number.isFinite(deltaCoinsRaw) ? Math.round(deltaCoinsRaw) : 0;
    const deltaXp = clampNonNegativeInt(req.body?.deltaXp, 100_000);
    const balanceAfter = clampNonNegativeInt(req.body?.balanceAfter, 10_000_000);
    const detail = typeof req.body?.detail === 'string' ? req.body.detail : '';
    const breakdown = sanitizeBreakdownList(req.body?.breakdown);
    const relatedRunId =
      typeof req.body?.relatedRunId === 'string' ? req.body.relatedRunId : null;
    const gameProfileJson =
      req.body?.gameProfile && typeof req.body.gameProfile === 'object'
        ? JSON.stringify(req.body.gameProfile).slice(0, 4000)
        : null;

    if (deltaCoins === 0 && deltaXp === 0) {
      return res.json({ ok: true, skipped: true });
    }

    const ledgerId = insertCoinLedgerEntry(principal, {
      sourceType,
      sourceLabel,
      deltaCoins,
      deltaXp,
      balanceAfter,
      detail,
      breakdown,
      relatedRunId,
    });

    if (gameProfileJson) {
      upsertPresence(principal, {
        currentModule: 'game_arena',
        gameProfileJson,
      });
    }

    return res.json({ ok: true, ledgerId });
  });

  // 3c. Authenticated student/user self-service view of their own detailed Game History & Coin Ledger
  router.get('/activity/my-ledger', requireVerifiedUser, (req: ActivityRequest, res) => {
    const principal = req.verifiedPrincipal!;

    const gameRunRows = db
      .prepare(
        `SELECT id, game_mode, title, subject_filter, victory, score, total_items,
                accuracy, max_combo, floors_cleared, stars_earned, active_sec, paused_sec,
                coins_earned, xp_earned, meta_json, completed_at
         FROM user_game_runs
         WHERE user_id = ?
         ORDER BY completed_at DESC
         LIMIT 100`
      )
      .all(principal.id) as Array<Record<string, unknown>>;

    const ledgerRows = db
      .prepare(
        `SELECT id, user_id, display_name, direction, source_type, source_label,
                delta_coins, delta_xp, balance_after, detail, breakdown_json, related_run_id, created_at
         FROM user_coin_ledger
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 250`
      )
      .all(principal.id) as Array<Record<string, unknown>>;

    const eventRows = db
      .prepare(
        `SELECT id, user_id, display_name, category, event_type, module_key,
                title, detail, duration_sec, paused_sec, meta_json, created_at
         FROM user_activity_events
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 120`
      )
      .all(principal.id) as Array<Record<string, unknown>>;

    const { coinLedger, coinSummary } = mapLedgerRowsAndSummary(ledgerRows);

    return res.json({
      generatedAt: new Date().toISOString(),
      userId: principal.id,
      coinSummary,
      coinLedger,
      gameRuns: gameRunRows.map((g) => ({
        id: String(g.id),
        gameMode: String(g.game_mode),
        title: String(g.title),
        subjectFilter: String(g.subject_filter),
        victory: Boolean(g.victory),
        score: Number(g.score || 0),
        totalItems: Number(g.total_items || 0),
        accuracy: Number(g.accuracy || 0),
        maxCombo: Number(g.max_combo || 0),
        floorsCleared: Number(g.floors_cleared || 0),
        starsEarned: Number(g.stars_earned || 0),
        activeSec: Number(g.active_sec || 0),
        pausedSec: Number(g.paused_sec || 0),
        coinsEarned: Number(g.coins_earned || 0),
        xpEarned: Number(g.xp_earned || 0),
        meta: safeJsonParse<Record<string, unknown> | null>(g.meta_json, null),
        completedAt: String(g.completed_at),
      })),
      events: eventRows.map((r) => ({
        id: String(r.id),
        userId: String(r.user_id),
        displayName: String(r.display_name || principal.id),
        category: String(r.category),
        eventType: String(r.event_type),
        moduleKey: String(r.module_key || ''),
        title: String(r.title),
        detail: String(r.detail || ''),
        durationSec: Number(r.duration_sec || 0),
        pausedSec: Number(r.paused_sec || 0),
        meta: safeJsonParse<Record<string, unknown> | null>(r.meta_json, null),
        createdAt: String(r.created_at),
      })),
    });
  });

  // 4. Upload latest compressed screen snapshot (strict format & size validation)
  router.post('/activity/snapshot', requireVerifiedUser, (req: ActivityRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const imageDataUrl = typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl.trim() : '';
    const triggerReason = sanitizeText(String(req.body?.triggerReason || 'periodic'), 48);
    const moduleKey = sanitizeText(String(req.body?.moduleKey || 'dashboard'), 48);
    const screenLabel = sanitizeText(String(req.body?.screenLabel || 'หน้าจอระบบ'), 120);
    const activityState =
      typeof req.body?.activityState === 'string' && VALID_ACTIVITY_STATES.has(req.body.activityState)
        ? req.body.activityState
        : 'ACTIVE';
    const viewportWidth = clampNonNegativeInt(req.body?.viewportWidth, 8000);
    const viewportHeight = clampNonNegativeInt(req.body?.viewportHeight, 8000);

    if (!imageDataUrl || imageDataUrl.length > MAX_SNAPSHOT_CHARS) {
      return res.status(400).json({ error: 'Snapshot exceeds maximum allowed size' });
    }
    if (!SNAPSHOT_DATA_URL_REGEX.test(imageDataUrl)) {
      return res.status(400).json({ error: 'Invalid snapshot image format' });
    }

    const nowMs = Date.now();
    if (triggerReason === 'periodic') {
      const prevMs = lastPeriodicSnapshotAt.get(principal.id) ?? 0;
      if (nowMs - prevMs < MIN_PERIODIC_SNAPSHOT_INTERVAL_MS) {
        return res.json({ ok: true, throttled: true });
      }
      lastPeriodicSnapshotAt.set(principal.id, nowMs);
    }

    const snapId = `snp_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO user_screen_snapshots (
        id, user_id, module_key, screen_label, activity_state, trigger_reason,
        viewport_width, viewport_height, image_data_url, captured_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      snapId,
      principal.id,
      moduleKey,
      screenLabel,
      activityState,
      triggerReason,
      viewportWidth,
      viewportHeight,
      imageDataUrl,
      nowIso
    );

    // Prune older snapshots per user, always retaining the latest MAX_SNAPSHOTS_PER_USER
    db.prepare(
      `DELETE FROM user_screen_snapshots
       WHERE user_id = ?
         AND id NOT IN (
           SELECT id FROM user_screen_snapshots
           WHERE user_id = ?
           ORDER BY captured_at DESC
           LIMIT ?
         )`
    ).run(principal.id, principal.id, MAX_SNAPSHOTS_PER_USER);

    upsertPresence(principal, {
      currentModule: moduleKey,
      currentLabel: screenLabel,
      activityState,
    });

    return res.json({ ok: true, snapshotId: snapId, capturedAt: nowIso });
  });

  /* ==================== ADMIN LIVE MONITOR & FULL HISTORY ENDPOINTS ==================== */

  // 5. Admin Overview: All users with live status, latest screen snapshot, play/pause totals, game/exam counts
  router.get(
    '/admin/activity/overview',
    requireVerifiedUser,
    requireAdminRole,
    (_req: ActivityRequest, res) => {
      const presenceRows = db
        .prepare('SELECT * FROM user_presence ORDER BY last_seen_at DESC LIMIT 200')
        .all() as Array<Record<string, unknown>>;

      const examAggRows = db
        .prepare(
          `SELECT owner_user_id,
                  COUNT(*) as total_exams,
                  SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed_exams,
                  SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) as in_progress_exams,
                  SUM(elapsed_sec) as exam_active_sec
           FROM secure_exam_sessions
           GROUP BY owner_user_id`
        )
        .all() as Array<Record<string, unknown>>;
      const examAggMap = new Map<string, Record<string, unknown>>();
      for (const r of examAggRows) {
        examAggMap.set(String(r.owner_user_id), r);
      }

      // Compute paused sec & integrity alert counts from secure_exam_sessions integrity_json
      const examIntegrityRows = db
        .prepare('SELECT owner_user_id, integrity_json FROM secure_exam_sessions WHERE integrity_json IS NOT NULL')
        .all() as Array<{ owner_user_id: string; integrity_json: string }>;
      const examMetaMap = new Map<string, { pausedSec: number; integrityAlerts: number }>();
      for (const row of examIntegrityRows) {
        const parsed = safeJsonParse<{
          __pausedDurationSec?: number;
          pausedDurationSec?: number;
          totalViolations?: number;
          evidenceLog?: unknown[];
          events?: unknown[];
        }>(row.integrity_json, {});
        const cur = examMetaMap.get(row.owner_user_id) ?? { pausedSec: 0, integrityAlerts: 0 };
        cur.pausedSec += clampNonNegativeInt(
          parsed.__pausedDurationSec ?? parsed.pausedDurationSec,
          864_000
        );
        const logLen = Array.isArray(parsed.evidenceLog)
          ? parsed.evidenceLog.length
          : Array.isArray(parsed.events)
          ? parsed.events.length
          : 0;
        cur.integrityAlerts +=
          typeof parsed.totalViolations === 'number'
            ? Math.max(parsed.totalViolations, logLen)
            : logLen;
        examMetaMap.set(row.owner_user_id, cur);
      }

      const gameAggRows = db
        .prepare(
          `SELECT user_id,
                  COUNT(*) as total_runs,
                  SUM(active_sec) as game_active_sec,
                  SUM(paused_sec) as game_paused_sec,
                  MAX(completed_at) as last_game_at
           FROM user_game_runs
           GROUP BY user_id`
        )
        .all() as Array<Record<string, unknown>>;
      const gameAggMap = new Map<string, Record<string, unknown>>();
      for (const r of gameAggRows) {
        gameAggMap.set(String(r.user_id), r);
      }

      const eventAggRows = db
        .prepare(
          `SELECT user_id,
                  COUNT(*) as total_events,
                  SUM(CASE WHEN category = 'INTEGRITY' THEN 1 ELSE 0 END) as integrity_events
           FROM user_activity_events
           GROUP BY user_id`
        )
        .all() as Array<Record<string, unknown>>;
      const eventAggMap = new Map<string, Record<string, unknown>>();
      for (const r of eventAggRows) {
        eventAggMap.set(String(r.user_id), r);
      }

      // Latest snapshot per user
      const latestSnapRows = db
        .prepare(
          `SELECT s.*
           FROM user_screen_snapshots s
           INNER JOIN (
             SELECT user_id, MAX(captured_at) as max_at
             FROM user_screen_snapshots
             GROUP BY user_id
           ) latest
           ON s.user_id = latest.user_id AND s.captured_at = latest.max_at`
        )
        .all() as Array<Record<string, unknown>>;
      const snapMap = new Map<string, Record<string, unknown>>();
      for (const s of latestSnapRows) {
        snapMap.set(String(s.user_id), s);
      }

      // Merge all user IDs present in presence, exams, games, or snapshots
      const allUserIds = new Set<string>();
      presenceRows.forEach((r) => allUserIds.add(String(r.user_id)));
      examAggRows.forEach((r) => allUserIds.add(String(r.owner_user_id)));
      gameAggRows.forEach((r) => allUserIds.add(String(r.user_id)));
      latestSnapRows.forEach((r) => allUserIds.add(String(r.user_id)));

      const presenceMap = new Map<string, Record<string, unknown>>();
      presenceRows.forEach((r) => presenceMap.set(String(r.user_id), r));

      const nowMs = Date.now();
      const users = Array.from(allUserIds).map((uid) => {
        const p = presenceMap.get(uid);
        const ex = examAggMap.get(uid);
        const exMeta = examMetaMap.get(uid) ?? { pausedSec: 0, integrityAlerts: 0 };
        const gm = gameAggMap.get(uid);
        const ev = eventAggMap.get(uid);
        const snap = snapMap.get(uid);

        const lastSeenAt = p
          ? String(p.last_seen_at)
          : snap
          ? String(snap.captured_at)
          : gm?.last_game_at
          ? String(gm.last_game_at)
          : null;
        const msSinceSeen = lastSeenAt ? nowMs - new Date(lastSeenAt).getTime() : Number.POSITIVE_INFINITY;
        const isOnline = msSinceSeen <= 65_000;
        const rawState = p ? String(p.activity_state || 'ACTIVE') : 'IDLE';
        const liveStatus: 'ONLINE' | 'PAUSED' | 'IN_EXAM' | 'IN_GAME' | 'OFFLINE' = !isOnline
          ? 'OFFLINE'
          : rawState === 'PAUSED'
          ? 'PAUSED'
          : rawState === 'IN_EXAM'
          ? 'IN_EXAM'
          : rawState === 'IN_GAME'
          ? 'IN_GAME'
          : 'ONLINE';

        const totalActiveSec = Math.max(
          Number(p?.total_active_sec || 0),
          Number(ex?.exam_active_sec || 0) + Number(gm?.game_active_sec || 0)
        );
        const totalPausedSec = Math.max(
          Number(p?.total_paused_sec || 0),
          exMeta.pausedSec + Number(gm?.game_paused_sec || 0)
        );

        return {
          userId: uid,
          displayName: p ? String(p.display_name || uid) : uid,
          email: p ? String(p.email || '') : '',
          role: p ? String(p.role || 'STUDENT') : 'STUDENT',
          liveStatus,
          activityState: rawState,
          currentModule: p ? String(p.current_module || 'dashboard') : snap ? String(snap.module_key || '') : '',
          currentLabel: p ? String(p.current_label || '') : snap ? String(snap.screen_label || '') : '',
          lastSeenAt,
          totalActiveSec,
          totalPausedSec,
          totalPauseEvents: Number(p?.total_pause_events || 0),
          totalExams: Number(ex?.total_exams || 0),
          completedExams: Number(ex?.completed_exams || 0),
          inProgressExams: Number(ex?.in_progress_exams || 0),
          totalGameRuns: Math.max(Number(p?.total_game_runs || 0), Number(gm?.total_runs || 0)),
          totalEvents: Number(ev?.total_events || 0),
          integrityAlerts: exMeta.integrityAlerts + Number(ev?.integrity_events || 0),
          gameProfile: safeJsonParse<Record<string, unknown> | null>(p?.game_profile_json, null),
          latestSnapshot: snap
            ? {
                id: String(snap.id),
                moduleKey: String(snap.module_key || ''),
                screenLabel: String(snap.screen_label || ''),
                activityState: String(snap.activity_state || 'ACTIVE'),
                triggerReason: String(snap.trigger_reason || 'periodic'),
                viewportWidth: Number(snap.viewport_width || 0),
                viewportHeight: Number(snap.viewport_height || 0),
                imageDataUrl: String(snap.image_data_url || ''),
                capturedAt: String(snap.captured_at),
              }
            : null,
        };
      });

      users.sort((a, b) => {
        const ta = a.lastSeenAt ? new Date(a.lastSeenAt).getTime() : 0;
        const tb = b.lastSeenAt ? new Date(b.lastSeenAt).getTime() : 0;
        return tb - ta;
      });

      const recentEvents = db
        .prepare(
          `SELECT id, user_id, display_name, category, event_type, module_key,
                  title, detail, duration_sec, paused_sec, meta_json, created_at
           FROM user_activity_events
           ORDER BY created_at DESC
           LIMIT 50`
        )
        .all()
        .map((r: Record<string, unknown>) => ({
          id: String(r.id),
          userId: String(r.user_id),
          displayName: String(r.display_name || r.user_id),
          category: String(r.category),
          eventType: String(r.event_type),
          moduleKey: String(r.module_key || ''),
          title: String(r.title),
          detail: String(r.detail || ''),
          durationSec: Number(r.duration_sec || 0),
          pausedSec: Number(r.paused_sec || 0),
          meta: safeJsonParse<Record<string, unknown> | null>(r.meta_json, null),
          createdAt: String(r.created_at),
        }));

      return res.json({
        generatedAt: new Date().toISOString(),
        users,
        recentEvents,
      });
    }
  );

  // 6. Admin Deep-Dive Inspector for a single user (snapshots, all events, all game runs, all exams)
  router.get(
    '/admin/activity/user/:userId',
    requireVerifiedUser,
    requireAdminRole,
    (req: ActivityRequest, res) => {
      const targetUserId = sanitizeText(String(req.params.userId || ''), 128);
      if (!targetUserId) {
        return res.status(400).json({ error: 'Invalid userId' });
      }

      const presenceRow = db
        .prepare('SELECT * FROM user_presence WHERE user_id = ?')
        .get(targetUserId) as Record<string, unknown> | undefined;

      const snapshotRows = db
        .prepare(
          `SELECT id, module_key, screen_label, activity_state, trigger_reason,
                  viewport_width, viewport_height, image_data_url, captured_at
           FROM user_screen_snapshots
           WHERE user_id = ?
           ORDER BY captured_at DESC
           LIMIT ?`
        )
        .all(targetUserId, MAX_SNAPSHOTS_PER_USER) as Array<Record<string, unknown>>;

      const eventRows = db
        .prepare(
          `SELECT id, user_id, display_name, category, event_type, module_key,
                  title, detail, duration_sec, paused_sec, meta_json, created_at
           FROM user_activity_events
           WHERE user_id = ?
           ORDER BY created_at DESC
           LIMIT 250`
        )
        .all(targetUserId) as Array<Record<string, unknown>>;

      const gameRunRows = db
        .prepare(
          `SELECT id, game_mode, title, subject_filter, victory, score, total_items,
                  accuracy, max_combo, floors_cleared, stars_earned, active_sec, paused_sec,
                  coins_earned, xp_earned, meta_json, completed_at
           FROM user_game_runs
           WHERE user_id = ?
           ORDER BY completed_at DESC
           LIMIT 100`
        )
        .all(targetUserId) as Array<Record<string, unknown>>;

      const examRows = db
        .prepare(
          `SELECT id, mode, title, subject_filter, status, score, total_questions,
                  accuracy, elapsed_sec, avg_time_per_question_sec, is_paused,
                  started_at, updated_at, completed_at, integrity_json, attempts_json
           FROM secure_exam_sessions
           WHERE owner_user_id = ?
           ORDER BY updated_at DESC
           LIMIT 80`
        )
        .all(targetUserId) as Array<Record<string, unknown>>;

      const examSessions = examRows.map((row) => {
        const integrity = safeJsonParse<Record<string, unknown> | null>(row.integrity_json, null);
        const attempts = safeJsonParse<Record<string, { timeSpentSec?: number; selectedIndex?: number | null; isCorrect?: boolean }>>(
          row.attempts_json,
          {}
        );
        const answeredCount = Object.values(attempts).filter(
          (a) => a && a.selectedIndex !== null && a.selectedIndex !== undefined
        ).length;
        const pausedDurationSec = clampNonNegativeInt(
          integrity?.__pausedDurationSec ?? integrity?.pausedDurationSec,
          864_000
        );
        const evidenceArr = Array.isArray(integrity?.evidenceLog)
          ? integrity.evidenceLog
          : Array.isArray(integrity?.events)
          ? integrity.events
          : [];

        return {
          id: String(row.id),
          mode: String(row.mode),
          title: String(row.title),
          subjectFilter: String(row.subject_filter),
          status: String(row.status),
          score: Number(row.score || 0),
          totalQuestions: Number(row.total_questions || 0),
          answeredCount,
          accuracy: Number(row.accuracy || 0),
          elapsedSec: Number(row.elapsed_sec || 0),
          pausedDurationSec,
          avgTimePerQuestionSec: Number(row.avg_time_per_question_sec || 0),
          isPaused: Boolean(row.is_paused),
          startedAt: String(row.started_at),
          updatedAt: String(row.updated_at),
          completedAt: row.completed_at ? String(row.completed_at) : null,
          integritySummary: integrity,
          integrityAlertCount:
            typeof integrity?.totalViolations === 'number'
              ? Math.max(Number(integrity.totalViolations), evidenceArr.length)
              : evidenceArr.length,
        };
      });

      const ledgerRows = db
        .prepare(
          `SELECT id, user_id, display_name, direction, source_type, source_label,
                  delta_coins, delta_xp, balance_after, detail, breakdown_json, related_run_id, created_at
           FROM user_coin_ledger
           WHERE user_id = ?
           ORDER BY created_at DESC
           LIMIT 250`
        )
        .all(targetUserId) as Array<Record<string, unknown>>;

      const { coinLedger, coinSummary } = mapLedgerRowsAndSummary(ledgerRows);

      return res.json({
        generatedAt: new Date().toISOString(),
        userId: targetUserId,
        presence: presenceRow
          ? {
              userId: String(presenceRow.user_id),
              displayName: String(presenceRow.display_name || targetUserId),
              email: String(presenceRow.email || ''),
              role: String(presenceRow.role || 'STUDENT'),
              currentModule: String(presenceRow.current_module || 'dashboard'),
              currentLabel: String(presenceRow.current_label || ''),
              activityState: String(presenceRow.activity_state || 'ACTIVE'),
              totalActiveSec: Number(presenceRow.total_active_sec || 0),
              totalPausedSec: Number(presenceRow.total_paused_sec || 0),
              totalGameRuns: Number(presenceRow.total_game_runs || 0),
              totalPauseEvents: Number(presenceRow.total_pause_events || 0),
              gameProfile: safeJsonParse<Record<string, unknown> | null>(
                presenceRow.game_profile_json,
                null
              ),
              lastSeenAt: String(presenceRow.last_seen_at),
              updatedAt: String(presenceRow.updated_at),
            }
          : null,
        snapshots: snapshotRows.map((s) => ({
          id: String(s.id),
          moduleKey: String(s.module_key || ''),
          screenLabel: String(s.screen_label || ''),
          activityState: String(s.activity_state || 'ACTIVE'),
          triggerReason: String(s.trigger_reason || 'periodic'),
          viewportWidth: Number(s.viewport_width || 0),
          viewportHeight: Number(s.viewport_height || 0),
          imageDataUrl: String(s.image_data_url || ''),
          capturedAt: String(s.captured_at),
        })),
        events: eventRows.map((r) => ({
          id: String(r.id),
          userId: String(r.user_id),
          displayName: String(r.display_name || targetUserId),
          category: String(r.category),
          eventType: String(r.event_type),
          moduleKey: String(r.module_key || ''),
          title: String(r.title),
          detail: String(r.detail || ''),
          durationSec: Number(r.duration_sec || 0),
          pausedSec: Number(r.paused_sec || 0),
          meta: safeJsonParse<Record<string, unknown> | null>(r.meta_json, null),
          createdAt: String(r.created_at),
        })),
        gameRuns: gameRunRows.map((g) => ({
          id: String(g.id),
          gameMode: String(g.game_mode),
          title: String(g.title),
          subjectFilter: String(g.subject_filter),
          victory: Boolean(g.victory),
          score: Number(g.score || 0),
          totalItems: Number(g.total_items || 0),
          accuracy: Number(g.accuracy || 0),
          maxCombo: Number(g.max_combo || 0),
          floorsCleared: Number(g.floors_cleared || 0),
          starsEarned: Number(g.stars_earned || 0),
          activeSec: Number(g.active_sec || 0),
          pausedSec: Number(g.paused_sec || 0),
          coinsEarned: Number(g.coins_earned || 0),
          xpEarned: Number(g.xp_earned || 0),
          meta: safeJsonParse<Record<string, unknown> | null>(g.meta_json, null),
          completedAt: String(g.completed_at),
        })),
        examSessions,
        coinSummary,
        coinLedger,
      });
    }
  );

  return router;
}
