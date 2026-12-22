/**
 * Modes5: อ่านจับใจความแข่งเวลา (reading), เศษส่วนภาพ (fraction),
 * ประวัติศาสตร์ไทยเรียงเหตุการณ์ (history) และเควสต์เนื้อเรื่อง
 * (quest adventure map 30 stages / 6 subject lands).
 *
 * Server-authoritative mirror of modes4: answers never leave server
 * before grading, per-run cap 40c/60xp, per-mode daily source cap
 * 120c, diminishing 1-3 full / 4-6 half / 7+ flat 8c/12xp, weekend
 * coin x2 before per-mode cap, global 600/900 via grantEconomyReward.
 * Pretest/curfew/grade gate on run start. No-repeat seen tracking for
 * reading passages + history sets. Quest questions come from the main
 * protected_questions bank by subject land; stage unlocks sequentially,
 * pass = >=4/5, boss every 5th stage, replay rewards diminished by
 * the same daily-run diminishing (and quest source cap).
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
import { readingPoolForGrade, type ReadingPassage } from './readingBank.ts';
import { historyPoolForGrade, type HistoryEventSet } from './historyBank.ts';

export interface Modes5Principal { id: string; email?: string; displayName?: string; role?: string; status?: string }
interface Modes5Request extends Request { verifiedPrincipal?: Modes5Principal }
export interface GameModes5Deps {
  db: DatabaseSync;
  requireVerifiedUser: (opts?: { bypassCache?: boolean }) => RequestHandler;
  logAudit: EconomyAuditFn;
  getClientIp: (req: Request) => string;
  nowFn?: () => number;
  rng?: () => number;
  checkGate?: (p: Modes5Principal, now: number) => { blocked: boolean; body?: unknown } | null;
}
export type Modes5Mode = 'reading' | 'fraction' | 'history' | 'quest';
export const MODES5_RULES: Record<Modes5Mode, { labelTh: string; source: string; rounds: number; perQuestionSec: number }> = {
  reading: { labelTh: 'อ่านจับใจความ', source: 'arena_reading', rounds: 9, perQuestionSec: 25 },
  fraction: { labelTh: 'เศษส่วนภาพ', source: 'arena_fraction', rounds: 10, perQuestionSec: 30 },
  history: { labelTh: 'เรียงเหตุการณ์ประวัติศาสตร์', source: 'arena_history', rounds: 8, perQuestionSec: 45 },
  quest: { labelTh: 'เควสต์เนื้อเรื่อง', source: 'arena_quest', rounds: 5, perQuestionSec: 30 },
};
export const MODES5_MAX_COINS = 40, MODES5_MAX_XP = 60, MODES5_DAILY_CAP = 120;
export const READING_PASSAGES_PER_RUN = 3, READING_TIME_SEC = 60, READING_MIN_SEC = 5;
export const QUEST_STAGES = 30, QUEST_PASS_CORRECT = 4;
const FLAG_MS = 300, GRACE_MS = 2000, IDLE_MS = 30 * 60_000, KEEP_RECENT = 20;

export const QUEST_LANDS = [
  { subject: 'math', nameTh: 'ดินแดนคณิตศาสตร์', storyTh: 'ป่าแห่งตัวเลขที่สะพานเศษส่วนขาดหาย' },
  { subject: 'thai', nameTh: 'ดินแดนภาษาไทย', storyTh: 'หอสมุดโบราณที่ตัวอักษรลอยหนีจากหนังสือ' },
  { subject: 'english', nameTh: 'ดินแดนภาษาอังกฤษ', storyTh: 'ท่าเรือคำศัพท์ที่เรือทุกลำลืมชื่อปลายทาง' },
  { subject: 'science', nameTh: 'ดินแดนวิทยาศาสตร์', storyTh: 'ห้องทดลองลอยฟ้าที่การทดลองหยุดนิ่ง' },
  { subject: 'social', nameTh: 'ดินแดนสังคมศึกษา', storyTh: 'แผนที่ประเทศไทยที่จังหวัดสลับที่กัน' },
  { subject: 'aptitude', nameTh: 'ดินแดนความถนัด', storyTh: 'หอคอยปริศนาสุดท้ายก่อนประตูสอบเข้า ม.1' },
] as const;
export function questStageInfo(stage: number) {
  const land = QUEST_LANDS[Math.floor((stage - 1) / 5)];
  const inLand = ((stage - 1) % 5) + 1;
  const boss = inLand === 5;
  return {
    stage, landIndex: Math.floor((stage - 1) / 5), subject: land.subject,
    landNameTh: land.nameTh, boss,
    titleTh: boss ? `บอสประจำ${land.nameTh}` : `${land.nameTh} ด่านที่ ${inLand}`,
    storyTh: boss
      ? `ผู้พิทักษ์แห่ง${land.nameTh}ปรากฏตัว! ตอบถูกอย่างน้อย ${QUEST_PASS_CORRECT} จาก 5 ข้อเพื่อปลดปล่อยดินแดนนี้`
      : `${land.storyTh} — ผ่านด่านนี้ด้วยการตอบถูกอย่างน้อย ${QUEST_PASS_CORRECT} จาก 5 ข้อ`,
  };
}

export function ensureGameModes5Schema(db: DatabaseSync): void {
  ensureEconomySchema(db);
  ensureGameExpansionSchema(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS game_modes5_runs (
      id TEXT PRIMARY KEY, uid TEXT NOT NULL, mode TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'playing', grade TEXT, stage INTEGER,
      state_json TEXT NOT NULL, started_at INTEGER NOT NULL,
      last_activity_at INTEGER NOT NULL, finished_at INTEGER,
      summary_json TEXT, correct INTEGER NOT NULL DEFAULT 0,
      answered INTEGER NOT NULL DEFAULT 0, flagged INTEGER NOT NULL DEFAULT 0,
      score INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_modes5_runs_uid_mode_status ON game_modes5_runs (uid, mode, status);
    CREATE TABLE IF NOT EXISTS game_quest_progress (
      uid TEXT PRIMARY KEY, unlocked_stage INTEGER NOT NULL DEFAULT 1,
      cleared_json TEXT NOT NULL DEFAULT '[]', updated_at INTEGER NOT NULL
    );
  `);
  try {
    db.prepare(`DELETE FROM game_modes5_runs WHERE status != 'playing' AND COALESCE(finished_at,last_activity_at) < ?`)
      .run(Date.now() - 7 * 24 * 3600 * 1000);
  } catch { /* best effort */ }
}

type Rng = () => number;
function shuffled<T>(rng: Rng, arr: readonly T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
export function simplifyFraction(n: number, d: number): [number, number] {
  const g = gcd(Math.abs(n), Math.abs(d)) || 1; return [n / g, d / g];
}
export function parseFractionText(text: unknown): [number, number] | null {
  const s = String(text ?? '').trim().replace(/[๐-๙]/g, (c) => String('๐๑๒๓๔๕๖๗๘๙'.indexOf(c))).replace(/\s+/g, '');
  const m = s.match(/^(-?\d+)\/(\d+)$/);
  if (m) { const d = Number(m[2]); return d === 0 ? null : simplifyFraction(Number(m[1]), d); }
  if (/^-?\d+$/.test(s)) return [Number(s), 1];
  const dec = Number(s);
  if (s && Number.isFinite(dec)) { const d = 100; return simplifyFraction(Math.round(dec * d), d); }
  return null;
}

/** Server-generated visual fraction question. visual data is safe to send. */
export function buildFractionQuestion(index: number, grade: GradeLevel, rng: Rng = Math.random) {
  const maxDen = grade === 'P4' ? 8 : grade === 'P5' ? 12 : 16;
  const kind = (['identify', 'compare', 'addsub', 'identify', 'compare'] as const)[index % 5];
  const den = () => 2 + Math.floor(rng() * (maxDen - 1));
  const visualKind = (['pie', 'bar', 'numberline'] as const)[index % 3];
  if (kind === 'identify') {
    const d = den(); const n = 1 + Math.floor(rng() * (d - 1));
    const [sn, sd] = simplifyFraction(n, d);
    const typed = index % 2 === 1;
    let choices: string[] = []; let correctIndex = -1;
    if (!typed) {
      const set = new Set<string>([`${sn}/${sd}`]);
      while (set.size < 4) { const [a, b] = simplifyFraction(1 + Math.floor(rng() * maxDen), den()); set.add(`${a}/${b}`); }
      choices = shuffled(rng, [...set]); correctIndex = choices.indexOf(`${sn}/${sd}`);
    }
    return {
      kind, answerType: typed ? 'typed' : 'choice',
      questionTh: 'ภาพนี้แสดงเศษส่วนเท่าใด (ตอบเป็นเศษส่วนอย่างต่ำ)',
      visual: { kind: visualKind, numerator: n, denominator: d },
      choices, correctIndex, answer: [sn, sd] as [number, number],
      correctAnswerTh: `${sn}/${sd}`,
      explanationTh: `ระบาย ${n} ส่วนจากทั้งหมด ${d} ส่วน คือ ${n}/${d} อย่างต่ำเท่ากับ ${sn}/${sd}`,
    };
  }
  if (kind === 'compare') {
    let a: [number, number], b: [number, number];
    do { const d1 = den(), d2 = den(); a = simplifyFraction(1 + Math.floor(rng() * (d1 - 1)), d1); b = simplifyFraction(1 + Math.floor(rng() * (d2 - 1)), d2); }
    while (a[0] * b[1] === b[0] * a[1]);
    const bigger = a[0] * b[1] > b[0] * a[1] ? 0 : 1;
    const choices = [`${a[0]}/${a[1]}`, `${b[0]}/${b[1]}`];
    return {
      kind, answerType: 'choice',
      questionTh: 'เศษส่วนใดมีค่ามากกว่า',
      visual: { kind: 'bar', numerator: a[0], denominator: a[1], numerator2: b[0], denominator2: b[1] },
      choices, correctIndex: bigger, answer: bigger === 0 ? a : b,
      correctAnswerTh: choices[bigger],
      explanationTh: `เทียบค่าจากภาพแถบ ${choices[bigger]} ระบายยาวกว่า จึงมีค่ามากกว่า`,
    };
  }
  // add/subtract, same denominator for P4, unlike for P5/P6 later rounds
  const unlike = grade !== 'P4' && index >= 5;
  const d1 = den(); const d2 = unlike ? den() : d1;
  const n1 = 1 + Math.floor(rng() * (d1 - 1)); const n2 = 1 + Math.floor(rng() * (d2 - 1));
  const subtract = rng() < 0.5 && n1 * d2 > n2 * d1;
  const num = subtract ? n1 * d2 - n2 * d1 : n1 * d2 + n2 * d1;
  const [sn, sd] = simplifyFraction(num, d1 * d2);
  const typed = index % 2 === 0;
  let choices: string[] = []; let correctIndex = -1;
  if (!typed) {
    const set = new Set<string>([`${sn}/${sd}`]);
    while (set.size < 4) { const [x, y] = simplifyFraction(Math.max(1, sn + Math.floor(rng() * 5) - 2), sd + Math.floor(rng() * 3)); set.add(`${x}/${y}`); }
    choices = shuffled(rng, [...set]); correctIndex = choices.indexOf(`${sn}/${sd}`);
  }
  return {
    kind, answerType: typed ? 'typed' : 'choice',
    questionTh: `${n1}/${d1} ${subtract ? '−' : '+'} ${n2}/${d2} = ? (ตอบเป็นเศษส่วนอย่างต่ำ)`,
    visual: { kind: 'bar', numerator: n1, denominator: d1, numerator2: n2, denominator2: d2 },
    choices, correctIndex, answer: [sn, sd] as [number, number],
    correctAnswerTh: `${sn}/${sd}`,
    explanationTh: unlike
      ? `ทำส่วนให้เท่ากันก่อน แล้ว${subtract ? 'ลบ' : 'บวก'}ตัวเศษ ได้ ${sn}/${sd}`
      : `ส่วนเท่ากัน ${subtract ? 'ลบ' : 'บวก'}เฉพาะตัวเศษ ได้ ${sn}/${sd}`,
  };
}

export function computeModes5Reward(correct: number, answered: number, maxStreak: number, flagged: number, durationSec: number, totalRounds: number, questPassed?: boolean) {
  const reasons: string[] = [];
  if (flagged >= 3) reasons.push('ตอบเร็วผิดปกติตั้งแต่ 3 ครั้งขึ้นไป');
  if (correct < 3) reasons.push('ตอบถูกน้อยกว่า 3 ข้อ');
  if (answered < totalRounds && durationSec < 20) reasons.push('เล่นน้อยกว่า 20 วินาที');
  if (questPassed === false) reasons.push(`ยังผ่านด่านไม่ได้ (ต้องถูกอย่างน้อย ${QUEST_PASS_CORRECT} ข้อ)`);
  const acc = answered ? correct / answered : 0;
  const bonus = acc >= 0.9 ? 10 : acc >= 0.7 ? 6 : acc >= 0.5 ? 3 : 0;
  return {
    coins: Math.min(MODES5_MAX_COINS, correct * 3 + bonus + Math.min(5, maxStreak)),
    xp: Math.min(MODES5_MAX_XP, correct * 4 + bonus + Math.min(10, maxStreak * 2)),
    eligible: reasons.length === 0, ineligibleReasonsTh: reasons,
  };
}
export function applyModes5Diminishing(coins: number, xp: number, prior: number) {
  const runNumber = prior + 1;
  if (runNumber <= 3) return { coins, xp, runNumber, tier: 'full' as const };
  if (runNumber <= 6) return { coins: Math.floor(coins / 2), xp: Math.floor(xp / 2), runNumber, tier: 'half' as const };
  return { coins: Math.min(coins, 8), xp: Math.min(xp, 12), runNumber, tier: 'flat' as const };
}

interface RunRow {
  id: string; uid: string; mode: Modes5Mode; status: string; grade: string | null;
  stage: number | null; state_json: string; started_at: number; last_activity_at: number;
  finished_at: number | null; summary_json: string | null;
}
interface State {
  score: number; streak: number; maxStreak: number; correct: number; answered: number;
  flagged: number; index: number; grade: GradeLevel; promptStartedAt: number;
  current: Record<string, unknown> | null; usedIds: string[];
  readingQueue?: Array<Record<string, unknown>>; stage?: number; firstClear?: boolean;
}
const freshState = (grade: GradeLevel, now: number): State => ({
  score: 0, streak: 0, maxStreak: 0, correct: 0, answered: 0, flagged: 0,
  index: 0, grade, promptStartedAt: now, current: null, usedIds: [],
});

export function questProgressDto(db: DatabaseSync, uid: string) {
  ensureGameModes5Schema(db);
  const row = db.prepare('SELECT unlocked_stage, cleared_json FROM game_quest_progress WHERE uid = ?').get(uid) as
    { unlocked_stage: number; cleared_json: string } | undefined;
  const unlocked = Math.min(QUEST_STAGES, Math.max(1, row?.unlocked_stage ?? 1));
  let cleared: number[] = [];
  try { cleared = JSON.parse(row?.cleared_json ?? '[]'); } catch { cleared = []; }
  return {
    unlockedStage: unlocked, clearedStages: cleared,
    stages: Array.from({ length: QUEST_STAGES }, (_, i) => ({
      ...questStageInfo(i + 1),
      status: cleared.includes(i + 1) ? 'cleared' : i + 1 <= unlocked ? 'unlocked' : 'locked',
    })),
  };
}

export function registerGameModes5Routes(router: Router, deps: GameModes5Deps): void {
  const { db, requireVerifiedUser, logAudit, getClientIp } = deps;
  const nowFn = deps.nowFn ?? (() => Date.now());
  const rng = deps.rng ?? Math.random;
  ensureGameModes5Schema(db);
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
  const principalOf = (req: Modes5Request, res: Res): Modes5Principal | null => {
    const p = req.verifiedPrincipal;
    if (!p?.id) { fail(res, 401, 'กรุณาเข้าสู่ระบบก่อนเล่น', 'AUTH_REQUIRED'); return null; }
    if (p.status && p.status !== 'ACTIVE') { fail(res, 403, 'บัญชีนี้ยังไม่เปิดใช้งาน', 'ACCOUNT_NOT_ACTIVE'); return null; }
    return p;
  };

  const pickUnseen = (uid: string, seenMode: string, poolIds: string[], used: string[], now: number): string | null => {
    const usedSet = new Set(used);
    const seenRows = db.prepare(
      'SELECT question_id FROM practice_seen_questions WHERE uid=? AND mode=? AND deck=? ORDER BY seen_at DESC'
    ).all(uid, seenMode, 'pool') as unknown as Array<{ question_id: string }>;
    const seen = new Set(seenRows.map((r) => r.question_id));
    let cand = poolIds.filter((id) => !seen.has(id) && !usedSet.has(id));
    if (!cand.length) {
      const keep = seenRows.map((r) => r.question_id).filter((id) => !usedSet.has(id)).slice(0, KEEP_RECENT);
      db.prepare('DELETE FROM practice_seen_questions WHERE uid=? AND mode=? AND deck=?').run(uid, seenMode, 'pool');
      const ins = db.prepare('INSERT OR IGNORE INTO practice_seen_questions (uid,mode,deck,question_id,seen_at) VALUES (?,?,?,?,?)');
      keep.forEach((id, i) => ins.run(uid, seenMode, 'pool', id, now - (keep.length - i)));
      const keepSet = new Set(keep);
      cand = poolIds.filter((id) => !keepSet.has(id) && !usedSet.has(id));
      if (!cand.length) cand = poolIds.filter((id) => !usedSet.has(id));
      if (!cand.length) return null;
    }
    const id = cand[Math.floor(rng() * cand.length)];
    db.prepare('INSERT OR REPLACE INTO practice_seen_questions (uid,mode,deck,question_id,seen_at) VALUES (?,?,?,?,?)')
      .run(uid, seenMode, 'pool', id, now);
    return id;
  };

  const pickQuestQuestions = (uid: string, subject: string, boss: boolean) => {
    const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='protected_questions'").get();
    if (!exists) return null;
    const rows = db.prepare(
      `SELECT id, question_text, choices_json, correct_index FROM protected_questions
       WHERE active=1 AND qc_status!='REJECTED' AND question_type='mcq' AND subject=?
         AND difficulty IN (${boss ? "'ADVANCED','EXPERT','HARD'" : "'BASIC','NORMAL','ADVANCED'"})
       ORDER BY RANDOM() LIMIT 200`
    ).all(subject) as unknown as Array<{ id: string; question_text: string; choices_json: string; correct_index: number }>;
    const valid: Array<Record<string, unknown>> = [];
    for (const r of rows) {
      let choices: unknown; try { choices = JSON.parse(r.choices_json); } catch { continue; }
      if (!r.question_text?.trim() || /บทความ|passage|ข้อความต่อไปนี้/i.test(r.question_text)) continue;
      if (!Array.isArray(choices) || choices.length !== 4 || choices.some((c) => typeof c !== 'string' || !c.trim())) continue;
      if (!Number.isInteger(r.correct_index) || r.correct_index < 0 || r.correct_index > 3) continue;
      if (valid.some((v) => v.id === r.id)) continue;
      valid.push({ id: r.id, stem: r.question_text.trim(), choices, correctIndex: r.correct_index });
      if (valid.length >= 5) break;
    }
    return valid.length >= 5 ? valid : null;
  };

  const dealNext = (uid: string, mode: Modes5Mode, state: State, now: number): boolean => {
    state.promptStartedAt = now;
    if (mode === 'reading') {
      // Queue holds remaining questions of current passage; refill per passage.
      if (!state.readingQueue?.length) {
        const pool: ReadingPassage[] = readingPoolForGrade(state.grade);
        const id = pickUnseen(uid, 'reading_race', pool.map((p) => p.id), state.usedIds, now);
        if (!id) return false;
        const passage = pool.find((p) => p.id === id)!;
        state.usedIds.push(id);
        state.current = {
          phase: 'read', passageId: passage.id, lang: passage.lang,
          title: passage.title, passage: passage.passage, readStartedAt: now,
          questions: passage.questions.map((q) => {
            const choices = shuffled(rng, q.choices);
            return { question: q.question, choices, correctIndex: choices.indexOf(q.choices[q.correctIndex]), explanation: q.explanation };
          }),
          qIndex: 0,
        };
        return true;
      }
      return true; // current already a question prompt
    }
    if (mode === 'fraction') {
      state.current = { ...buildFractionQuestion(state.index, state.grade, rng) };
      return true;
    }
    if (mode === 'history') {
      const pool: HistoryEventSet[] = historyPoolForGrade(state.grade);
      const id = pickUnseen(uid, 'history_timeline', pool.map((s) => s.id), state.usedIds, now);
      if (!id) return false;
      const set = pool.find((s) => s.id === id)!;
      state.usedIds.push(id);
      let shuffledEvents = shuffled(rng, set.events);
      if (shuffledEvents.every((e, i) => e.id === set.events[i].id)) shuffledEvents = [...shuffledEvents].reverse();
      state.current = {
        setId: set.id, title: set.title,
        events: shuffledEvents.map((e) => ({ id: e.id, label: e.label })),
        correctOrder: set.events.map((e) => e.id),
        correctLabels: set.events.map((e) => `${e.label} (${e.yearLabel})`),
        explanationTh: set.explanation,
      };
      return true;
    }
    return true; // quest questions preloaded in queue
  };

  const promptFor = (mode: Modes5Mode, state: State, now: number) => {
    const cur = state.current ?? {};
    const rules = MODES5_RULES[mode];
    const isRead = mode === 'reading' && cur.phase === 'read';
    const perQuestionSec = isRead ? READING_TIME_SEC : rules.perQuestionSec;
    const started = isRead ? Number(cur.readStartedAt ?? now) : state.promptStartedAt;
    const base = {
      index: state.index, totalRounds: rules.rounds, score: state.score,
      streak: state.streak, correct: state.correct, answered: state.answered,
      perQuestionSec, timeLeftSec: Math.max(0, Math.ceil(perQuestionSec - (now - started) / 1000)),
    };
    if (mode === 'reading') {
      if (isRead) return { ...base, reading: { phase: 'read', lang: cur.lang, title: cur.title, passage: cur.passage, minReadSec: READING_MIN_SEC, passageNumber: Math.floor(state.index / 3) + 1, totalPassages: READING_PASSAGES_PER_RUN } };
      const q = (cur.questions as Array<Record<string, unknown>>)[Number(cur.qIndex ?? 0)];
      return { ...base, reading: { phase: 'question', lang: cur.lang, title: cur.title, question: q.question, choices: q.choices, questionNumber: Number(cur.qIndex ?? 0) + 1, passageNumber: Math.floor(state.index / 3) + 1, totalPassages: READING_PASSAGES_PER_RUN } };
    }
    if (mode === 'fraction') return { ...base, fraction: { kind: cur.kind, answerType: cur.answerType, questionTh: cur.questionTh, visual: cur.visual, choices: cur.choices } };
    if (mode === 'history') return { ...base, history: { title: cur.title, events: cur.events } };
    const q = (state.readingQueue ?? [])[state.index] ?? {};
    return { ...base, quest: { ...questStageInfo(state.stage ?? 1), stem: q.stem, choices: q.choices } };
  };

  const saveRun = (run: RunRow, state: State, patch: { status?: string; finishedAt?: number; summary?: Record<string, unknown> } = {}, now: number): RunRow => {
    const next = { ...run, status: patch.status ?? run.status, state_json: JSON.stringify(state), last_activity_at: now,
      finished_at: patch.finishedAt ?? run.finished_at,
      summary_json: patch.summary ? JSON.stringify(patch.summary) : run.summary_json };
    db.prepare(`UPDATE game_modes5_runs SET status=?,state_json=?,last_activity_at=?,finished_at=?,summary_json=?,correct=?,answered=?,flagged=?,score=? WHERE id=?`)
      .run(next.status, next.state_json, now, next.finished_at, next.summary_json, state.correct, state.answered, state.flagged, state.score, run.id);
    return next;
  };
  const loadRun = (req: Modes5Request, res: Res, p: Modes5Principal, now: number) => {
    const run = db.prepare('SELECT * FROM game_modes5_runs WHERE id=?').get(String(req.params.runId ?? '')) as unknown as RunRow | undefined;
    if (!run || run.uid !== p.id) { fail(res, 404, 'ไม่พบรอบการเล่นนี้', 'RUN_NOT_FOUND'); return null; }
    const state: State = { ...freshState('P6', now), ...(JSON.parse(run.state_json) as Partial<State>) };
    if (run.status === 'playing' && now - run.last_activity_at > IDLE_MS) {
      saveRun(run, state, { status: 'abandoned', finishedAt: now }, now);
      fail(res, 409, 'รอบนี้หมดอายุเพราะไม่มีการเคลื่อนไหวนานเกิน 30 นาที', 'RUN_EXPIRED');
      return null;
    }
    return { run, state };
  };

  const finalize = (run: RunRow, state: State, now: number, req: Modes5Request) => {
    if (run.status === 'finished' && run.summary_json) return JSON.parse(run.summary_json);
    const mode = run.mode, rules = MODES5_RULES[mode];
    const durationSec = Math.max(0, Math.floor((now - run.started_at) / 1000));
    const questPassed = mode === 'quest' ? state.correct >= QUEST_PASS_CORRECT : undefined;
    const computed = computeModes5Reward(state.correct, state.answered, state.maxStreak, state.flagged, durationSec, rules.rounds, questPassed);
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
      const remaining = Math.max(0, MODES5_DAILY_CAP - Math.max(0, Number(agg.coins_today) || 0));
      const trimmed = coinsReq > remaining;
      if (trimmed) coinsReq = remaining;
      const grant = grantEconomyReward(db, {
        uid: run.uid, coins: coinsReq, xp: dim.xp, source: rules.source,
        idempotencyKey: `modes5:${run.id}`,
        meta: { runId: run.id, mode, stage: state.stage ?? null, correct: state.correct, answered: state.answered, score: state.score, weekendMultiplier },
        now, audit: logAudit, actorRole: req.verifiedPrincipal?.role ?? null, ipAddress: getClientIp(req),
      });
      coinsGranted = grant.grantedCoins; xpGranted = grant.grantedXp; wallet = grant.wallet;
      notes.push(`ได้รับ ${coinsGranted} เหรียญ + ${xpGranted} XP`);
      if (weekendMultiplier > 1) notes.push('กิจกรรมสุดสัปดาห์ เหรียญ ×2 (ยังติดเพดานรายโหมดและเพดานรวม)');
      if (dim.tier === 'half') notes.push(`รอบที่ ${dim.runNumber} ของโหมดนี้วันนี้ รางวัลลดลงครึ่งหนึ่ง`);
      else if (dim.tier === 'flat') notes.push(`รอบที่ ${dim.runNumber} ของโหมดนี้วันนี้ รางวัลคงที่ 8 เหรียญ / 12 XP`);
      if (trimmed) notes.push(`เหรียญจากโหมดนี้วันนี้ถึงเพดาน ${MODES5_DAILY_CAP} เหรียญ/วันแล้ว`);
      if (coinsGranted < coinsReq || xpGranted < dim.xp) notes.push('เหรียญ/XP รวมวันนี้ถึงเพดานรวม 600 เหรียญ / 900 XP ต่อวันแล้ว');
    }
    // Quest progress unlock (server-side, only on pass).
    let quest: Record<string, unknown> | undefined;
    if (mode === 'quest' && state.stage) {
      const prog = questProgressDto(db, run.uid);
      let cleared = prog.clearedStages;
      let unlocked = prog.unlockedStage;
      if (questPassed) {
        if (!cleared.includes(state.stage)) cleared = [...cleared, state.stage].sort((a, b) => a - b);
        unlocked = Math.min(QUEST_STAGES, Math.max(unlocked, state.stage + 1));
        db.prepare(`INSERT INTO game_quest_progress (uid,unlocked_stage,cleared_json,updated_at) VALUES (?,?,?,?)
          ON CONFLICT(uid) DO UPDATE SET unlocked_stage=excluded.unlocked_stage, cleared_json=excluded.cleared_json, updated_at=excluded.updated_at`)
          .run(run.uid, unlocked, JSON.stringify(cleared), now);
      }
      quest = { stage: state.stage, passed: !!questPassed, firstClear: !!state.firstClear && !!questPassed, unlockedStage: unlocked, clearedStages: cleared };
    }
    const summary: Record<string, unknown> = {
      runId: run.id, mode, correct: state.correct, answered: state.answered,
      totalRounds: rules.rounds, score: state.score, maxStreak: state.maxStreak,
      coinsGranted, xpGranted, eligible: computed.eligible,
      rewardNoteTh: notes.join(' · '), weekendMultiplier, wallet, durationSec, flagged: state.flagged, quest,
    };
    saveRun(run, state, { status: 'finished', finishedAt: now, summary }, now);
    try {
      recordGameEvent(db, {
        uid: run.uid, eventId: `modes5:${run.id}`, mode: mode as never,
        correct: state.correct, answered: state.answered, score: state.score,
        win: mode === 'quest' ? !!questPassed : state.correct >= Math.ceil(rules.rounds * 0.7),
        eligible: computed.eligible, displayName: req.verifiedPrincipal?.displayName ?? null,
        meta: { runId: run.id, stage: state.stage ?? null }, now,
        audit: logAudit, actorRole: req.verifiedPrincipal?.role ?? null, ipAddress: getClientIp(req),
      });
    } catch (err) { console.error('[game-modes5] event failed', run.id, err); }
    logAudit({ actorUserId: run.uid, actorRole: req.verifiedPrincipal?.role ?? null,
      eventType: 'MODES5_RUN_FINISHED', targetId: run.id, status: 'SUCCESS', ipAddress: getClientIp(req),
      detail: `Modes5 ${mode} correct=${state.correct}/${state.answered} granted=${coinsGranted}c/${xpGranted}xp` });
    return summary;
  };

  router.get('/game/quest/map', requireVerifiedUser(), (req: Modes5Request, res) => {
    const p = principalOf(req, res); if (!p) return;
    return res.json({ ok: true, ...questProgressDto(db, p.id) });
  });

  router.post('/game/modes5/runs', requireVerifiedUser(), (req: Modes5Request, res) => {
    const p = principalOf(req, res); if (!p) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const modeRaw = String(body.mode ?? '');
    if (!['reading', 'fraction', 'history', 'quest'].includes(modeRaw)) return fail(res, 400, 'โหมดเกมไม่ถูกต้อง', 'INVALID_MODE');
    const mode = modeRaw as Modes5Mode;
    const now = nowFn();
    if (deps.checkGate) {
      const gate = deps.checkGate(p, now);
      if (gate?.blocked) return res.status(403).json(gate.body ?? { ok: false, error: 'ยังเริ่มเล่นไม่ได้', code: 'GATE_BLOCKED' });
    }
    if (rateLimited(p.id, 'modes5-start', 30, now)) return fail(res, 429, 'เริ่มรอบถี่เกินไป', 'RATE_LIMITED');
    const grade: GradeLevel = getGradePlanStatus(db, p.id, now).grade ?? 'P6';
    const state = freshState(grade, now);
    let stage: number | null = null;
    if (mode === 'quest') {
      stage = Number(body.stage);
      if (!Number.isInteger(stage) || stage < 1 || stage > QUEST_STAGES) return fail(res, 400, 'ด่านไม่ถูกต้อง', 'INVALID_STAGE');
      const prog = questProgressDto(db, p.id);
      if (stage > prog.unlockedStage && !prog.clearedStages.includes(stage)) {
        return fail(res, 403, 'ด่านนี้ยังล็อกอยู่ ผ่านด่านก่อนหน้าก่อน', 'STAGE_LOCKED');
      }
      const info = questStageInfo(stage);
      const questions = pickQuestQuestions(p.id, info.subject, info.boss);
      if (!questions) return fail(res, 503, 'คลังข้อสอบของดินแดนนี้ไม่พร้อม', 'POOL_UNAVAILABLE');
      state.stage = stage;
      state.firstClear = !prog.clearedStages.includes(stage);
      state.readingQueue = questions;
      state.current = { stage };
    } else if (!dealNext(p.id, mode, state, now)) {
      return fail(res, 503, 'คลังคำถามไม่พร้อมใช้งาน', 'POOL_UNAVAILABLE');
    }
    db.prepare(`UPDATE game_modes5_runs SET status='abandoned', finished_at=? WHERE uid=? AND mode=? AND status='playing'`).run(now, p.id, mode);
    const runId = `modes5_${crypto.randomUUID()}`;
    db.prepare(`INSERT INTO game_modes5_runs (id,uid,mode,status,grade,stage,state_json,started_at,last_activity_at,created_at)
      VALUES (?,?,?,'playing',?,?,?,?,?,?)`).run(runId, p.id, mode, grade, stage, JSON.stringify(state), now, now, now);
    return res.json({ ok: true, runId, mode, prompt: promptFor(mode, state, now) });
  });

  // Reading: finish reading phase -> questions (min read time enforced).
  router.post('/game/modes5/runs/:runId/advance', requireVerifiedUser(), (req: Modes5Request, res) => {
    const p = principalOf(req, res); if (!p) return;
    const now = nowFn();
    const loaded = loadRun(req, res, p, now); if (!loaded) return;
    const { run, state } = loaded;
    if (run.mode !== 'reading' || state.current?.phase !== 'read') return fail(res, 400, 'ไม่มีขั้นตอนอ่านในขณะนี้', 'INVALID_ACTION');
    const elapsed = now - Number(state.current.readStartedAt ?? now);
    if (elapsed < READING_MIN_SEC * 1000) {
      return fail(res, 409, `อ่านอย่างน้อย ${READING_MIN_SEC} วินาทีก่อนตอบคำถาม`, 'TOO_EARLY', { retryAfterMs: READING_MIN_SEC * 1000 - elapsed });
    }
    state.current.phase = 'question';
    state.promptStartedAt = now;
    saveRun(run, state, {}, now);
    return res.json({ ok: true, prompt: promptFor('reading', state, now) });
  });

  router.post('/game/modes5/runs/:runId/answer', requireVerifiedUser(), (req: Modes5Request, res) => {
    const p = principalOf(req, res); if (!p) return;
    const now = nowFn();
    if (rateLimited(p.id, 'modes5-action', 300, now)) return fail(res, 429, 'ส่งคำตอบถี่เกินไป', 'RATE_LIMITED');
    const loaded = loadRun(req, res, p, now); if (!loaded) return;
    const { run, state } = loaded;
    const mode = run.mode;
    if (run.status === 'finished' && run.summary_json) return res.json({ ok: true, finished: true, summary: JSON.parse(run.summary_json) });
    if (run.status !== 'playing' || !state.current) return fail(res, 409, 'รอบนี้จบไปแล้ว', 'RUN_NOT_PLAYING');
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (Number(body.index) !== state.index) return fail(res, 409, 'คำตอบซ้ำหรือข้ามข้อ', 'ANSWER_OUT_OF_ORDER');
    if (mode === 'reading' && state.current.phase === 'read') return fail(res, 409, 'ยังอยู่ในช่วงอ่าน', 'READING_NOT_READY');

    const perMs = MODES5_RULES[mode].perQuestionSec * 1000;
    const elapsed = now - state.promptStartedAt;
    const timeout = elapsed > perMs + GRACE_MS;
    const flagged = !timeout && elapsed < FLAG_MS;
    let correct = false, correctAnswerTh = '', explanationTh = '', partialScore = 0;

    if (mode === 'reading') {
      const q = (state.current.questions as Array<Record<string, unknown>>)[Number(state.current.qIndex ?? 0)];
      const choices = q.choices as string[];
      const choice = Number(body.choiceIndex);
      if (!Number.isInteger(choice) || choice < 0 || choice >= choices.length) return fail(res, 400, 'ตัวเลือกไม่ถูกต้อง', 'INVALID_CHOICE');
      correct = choice === Number(q.correctIndex);
      correctAnswerTh = choices[Number(q.correctIndex)];
      explanationTh = String(q.explanation ?? '');
    } else if (mode === 'fraction') {
      if (state.current.answerType === 'typed') {
        const parsed = parseFractionText(body.text);
        if (!parsed) return fail(res, 400, 'กรุณาตอบเป็นเศษส่วน เช่น 3/4', 'INVALID_TEXT');
        const ans = state.current.answer as [number, number];
        correct = parsed[0] === ans[0] && parsed[1] === ans[1];
      } else {
        const choices = state.current.choices as string[];
        const choice = Number(body.choiceIndex);
        if (!Number.isInteger(choice) || choice < 0 || choice >= choices.length) return fail(res, 400, 'ตัวเลือกไม่ถูกต้อง', 'INVALID_CHOICE');
        correct = choice === Number(state.current.correctIndex);
      }
      correctAnswerTh = String(state.current.correctAnswerTh ?? '');
      explanationTh = String(state.current.explanationTh ?? '');
    } else if (mode === 'history') {
      const order = body.order;
      const correctOrder = state.current.correctOrder as string[];
      if (!Array.isArray(order) || order.length !== correctOrder.length ||
          new Set(order).size !== order.length || order.some((id) => !correctOrder.includes(String(id)))) {
        return fail(res, 400, 'ลำดับเหตุการณ์ไม่ถูกต้อง', 'INVALID_ORDER');
      }
      const positions = order.filter((id, i) => String(id) === correctOrder[i]).length;
      correct = positions === correctOrder.length;
      partialScore = positions * 20;
      correctAnswerTh = (state.current.correctLabels as string[]).join(' → ');
      explanationTh = String(state.current.explanationTh ?? '');
    } else {
      const q = (state.readingQueue ?? [])[state.index];
      const choices = (q?.choices as string[]) ?? [];
      const choice = Number(body.choiceIndex);
      if (!Number.isInteger(choice) || choice < 0 || choice >= choices.length) return fail(res, 400, 'ตัวเลือกไม่ถูกต้อง', 'INVALID_CHOICE');
      correct = choice === Number(q.correctIndex);
      correctAnswerTh = choices[Number(q.correctIndex)];
      explanationTh = 'ตรวจคำตอบจากคลังข้อสอบหลักฝั่งเซิร์ฟเวอร์';
    }
    if (timeout || flagged) { correct = false; partialScore = 0; }

    state.answered += 1;
    if (flagged) state.flagged += 1;
    let points = 0;
    if (correct) {
      state.correct += 1; state.streak += 1;
      state.maxStreak = Math.max(state.maxStreak, state.streak);
      const speed = Math.max(0, Math.round(50 * (1 - Math.min(elapsed, perMs) / perMs)));
      points = 100 + speed + Math.min(50, (state.streak - 1) * 10);
    } else {
      state.streak = 0;
      points = partialScore;
    }
    state.score += points;
    state.index += 1;

    const result = { ok: true, correct, flagged, timeout, points, score: state.score,
      streak: state.streak, correctCount: state.correct, answered: state.answered,
      correctAnswerTh, explanationTh };
    if (state.answered >= MODES5_RULES[mode].rounds) {
      return res.json({ ...result, finished: true, summary: finalize(run, state, now, req) });
    }
    // Advance within reading passage or deal next.
    if (mode === 'reading') {
      const qIndex = Number(state.current.qIndex ?? 0) + 1;
      if (qIndex < 3) {
        state.current.qIndex = qIndex;
        state.promptStartedAt = now;
      } else if (!dealNext(p.id, mode, state, now)) {
        return res.json({ ...result, finished: true, summary: finalize(run, state, now, req) });
      }
    } else if (mode !== 'quest') {
      if (!dealNext(p.id, mode, state, now)) {
        return res.json({ ...result, finished: true, summary: finalize(run, state, now, req) });
      }
    } else {
      state.promptStartedAt = now;
    }
    saveRun(run, state, {}, now);
    return res.json({ ...result, finished: false, nextPrompt: promptFor(mode, state, now) });
  });

  router.post('/game/modes5/runs/:runId/abandon', requireVerifiedUser(), (req: Modes5Request, res) => {
    const p = principalOf(req, res); if (!p) return;
    const now = nowFn();
    const loaded = loadRun(req, res, p, now); if (!loaded) return;
    if (loaded.run.status === 'playing') saveRun(loaded.run, loaded.state, { status: 'abandoned', finishedAt: now }, now);
    return res.json({ ok: true });
  });
}
