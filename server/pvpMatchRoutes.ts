/**
 * Server-authoritative PvP matches (anti-cheat).
 *
 * The server owns the question snapshot (including correctIndex/explanation,
 * which NEVER leave this module except the single answered question's reveal
 * in the answer response), all timers, scoring, power-ups, bot simulation,
 * final results and cumulative player stats. Firestore room docs are only a
 * lobby/presence layer and carry no questions, progress or scores.
 */
import crypto from 'node:crypto';
import type { Request, RequestHandler, Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { awardPvpMatchRewards, consumeMatchPowerup } from './economyRoutes.ts';
import type { AiBotLevel } from './economyRoutes.ts';
import { checkDailyPretestGate, dailyPretestBlockedBody } from './dailyPretest.ts';
import { recordGameEvent } from './gameExpansion.ts';


export interface PvpPrincipal {
  id: string;
  email?: string;
  displayName?: string;
  role?: string;
  status?: string;
}

interface PvpRequest extends Request {
  verifiedPrincipal?: PvpPrincipal;
}

export interface PvpAuditParams {
  actorUserId?: string | null;
  actorRole?: string | null;
  eventType: string;
  targetId?: string | null;
  status: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
  ipAddress?: string;
  detail: string;
}

export interface PvpMatchDeps {
  db: DatabaseSync;
  requireVerifiedUser: (opts?: { bypassCache?: boolean }) => RequestHandler;
  logAudit: (params: PvpAuditParams) => void;
  getClientIp: (req: Request) => string;
}

export const PVP_QUESTION_COUNT = 10;
export const PVP_PER_QUESTION_SEC = 20;
const GRACE_SEC = 2;
const FLAG_MS = 300;
const TIME_POWERUP_SEC = 10;
/** started_at + 10 questions * (20s + 10s extension) + 120s slack */
const MATCH_TTL_SEC = PVP_QUESTION_COUNT * 30 + 120;
const WAITING_TTL_SEC = 30 * 60;

export type PvpMode = '1v1' | 'tournament' | '2v2' | 'ai';
export type BotLevel = 'easy' | 'normal' | 'hard' | 'expert';

const MODES = new Set<PvpMode>(['1v1', 'tournament', '2v2', 'ai']);
const SUBJECTS = new Set(['all', 'math', 'science', 'english', 'thai', 'social', 'aptitude']);
const BOT_LEVELS = new Set<BotLevel>(['easy', 'normal', 'hard', 'expert']);

export const BOT_PROFILES: Record<
  BotLevel,
  { accuracy: number; minSec: number; maxSec: number; displayName: string }
> = {
  easy: { accuracy: 0.45, minSec: 9, maxSec: 19, displayName: 'บอทเหมียวมือใหม่' },
  normal: { accuracy: 0.65, minSec: 6, maxSec: 15, displayName: 'บอทเหมียวกลาง' },
  hard: { accuracy: 0.82, minSec: 4, maxSec: 11, displayName: 'บอทเหมียวเซียน' },
  expert: { accuracy: 0.93, minSec: 2.5, maxSec: 8, displayName: 'มหาปราชญ์เหมียว (บอท)' },
};

/* ============================ pure helpers (unit-testable) ============================ */

/** 100 base + up to 50 speed bonus scaled over the 20s window. Extension never adds bonus. */
export function computePoints(elapsedSec: number, correct: boolean): number {
  if (!correct) return 0;
  const remaining = Math.max(0, PVP_PER_QUESTION_SEC - Math.max(0, elapsedSec));
  return 100 + Math.round((50 * remaining) / PVP_PER_QUESTION_SEC);
}

export function sanitizeDisplayName(raw: unknown, fallback = 'ผู้เล่น'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
  return cleaned || fallback;
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic PRNG (mulberry32) so a bot match replays identically on every sweep. */
export function seededRng(seedText: string): () => number {
  let state = hashSeed(seedText) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface BotStep {
  durationSec: number;
  correct: boolean;
  points: number;
}

/** Full deterministic bot plan for a match: per-question duration/correctness/points. */
export function botPlan(matchId: string, level: BotLevel): BotStep[] {
  const profile = BOT_PROFILES[level];
  const rng = seededRng(`${matchId}:${level}`);
  const steps: BotStep[] = [];
  for (let i = 0; i < PVP_QUESTION_COUNT; i++) {
    const durationSec = profile.minSec + rng() * (profile.maxSec - profile.minSec);
    const correct = rng() < profile.accuracy;
    steps.push({ durationSec, correct, points: computePoints(durationSec, correct) });
  }
  return steps;
}

/* ============================ row types ============================ */

interface MatchQuestion {
  id: string;
  subject: string;
  question: string;
  choices: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  /** Illustration shown with the question; never carries answer fields. */
  illustration_type: string;
  illustration_data: Record<string, unknown> | null;
}

const PVP_ILLUSTRATION_TYPES = new Set([
  'geometry',
  'bar_model',
  'fraction_number_line',
  'science_experiment',
  'circuit',
  'human_body',
  'chart_table',
  'map_timeline',
  'english_scene',
  'thai_reading',
  'aptitude_pattern',
]);

/**
 * Parse stored illustration_data_json for the client payload. Returns null
 * for anything that is not a plain JSON object, and recursively strips
 * answer-bearing keys so a malformed/admin-entered illustration can never
 * smuggle correctIndex / explanation / solution data to the client.
 */
export function sanitizePvpIllustrationData(
  raw: string | null | undefined
): Record<string, unknown> | null {
  if (!raw || raw.length > 20000) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(strip);
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
        if (/correct|answer|explanation|solution|accepted/i.test(key)) continue;
        out[key] = strip(v);
      }
      return out;
    }
    return value;
  };
  return strip(parsed) as Record<string, unknown>;
}

interface MatchRow {
  id: string;
  mode: PvpMode;
  room_code: string | null;
  subject: string;
  host_uid: string;
  status: 'waiting' | 'playing' | 'finished';
  questions_json: string;
  bot_level: string | null;
  roster_json: string | null;
  created_at: number;
  started_at: number | null;
  finished_at: number | null;
  expires_at: number;
}

interface PlayerRow {
  match_id: string;
  uid: string;
  display_name: string;
  team: string | null;
  is_bot: number;
  score: number;
  correct_count: number;
  current_index: number;
  finished: number;
  left_flag: number;
  question_started_at: number | null;
  deadline_extension_sec: number;
  fifty_used: number;
  time_used: number;
  flagged_count: number;
  stats_recorded: number;
  joined_at: number;
}

interface RosterEntry {
  uid: string;
  displayName: string;
  team: 'A' | 'B' | null;
}

const PLAYER_COLUMNS =
  'match_id, uid, display_name, team, is_bot, score, correct_count, current_index, finished, left_flag, question_started_at, deadline_extension_sec, fifty_used, time_used, flagged_count, stats_recorded, joined_at';

export function registerPvpMatchRoutes(router: Router, deps: PvpMatchDeps): void {
  const { db, requireVerifiedUser, logAudit, getClientIp } = deps;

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

  /* ============================ data access ============================ */

  const getMatch = (id: string): MatchRow | undefined =>
    db.prepare('SELECT * FROM pvp_matches WHERE id = ?').get(id) as unknown as
      | MatchRow
      | undefined;

  const getPlayers = (matchId: string): PlayerRow[] =>
    db
      .prepare(`SELECT ${PLAYER_COLUMNS} FROM pvp_match_players WHERE match_id = ? ORDER BY joined_at, uid`)
      .all(matchId) as unknown as PlayerRow[];

  const getPlayer = (matchId: string, uid: string): PlayerRow | undefined =>
    db
      .prepare(`SELECT ${PLAYER_COLUMNS} FROM pvp_match_players WHERE match_id = ? AND uid = ?`)
      .get(matchId, uid) as unknown as PlayerRow | undefined;

  const insertPlayer = (p: {
    matchId: string;
    uid: string;
    displayName: string;
    team: string | null;
    isBot?: boolean;
    questionStartedAt: number | null;
    joinedAt: number;
  }) => {
    db.prepare(
      `INSERT INTO pvp_match_players (${PLAYER_COLUMNS})
       VALUES (?, ?, ?, ?, ?, 0, 0, 0, 0, 0, ?, 0, 0, 0, 0, 0, ?)`
    ).run(
      p.matchId,
      p.uid,
      p.displayName,
      p.team,
      p.isBot ? 1 : 0,
      p.questionStartedAt,
      p.joinedAt
    );
  };

  const parseQuestions = (match: MatchRow): MatchQuestion[] => {
    try {
      const parsed = JSON.parse(match.questions_json) as MatchQuestion[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  /**
   * Same filters as the retired POST /pvp/questions snapshot endpoint, except
   * illustrated questions are now included: their illustration_type/data ride
   * along in the snapshot and are sent with the current question only.
   * No local fallback.
   */
  const pickQuestions = (subject: string): MatchQuestion[] => {
    const conditions = ['active = 1', "qc_status != 'REJECTED'", "question_type = 'mcq'"];
    const binds: Array<string | number> = [];
    if (subject !== 'all') {
      conditions.push('subject = ?');
      binds.push(subject);
    }
    binds.push(PVP_QUESTION_COUNT * 8);
    const rows = db
      .prepare(
        `SELECT id, subject, question_text, choices_json, correct_index, explanation,
                illustration_type, illustration_data_json
         FROM protected_questions
         WHERE ${conditions.join(' AND ')}
         ORDER BY RANDOM()
         LIMIT ?`
      )
      .all(...binds) as unknown as Array<{
      id: string;
      subject: string;
      question_text: string;
      choices_json: string;
      correct_index: number;
      explanation: string;
      illustration_type: string | null;
      illustration_data_json: string | null;
    }>;

    const questions: MatchQuestion[] = [];
    for (const row of rows) {
      if (questions.length >= PVP_QUESTION_COUNT) break;
      let choices: unknown;
      try {
        choices = JSON.parse(row.choices_json);
      } catch {
        continue;
      }
      if (
        !Array.isArray(choices) ||
        choices.length !== 4 ||
        choices.some((c) => typeof c !== 'string' || !c.trim()) ||
        !Number.isInteger(row.correct_index) ||
        row.correct_index < 0 ||
        row.correct_index > 3 ||
        !row.question_text?.trim()
      ) {
        continue;
      }
      const rawType = (row.illustration_type ?? 'none').trim() || 'none';
      // Unknown illustration type: skip rather than serve the question bare.
      if (rawType !== 'none' && !PVP_ILLUSTRATION_TYPES.has(rawType)) continue;
      const illustrationType = rawType;
      const illustrationData =
        illustrationType === 'none'
          ? null
          : sanitizePvpIllustrationData(row.illustration_data_json);
      // A question that declares an illustration but has no usable data is
      // skipped rather than served without its required picture/table.
      if (illustrationType !== 'none' && !illustrationData) continue;
      questions.push({
        id: row.id,
        subject: row.subject,
        question: row.question_text,
        choices: choices as [string, string, string, string],
        correctIndex: row.correct_index,
        explanation: row.explanation ?? '',
        illustration_type: illustrationType,
        illustration_data: illustrationData,
      });
    }
    return questions;
  };

  /* ============================ bot / result / finalize ============================ */

  /** Lazily advance the bot to wherever wall-clock time says it should be. */
  const advanceBot = (match: MatchRow, now: number): void => {
    if (match.mode !== 'ai' || match.status !== 'playing' || !match.started_at) return;
    const bot = getPlayers(match.id).find((p) => p.is_bot);
    if (!bot || bot.finished) return;
    const level = BOT_LEVELS.has(match.bot_level as BotLevel)
      ? (match.bot_level as BotLevel)
      : 'normal';
    const plan = botPlan(match.id, level);
    const questions = parseQuestions(match);
    const elapsedSec = (now - match.started_at) / 1000;

    let cumulative = 0;
    let index = 0;
    let score = 0;
    let correctCount = 0;
    for (let i = 0; i < plan.length; i++) {
      cumulative += plan[i].durationSec;
      if (cumulative > elapsedSec) break;
      index = i + 1;
      score += plan[i].points;
      if (plan[i].correct) correctCount++;
      const q = questions[i];
      if (q) {
        db.prepare(
          `INSERT OR IGNORE INTO pvp_match_answers
             (match_id, uid, question_index, choice_index, correct, points, answered_at, response_ms, flagged)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
        ).run(
          match.id,
          bot.uid,
          i,
          plan[i].correct ? q.correctIndex : (q.correctIndex + 1) % 4,
          plan[i].correct ? 1 : 0,
          plan[i].points,
          Math.round(match.started_at + cumulative * 1000),
          Math.round(plan[i].durationSec * 1000)
        );
      }
    }
    if (index !== bot.current_index || score !== bot.score) {
      db.prepare(
        `UPDATE pvp_match_players
         SET current_index = ?, score = ?, correct_count = ?, finished = ?
         WHERE match_id = ? AND uid = ?`
      ).run(index, score, correctCount, index >= PVP_QUESTION_COUNT ? 1 : 0, match.id, bot.uid);
    }
  };

  interface MatchResult {
    rankings: Array<{
      uid: string;
      displayName: string;
      team: string | null;
      score: number;
      correctCount: number;
      rank: number;
    }>;
    winnerUids: string[];
    winningTeam: 'A' | 'B' | 'draw' | null;
  }

  const computeResult = (match: MatchRow, players: PlayerRow[]): MatchResult => {
    const humans = players.filter((p) => !p.is_bot);
    // 1v1 forfeit: exactly one side left while the other stayed -> opponent wins,
    // regardless of the partial score.
    let forfeitWinnerUid: string | null = null;
    if (match.mode === '1v1' && humans.length === 2) {
      const left = humans.filter((p) => p.left_flag);
      if (left.length === 1) {
        forfeitWinnerUid = humans.find((p) => !p.left_flag)!.uid;
      }
    }

    const sorted = [...players].sort((a, b) => {
      if (forfeitWinnerUid) {
        if (a.uid === forfeitWinnerUid) return -1;
        if (b.uid === forfeitWinnerUid) return 1;
      }
      return b.score - a.score || b.correct_count - a.correct_count || a.joined_at - b.joined_at;
    });

    const rankings = sorted.map((p, i) => {
      let rank: number;
      if (forfeitWinnerUid) {
        rank = i + 1;
      } else if (i > 0 && sorted[i - 1].score === p.score) {
        rank = -1; // filled below (competition ranking, ties share rank)
      } else {
        rank = i + 1;
      }
      return {
        uid: p.uid,
        displayName: p.display_name,
        team: p.team,
        score: p.score,
        correctCount: p.correct_count,
        rank,
      };
    });
    for (let i = 1; i < rankings.length; i++) {
      if (rankings[i].rank === -1) rankings[i].rank = rankings[i - 1].rank;
    }

    let winnerUids: string[] = [];
    let winningTeam: MatchResult['winningTeam'] = null;
    if (match.mode === '2v2') {
      const teamScore = (t: string) =>
        players.filter((p) => p.team === t).reduce((sum, p) => sum + p.score, 0);
      const a = teamScore('A');
      const b = teamScore('B');
      winningTeam = a === b ? 'draw' : a > b ? 'A' : 'B';
      winnerUids =
        winningTeam === 'draw'
          ? []
          : players.filter((p) => p.team === winningTeam).map((p) => p.uid);
    } else if (forfeitWinnerUid) {
      winnerUids = [forfeitWinnerUid];
    } else if (sorted.length > 0 && match.started_at) {
      const top = sorted[0].score;
      winnerUids = sorted.filter((p) => p.score === top).map((p) => p.uid);
    }
    return { rankings, winnerUids, winningTeam };
  };

  const recordStats = (match: MatchRow, players: PlayerRow[], result: MatchResult, now: number) => {
    if (match.mode === 'ai' || !match.started_at) return;
    for (const p of players) {
      if (p.is_bot || p.stats_recorded) continue;
      let outcome: 'win' | 'loss' | 'draw';
      if (match.mode === '2v2') {
        outcome =
          result.winningTeam === 'draw' ? 'draw' : p.team === result.winningTeam ? 'win' : 'loss';
      } else if (result.winnerUids.includes(p.uid)) {
        outcome = result.winnerUids.length === 1 ? 'win' : 'draw';
      } else {
        outcome = 'loss';
      }
      db.prepare(
        `INSERT INTO pvp_player_stats (uid, display_name, wins, losses, draws, matches, points, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)
         ON CONFLICT(uid) DO UPDATE SET
           display_name = excluded.display_name,
           wins = wins + excluded.wins,
           losses = losses + excluded.losses,
           draws = draws + excluded.draws,
           matches = matches + 1,
           points = points + excluded.points,
           updated_at = excluded.updated_at`
      ).run(
        p.uid,
        p.display_name,
        outcome === 'win' ? 1 : 0,
        outcome === 'loss' ? 1 : 0,
        outcome === 'draw' ? 1 : 0,
        p.score,
        now
      );
      db.prepare(
        'UPDATE pvp_match_players SET stats_recorded = 1 WHERE match_id = ? AND uid = ?'
      ).run(match.id, p.uid);
    }
  };

  /** Transition playing/waiting -> finished exactly once; record stats once per human. */
  const finalize = (match: MatchRow, now: number, req?: PvpRequest): MatchRow => {
    if (match.status === 'finished') return match;
    const players = getPlayers(match.id);
    const result = computeResult(match, players);
    db.prepare(
      `UPDATE pvp_match_players SET finished = 1, question_started_at = NULL
       WHERE match_id = ? AND is_bot = 0`
    ).run(match.id);
    db.prepare(
      "UPDATE pvp_matches SET status = 'finished', finished_at = ? WHERE id = ? AND status != 'finished'"
    ).run(now, match.id);
    recordStats(match, players, result, now);
    // Server economy rewards (anti-farming caps/diminishing inside). Never
    // let an economy failure break match finalization; grants are idempotent
    // per match+uid so a later retry cannot double-pay.
    try {
      const rankByUid = new Map(result.rankings.map((r) => [r.uid, r.rank]));
      awardPvpMatchRewards(
        db,
        {
          matchId: match.id,
          mode: match.mode,
          botLevel: BOT_LEVELS.has(match.bot_level as BotLevel)
            ? (match.bot_level as AiBotLevel)
            : null,
          startedAt: match.started_at,
          finishedAt: now,
          winnerUids: result.winnerUids,
          winningTeam: result.winningTeam,
          players: players.map((p) => ({
            uid: p.uid,
            isBot: !!p.is_bot,
            team: p.team,
            correctCount: p.correct_count,
            currentIndex: p.current_index,
            leftFlag: !!p.left_flag,
            flaggedCount: p.flagged_count,
            rank: rankByUid.get(p.uid) ?? null,
          })),
        },
        { audit: logAudit, ipAddress: req ? getClientIp(req) : 'server' }
      );
    } catch (err) {
      console.error('[economy] PvP match reward failed', match.id, err);
    }
    // Weekly leaderboard + badge events (idempotent per match+uid).
    try {
      for (const p of players) {
        if (p.is_bot) continue;
        const answeredRow = db
          .prepare('SELECT COUNT(*) AS n FROM pvp_match_answers WHERE match_id = ? AND uid = ?')
          .get(match.id, p.uid) as unknown as { n: number } | undefined;
        const answered = answeredRow?.n ?? p.current_index;
        let outcome: 'win' | 'loss' | 'draw';
        if (match.mode === '2v2') {
          outcome =
            result.winningTeam === 'draw' || !result.winningTeam
              ? 'draw'
              : p.team === result.winningTeam
                ? 'win'
                : 'loss';
        } else if (result.winnerUids.includes(p.uid)) {
          outcome = result.winnerUids.length === 1 ? 'win' : 'draw';
        } else {
          outcome = 'loss';
        }
        recordGameEvent(db, {
          uid: p.uid,
          eventId: `pvp:${match.id}:${p.uid}`,
          mode: match.mode === 'ai' ? 'ai' : 'pvp',
          correct: p.correct_count,
          answered,
          score: p.score,
          win: outcome === 'win',
          eligible:
            !!match.started_at && !p.left_flag && p.flagged_count < 3 && answered >= 5,
          displayName: p.display_name,
          meta: { matchId: match.id, pvpMode: match.mode, outcome },
          now,
          audit: logAudit,
          actorRole: req?.verifiedPrincipal?.role ?? null,
          ipAddress: req ? getClientIp(req) : 'server',
        });
      }
    } catch (err) {
      console.error('[game-expansion] PvP event record failed', match.id, err);
    }
    logAudit({
      actorUserId: req?.verifiedPrincipal?.id ?? match.host_uid,
      actorRole: req?.verifiedPrincipal?.role ?? null,
      eventType: 'PVP_MATCH_FINISHED',
      targetId: match.id,
      status: 'SUCCESS',
      ipAddress: req ? getClientIp(req) : 'server',
      detail: `PvP match finished mode=${match.mode} subject=${match.subject} winners=${result.winnerUids.join(',') || '-'} winningTeam=${result.winningTeam ?? '-'}`,
    });
    return { ...match, status: 'finished', finished_at: now };
  };

  const maybeFinalize = (match: MatchRow, now: number, req?: PvpRequest): MatchRow => {
    if (match.status !== 'playing') return match;
    const players = getPlayers(match.id);
    const humans = players.filter((p) => !p.is_bot);
    const bot = players.find((p) => p.is_bot);
    const humansDone = humans.length > 0 && humans.every((p) => p.finished || p.left_flag);
    const botDone = match.mode !== 'ai' || !bot || !!bot.finished;
    // 1v1 forfeit ends the match immediately even if the opponent is mid-question.
    const forfeit =
      match.mode === '1v1' &&
      humans.length === 2 &&
      humans.some((p) => p.left_flag) &&
      humans.some((p) => !p.left_flag);
    if ((humansDone && botDone) || forfeit) return finalize(match, now, req);
    return match;
  };

  /**
   * Lazy sweep run before reads/writes: advance the bot, expire stale matches
   * (unanswered questions count as wrong), and finalize completed matches.
   */
  const sweep = (match: MatchRow, now: number, req?: PvpRequest): MatchRow => {
    if (match.status === 'finished') return match;
    if (now > match.expires_at) {
      if (match.status === 'playing') {
        advanceBot(match, now);
        db.prepare(
          `UPDATE pvp_match_players
           SET finished = 1, current_index = ?, question_started_at = NULL, deadline_extension_sec = 0
           WHERE match_id = ? AND is_bot = 0 AND finished = 0 AND left_flag = 0`
        ).run(PVP_QUESTION_COUNT, match.id);
      }
      return finalize(match, now, req);
    }
    advanceBot(match, now);
    return maybeFinalize(match, now, req);
  };

  /* ============================ state shape ============================ */

  const buildState = (match: MatchRow, meUid: string, now: number) => {
    const players = getPlayers(match.id);
    const me = players.find((p) => p.uid === meUid)!;
    const questions = parseQuestions(match);
    const playing = match.status === 'playing';
    const meActive = playing && !me.finished && !me.left_flag;
    const current =
      meActive && me.current_index < PVP_QUESTION_COUNT ? questions[me.current_index] : undefined;

    const deadlineAt =
      meActive && me.question_started_at
        ? me.question_started_at + (PVP_PER_QUESTION_SEC + me.deadline_extension_sec) * 1000
        : null;

    const teams =
      match.mode === '2v2'
        ? ['A', 'B'].map((team) => ({
            team,
            score: players.filter((p) => p.team === team).reduce((s, p) => s + p.score, 0),
            correctCount: players
              .filter((p) => p.team === team)
              .reduce((s, p) => s + p.correct_count, 0),
          }))
        : [];

    return {
      matchId: match.id,
      mode: match.mode,
      roomCode: match.room_code,
      subject: match.subject,
      status: match.status,
      hostUid: match.host_uid,
      serverNow: now,
      startedAt: match.started_at,
      questionCount: PVP_QUESTION_COUNT,
      perQuestionSec: PVP_PER_QUESTION_SEC,
      me: {
        uid: me.uid,
        displayName: me.display_name,
        team: me.team,
        score: me.score,
        correctCount: me.correct_count,
        currentIndex: me.current_index,
        finished: !!me.finished,
        left: !!me.left_flag,
        deadlineAt,
        fiftyUsed: !!me.fifty_used,
        timeUsed: !!me.time_used,
        flaggedCount: me.flagged_count,
      },
      // ONLY the current question, never correctIndex/explanation.
      // illustration_data was sanitized at pick time (answer keys stripped);
      // matches created before illustration support default to 'none'/null.
      currentQuestion: current
        ? {
            index: me.current_index,
            id: current.id,
            subject: current.subject,
            question: current.question,
            choices: current.choices,
            illustration_type:
              current.illustration_type && PVP_ILLUSTRATION_TYPES.has(current.illustration_type)
                ? current.illustration_type
                : 'none',
            illustration_data:
              current.illustration_type && PVP_ILLUSTRATION_TYPES.has(current.illustration_type)
                ? sanitizePvpIllustrationData(
                    current.illustration_data ? JSON.stringify(current.illustration_data) : null
                  )
                : null,
          }
        : null,
      players: players.map((p) => ({
        uid: p.uid,
        displayName: p.display_name,
        team: p.team,
        isBot: !!p.is_bot,
        score: p.score,
        correctCount: p.correct_count,
        currentIndex: p.current_index,
        finished: !!p.finished,
        left: !!p.left_flag,
      })),
      teams,
      result: match.status === 'finished' ? computeResult(match, players) : null,
    };
  };

  /* ============================ validation helpers ============================ */

  const fail = (res: Parameters<RequestHandler>[1], status: number, error: string) =>
    res.status(status).json({ ok: false, error });

  const loadMatchFor = (
    req: PvpRequest,
    res: Parameters<RequestHandler>[1],
    opts: { participantOnly?: boolean } = {}
  ): { match: MatchRow; principal: PvpPrincipal; now: number } | null => {
    const principal = req.verifiedPrincipal!;
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    if (!id || id.length > 80) {
      fail(res, 400, 'Invalid match id');
      return null;
    }
    const found = getMatch(id);
    if (!found) {
      fail(res, 404, 'Match not found');
      return null;
    }
    const now = Date.now();
    const match = sweep(found, now, req);
    if (opts.participantOnly && !getPlayer(match.id, principal.id)) {
      fail(res, 403, 'Not a participant of this match');
      return null;
    }
    return { match, principal, now };
  };

  const parseRoster = (
    raw: unknown,
    mode: PvpMode,
    hostUid: string
  ): RosterEntry[] | string => {
    if (!Array.isArray(raw)) return 'roster is required for this mode';
    if (mode === 'tournament' && (raw.length < 2 || raw.length > 30)) {
      return 'tournament roster must have 2..30 players';
    }
    if (mode === '2v2' && raw.length !== 4) return '2v2 roster must have exactly 4 players';
    const seen = new Set<string>();
    const roster: RosterEntry[] = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object') return 'Invalid roster entry';
      const e = entry as Record<string, unknown>;
      const uid = typeof e.uid === 'string' ? e.uid.trim() : '';
      if (!uid || uid.length > 128 || uid.startsWith('bot:')) return 'Invalid roster uid';
      if (seen.has(uid)) return 'Duplicate uid in roster';
      seen.add(uid);
      let team: 'A' | 'B' | null = null;
      if (mode === '2v2') {
        if (e.team !== 'A' && e.team !== 'B') return '2v2 roster entries need team A or B';
        team = e.team;
      }
      roster.push({ uid, displayName: sanitizeDisplayName(e.displayName), team });
    }
    if (!seen.has(hostUid)) return 'roster must include the host';
    if (mode === '2v2') {
      const a = roster.filter((r) => r.team === 'A').length;
      if (a !== 2) return '2v2 needs exactly 2 players per team';
    }
    return roster;
  };

  /* ============================ routes ============================ */

  // POST /api/pvp/matches — create a server-authoritative match (creator = host).
  router.post('/pvp/matches', requireVerifiedUser(), (req: PvpRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const pretestGate = checkDailyPretestGate(db, principal);
    if (pretestGate.blocked) {
      return res.status(403).json(dailyPretestBlockedBody(pretestGate.status, pretestGate.curfew, pretestGate.gradePlan));
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const mode = body.mode as PvpMode;
    if (!MODES.has(mode)) return fail(res, 400, 'Invalid mode');
    const subject = typeof body.subject === 'string' ? body.subject.trim() : 'all';
    if (!SUBJECTS.has(subject)) return fail(res, 400, 'Invalid subject');
    let roomCode: string | null = null;
    if (body.roomCode !== undefined && body.roomCode !== null && body.roomCode !== '') {
      if (typeof body.roomCode !== 'string' || !/^[0-9]{6}$/.test(body.roomCode)) {
        return fail(res, 400, 'roomCode must be 6 digits');
      }
      roomCode = body.roomCode;
    }
    let botLevel: BotLevel | null = null;
    if (mode === 'ai') {
      const raw = body.botLevel ?? 'normal';
      if (!BOT_LEVELS.has(raw as BotLevel)) return fail(res, 400, 'Invalid botLevel');
      botLevel = raw as BotLevel;
    }
    const displayName = sanitizeDisplayName(body.displayName, principal.displayName || 'ผู้เล่น');

    let roster: RosterEntry[] | null = null;
    if (mode === 'tournament' || mode === '2v2') {
      const parsed = parseRoster(body.roster, mode, principal.id);
      if (typeof parsed === 'string') return fail(res, 400, parsed);
      roster = parsed;
      // Host display name from the request wins over the roster copy.
      const hostEntry = roster.find((r) => r.uid === principal.id);
      if (hostEntry) hostEntry.displayName = displayName;
    }

    const questions = pickQuestions(subject);
    if (questions.length < PVP_QUESTION_COUNT) {
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role ?? null,
        eventType: 'PVP_MATCH_CREATE',
        status: 'FAILURE',
        ipAddress: getClientIp(req),
        detail: `PvP match create shortfall mode=${mode} subject=${subject} available=${questions.length}`,
      });
      return fail(res, 503, 'Not enough active questions for this subject');
    }

    const now = Date.now();
    const matchId = `pvp_${crypto.randomUUID()}`;
    const startsNow = mode !== '1v1';
    const match: MatchRow = {
      id: matchId,
      mode,
      room_code: roomCode,
      subject,
      host_uid: principal.id,
      status: startsNow ? 'playing' : 'waiting',
      questions_json: JSON.stringify(questions),
      bot_level: botLevel,
      roster_json: roster ? JSON.stringify(roster) : null,
      created_at: now,
      started_at: startsNow ? now : null,
      finished_at: null,
      expires_at: now + (startsNow ? MATCH_TTL_SEC : WAITING_TTL_SEC) * 1000,
    };

    db.exec('BEGIN');
    try {
      db.prepare(
        `INSERT INTO pvp_matches
           (id, mode, room_code, subject, host_uid, status, questions_json, bot_level, roster_json, created_at, started_at, finished_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        match.id,
        match.mode,
        match.room_code,
        match.subject,
        match.host_uid,
        match.status,
        match.questions_json,
        match.bot_level,
        match.roster_json,
        match.created_at,
        match.started_at,
        match.finished_at,
        match.expires_at
      );
      if (roster) {
        for (const entry of roster) {
          insertPlayer({
            matchId,
            uid: entry.uid,
            displayName: entry.displayName,
            team: entry.team,
            questionStartedAt: now,
            joinedAt: now,
          });
        }
      } else {
        insertPlayer({
          matchId,
          uid: principal.id,
          displayName,
          team: null,
          questionStartedAt: startsNow ? now : null,
          joinedAt: now,
        });
        if (mode === 'ai' && botLevel) {
          insertPlayer({
            matchId,
            uid: `bot:${matchId}`,
            displayName: BOT_PROFILES[botLevel].displayName,
            team: null,
            isBot: true,
            questionStartedAt: now,
            joinedAt: now,
          });
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* ignore */
      }
      throw err;
    }

    logAudit({
      actorUserId: principal.id,
      actorRole: principal.role ?? null,
      eventType: 'PVP_MATCH_CREATE',
      targetId: matchId,
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: `PvP match created mode=${mode} subject=${subject} room=${roomCode ?? '-'} players=${roster?.length ?? (mode === 'ai' ? 2 : 1)}`,
    });
    return res.json({ ok: true, matchId, state: buildState(match, principal.id, now) });
  });

  // POST /api/pvp/matches/:id/join
  router.post('/pvp/matches/:id/join', requireVerifiedUser(), (req: PvpRequest, res) => {
    const loaded = loadMatchFor(req, res);
    if (!loaded) return;
    const { match, principal, now } = loaded;
    const displayName = sanitizeDisplayName(
      (req.body as Record<string, unknown> | undefined)?.displayName,
      principal.displayName || 'ผู้เล่น'
    );
    const existing = getPlayer(match.id, principal.id);

    if (existing) {
      // Guest who left a waiting 1v1 lobby may re-take the slot.
      if (match.mode === '1v1' && match.status === 'waiting' && existing.left_flag) {
        db.prepare(
          `UPDATE pvp_match_players SET left_flag = 0, finished = 0, display_name = ?, joined_at = ?
           WHERE match_id = ? AND uid = ?`
        ).run(displayName, now, match.id, principal.id);
      } else if (!existing.left_flag && existing.display_name !== displayName) {
        db.prepare(
          'UPDATE pvp_match_players SET display_name = ? WHERE match_id = ? AND uid = ?'
        ).run(displayName, match.id, principal.id);
      }
      if (match.status === 'playing') {
        db.prepare(
          `UPDATE pvp_match_players SET question_started_at = ?
           WHERE match_id = ? AND uid = ? AND question_started_at IS NULL AND finished = 0 AND left_flag = 0`
        ).run(now, match.id, principal.id);
      }
      return res.json({ ok: true, state: buildState(match, principal.id, now) });
    }

    if (match.mode === '1v1' && match.status === 'waiting' && principal.id !== match.host_uid) {
      const pretestGate = checkDailyPretestGate(db, principal, now);
      if (pretestGate.blocked) {
        return res.status(403).json(dailyPretestBlockedBody(pretestGate.status, pretestGate.curfew, pretestGate.gradePlan));
      }
      const activeHumans = getPlayers(match.id).filter((p) => !p.is_bot && !p.left_flag).length;
      if (activeHumans >= 2) return fail(res, 409, 'Room is full');
      insertPlayer({
        matchId: match.id,
        uid: principal.id,
        displayName,
        team: null,
        questionStartedAt: null,
        joinedAt: now,
      });
      return res.json({ ok: true, state: buildState(match, principal.id, now) });
    }
    if (match.status === 'finished') return fail(res, 409, 'Match already finished');
    return fail(res, 403, 'Not a participant of this match');
  });

  // POST /api/pvp/matches/:id/start — host starts a waiting 1v1.
  router.post('/pvp/matches/:id/start', requireVerifiedUser(), (req: PvpRequest, res) => {
    const loaded = loadMatchFor(req, res, { participantOnly: true });
    if (!loaded) return;
    const { principal, now } = loaded;
    let { match } = loaded;
    if (principal.id !== match.host_uid) return fail(res, 403, 'Only the host can start');
    if (match.status === 'playing') {
      return res.json({ ok: true, state: buildState(match, principal.id, now) });
    }
    if (match.status === 'finished') return fail(res, 409, 'Match already finished');
    const pretestGate = checkDailyPretestGate(db, principal, now);
    if (pretestGate.blocked) {
      return res.status(403).json(dailyPretestBlockedBody(pretestGate.status, pretestGate.curfew, pretestGate.gradePlan));
    }
    const activeHumans = getPlayers(match.id).filter((p) => !p.is_bot && !p.left_flag);
    if (match.mode !== '1v1' || activeHumans.length !== 2) {
      return fail(res, 409, 'Match needs 2 players before starting');
    }
    db.prepare(
      "UPDATE pvp_matches SET status = 'playing', started_at = ?, expires_at = ? WHERE id = ?"
    ).run(now, now + MATCH_TTL_SEC * 1000, match.id);
    db.prepare(
      `UPDATE pvp_match_players SET question_started_at = ?, deadline_extension_sec = 0
       WHERE match_id = ? AND is_bot = 0 AND left_flag = 0`
    ).run(now, match.id);
    match = { ...match, status: 'playing', started_at: now, expires_at: now + MATCH_TTL_SEC * 1000 };
    return res.json({ ok: true, state: buildState(match, principal.id, now) });
  });

  // GET /api/pvp/matches/:id/state — participant only, lazy sweep.
  router.get('/pvp/matches/:id/state', requireVerifiedUser(), (req: PvpRequest, res) => {
    const loaded = loadMatchFor(req, res, { participantOnly: true });
    if (!loaded) return;
    const { match, principal, now } = loaded;
    return res.json({ ok: true, state: buildState(match, principal.id, now) });
  });

  // POST /api/pvp/matches/:id/answer — server-timed, server-scored.
  router.post('/pvp/matches/:id/answer', requireVerifiedUser(), (req: PvpRequest, res) => {
    const loaded = loadMatchFor(req, res, { participantOnly: true });
    if (!loaded) return;
    const { principal, now } = loaded;
    let { match } = loaded;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const questionIndex = body.questionIndex;
    const choiceIndex = body.choiceIndex;
    if (!Number.isInteger(questionIndex) || (questionIndex as number) < 0) {
      return fail(res, 400, 'Invalid questionIndex');
    }
    if (!Number.isInteger(choiceIndex) || (choiceIndex as number) < -1 || (choiceIndex as number) > 3) {
      return fail(res, 400, 'Invalid choiceIndex');
    }
    const choice = choiceIndex as number;
    if (match.status !== 'playing') return fail(res, 409, 'Match is not playing');
    const me = getPlayer(match.id, principal.id)!;
    if (me.finished || me.left_flag) return fail(res, 409, 'Player already finished');
    if (questionIndex !== me.current_index) {
      return fail(res, 409, 'Question already answered or out of order');
    }
    const question = parseQuestions(match)[me.current_index];
    if (!question) return fail(res, 500, 'Match question data unavailable');

    const questionStartedAt = me.question_started_at ?? match.started_at ?? now;
    const elapsedMs = Math.max(0, now - questionStartedAt);
    const deadlineMs = (PVP_PER_QUESTION_SEC + me.deadline_extension_sec + GRACE_SEC) * 1000;
    const timedOut = choice === -1 || elapsedMs > deadlineMs;
    const flagged = !timedOut && choice >= 0 && elapsedMs < FLAG_MS;
    const correct = !timedOut && !flagged && choice === question.correctIndex;
    const pointsAwarded = computePoints(elapsedMs / 1000, correct);
    const nextIndex = me.current_index + 1;
    const finished = nextIndex >= PVP_QUESTION_COUNT;

    try {
      db.prepare(
        `INSERT INTO pvp_match_answers
           (match_id, uid, question_index, choice_index, correct, points, answered_at, response_ms, flagged)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        match.id,
        principal.id,
        me.current_index,
        choice,
        correct ? 1 : 0,
        pointsAwarded,
        now,
        Math.round(elapsedMs),
        flagged ? 1 : 0
      );
    } catch {
      return fail(res, 409, 'Question already answered');
    }
    db.prepare(
      `UPDATE pvp_match_players
       SET score = score + ?, correct_count = correct_count + ?, current_index = ?,
           finished = ?, question_started_at = ?, deadline_extension_sec = 0,
           flagged_count = flagged_count + ?
       WHERE match_id = ? AND uid = ?`
    ).run(
      pointsAwarded,
      correct ? 1 : 0,
      nextIndex,
      finished ? 1 : 0,
      finished ? null : now,
      flagged ? 1 : 0,
      match.id,
      principal.id
    );

    if (flagged) {
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role ?? null,
        eventType: 'PVP_ANSWER_FLAGGED',
        targetId: match.id,
        status: 'BLOCKED',
        ipAddress: getClientIp(req),
        detail: `PvP answer flagged too-fast elapsedMs=${Math.round(elapsedMs)} questionIndex=${me.current_index} mode=${match.mode}`,
      });
    }

    match = maybeFinalize(match, now, req);
    return res.json({
      ok: true,
      correct,
      correctIndex: question.correctIndex,
      explanation: question.explanation,
      pointsAwarded,
      timedOut,
      flagged,
      state: buildState(match, principal.id, now),
    });
  });

  // POST /api/pvp/matches/:id/powerup — fifty / time, once per match each.
  router.post('/pvp/matches/:id/powerup', requireVerifiedUser(), (req: PvpRequest, res) => {
    const loaded = loadMatchFor(req, res, { participantOnly: true });
    if (!loaded) return;
    const { match, principal, now } = loaded;
    const type = (req.body as Record<string, unknown> | undefined)?.type;
    if (type !== 'fifty' && type !== 'time') return fail(res, 400, 'Invalid powerup type');
    if (match.status !== 'playing') return fail(res, 409, 'Match is not playing');
    const me = getPlayer(match.id, principal.id)!;
    if (me.finished || me.left_flag) return fail(res, 409, 'Player already finished');
    const questionStartedAt = me.question_started_at ?? match.started_at ?? now;
    const deadlineWithGrace =
      questionStartedAt + (PVP_PER_QUESTION_SEC + me.deadline_extension_sec + GRACE_SEC) * 1000;
    if (now > deadlineWithGrace) return fail(res, 409, 'Question deadline already passed');

    let eliminated: number[] | undefined;
    if (type === 'fifty') {
      if (me.fifty_used) return fail(res, 409, 'fifty already used');
      const question = parseQuestions(match)[me.current_index];
      if (!question) return fail(res, 500, 'Match question data unavailable');
      // Decrement server inventory first; no item, no powerup.
      if (!consumeMatchPowerup(db, { uid: principal.id, matchId: match.id, type: 'fifty' })) {
        return res
          .status(409)
          .json({ ok: false, error: 'No fifty powerup in inventory', code: 'NO_POWERUP' });
      }
      const wrong = [0, 1, 2, 3].filter((i) => i !== question.correctIndex);
      // Server picks 2 wrong choices to eliminate; the correct one is never included.
      for (let i = wrong.length - 1; i > 0; i--) {
        const j = crypto.randomInt(i + 1);
        [wrong[i], wrong[j]] = [wrong[j], wrong[i]];
      }
      eliminated = wrong.slice(0, 2).sort((a, b) => a - b);
      db.prepare(
        'UPDATE pvp_match_players SET fifty_used = 1 WHERE match_id = ? AND uid = ?'
      ).run(match.id, principal.id);
    } else {
      if (me.time_used) return fail(res, 409, 'time already used');
      if (!consumeMatchPowerup(db, { uid: principal.id, matchId: match.id, type: 'extraTime' })) {
        return res
          .status(409)
          .json({ ok: false, error: 'No extraTime powerup in inventory', code: 'NO_POWERUP' });
      }
      db.prepare(
        `UPDATE pvp_match_players
         SET time_used = 1, deadline_extension_sec = deadline_extension_sec + ?
         WHERE match_id = ? AND uid = ?`
      ).run(TIME_POWERUP_SEC, match.id, principal.id);
    }

    const state = buildState(match, principal.id, now);
    return res.json({
      ok: true,
      ...(eliminated ? { eliminated } : {}),
      deadlineAt: state.me.deadlineAt,
      state,
    });
  });

  // POST /api/pvp/matches/:id/leave
  router.post('/pvp/matches/:id/leave', requireVerifiedUser(), (req: PvpRequest, res) => {
    const loaded = loadMatchFor(req, res, { participantOnly: true });
    if (!loaded) return;
    const { principal, now } = loaded;
    let { match } = loaded;
    if (match.status !== 'finished') {
      db.prepare(
        `UPDATE pvp_match_players
         SET left_flag = 1, finished = 1, question_started_at = NULL
         WHERE match_id = ? AND uid = ?`
      ).run(match.id, principal.id);
      if (match.status === 'waiting' && principal.id === match.host_uid) {
        match = finalize(match, now, req);
      } else {
        match = maybeFinalize(match, now, req);
      }
    }
    return res.json({ ok: true, state: buildState(match, principal.id, now) });
  });

  // GET /api/pvp/leaderboard?limit=20 — server-recorded cumulative stats.
  router.get('/pvp/leaderboard', requireVerifiedUser(), (req: PvpRequest, res) => {
    const rawLimit = Number(req.query.limit ?? 20);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(100, Math.floor(rawLimit)))
      : 20;
    const rows = db
      .prepare(
        `SELECT uid, display_name, wins, losses, draws, matches, points
         FROM pvp_player_stats
         ORDER BY points DESC, wins DESC, matches ASC
         LIMIT ?`
      )
      .all(limit) as unknown as Array<{
      uid: string;
      display_name: string;
      wins: number;
      losses: number;
      draws: number;
      matches: number;
      points: number;
    }>;
    return res.json({
      ok: true,
      entries: rows.map((r) => ({
        uid: r.uid,
        displayName: r.display_name,
        wins: r.wins,
        losses: r.losses,
        draws: r.draws,
        matches: r.matches,
        points: r.points,
      })),
    });
  });
}
