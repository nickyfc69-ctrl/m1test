/**
 * Modes7 (exam-useful only): โจทย์ปัญหาคณิตขั้นตอน (wordproblem, two-step:
 * choose equation/method then answer), วิทยาศาสตร์ภาพ (sciencevisual SVG
 * circuit/body/foodchain/watercycle), อังกฤษสนทนา (dialogue), สังคมพลเมือง
 * (civics). Server-authoritative like modes6: answers never leave server
 * before grading, per-run 40c/60xp, per-mode daily cap 120c, diminishing,
 * weekend x2 before caps, global 600/900, pretest/curfew/grade gate,
 * no-repeat seen tracking per pool.
 */
import crypto from 'node:crypto';
import type { Request, RequestHandler, Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  bangkokDateKey, ensureEconomySchema, ensureEconomyWallet,
  grantEconomyReward, walletDto, weekendCoinMultiplier, type EconomyAuditFn,
} from './economyRoutes.ts';
import { ensureGameExpansionSchema, recordGameEvent } from './gameExpansion.ts';
import { getGradePlanStatus, type GradeLevel } from './gradePlan.ts';
import { computeModes5Reward, applyModes5Diminishing } from './gameModes5.ts';
import { wordProblemPoolForGrade } from './wordProblemBank.ts';
import { scienceVisualPoolForGrade } from './scienceVisualBank.ts';
import { dialoguePoolForGrade } from './dialogueBank.ts';
import { civicsPoolForGrade } from './civicsBank.ts';

export interface Modes7Principal { id: string; email?: string; displayName?: string; role?: string; status?: string }
interface Modes7Request extends Request { verifiedPrincipal?: Modes7Principal }
export interface GameModes7Deps {
  db: DatabaseSync;
  requireVerifiedUser: (opts?: { bypassCache?: boolean }) => RequestHandler;
  logAudit: EconomyAuditFn;
  getClientIp: (req: Request) => string;
  nowFn?: () => number;
  rng?: () => number;
  checkGate?: (p: Modes7Principal, now: number) => { blocked: boolean; body?: unknown } | null;
}
export type Modes7Mode = 'wordproblem' | 'sciencevisual' | 'dialogue' | 'civics';
export const MODES7_RULES: Record<Modes7Mode, { labelTh: string; source: string; seenMode: string; rounds: number; perQuestionSec: number }> = {
  wordproblem: { labelTh: 'โจทย์ปัญหาคณิตขั้นตอน', source: 'arena_wordproblem', seenMode: 'word_problem', rounds: 10, perQuestionSec: 60 },
  sciencevisual: { labelTh: 'วิทยาศาสตร์ภาพ', source: 'arena_sciencevisual', seenMode: 'science_visual', rounds: 10, perQuestionSec: 40 },
  dialogue: { labelTh: 'อังกฤษสนทนา', source: 'arena_dialogue', seenMode: 'english_dialogue', rounds: 10, perQuestionSec: 30 },
  civics: { labelTh: 'สังคมพลเมือง', source: 'arena_civics', seenMode: 'civics', rounds: 10, perQuestionSec: 30 },
};
export const MODES7_DAILY_CAP = 120;
const FLAG_MS = 300, GRACE_MS = 2000, IDLE_MS = 30 * 60_000, KEEP_RECENT = 20;

export function ensureGameModes7Schema(db: DatabaseSync): void {
  ensureEconomySchema(db);
  ensureGameExpansionSchema(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS game_modes7_runs (
      id TEXT PRIMARY KEY, uid TEXT NOT NULL, mode TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'playing', grade TEXT,
      state_json TEXT NOT NULL, started_at INTEGER NOT NULL,
      last_activity_at INTEGER NOT NULL, finished_at INTEGER,
      summary_json TEXT, correct INTEGER NOT NULL DEFAULT 0,
      answered INTEGER NOT NULL DEFAULT 0, flagged INTEGER NOT NULL DEFAULT 0,
      score INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_modes7_runs_uid_mode_status ON game_modes7_runs (uid, mode, status);
  `);
  try {
    db.prepare(`DELETE FROM game_modes7_runs WHERE status != 'playing' AND COALESCE(finished_at,last_activity_at) < ?`)
      .run(Date.now() - 7 * 24 * 3600 * 1000);
  } catch { /* best effort */ }
}

type Rng = () => number;
function shuffled<T>(rng: Rng, arr: readonly T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

interface QueueItem {
  id: string; questionTh: string; choices: string[]; correctIndex: number;
  correctAnswerTh: string; explanationTh: string;
  equationChoices?: string[]; equationCorrectIndex?: number;
  visualKind?: string; visual?: Record<string, unknown>;
  situationTh?: string; dialogueEn?: string; topic?: string;
}
interface State {
  score: number; streak: number; maxStreak: number; correct: number; answered: number;
  flagged: number; index: number; grade: GradeLevel; promptStartedAt: number;
  queue: QueueItem[]; phase: 0 | 1; equationCorrect: boolean | null; equationCorrectCount: number;
}
interface RunRow {
  id: string; uid: string; mode: Modes7Mode; status: string; grade: string | null;
  state_json: string; started_at: number; last_activity_at: number;
  finished_at: number | null; summary_json: string | null;
}

export function registerGameModes7Routes(router: Router, deps: GameModes7Deps): void {
  const { db, requireVerifiedUser, logAudit, getClientIp } = deps;
  const nowFn = deps.nowFn ?? (() => Date.now());
  const rng = deps.rng ?? Math.random;
  ensureGameModes7Schema(db);
  type Res = Parameters<RequestHandler>[1];
  const fail = (res: Res, status: number, error: string, code: string, extra: Record<string, unknown> = {}) =>
    res.status(status).json({ ok: false, error, code, ...extra });
  const hits = new Map<string, number[]>();
  const rateLimited = (uid: string, bucket: string, limit: number, now: number) => {
    const key = `${bucket}:${uid}`;
    const recent = (hits.get(key) ?? []).filter((t) => now - t < 60000);
    recent.push(now); hits.set(key, recent);
    return recent.length > limit;
  };
  const principalOf = (req: Modes7Request, res: Res): Modes7Principal | null => {
    const p = req.verifiedPrincipal;
    if (!p?.id) { fail(res, 401, 'กรุณาเข้าสู่ระบบก่อนเล่น', 'AUTH_REQUIRED'); return null; }
    if (p.status && p.status !== 'ACTIVE') { fail(res, 403, 'บัญชีนี้ยังไม่เปิดใช้งาน', 'ACCOUNT_NOT_ACTIVE'); return null; }
    return p;
  };

  const pickUnseenIds = (uid: string, seenMode: string, poolIds: string[], count: number, now: number): string[] => {
    const seenRows = db.prepare(
      'SELECT question_id FROM practice_seen_questions WHERE uid=? AND mode=? AND deck=? ORDER BY seen_at DESC'
    ).all(uid, seenMode, 'pool') as unknown as Array<{ question_id: string }>;
    const seen = new Set(seenRows.map((r) => r.question_id));
    let cand = shuffled(rng, poolIds.filter((id) => !seen.has(id)));
    if (cand.length < count) {
      const keep = seenRows.map((r) => r.question_id).slice(0, KEEP_RECENT);
      db.prepare('DELETE FROM practice_seen_questions WHERE uid=? AND mode=? AND deck=?').run(uid, seenMode, 'pool');
      const ins = db.prepare('INSERT OR IGNORE INTO practice_seen_questions (uid,mode,deck,question_id,seen_at) VALUES (?,?,?,?,?)');
      keep.forEach((id, i) => ins.run(uid, seenMode, 'pool', id, now - (keep.length - i)));
      const keepSet = new Set(keep);
      cand = shuffled(rng, poolIds.filter((id) => !keepSet.has(id)));
      if (cand.length < count) cand = shuffled(rng, poolIds);
    }
    const picked = cand.slice(0, count);
    const ins = db.prepare('INSERT OR REPLACE INTO practice_seen_questions (uid,mode,deck,question_id,seen_at) VALUES (?,?,?,?,?)');
    picked.forEach((id) => ins.run(uid, seenMode, 'pool', id, now));
    return picked;
  };

  const buildQueue = (uid: string, mode: Modes7Mode, grade: GradeLevel, now: number): QueueItem[] | null => {
    const rounds = MODES7_RULES[mode].rounds;
    const seenMode = MODES7_RULES[mode].seenMode;
    if (mode === 'wordproblem') {
      const pool = wordProblemPoolForGrade(grade);
      if (pool.length < rounds) return null;
      return pickUnseenIds(uid, seenMode, pool.map((q) => q.id), rounds, now).map((id) => {
        const q = pool.find((x) => x.id === id)!;
        return {
          id: q.id, questionTh: q.questionTh, choices: [...q.choices], correctIndex: q.correctIndex,
          correctAnswerTh: q.choices[q.correctIndex], explanationTh: q.explanationTh,
          equationChoices: [...q.equationChoices], equationCorrectIndex: q.equationCorrectIndex,
        };
      });
    }
    if (mode === 'sciencevisual') {
      const pool = scienceVisualPoolForGrade(grade);
      if (pool.length < rounds) return null;
      return pickUnseenIds(uid, seenMode, pool.map((q) => q.id), rounds, now).map((id) => {
        const q = pool.find((x) => x.id === id)!;
        return {
          id: q.id, questionTh: q.questionTh, choices: [...q.choices], correctIndex: q.correctIndex,
          correctAnswerTh: q.choices[q.correctIndex], explanationTh: q.explanationTh,
          visualKind: q.visualKind, visual: q.visual,
        };
      });
    }
    if (mode === 'dialogue') {
      const pool = dialoguePoolForGrade(grade);
      if (pool.length < rounds) return null;
      return pickUnseenIds(uid, seenMode, pool.map((q) => q.id), rounds, now).map((id) => {
        const q = pool.find((x) => x.id === id)!;
        return {
          id: q.id, questionTh: q.questionTh, choices: [...q.choices], correctIndex: q.correctIndex,
          correctAnswerTh: q.choices[q.correctIndex], explanationTh: q.explanationTh,
          situationTh: q.situationTh, dialogueEn: q.dialogueEn,
        };
      });
    }
    const pool = civicsPoolForGrade(grade);
    if (pool.length < rounds) return null;
    return pickUnseenIds(uid, seenMode, pool.map((q) => q.id), rounds, now).map((id) => {
      const q = pool.find((x) => x.id === id)!;
      return {
        id: q.id, questionTh: q.questionTh, choices: [...q.choices], correctIndex: q.correctIndex,
        correctAnswerTh: q.choices[q.correctIndex], explanationTh: q.explanationTh, topic: q.topic,
      };
    });
  };

  const promptFor = (mode: Modes7Mode, state: State, now: number) => {
    const q = state.queue[state.index];
    const rules = MODES7_RULES[mode];
    const isEquationPhase = mode === 'wordproblem' && state.phase === 0;
    return {
      index: state.index, totalRounds: rules.rounds, score: state.score,
      streak: state.streak, correct: state.correct, answered: state.answered,
      perQuestionSec: rules.perQuestionSec, phase: state.phase,
      timeLeftSec: Math.max(0, Math.ceil(rules.perQuestionSec - (now - state.promptStartedAt) / 1000)),
      item: q ? {
        questionTh: q.questionTh,
        choices: isEquationPhase ? (q.equationChoices ?? []) : q.choices,
        phaseLabelTh: mode === 'wordproblem'
          ? (isEquationPhase ? 'ขั้นที่ 1: เลือกวิธีตั้งสมการ/วิธีคิดที่ถูกต้อง' : 'ขั้นที่ 2: คำนวณหาคำตอบ')
          : undefined,
        visualKind: q.visualKind, visual: q.visual,
        situationTh: q.situationTh, dialogueEn: q.dialogueEn, topic: q.topic,
      } : null,
    };
  };

  const saveRun = (run: RunRow, state: State, patch: { status?: string; finishedAt?: number; summary?: Record<string, unknown> } = {}, now: number): RunRow => {
    const next = { ...run, status: patch.status ?? run.status, state_json: JSON.stringify(state), last_activity_at: now,
      finished_at: patch.finishedAt ?? run.finished_at,
      summary_json: patch.summary ? JSON.stringify(patch.summary) : run.summary_json };
    db.prepare(`UPDATE game_modes7_runs SET status=?,state_json=?,last_activity_at=?,finished_at=?,summary_json=?,correct=?,answered=?,flagged=?,score=? WHERE id=?`)
      .run(next.status, next.state_json, now, next.finished_at, next.summary_json, state.correct, state.answered, state.flagged, state.score, run.id);
    return next;
  };
  const loadRun = (req: Modes7Request, res: Res, p: Modes7Principal, now: number) => {
    const run = db.prepare('SELECT * FROM game_modes7_runs WHERE id=?').get(String(req.params.runId ?? '')) as unknown as RunRow | undefined;
    if (!run || run.uid !== p.id) { fail(res, 404, 'ไม่พบรอบการเล่นนี้', 'RUN_NOT_FOUND'); return null; }
    const state = JSON.parse(run.state_json) as State;
    if (run.status === 'playing' && now - run.last_activity_at > IDLE_MS) {
      saveRun(run, state, { status: 'abandoned', finishedAt: now }, now);
      fail(res, 409, 'รอบนี้หมดอายุเพราะไม่มีการเคลื่อนไหวนานเกิน 30 นาที', 'RUN_EXPIRED');
      return null;
    }
    return { run, state };
  };

  const finalize = (run: RunRow, state: State, now: number, req: Modes7Request) => {
    if (run.status === 'finished' && run.summary_json) return JSON.parse(run.summary_json);
    const mode = run.mode, rules = MODES7_RULES[mode];
    const durationSec = Math.max(0, Math.floor((now - run.started_at) / 1000));
    const computed = computeModes5Reward(state.correct, state.answered, state.maxStreak, state.flagged, durationSec, rules.rounds);
    const dateKey = bangkokDateKey(now);
    const agg = db.prepare(
      `SELECT COALESCE(SUM(coins_delta),0) AS coins_today,
              COALESCE(SUM(CASE WHEN coins_delta>0 OR xp_delta>0 THEN 1 ELSE 0 END),0) AS rewarded
       FROM economy_ledger WHERE uid=? AND source=? AND date_key=?`
    ).get(run.uid, rules.source, dateKey) as unknown as { coins_today: number; rewarded: number };
    let coinsGranted = 0, xpGranted = 0, weekendMultiplier = 1;
    let wallet = walletDto(ensureEconomyWallet(db, run.uid, now));
    const notes: string[] = [];
    if (!computed.eligible) {
      notes.push(`รอบนี้ยังไม่เข้าเงื่อนไขรับรางวัล (${computed.ineligibleReasonsTh.join(', ')})`);
    } else {
      const dim = applyModes5Diminishing(computed.coins, computed.xp, Math.max(0, Number(agg.rewarded) || 0));
      let coinsReq = dim.coins;
      weekendMultiplier = weekendCoinMultiplier(db, now);
      if (weekendMultiplier > 1) coinsReq *= weekendMultiplier;
      const remaining = Math.max(0, MODES7_DAILY_CAP - Math.max(0, Number(agg.coins_today) || 0));
      const trimmed = coinsReq > remaining;
      if (trimmed) coinsReq = remaining;
      const grant = grantEconomyReward(db, {
        uid: run.uid, coins: coinsReq, xp: dim.xp, source: rules.source,
        idempotencyKey: `modes7:${run.id}`,
        meta: { runId: run.id, mode, correct: state.correct, answered: state.answered, score: state.score, weekendMultiplier },
        now, audit: logAudit, actorRole: req.verifiedPrincipal?.role ?? null, ipAddress: getClientIp(req),
      });
      coinsGranted = grant.grantedCoins; xpGranted = grant.grantedXp; wallet = grant.wallet;
      notes.push(`ได้รับ ${coinsGranted} เหรียญ + ${xpGranted} XP`);
      if (weekendMultiplier > 1) notes.push('กิจกรรมสุดสัปดาห์ เหรียญ ×2 (ยังติดเพดานรายโหมดและเพดานรวม)');
      if (dim.tier === 'half') notes.push(`รอบที่ ${dim.runNumber} ของโหมดนี้วันนี้ รางวัลลดลงครึ่งหนึ่ง`);
      else if (dim.tier === 'flat') notes.push(`รอบที่ ${dim.runNumber} ของโหมดนี้วันนี้ รางวัลคงที่ 8 เหรียญ / 12 XP`);
      if (trimmed) notes.push(`เหรียญจากโหมดนี้วันนี้ถึงเพดาน ${MODES7_DAILY_CAP} เหรียญ/วันแล้ว`);
      if (coinsGranted < coinsReq || xpGranted < dim.xp) notes.push('เหรียญ/XP รวมวันนี้ถึงเพดานรวม 600 เหรียญ / 900 XP ต่อวันแล้ว');
    }
    const summary: Record<string, unknown> = {
      runId: run.id, mode, correct: state.correct, answered: state.answered,
      totalRounds: rules.rounds, score: state.score, maxStreak: state.maxStreak,
      coinsGranted, xpGranted, eligible: computed.eligible,
      rewardNoteTh: notes.join(' · '), weekendMultiplier, wallet, durationSec,
      flagged: state.flagged,
      ...(mode === 'wordproblem' ? { equationCorrectCount: state.equationCorrectCount } : {}),
    };
    saveRun(run, state, { status: 'finished', finishedAt: now, summary }, now);
    try {
      recordGameEvent(db, {
        uid: run.uid, eventId: `modes7:${run.id}`, mode: mode as never,
        correct: state.correct, answered: state.answered, score: state.score,
        win: state.correct >= 7, eligible: computed.eligible,
        displayName: req.verifiedPrincipal?.displayName ?? null,
        meta: { runId: run.id }, now,
        audit: logAudit, actorRole: req.verifiedPrincipal?.role ?? null, ipAddress: getClientIp(req),
      });
    } catch (err) { console.error('[game-modes7] event failed', run.id, err); }
    logAudit({ actorUserId: run.uid, actorRole: req.verifiedPrincipal?.role ?? null,
      eventType: 'MODES7_RUN_FINISHED', targetId: run.id, status: 'SUCCESS', ipAddress: getClientIp(req),
      detail: `Modes7 ${mode} correct=${state.correct}/${state.answered} granted=${coinsGranted}c/${xpGranted}xp` });
    return summary;
  };

  router.post('/game/modes7/runs', requireVerifiedUser(), (req: Modes7Request, res) => {
    const p = principalOf(req, res); if (!p) return;
    const modeRaw = String((req.body ?? {}).mode ?? '');
    if (!['wordproblem', 'sciencevisual', 'dialogue', 'civics'].includes(modeRaw)) return fail(res, 400, 'โหมดเกมไม่ถูกต้อง', 'INVALID_MODE');
    const mode = modeRaw as Modes7Mode;
    const now = nowFn();
    if (deps.checkGate) {
      const gate = deps.checkGate(p, now);
      if (gate?.blocked) return res.status(403).json(gate.body ?? { ok: false, error: 'ยังเริ่มเล่นไม่ได้', code: 'GATE_BLOCKED' });
    }
    if (rateLimited(p.id, 'modes7-start', 30, now)) return fail(res, 429, 'เริ่มรอบถี่เกินไป', 'RATE_LIMITED');
    const grade: GradeLevel = getGradePlanStatus(db, p.id, now).grade ?? 'P6';
    const queue = buildQueue(p.id, mode, grade, now);
    if (!queue) return fail(res, 503, 'คลังคำถามไม่พร้อมใช้งาน', 'POOL_UNAVAILABLE');
    const state: State = {
      score: 0, streak: 0, maxStreak: 0, correct: 0, answered: 0, flagged: 0,
      index: 0, grade, promptStartedAt: now, queue, phase: 0,
      equationCorrect: null, equationCorrectCount: 0,
    };
    db.prepare(`UPDATE game_modes7_runs SET status='abandoned', finished_at=? WHERE uid=? AND mode=? AND status='playing'`).run(now, p.id, mode);
    const runId = `modes7_${crypto.randomUUID()}`;
    db.prepare(`INSERT INTO game_modes7_runs (id,uid,mode,status,grade,state_json,started_at,last_activity_at,created_at)
      VALUES (?,?,?,'playing',?,?,?,?,?)`).run(runId, p.id, mode, grade, JSON.stringify(state), now, now, now);
    return res.json({ ok: true, runId, mode, prompt: promptFor(mode, state, now) });
  });

  router.post('/game/modes7/runs/:runId/answer', requireVerifiedUser(), (req: Modes7Request, res) => {
    const p = principalOf(req, res); if (!p) return;
    const now = nowFn();
    if (rateLimited(p.id, 'modes7-action', 300, now)) return fail(res, 429, 'ส่งคำตอบถี่เกินไป', 'RATE_LIMITED');
    const loaded = loadRun(req, res, p, now); if (!loaded) return;
    const { run, state } = loaded;
    const mode = run.mode;
    if (run.status === 'finished' && run.summary_json) return res.json({ ok: true, finished: true, summary: JSON.parse(run.summary_json) });
    if (run.status !== 'playing') return fail(res, 409, 'รอบนี้จบไปแล้ว', 'RUN_NOT_PLAYING');
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (Number(body.index) !== state.index) return fail(res, 409, 'คำตอบซ้ำหรือข้ามข้อ', 'ANSWER_OUT_OF_ORDER');
    if (body.phase !== undefined && Number(body.phase) !== state.phase) return fail(res, 409, 'ขั้นตอนคำตอบไม่ตรง', 'PHASE_OUT_OF_ORDER');
    const q = state.queue[state.index];
    if (!q) return fail(res, 409, 'ไม่พบคำถามปัจจุบัน', 'NO_QUESTION');
    const perMs = MODES7_RULES[mode].perQuestionSec * 1000;
    const elapsed = now - state.promptStartedAt;
    const timeout = elapsed > perMs + GRACE_MS;
    const flagged = !timeout && elapsed < FLAG_MS;
    const choice = Number(body.choiceIndex);
    const isEquationPhase = mode === 'wordproblem' && state.phase === 0;
    const activeChoices = isEquationPhase ? (q.equationChoices ?? []) : q.choices;
    if (!Number.isInteger(choice) || choice < 0 || choice >= activeChoices.length) return fail(res, 400, 'ตัวเลือกไม่ถูกต้อง', 'INVALID_CHOICE');

    if (isEquationPhase) {
      const eqCorrect = !timeout && !flagged && choice === q.equationCorrectIndex;
      state.equationCorrect = eqCorrect;
      if (eqCorrect) { state.equationCorrectCount += 1; state.score += 50; }
      if (flagged) state.flagged += 1;
      state.phase = 1;
      state.promptStartedAt = now;
      saveRun(run, state, {}, now);
      return res.json({
        ok: true, phaseResult: true, equationCorrect: eqCorrect, flagged, timeout,
        points: eqCorrect ? 50 : 0, score: state.score, finished: false,
        nextPrompt: promptFor(mode, state, now),
      });
    }

    let correct = choice === q.correctIndex;
    if (timeout || flagged) correct = false;
    state.answered += 1;
    if (flagged) state.flagged += 1;
    let points = 0;
    if (correct) {
      state.correct += 1; state.streak += 1;
      state.maxStreak = Math.max(state.maxStreak, state.streak);
      points = 100 + Math.max(0, Math.round(50 * (1 - Math.min(elapsed, perMs) / perMs))) + Math.min(50, (state.streak - 1) * 10);
    } else state.streak = 0;
    state.score += points;
    const equationCorrect = mode === 'wordproblem' ? state.equationCorrect : undefined;
    state.index += 1;
    state.phase = 0;
    state.equationCorrect = null;
    const result = { ok: true, correct, flagged, timeout, points, score: state.score,
      streak: state.streak, correctCount: state.correct, answered: state.answered,
      correctAnswerTh: q.correctAnswerTh, explanationTh: q.explanationTh, equationCorrect };
    if (state.answered >= MODES7_RULES[mode].rounds || state.index >= state.queue.length) {
      return res.json({ ...result, finished: true, summary: finalize(run, state, now, req) });
    }
    state.promptStartedAt = now;
    saveRun(run, state, {}, now);
    return res.json({ ...result, finished: false, nextPrompt: promptFor(mode, state, now) });
  });

  router.post('/game/modes7/runs/:runId/abandon', requireVerifiedUser(), (req: Modes7Request, res) => {
    const p = principalOf(req, res); if (!p) return;
    const now = nowFn();
    const loaded = loadRun(req, res, p, now); if (!loaded) return;
    if (loaded.run.status === 'playing') saveRun(loaded.run, loaded.state, { status: 'abandoned', finishedAt: now }, now);
    return res.json({ ok: true });
  });
}
