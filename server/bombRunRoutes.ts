/**
 * Server-scored Bomb Defusal runs.
 *
 * Unlike the practice batch endpoint (POST /game/bomb/statements, 0 reward,
 * truth value shipped to the client), a scored run is fully server-tracked:
 * statements are served one at a time WITHOUT isTrue/explanation, the fuse
 * timer, shields/combo/speed/waves and the final coin/XP reward are all
 * computed here. The client only sends intents (start / answer / next /
 * finish / abandon).
 *
 * Flow: start serves statement #1 and starts its fuse immediately. Answer
 * grades server-side and returns the explanation plus the NEXT statement in
 * a pending state (fuse not started); POST .../next activates it and starts
 * its fuse, so feedback-reading time never eats the next fuse. Game over
 * (shields = 0) finishes the run inside the answer response; the player may
 * also finish early. Rewards go through grantEconomyReward (source
 * 'bomb_run', idempotencyKey `bomb:<runId>`) with the global daily caps
 * (600 coins / 900 XP) plus a bomb-only sub-cap of 180 coins/day and
 * diminishing returns for repeated rewarded runs in one Bangkok day.
 *
 * Statement selection reuses serveBombBatch (main-bank conversion,
 * practice_seen_questions no-repeat across runs, cycle reset keeping the
 * most recent 20) with randomTrueFlags so a single served statement is true
 * ~50% of the time.
 */
import crypto from 'node:crypto';
import type { Request, RequestHandler, Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  serveBombBatch,
  ensurePracticeSeenTable,
  type BombDeckKey,
  type BombStatementOut,
  type PracticeGameDeps,
} from './practiceGameRoutes.ts';
import { checkDailyPretestGate, dailyPretestBlockedBody } from './dailyPretest.ts';
import { recordGameEvent } from './gameExpansion.ts';

import {
  grantEconomyReward,
  ensureEconomySchema,
  ensureEconomyWallet,
  walletDto,
  bangkokDateKey,
  BOMB_COIN_DAILY_CAP,
  COIN_DAILY_CAP,
  XP_DAILY_CAP,
  weekendCoinMultiplier,
} from './economyRoutes.ts';

export type BombRunDeps = PracticeGameDeps;

interface BombRunRequest extends Request {
  verifiedPrincipal?: { id: string; email?: string; role?: string; status?: string };
}

/* ============================ constants / pure rules ============================ */

export const BOMB_MAX_SHIELDS = 3;
export const BOMB_MAX_COINS_PER_RUN = 60;
export const BOMB_MAX_XP_PER_RUN = 90;
export const BOMB_MIN_DEFUSED_FOR_REWARD = 5;
export const BOMB_MIN_DURATION_SEC_FOR_REWARD = 20;
export const BOMB_FLAG_MS = 300;
export const BOMB_FUSE_GRACE_MS = 2000;
export const BOMB_IDLE_EXPIRY_MS = 30 * 60 * 1000;
export const BOMB_SPEED_REMAINING_RATIO = 0.45;

const START_RATE_LIMIT_PER_MIN = 30;
const ANSWER_RATE_LIMIT_PER_MIN = 120;
const ACTION_RATE_LIMIT_PER_MIN = 60;

/**
 * Fuse seconds for the next bomb given how many were already attempted.
 * Mirrors the client's getFuseDurationForBomb(attempted + 1):
 * 12s, -0.8s every 3 bombs, floor 6.5s.
 */
export function getBombFuseSec(attemptedSoFar: number): number {
  const bombNumber = Math.max(0, Math.floor(attemptedSoFar)) + 1;
  return Math.max(6.5, Number((12 - Math.floor((bombNumber - 1) / 3) * 0.8).toFixed(1)));
}

/** Base reward before diminishing returns / daily caps. */
export function computeBombBaseReward(input: {
  defused: number;
  attempted: number;
  maxCombo: number;
}): { coins: number; xp: number; accuracy: number } {
  const defused = Math.max(0, Math.floor(input.defused));
  const attempted = Math.max(0, Math.floor(input.attempted));
  const maxCombo = Math.max(0, Math.floor(input.maxCombo));
  const accuracy = attempted > 0 ? defused / attempted : 0;
  const coinAccBonus = accuracy >= 0.9 ? 10 : accuracy >= 0.75 ? 6 : accuracy >= 0.6 ? 3 : 0;
  const xpAccBonus = accuracy >= 0.9 ? 15 : accuracy >= 0.75 ? 10 : accuracy >= 0.6 ? 5 : 0;
  const coins = Math.min(
    BOMB_MAX_COINS_PER_RUN,
    Math.min(40, defused * 2) + coinAccBonus + Math.min(10, Math.floor(maxCombo / 2))
  );
  const xp = Math.min(
    BOMB_MAX_XP_PER_RUN,
    Math.min(60, defused * 3) + xpAccBonus + Math.min(15, maxCombo)
  );
  return { coins, xp, accuracy };
}

/**
 * Diminishing by prior REWARDED bomb runs today (ledger source 'bomb_run'
 * with coins or XP > 0): runs 1-3 full, 4-6 half (floor), 7+ flat 10/15.
 */
export function applyBombDiminishing(
  coins: number,
  xp: number,
  priorRewardedRunsToday: number
): { coins: number; xp: number; tier: 'full' | 'half' | 'floor' } {
  const prior = Math.max(0, Math.floor(priorRewardedRunsToday));
  if (prior < 3) return { coins, xp, tier: 'full' };
  if (prior < 6) return { coins: Math.floor(coins / 2), xp: Math.floor(xp / 2), tier: 'half' };
  return { coins: 10, xp: 15, tier: 'floor' };
}

/* ============================ schema / row ============================ */

export function ensureBombRunSchema(db: DatabaseSync): void {
  ensurePracticeSeenTable(db);
  ensureEconomySchema(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS bomb_runs (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      deck TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'playing',
      shields INTEGER NOT NULL DEFAULT 3,
      combo INTEGER NOT NULL DEFAULT 0,
      max_combo INTEGER NOT NULL DEFAULT 0,
      defused INTEGER NOT NULL DEFAULT 0,
      attempted INTEGER NOT NULL DEFAULT 0,
      speed_defuses INTEGER NOT NULL DEFAULT 0,
      waves_cleared INTEGER NOT NULL DEFAULT 0,
      flagged_count INTEGER NOT NULL DEFAULT 0,
      current_question_id TEXT,
      current_statement_json TEXT,
      current_is_true INTEGER,
      current_explanation TEXT,
      current_fuse_sec REAL,
      current_started_at INTEGER,
      current_pending INTEGER NOT NULL DEFAULT 0,
      pool_size INTEGER NOT NULL DEFAULT 0,
      seen_in_cycle INTEGER NOT NULL DEFAULT 0,
      cycle_reset INTEGER NOT NULL DEFAULT 0,
      started_at INTEGER NOT NULL,
      last_activity_at INTEGER NOT NULL,
      finished_at INTEGER,
      summary_json TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_bomb_runs_uid_status ON bomb_runs (uid, status);
  `);
  try {
    db.prepare(
      `DELETE FROM bomb_runs
       WHERE status != 'playing'
         AND COALESCE(finished_at, last_activity_at) < ?`
    ).run(Date.now() - 7 * 24 * 60 * 60 * 1000);
  } catch {
    /* best-effort cleanup */
  }
}

interface BombRunRow {
  id: string;
  uid: string;
  deck: string;
  status: 'playing' | 'finished' | 'abandoned';
  shields: number;
  combo: number;
  max_combo: number;
  defused: number;
  attempted: number;
  speed_defuses: number;
  waves_cleared: number;
  flagged_count: number;
  current_question_id: string | null;
  current_statement_json: string | null;
  current_is_true: number | null;
  current_explanation: string | null;
  current_fuse_sec: number | null;
  current_started_at: number | null;
  current_pending: number;
  pool_size: number;
  seen_in_cycle: number;
  cycle_reset: number;
  started_at: number;
  last_activity_at: number;
  finished_at: number | null;
  summary_json: string | null;
}

export interface BombRunSummary {
  runId: string;
  deck: string;
  defused: number;
  attempted: number;
  /** Accuracy as a percentage, 0-100 (one decimal). */
  accuracy: number;
  maxCombo: number;
  speedDefuses: number;
  wavesCleared: number;
  durationSec: number;
  coinsGranted: number;
  xpGranted: number;
  /** Post-diminishing, pre-daily-cap amounts requested from the economy. */
  coinsRequested: number;
  xpRequested: number;
  eligible: boolean;
  rewardNoteTh: string;
  /** Weekend event coin multiplier applied (1 or 2). */
  weekendMultiplier: number;
  wallet: ReturnType<typeof walletDto>;
}

/** Statement as the client may see it: never the truth or the explanation. */
function publicStatement(s: BombStatementOut) {
  return {
    id: s.id,
    subject: s.subject,
    subjectLabel: s.subjectLabel,
    statement: s.statement,
    illustration_type: s.illustration_type,
    illustration_data: s.illustration_data,
  };
}

function getRun(db: DatabaseSync, runId: string): BombRunRow | undefined {
  return db.prepare('SELECT * FROM bomb_runs WHERE id = ?').get(runId) as unknown as
    | BombRunRow
    | undefined;
}

/** Abandon a playing run idle for >30min. Returns true when it just expired. */
function expireIfIdle(db: DatabaseSync, run: BombRunRow, now: number): boolean {
  if (run.status !== 'playing') return false;
  if (now - run.last_activity_at <= BOMB_IDLE_EXPIRY_MS) return false;
  db.prepare(
    "UPDATE bomb_runs SET status = 'abandoned', finished_at = ? WHERE id = ? AND status = 'playing'"
  ).run(now, run.id);
  run.status = 'abandoned';
  run.finished_at = now;
  return true;
}

/* ============================ finish / reward ============================ */

function finishRun(
  db: DatabaseSync,
  run: BombRunRow,
  now: number,
  audit: PracticeGameDeps['logAudit'],
  ipAddress: string,
  actorRole: string | null
): BombRunSummary {
  const durationMs = Math.max(0, now - run.started_at);
  const durationSec = Math.floor(durationMs / 1000);
  const base = computeBombBaseReward({
    defused: run.defused,
    attempted: run.attempted,
    maxCombo: run.max_combo,
  });
  const accuracyPct = Math.round(base.accuracy * 1000) / 10;

  const ineligibleReasons: string[] = [];
  if (run.defused < BOMB_MIN_DEFUSED_FOR_REWARD) {
    ineligibleReasons.push(
      `กู้ได้ ${run.defused} ลูก ต้องกู้อย่างน้อย ${BOMB_MIN_DEFUSED_FOR_REWARD} ลูกจึงจะได้รางวัล`
    );
  }
  if (durationMs < BOMB_MIN_DURATION_SEC_FOR_REWARD * 1000) {
    ineligibleReasons.push(
      `ใช้เวลาน้อยกว่า ${BOMB_MIN_DURATION_SEC_FOR_REWARD} วินาที จึงไม่ได้รางวัลรอบนี้`
    );
  }
  if (run.flagged_count >= 3) {
    ineligibleReasons.push('ตอบเร็วผิดปกติหลายครั้ง จึงไม่ได้รางวัลรอบนี้');
  }
  const eligible = ineligibleReasons.length === 0;

  const dateKey = bangkokDateKey(now);
  ensureEconomyWallet(db, run.uid, now);

  let priorRewardedToday = 0;
  let requestedCoins = 0;
  let requestedXp = 0;
  let tier: 'full' | 'half' | 'floor' = 'full';
  if (eligible) {
    const priorRow = db
      .prepare(
        `SELECT COUNT(*) AS n FROM economy_ledger
         WHERE uid = ? AND date_key = ? AND source = 'bomb_run'
           AND (coins_delta > 0 OR xp_delta > 0)`
      )
      .get(run.uid, dateKey) as unknown as { n: number } | undefined;
    priorRewardedToday = priorRow?.n ?? 0;
    const dim = applyBombDiminishing(base.coins, base.xp, priorRewardedToday);
    requestedCoins = dim.coins;
    requestedXp = dim.xp;
    tier = dim.tier;
  }

  // Weekend event doubles coins BEFORE the bomb sub-cap clamp in the grant.
  const weekendMultiplier = eligible ? weekendCoinMultiplier(db, now) : 1;
  const coinsBeforeWeekend = requestedCoins;
  if (weekendMultiplier > 1) requestedCoins *= weekendMultiplier;

  // Daily counters before the grant, to name the binding cap in the note.
  const dailyBefore = db
    .prepare(
      'SELECT coins_earned, xp_earned, bomb_coins FROM economy_daily WHERE uid = ? AND date_key = ?'
    )
    .get(run.uid, dateKey) as unknown as
    | { coins_earned: number; xp_earned: number; bomb_coins: number }
    | undefined;

  // Ineligible runs still write a 0 ledger entry so the run can never re-pay.
  const grant = grantEconomyReward(db, {
    uid: run.uid,
    coins: requestedCoins,
    xp: requestedXp,
    source: 'bomb_run',
    idempotencyKey: `bomb:${run.id}`,
    dateKey,
    now,
    subCaps: { bombCoins: BOMB_COIN_DAILY_CAP },
    audit,
    actorRole,
    ipAddress,
    meta: {
      runId: run.id,
      deck: run.deck,
      defused: run.defused,
      attempted: run.attempted,
      accuracy: accuracyPct,
      maxCombo: run.max_combo,
      speedDefuses: run.speed_defuses,
      wavesCleared: run.waves_cleared,
      flaggedCount: run.flagged_count,
      durationSec,
      eligible: eligible ? 1 : 0,
      reason: eligible ? 'ok' : ineligibleReasons.join('; '),
      baseCoins: base.coins,
      baseXp: base.xp,
      diminishing: tier,
      weekendMultiplier,
      priorRewardedToday,
    },
  });

  let rewardNoteTh: string;
  if (!eligible) {
    rewardNoteTh = ineligibleReasons.join(' · ');
  } else {
    const runNumberToday = priorRewardedToday + 1;
    const parts: string[] = [];
    if (tier === 'half') {
      parts.push(
        `รอบที่ ${runNumberToday} ของวันนี้ รางวัลลดลงครึ่งหนึ่ง (จาก ${base.coins} เหรียญ/${base.xp} XP)`
      );
    } else if (tier === 'floor') {
      parts.push(`รอบที่ ${runNumberToday} ของวันนี้ รางวัลคงที่ ${coinsBeforeWeekend} เหรียญ/${requestedXp} XP`);
    }
    if (weekendMultiplier > 1) {
      parts.push('กิจกรรมสุดสัปดาห์ เหรียญ ×2 (ยังติดเพดานโหมดกู้ระเบิดและเพดานรวมต่อวัน)');
    }
    parts.push(`ได้รับ +${grant.grantedCoins} เหรียญ +${grant.grantedXp} XP`);
    if (grant.grantedCoins < requestedCoins) {
      const bombRemaining = BOMB_COIN_DAILY_CAP - (dailyBefore?.bomb_coins ?? 0);
      const globalRemaining = COIN_DAILY_CAP - (dailyBefore?.coins_earned ?? 0);
      parts.push(
        bombRemaining <= globalRemaining
          ? `ติดเพดานเหรียญโหมดกู้ระเบิด ${BOMB_COIN_DAILY_CAP} เหรียญ/วัน`
          : `ติดเพดานเหรียญรวม ${COIN_DAILY_CAP} เหรียญ/วัน`
      );
    }
    if (grant.grantedXp < requestedXp) {
      parts.push(`ติดเพดาน XP รวม ${XP_DAILY_CAP} XP/วัน`);
    }
    rewardNoteTh = parts.join(' · ');
  }

  const summary: BombRunSummary = {
    runId: run.id,
    deck: run.deck,
    defused: run.defused,
    attempted: run.attempted,
    accuracy: accuracyPct,
    maxCombo: run.max_combo,
    speedDefuses: run.speed_defuses,
    wavesCleared: run.waves_cleared,
    durationSec,
    coinsGranted: grant.grantedCoins,
    xpGranted: grant.grantedXp,
    coinsRequested: requestedCoins,
    xpRequested: requestedXp,
    eligible,
    rewardNoteTh,
    weekendMultiplier,
    wallet: grant.wallet,
  };

  db.prepare(
    `UPDATE bomb_runs
     SET status = 'finished', finished_at = ?, last_activity_at = ?, summary_json = ?
     WHERE id = ?`
  ).run(now, now, JSON.stringify(summary), run.id);
  run.status = 'finished';
  run.finished_at = now;
  run.summary_json = JSON.stringify(summary);

  try {
    recordGameEvent(db, {
      uid: run.uid,
      eventId: `bomb:${run.id}`,
      mode: 'bomb',
      correct: run.defused,
      answered: run.attempted,
      eligible,
      perfect: run.attempted >= 10 && run.defused === run.attempted,
      wavesCleared: run.waves_cleared,
      meta: { runId: run.id, deck: run.deck, maxCombo: run.max_combo },
      now,
      audit,
      actorRole,
      ipAddress,
    });
  } catch (err) {
    console.error('[game-expansion] bomb event record failed', run.id, err);
  }
  audit({
    actorUserId: run.uid,
    actorRole,
    eventType: 'BOMB_RUN_FINISHED',
    targetId: run.id,
    status: 'SUCCESS',
    ipAddress,
    detail:
      `Bomb run finished deck=${run.deck} defused=${run.defused}/${run.attempted} ` +
      `maxCombo=${run.max_combo} flagged=${run.flagged_count} durationSec=${durationSec} ` +
      `eligible=${eligible ? 1 : 0} tier=${tier} granted=${grant.grantedCoins}c/${grant.grantedXp}xp ` +
      `requested=${requestedCoins}c/${requestedXp}xp`,
  });
  return summary;
}

/* ============================ routes ============================ */

export function registerBombRunRoutes(router: Router, deps: BombRunDeps): void {
  const { db, requireVerifiedUser, logAudit, getClientIp } = deps;
  ensureBombRunSchema(db);

  const hits = new Map<string, number[]>();
  const rateLimited = (bucket: string, uid: string, limit: number, now: number): boolean => {
    const key = `${bucket}:${uid}`;
    const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 5000) {
      for (const [k, v] of hits) {
        if (v.every((t) => now - t >= 60_000)) hits.delete(k);
      }
    }
    return recent.length > limit;
  };

  /** Auth + ownership + idle-expiry gate shared by run-scoped routes. */
  const loadOwnedRun = (
    req: BombRunRequest,
    res: Parameters<RequestHandler>[1]
  ): { run: BombRunRow; uid: string } | null => {
    const principal = req.verifiedPrincipal;
    if (!principal?.id) {
      res.status(401).json({ ok: false, error: 'กรุณาเข้าสู่ระบบก่อนเล่น' });
      return null;
    }
    const run = getRun(db, String(req.params.id ?? ''));
    if (!run || run.uid !== principal.id) {
      // 404 for both missing and someone else's run: do not leak existence.
      res.status(404).json({ ok: false, error: 'ไม่พบรอบการเล่นนี้', code: 'RUN_NOT_FOUND' });
      return null;
    }
    expireIfIdle(db, run, Date.now());
    return { run, uid: principal.id };
  };

  router.post('/game/bomb/runs', requireVerifiedUser(), (req: BombRunRequest, res) => {
    const principal = req.verifiedPrincipal;
    if (!principal?.id) {
      return res.status(401).json({ ok: false, error: 'กรุณาเข้าสู่ระบบก่อนเล่น' });
    }
    const now = Date.now();
    const pretestGate = checkDailyPretestGate(db, principal, now);
    if (pretestGate.blocked) {
      return res.status(403).json(dailyPretestBlockedBody(pretestGate.status, pretestGate.curfew, pretestGate.gradePlan));
    }
    if (rateLimited('start', principal.id, START_RATE_LIMIT_PER_MIN, now)) {
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role ?? null,
        eventType: 'BOMB_RUN_RATE_LIMIT',
        status: 'BLOCKED',
        ipAddress: getClientIp(req),
        detail: 'Bomb run start rate limit exceeded',
      });
      return res.status(429).json({ ok: false, error: 'เริ่มรอบถี่เกินไป กรุณารอสักครู่' });
    }
    const body = (req.body ?? {}) as { deck?: unknown };
    if (
      body.deck !== undefined &&
      body.deck !== 'all' &&
      body.deck !== 'math' &&
      body.deck !== 'science' &&
      body.deck !== 'lang'
    ) {
      return res.status(400).json({ ok: false, error: 'deck ไม่ถูกต้อง' });
    }
    const deck = (body.deck ?? 'all') as BombDeckKey;

    try {
      const served = serveBombBatch(db, principal.id, deck, 1, [], Math.random, {
        randomTrueFlags: true,
      });
      const statement = served.statements[0];
      if (!statement) {
        return res.status(503).json({
          ok: false,
          error: 'คลังข้อสอบสำหรับเด็คนี้ยังไม่พร้อม กรุณาลองใหม่อีกครั้ง',
        });
      }
      // A new run abandons any prior playing run of this user (no reward).
      db.prepare(
        "UPDATE bomb_runs SET status = 'abandoned', finished_at = ? WHERE uid = ? AND status = 'playing'"
      ).run(now, principal.id);

      const runId = `bomb_${crypto.randomUUID()}`;
      const fuseSec = getBombFuseSec(0);
      db.prepare(
        `INSERT INTO bomb_runs
           (id, uid, deck, status, shields, current_question_id, current_statement_json,
            current_is_true, current_explanation, current_fuse_sec, current_started_at,
            current_pending, pool_size, seen_in_cycle, cycle_reset, started_at, last_activity_at)
         VALUES (?, ?, ?, 'playing', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`
      ).run(
        runId,
        principal.id,
        deck,
        BOMB_MAX_SHIELDS,
        statement.id,
        JSON.stringify(statement),
        statement.isTrue ? 1 : 0,
        statement.explanationTh,
        fuseSec,
        now,
        served.poolSize,
        served.seenInCycle,
        served.cycleReset ? 1 : 0,
        now,
        now
      );

      return res.json({
        ok: true,
        runId,
        deck,
        statement: publicStatement(statement),
        fuseSec,
        shields: BOMB_MAX_SHIELDS,
        combo: 0,
        defused: 0,
        attempted: 0,
        flaggedCount: 0,
        poolSize: served.poolSize,
        seenInCycle: served.seenInCycle,
        cycleReset: served.cycleReset,
        rewardRules: {
          maxCoinsPerRun: BOMB_MAX_COINS_PER_RUN,
          maxXpPerRun: BOMB_MAX_XP_PER_RUN,
          bombCoinDailyCap: BOMB_COIN_DAILY_CAP,
          minDefused: BOMB_MIN_DEFUSED_FOR_REWARD,
        },
      });
    } catch (err) {
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role ?? null,
        eventType: 'BOMB_RUN_START_ERROR',
        status: 'FAILURE',
        ipAddress: getClientIp(req),
        detail: err instanceof Error ? err.message : 'unknown error',
      });
      return res.status(500).json({ ok: false, error: 'เริ่มรอบไม่สำเร็จ กรุณาลองใหม่' });
    }
  });

  router.post(
    '/game/bomb/runs/:id/answer',
    requireVerifiedUser(),
    (req: BombRunRequest, res) => {
      const loaded = loadOwnedRun(req, res);
      if (!loaded) return;
      const { run, uid } = loaded;
      const now = Date.now();
      if (rateLimited('answer', uid, ANSWER_RATE_LIMIT_PER_MIN, now)) {
        return res.status(429).json({ ok: false, error: 'ตอบถี่เกินไป กรุณารอสักครู่' });
      }
      if (run.status !== 'playing') {
        return res
          .status(409)
          .json({ ok: false, error: 'รอบการเล่นนี้จบไปแล้ว', status: run.status });
      }
      const body = (req.body ?? {}) as { questionId?: unknown; answer?: unknown };
      if (body.answer !== true && body.answer !== false && body.answer !== 'timeout') {
        return res.status(400).json({ ok: false, error: 'answer ต้องเป็น true, false หรือ timeout' });
      }
      if (run.current_pending || run.current_started_at === null || !run.current_question_id) {
        return res
          .status(409)
          .json({ ok: false, error: 'ระเบิดลูกถัดไปยังไม่เริ่มจับเวลา กรุณาเรียก next ก่อน' });
      }
      if (body.questionId !== run.current_question_id) {
        return res.status(409).json({ ok: false, error: 'ข้อที่ตอบไม่ใช่ข้อปัจจุบัน' });
      }

      const fuseMs = (run.current_fuse_sec ?? getBombFuseSec(run.attempted)) * 1000;
      const elapsedMs = now - run.current_started_at;
      const isTrue = run.current_is_true === 1;
      const explanationTh = run.current_explanation ?? '';

      let outcome: 'defused' | 'wrong' | 'timeout';
      let correct = false;
      let flagged = false;
      if (elapsedMs > fuseMs + BOMB_FUSE_GRACE_MS) {
        // Past fuse + grace: timeout (shield loss) whatever was sent.
        outcome = 'timeout';
      } else if (elapsedMs < BOMB_FLAG_MS) {
        // Implausibly fast (same 300ms flag as PvP): counted wrong.
        flagged = true;
        outcome = 'wrong';
      } else if (body.answer === 'timeout') {
        outcome = 'timeout';
      } else {
        correct = body.answer === isTrue;
        outcome = correct ? 'defused' : 'wrong';
      }

      run.attempted += 1;
      let speedBonus = false;
      let waveCleared = false;
      if (outcome === 'defused') {
        run.defused += 1;
        run.combo += 1;
        run.max_combo = Math.max(run.max_combo, run.combo);
        speedBonus = fuseMs - elapsedMs >= BOMB_SPEED_REMAINING_RATIO * fuseMs;
        if (speedBonus) run.speed_defuses += 1;
        if (run.defused % 5 === 0) {
          waveCleared = true;
          run.waves_cleared += 1;
          run.shields = Math.min(BOMB_MAX_SHIELDS, run.shields + 1);
        }
      } else {
        run.shields = Math.max(0, run.shields - 1);
        run.combo = 0;
        if (flagged) {
          run.flagged_count += 1;
          logAudit({
            actorUserId: uid,
            actorRole: req.verifiedPrincipal?.role ?? null,
            eventType: 'BOMB_RUN_ANSWER_FLAGGED',
            targetId: run.id,
            status: 'BLOCKED',
            ipAddress: getClientIp(req),
            detail: `Bomb answer flagged elapsedMs=${elapsedMs} flaggedCount=${run.flagged_count}`,
          });
        }
      }

      const gameOver = run.shields <= 0;
      let nextStatement: ReturnType<typeof publicStatement> | null = null;
      let nextFuseSec: number | null = null;
      let summary: BombRunSummary | null = null;

      if (!gameOver) {
        const served = serveBombBatch(db, uid, run.deck as BombDeckKey, 1, [], Math.random, {
          randomTrueFlags: true,
        });
        const next = served.statements[0];
        run.pool_size = served.poolSize;
        run.seen_in_cycle = served.seenInCycle;
        run.cycle_reset = served.cycleReset ? 1 : 0;
        if (next) {
          nextFuseSec = getBombFuseSec(run.attempted);
          run.current_question_id = next.id;
          run.current_statement_json = JSON.stringify(next);
          run.current_is_true = next.isTrue ? 1 : 0;
          run.current_explanation = next.explanationTh;
          run.current_fuse_sec = nextFuseSec;
          run.current_started_at = null;
          run.current_pending = 1;
          nextStatement = publicStatement(next);
        }
      }

      db.prepare(
        `UPDATE bomb_runs
         SET shields = ?, combo = ?, max_combo = ?, defused = ?, attempted = ?,
             speed_defuses = ?, waves_cleared = ?, flagged_count = ?,
             current_question_id = ?, current_statement_json = ?, current_is_true = ?,
             current_explanation = ?, current_fuse_sec = ?, current_started_at = ?,
             current_pending = ?, pool_size = ?, seen_in_cycle = ?, cycle_reset = ?,
             last_activity_at = ?
         WHERE id = ?`
      ).run(
        run.shields,
        run.combo,
        run.max_combo,
        run.defused,
        run.attempted,
        run.speed_defuses,
        run.waves_cleared,
        run.flagged_count,
        run.current_question_id,
        run.current_statement_json,
        run.current_is_true,
        run.current_explanation,
        run.current_fuse_sec,
        run.current_started_at,
        run.current_pending,
        run.pool_size,
        run.seen_in_cycle,
        run.cycle_reset,
        now,
        run.id
      );

      const poolExhausted = !gameOver && nextStatement === null;
      if (gameOver || poolExhausted) {
        summary = finishRun(
          db,
          run,
          now,
          logAudit,
          getClientIp(req),
          req.verifiedPrincipal?.role ?? null
        );
      }

      return res.json({
        ok: true,
        outcome,
        correct,
        flagged,
        flaggedCount: run.flagged_count,
        explanationTh,
        shields: run.shields,
        combo: run.combo,
        maxCombo: run.max_combo,
        defused: run.defused,
        attempted: run.attempted,
        speedDefuses: run.speed_defuses,
        speedBonus,
        wavesCleared: run.waves_cleared,
        waveCleared,
        gameOver: gameOver || poolExhausted,
        nextStatement,
        fuseSec: nextFuseSec,
        poolSize: run.pool_size,
        seenInCycle: run.seen_in_cycle,
        cycleReset: run.cycle_reset === 1,
        summary,
      });
    }
  );

  router.post('/game/bomb/runs/:id/next', requireVerifiedUser(), (req: BombRunRequest, res) => {
    const loaded = loadOwnedRun(req, res);
    if (!loaded) return;
    const { run, uid } = loaded;
    const now = Date.now();
    if (rateLimited('action', uid, ACTION_RATE_LIMIT_PER_MIN, now)) {
      return res.status(429).json({ ok: false, error: 'เรียกถี่เกินไป กรุณารอสักครู่' });
    }
    const body = (req.body ?? {}) as { questionId?: unknown };
    if (
      run.status !== 'playing' ||
      !run.current_pending ||
      !run.current_question_id ||
      body.questionId !== run.current_question_id
    ) {
      return res.status(409).json({ ok: false, error: 'ไม่มีระเบิดลูกถัดไปรอเริ่มจับเวลา' });
    }
    db.prepare(
      'UPDATE bomb_runs SET current_pending = 0, current_started_at = ?, last_activity_at = ? WHERE id = ?'
    ).run(now, now, run.id);
    return res.json({
      ok: true,
      fuseSec: run.current_fuse_sec ?? getBombFuseSec(run.attempted),
      questionId: run.current_question_id,
    });
  });

  router.post('/game/bomb/runs/:id/finish', requireVerifiedUser(), (req: BombRunRequest, res) => {
    const loaded = loadOwnedRun(req, res);
    if (!loaded) return;
    const { run, uid } = loaded;
    const now = Date.now();
    if (rateLimited('action', uid, ACTION_RATE_LIMIT_PER_MIN, now)) {
      return res.status(429).json({ ok: false, error: 'เรียกถี่เกินไป กรุณารอสักครู่' });
    }
    if (run.status === 'finished' && run.summary_json) {
      // Idempotent: same summary, no second grant.
      return res.json({ ok: true, summary: JSON.parse(run.summary_json) as BombRunSummary });
    }
    if (run.status !== 'playing') {
      return res
        .status(409)
        .json({ ok: false, error: 'รอบการเล่นนี้ถูกยกเลิกไปแล้ว', status: run.status });
    }
    const summary = finishRun(
      db,
      run,
      now,
      logAudit,
      getClientIp(req),
      req.verifiedPrincipal?.role ?? null
    );
    return res.json({ ok: true, summary });
  });

  router.post(
    '/game/bomb/runs/:id/abandon',
    requireVerifiedUser(),
    (req: BombRunRequest, res) => {
      const loaded = loadOwnedRun(req, res);
      if (!loaded) return;
      const { run, uid } = loaded;
      const now = Date.now();
      if (rateLimited('action', uid, ACTION_RATE_LIMIT_PER_MIN, now)) {
        return res.status(429).json({ ok: false, error: 'เรียกถี่เกินไป กรุณารอสักครู่' });
      }
      if (run.status === 'finished') {
        return res.json({
          ok: true,
          abandoned: false,
          alreadyFinished: true,
          summary: run.summary_json ? (JSON.parse(run.summary_json) as BombRunSummary) : null,
        });
      }
      if (run.status === 'playing') {
        db.prepare(
          "UPDATE bomb_runs SET status = 'abandoned', finished_at = ?, last_activity_at = ? WHERE id = ?"
        ).run(now, now, run.id);
      }
      return res.json({ ok: true, abandoned: true });
    }
  );
}
