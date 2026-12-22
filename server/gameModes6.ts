/**
 * Modes6 (exam-useful only): ซ่อมจุดอ่อน (remedial), อ่านตารางกราฟ
 * (chart), เรขาคณิตภาพ (geometry), คำไทยสำนวน (idiom).
 * Server-authoritative like modes5: answers never leave server before
 * grading, per-run 40c/60xp, per-mode daily cap 120c, diminishing,
 * weekend x2 before caps, global 600/900, pretest/curfew/grade gate.
 * Weakness profile merges completed secure-exam attempts (subject/topic
 * from protected_questions) with remedial-run answers tracked in
 * game_weakness_stats. Historical main-bank game runs do not store
 * per-question subject, so they cannot be retro-attributed; remedial
 * answers going forward are tracked.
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
import { chartPoolForGrade } from './chartBank.ts';
import { idiomPoolForGrade } from './idiomBank.ts';

export interface Modes6Principal { id: string; email?: string; displayName?: string; role?: string; status?: string }
interface Modes6Request extends Request { verifiedPrincipal?: Modes6Principal }
export interface GameModes6Deps {
  db: DatabaseSync;
  requireVerifiedUser: (opts?: { bypassCache?: boolean }) => RequestHandler;
  logAudit: EconomyAuditFn;
  getClientIp: (req: Request) => string;
  nowFn?: () => number;
  rng?: () => number;
  checkGate?: (p: Modes6Principal, now: number) => { blocked: boolean; body?: unknown } | null;
}
export type Modes6Mode = 'remedial' | 'chart' | 'geometry' | 'idiom';
export const MODES6_RULES: Record<Modes6Mode, { labelTh: string; source: string; rounds: number; perQuestionSec: number }> = {
  remedial: { labelTh: 'ซ่อมจุดอ่อน', source: 'arena_remedial', rounds: 10, perQuestionSec: 40 },
  chart: { labelTh: 'อ่านตารางกราฟ', source: 'arena_chart', rounds: 10, perQuestionSec: 40 },
  geometry: { labelTh: 'เรขาคณิตภาพ', source: 'arena_geometry', rounds: 10, perQuestionSec: 40 },
  idiom: { labelTh: 'คำไทยสำนวน', source: 'arena_idiom', rounds: 10, perQuestionSec: 30 },
};
export const MODES6_DAILY_CAP = 120;
const FLAG_MS = 300, GRACE_MS = 2000, IDLE_MS = 30 * 60_000, KEEP_RECENT = 20;
export const SUBJECT_TH: Record<string, string> = {
  math: 'คณิตศาสตร์', science: 'วิทยาศาสตร์', english: 'ภาษาอังกฤษ',
  thai: 'ภาษาไทย', social: 'สังคมศึกษา', aptitude: 'ความถนัด',
};
const SUBJECTS = Object.keys(SUBJECT_TH);

export function ensureGameModes6Schema(db: DatabaseSync): void {
  ensureEconomySchema(db);
  ensureGameExpansionSchema(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS game_modes6_runs (
      id TEXT PRIMARY KEY, uid TEXT NOT NULL, mode TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'playing', grade TEXT,
      state_json TEXT NOT NULL, started_at INTEGER NOT NULL,
      last_activity_at INTEGER NOT NULL, finished_at INTEGER,
      summary_json TEXT, correct INTEGER NOT NULL DEFAULT 0,
      answered INTEGER NOT NULL DEFAULT 0, flagged INTEGER NOT NULL DEFAULT 0,
      score INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_modes6_runs_uid_mode_status ON game_modes6_runs (uid, mode, status);
    CREATE TABLE IF NOT EXISTS game_weakness_stats (
      uid TEXT NOT NULL, subject TEXT NOT NULL, topic TEXT NOT NULL DEFAULT '',
      correct INTEGER NOT NULL DEFAULT 0, wrong INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL, PRIMARY KEY (uid, subject, topic)
    );
  `);
  try {
    db.prepare(`DELETE FROM game_modes6_runs WHERE status != 'playing' AND COALESCE(finished_at,last_activity_at) < ?`)
      .run(Date.now() - 7 * 24 * 3600 * 1000);
  } catch { /* best effort */ }
}

type Rng = () => number;
function shuffled<T>(rng: Rng, arr: readonly T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
const tableExists = (db: DatabaseSync, name: string) =>
  !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name);

/* ============================ weakness profile ============================ */
export interface WeaknessRow { subject: string; subjectTh: string; topic: string; correct: number; wrong: number; attempts: number; accuracy: number }
export function weaknessProfile(db: DatabaseSync, uid: string) {
  ensureGameModes6Schema(db);
  const byKey = new Map<string, WeaknessRow>();
  const add = (subject: string, topic: string, correct: boolean) => {
    if (!SUBJECTS.includes(subject)) return;
    const key = `${subject}|${topic}`;
    const row = byKey.get(key) ?? { subject, subjectTh: SUBJECT_TH[subject], topic, correct: 0, wrong: 0, attempts: 0, accuracy: 0 };
    if (correct) row.correct++; else row.wrong++;
    row.attempts++; row.accuracy = row.attempts ? row.correct / row.attempts : 0;
    byKey.set(key, row);
  };
  for (const r of db.prepare('SELECT subject, topic, correct, wrong FROM game_weakness_stats WHERE uid=?').all(uid) as unknown as Array<{ subject: string; topic: string; correct: number; wrong: number }>) {
    for (let i = 0; i < r.correct; i++) add(r.subject, r.topic, true);
    for (let i = 0; i < r.wrong; i++) add(r.subject, r.topic, false);
  }
  // Completed secure exams: attempts_json {qid:{isCorrect}} joined to bank.
  if (tableExists(db, 'secure_exam_sessions') && tableExists(db, 'protected_questions')) {
    try {
      const meta = new Map<string, { subject: string; topic: string }>();
      for (const q of db.prepare('SELECT id, subject, COALESCE(topic,\'\') AS topic FROM protected_questions').all() as unknown as Array<{ id: string; subject: string; topic: string }>) {
        meta.set(q.id, { subject: q.subject, topic: q.topic ?? '' });
      }
      const sessions = db.prepare(
        "SELECT attempts_json FROM secure_exam_sessions WHERE owner_user_id=? AND status='completed' ORDER BY completed_at DESC LIMIT 50"
      ).all(uid) as unknown as Array<{ attempts_json: string }>;
      for (const s of sessions) {
        let attempts: Record<string, { isCorrect?: boolean | null }> = {};
        try { attempts = JSON.parse(s.attempts_json); } catch { continue; }
        for (const [qid, att] of Object.entries(attempts)) {
          if (att?.isCorrect === null || att?.isCorrect === undefined) continue;
          const m = meta.get(qid); if (!m) continue;
          add(m.subject, m.topic, !!att.isCorrect);
        }
      }
    } catch { /* optional legacy shape */ }
  }
  const topics = [...byKey.values()].sort((a, b) => a.accuracy - b.accuracy || b.attempts - a.attempts);
  const bySubject = new Map<string, WeaknessRow>();
  for (const t of topics) {
    const row = bySubject.get(t.subject) ?? { subject: t.subject, subjectTh: t.subjectTh, topic: '', correct: 0, wrong: 0, attempts: 0, accuracy: 0 };
    row.correct += t.correct; row.wrong += t.wrong; row.attempts += t.attempts;
    row.accuracy = row.attempts ? row.correct / row.attempts : 0;
    bySubject.set(t.subject, row);
  }
  const subjects = SUBJECTS.map((s) => bySubject.get(s) ?? { subject: s, subjectTh: SUBJECT_TH[s], topic: '', correct: 0, wrong: 0, attempts: 0, accuracy: 0 })
    .sort((a, b) => (a.attempts === 0 ? 1 : 0) - (b.attempts === 0 ? 1 : 0) || a.accuracy - b.accuracy || b.attempts - a.attempts);
  return { subjects, weakestTopics: topics.filter((t) => t.attempts >= 2).slice(0, 8), hasData: topics.length > 0 };
}
export function recordWeaknessAnswer(db: DatabaseSync, uid: string, subject: string, topic: string, correct: boolean, now: number) {
  ensureGameModes6Schema(db);
  db.prepare(`INSERT INTO game_weakness_stats (uid,subject,topic,correct,wrong,updated_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(uid,subject,topic) DO UPDATE SET correct=correct+excluded.correct, wrong=wrong+excluded.wrong, updated_at=excluded.updated_at`)
    .run(uid, subject, topic ?? '', correct ? 1 : 0, correct ? 0 : 1, now);
}

/* ============================ geometry generator ============================ */
export function buildGeometryQuestion(index: number, grade: GradeLevel, rng: Rng = Math.random) {
  const kinds = ['angle', 'perimeter', 'area', 'symmetry', 'net', 'coordinate'] as const;
  const kind = kinds[index % kinds.length];
  const ri = (min: number, max: number) => min + Math.floor(rng() * (max - min + 1));
  const scale = grade === 'P4' ? 1 : grade === 'P5' ? 2 : 3;
  let questionTh = '', answer = 0, unit = '', explanationTh = '';
  let visual: Record<string, unknown> = { kind };
  if (kind === 'angle') {
    const total = index % 12 < 6 ? 90 : 180;
    const a = ri(15, total - 15); answer = total - a; unit = 'องศา';
    questionTh = total === 90
      ? `มุมสองมุมรวมกันเป็นมุมฉาก มุมหนึ่ง ${a} องศา อีกมุมหนึ่งกี่องศา`
      : `มุมบนเส้นตรงสองมุมรวมกัน 180 องศา มุมหนึ่ง ${a} องศา อีกมุมหนึ่งกี่องศา`;
    explanationTh = `${total} − ${a} = ${answer} องศา`;
    visual = { kind, angleA: a, total };
  } else if (kind === 'perimeter') {
    const w = ri(3, 6 * scale), h = ri(3, 5 * scale); answer = 2 * (w + h); unit = 'ซม.';
    questionTh = `สี่เหลี่ยมผืนผ้ากว้าง ${w} ซม. ยาว ${h} ซม. เส้นรอบรูปยาวกี่เซนติเมตร`;
    explanationTh = `เส้นรอบรูป = 2 × (${w} + ${h}) = ${answer} ซม.`;
    visual = { kind, shape: 'rectangle', w, h };
  } else if (kind === 'area') {
    if (index % 12 < 6) {
      const w = ri(3, 7 * scale), h = ri(3, 6 * scale); answer = w * h; unit = 'ตร.ซม.';
      questionTh = `สี่เหลี่ยมผืนผ้ากว้าง ${w} ซม. ยาว ${h} ซม. พื้นที่กี่ตารางเซนติเมตร`;
      explanationTh = `พื้นที่ = กว้าง × ยาว = ${w} × ${h} = ${answer} ตร.ซม.`;
      visual = { kind, shape: 'rectangle', w, h };
    } else {
      const base = ri(2, 6) * 2, h = ri(3, 6 * scale); answer = (base * h) / 2; unit = 'ตร.ซม.';
      questionTh = `สามเหลี่ยมฐาน ${base} ซม. สูง ${h} ซม. พื้นที่กี่ตารางเซนติเมตร`;
      explanationTh = `พื้นที่สามเหลี่ยม = ½ × ฐาน × สูง = ½ × ${base} × ${h} = ${answer} ตร.ซม.`;
      visual = { kind, shape: 'triangle', w: base, h };
    }
  } else if (kind === 'symmetry') {
    const shapes = [
      { name: 'สี่เหลี่ยมจัตุรัส', lines: 4 }, { name: 'สี่เหลี่ยมผืนผ้า (ไม่จัตุรัส)', lines: 2 },
      { name: 'สามเหลี่ยมด้านเท่า', lines: 3 }, { name: 'สามเหลี่ยมหน้าจั่ว', lines: 1 },
      { name: 'ห้าเหลี่ยมด้านเท่ามุมเท่า', lines: 5 }, { name: 'หกเหลี่ยมด้านเท่ามุมเท่า', lines: 6 },
    ];
    const s = shapes[ri(0, shapes.length - 1)]; answer = s.lines; unit = 'เส้น';
    questionTh = `${s.name} มีแกนสมมาตรกี่เส้น`;
    explanationTh = `${s.name} พับทับกันสนิทได้ ${answer} แนว จึงมีแกนสมมาตร ${answer} เส้น`;
    visual = { kind, shapeName: s.name, sides: s.lines === 1 ? 3 : s.lines === 2 ? 4 : s.lines };
  } else if (kind === 'net') {
    const solids = [
      { name: 'ลูกบาศก์', faces: 6 }, { name: 'ปริซึมสามเหลี่ยม', faces: 5 },
      { name: 'พีระมิดฐานสี่เหลี่ยม', faces: 5 }, { name: 'ปริซึมห้าเหลี่ยม', faces: 7 },
    ];
    const s = solids[ri(0, solids.length - 1)]; answer = s.faces; unit = 'หน้า';
    questionTh = `รูปคลี่ของ${s.name} ประกอบด้วยรูปแบนทั้งหมดกี่หน้า`;
    explanationTh = `${s.name} มีหน้าทั้งหมด ${answer} หน้า รูปคลี่จึงมี ${answer} ชิ้น`;
    visual = { kind, shapeName: s.name, faces: s.faces };
  } else {
    const x = ri(-6, 6) || 3, y = ri(-6, 6) || -2;
    const askX = index % 2 === 0; answer = askX ? x : y; unit = '';
    questionTh = `จุด A อยู่ที่พิกัด (${x}, ${y}) ค่า${askX ? 'x (แนวนอน)' : 'y (แนวตั้ง)'} ของจุด A คือเท่าใด`;
    explanationTh = `พิกัดเขียนเป็น (x, y) ดังนั้น x = ${x} และ y = ${y}`;
    visual = { kind, x, y };
  }
  const typed = index % 2 === 1;
  let choices: string[] = [], correctIndex = -1;
  if (!typed) {
    const set = new Set<number>([answer]);
    while (set.size < 4) set.add(answer + ri(-10, 10) || answer + 3);
    const nums = shuffled(rng, [...set]);
    choices = nums.map((n) => unit ? `${n} ${unit}` : String(n));
    correctIndex = nums.indexOf(answer);
  }
  return {
    kind, answerType: typed ? 'typed' as const : 'choice' as const,
    questionTh, visual, choices, correctIndex, typedAnswer: answer,
    correctAnswerTh: unit ? `${answer} ${unit}` : String(answer), explanationTh,
  };
}
export function parseTypedNumber(text: unknown): number | null {
  const s = String(text ?? '').trim().replace(/[๐-๙]/g, (c) => String('๐๑๒๓๔๕๖๗๘๙'.indexOf(c)))
    .replace(/,/g, '').replace(/(องศา|ตร\.ซม\.|ซม\.|เส้น|หน้า|หน่วย)/g, '').trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/* ============================ run engine ============================ */
interface QueueItem {
  id: string; questionTh: string; choices: string[]; correctIndex: number;
  answerType: 'choice' | 'typed'; typedAnswer?: number;
  correctAnswerTh: string; explanationTh: string;
  subject?: string; topic?: string; visual?: Record<string, unknown>;
  chart?: Record<string, unknown>; idiom?: string;
}
interface State {
  score: number; streak: number; maxStreak: number; correct: number; answered: number;
  flagged: number; index: number; grade: GradeLevel; promptStartedAt: number;
  queue: QueueItem[]; targetedSubjects?: string[];
  beforeAccuracy?: Record<string, number>; runBySubject?: Record<string, { correct: number; answered: number }>;
}
interface RunRow {
  id: string; uid: string; mode: Modes6Mode; status: string; grade: string | null;
  state_json: string; started_at: number; last_activity_at: number;
  finished_at: number | null; summary_json: string | null;
}

export function registerGameModes6Routes(router: Router, deps: GameModes6Deps): void {
  const { db, requireVerifiedUser, logAudit, getClientIp } = deps;
  const nowFn = deps.nowFn ?? (() => Date.now());
  const rng = deps.rng ?? Math.random;
  ensureGameModes6Schema(db);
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
  const principalOf = (req: Modes6Request, res: Res): Modes6Principal | null => {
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

  const buildQueue = (uid: string, mode: Modes6Mode, grade: GradeLevel, now: number): { queue: QueueItem[]; extra: Partial<State> } | null => {
    const rounds = MODES6_RULES[mode].rounds;
    if (mode === 'chart') {
      const pool = chartPoolForGrade(grade);
      if (pool.length < rounds) return null;
      const ids = pickUnseenIds(uid, 'chart_reading', pool.map((q) => q.id), rounds, now);
      return { queue: ids.map((id) => { const q = pool.find((x) => x.id === id)!; return {
        id: q.id, questionTh: q.questionTh, choices: q.choices, correctIndex: q.correctIndex,
        answerType: 'choice', correctAnswerTh: q.choices[q.correctIndex], explanationTh: q.explanationTh,
        subject: q.subject, chart: q.chart as unknown as Record<string, unknown>,
      }; }), extra: {} };
    }
    if (mode === 'idiom') {
      const pool = idiomPoolForGrade(grade);
      if (pool.length < rounds) return null;
      const ids = pickUnseenIds(uid, 'thai_idiom', pool.map((q) => q.id), rounds, now);
      return { queue: ids.map((id) => { const q = pool.find((x) => x.id === id)!; return {
        id: q.id, questionTh: q.questionTh, choices: q.choices, correctIndex: q.correctIndex,
        answerType: 'choice', correctAnswerTh: q.choices[q.correctIndex], explanationTh: q.explanationTh,
        subject: 'thai', idiom: q.idiom,
      }; }), extra: {} };
    }
    if (mode === 'geometry') {
      return { queue: Array.from({ length: rounds }, (_, i) => { const q = buildGeometryQuestion(i, grade, rng); return {
        id: `geo-${i}`, questionTh: q.questionTh, choices: q.choices, correctIndex: q.correctIndex,
        answerType: q.answerType, typedAnswer: q.typedAnswer, correctAnswerTh: q.correctAnswerTh,
        explanationTh: q.explanationTh, subject: 'math', visual: q.visual,
      }; }), extra: {} };
    }
    // remedial: weakest subjects/topics from profile, main bank questions
    if (!tableExists(db, 'protected_questions')) return null;
    const profile = weaknessProfile(db, uid);
    const withData = profile.subjects.filter((s) => s.attempts >= 3);
    const targeted = (withData.length ? withData.slice(0, 2) : profile.subjects.slice(0, 3)).map((s) => s.subject);
    const weakTopics = profile.weakestTopics.map((t) => `${t.subject}|${t.topic}`);
    const rows = db.prepare(
      `SELECT id, subject, COALESCE(topic,'') AS topic, question_text, choices_json, correct_index, COALESCE(explanation,'') AS explanation
       FROM protected_questions
       WHERE active=1 AND qc_status!='REJECTED' AND question_type='mcq' AND subject IN (${targeted.map(() => '?').join(',')})
       ORDER BY RANDOM() LIMIT 400`
    ).all(...targeted) as unknown as Array<{ id: string; subject: string; topic: string; question_text: string; choices_json: string; correct_index: number; explanation: string }>;
    const valid: QueueItem[] = [];
    const seenIds = new Set<string>();
    const sorted = [...rows].sort((a, b) =>
      (weakTopics.includes(`${b.subject}|${b.topic}`) ? 1 : 0) - (weakTopics.includes(`${a.subject}|${a.topic}`) ? 1 : 0));
    // Round-robin across targeted subjects for balance.
    const buckets = targeted.map((s) => sorted.filter((r) => r.subject === s));
    let guard = 0;
    while (valid.length < rounds && guard++ < 1000) {
      let progressed = false;
      for (const bucket of buckets) {
        const r = bucket.shift();
        if (!r) continue;
        progressed = true;
        if (seenIds.has(r.id)) continue;
        let choices: unknown; try { choices = JSON.parse(r.choices_json); } catch { continue; }
        if (!r.question_text?.trim() || /บทความ|passage|ข้อความต่อไปนี้/i.test(r.question_text)) continue;
        if (!Array.isArray(choices) || choices.length !== 4 || choices.some((c) => typeof c !== 'string' || !c.trim())) continue;
        if (!Number.isInteger(r.correct_index) || r.correct_index < 0 || r.correct_index > 3) continue;
        seenIds.add(r.id);
        valid.push({
          id: r.id, questionTh: r.question_text.trim(), choices: choices as string[],
          correctIndex: r.correct_index, answerType: 'choice',
          correctAnswerTh: (choices as string[])[r.correct_index],
          explanationTh: r.explanation?.trim() || 'ทบทวนวิธีคิดจากเฉลยข้อที่ถูกต้อง',
          subject: r.subject, topic: r.topic,
        });
        if (valid.length >= rounds) break;
      }
      if (!progressed) break;
    }
    if (valid.length < rounds) return null;
    const beforeAccuracy: Record<string, number> = {};
    for (const s of profile.subjects) beforeAccuracy[s.subject] = Math.round(s.accuracy * 100);
    return { queue: shuffled(rng, valid), extra: { targetedSubjects: targeted, beforeAccuracy, runBySubject: {} } };
  };

  const promptFor = (mode: Modes6Mode, state: State, now: number) => {
    const q = state.queue[state.index];
    const rules = MODES6_RULES[mode];
    return {
      index: state.index, totalRounds: rules.rounds, score: state.score,
      streak: state.streak, correct: state.correct, answered: state.answered,
      perQuestionSec: rules.perQuestionSec,
      timeLeftSec: Math.max(0, Math.ceil(rules.perQuestionSec - (now - state.promptStartedAt) / 1000)),
      item: q ? {
        questionTh: q.questionTh, choices: q.choices, answerType: q.answerType,
        subjectTh: q.subject ? SUBJECT_TH[q.subject] ?? q.subject : undefined,
        topic: q.topic || undefined, visual: q.visual, chart: q.chart, idiom: q.idiom,
      } : null,
      targetedSubjectsTh: state.targetedSubjects?.map((s) => SUBJECT_TH[s] ?? s),
    };
  };

  const saveRun = (run: RunRow, state: State, patch: { status?: string; finishedAt?: number; summary?: Record<string, unknown> } = {}, now: number): RunRow => {
    const next = { ...run, status: patch.status ?? run.status, state_json: JSON.stringify(state), last_activity_at: now,
      finished_at: patch.finishedAt ?? run.finished_at,
      summary_json: patch.summary ? JSON.stringify(patch.summary) : run.summary_json };
    db.prepare(`UPDATE game_modes6_runs SET status=?,state_json=?,last_activity_at=?,finished_at=?,summary_json=?,correct=?,answered=?,flagged=?,score=? WHERE id=?`)
      .run(next.status, next.state_json, now, next.finished_at, next.summary_json, state.correct, state.answered, state.flagged, state.score, run.id);
    return next;
  };
  const loadRun = (req: Modes6Request, res: Res, p: Modes6Principal, now: number) => {
    const run = db.prepare('SELECT * FROM game_modes6_runs WHERE id=?').get(String(req.params.runId ?? '')) as unknown as RunRow | undefined;
    if (!run || run.uid !== p.id) { fail(res, 404, 'ไม่พบรอบการเล่นนี้', 'RUN_NOT_FOUND'); return null; }
    const state = JSON.parse(run.state_json) as State;
    if (run.status === 'playing' && now - run.last_activity_at > IDLE_MS) {
      saveRun(run, state, { status: 'abandoned', finishedAt: now }, now);
      fail(res, 409, 'รอบนี้หมดอายุเพราะไม่มีการเคลื่อนไหวนานเกิน 30 นาที', 'RUN_EXPIRED');
      return null;
    }
    return { run, state };
  };

  const finalize = (run: RunRow, state: State, now: number, req: Modes6Request) => {
    if (run.status === 'finished' && run.summary_json) return JSON.parse(run.summary_json);
    const mode = run.mode, rules = MODES6_RULES[mode];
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
      const remaining = Math.max(0, MODES6_DAILY_CAP - Math.max(0, Number(agg.coins_today) || 0));
      const trimmed = coinsReq > remaining;
      if (trimmed) coinsReq = remaining;
      const grant = grantEconomyReward(db, {
        uid: run.uid, coins: coinsReq, xp: dim.xp, source: rules.source,
        idempotencyKey: `modes6:${run.id}`,
        meta: { runId: run.id, mode, correct: state.correct, answered: state.answered, score: state.score, weekendMultiplier },
        now, audit: logAudit, actorRole: req.verifiedPrincipal?.role ?? null, ipAddress: getClientIp(req),
      });
      coinsGranted = grant.grantedCoins; xpGranted = grant.grantedXp; wallet = grant.wallet;
      notes.push(`ได้รับ ${coinsGranted} เหรียญ + ${xpGranted} XP`);
      if (weekendMultiplier > 1) notes.push('กิจกรรมสุดสัปดาห์ เหรียญ ×2 (ยังติดเพดานรายโหมดและเพดานรวม)');
      if (dim.tier === 'half') notes.push(`รอบที่ ${dim.runNumber} ของโหมดนี้วันนี้ รางวัลลดลงครึ่งหนึ่ง`);
      else if (dim.tier === 'flat') notes.push(`รอบที่ ${dim.runNumber} ของโหมดนี้วันนี้ รางวัลคงที่ 8 เหรียญ / 12 XP`);
      if (trimmed) notes.push(`เหรียญจากโหมดนี้วันนี้ถึงเพดาน ${MODES6_DAILY_CAP} เหรียญ/วันแล้ว`);
      if (coinsGranted < coinsReq || xpGranted < dim.xp) notes.push('เหรียญ/XP รวมวันนี้ถึงเพดานรวม 600 เหรียญ / 900 XP ต่อวันแล้ว');
    }
    let improvement: Array<Record<string, unknown>> | undefined;
    if (mode === 'remedial') {
      const after = weaknessProfile(db, run.uid);
      improvement = (state.targetedSubjects ?? []).map((s) => {
        const runStat = state.runBySubject?.[s] ?? { correct: 0, answered: 0 };
        const afterRow = after.subjects.find((x) => x.subject === s);
        return {
          subject: s, subjectTh: SUBJECT_TH[s] ?? s,
          beforeAccuracyPct: state.beforeAccuracy?.[s] ?? 0,
          runAccuracyPct: runStat.answered ? Math.round((runStat.correct / runStat.answered) * 100) : 0,
          runCorrect: runStat.correct, runAnswered: runStat.answered,
          afterAccuracyPct: afterRow ? Math.round(afterRow.accuracy * 100) : 0,
        };
      });
    }
    const summary: Record<string, unknown> = {
      runId: run.id, mode, correct: state.correct, answered: state.answered,
      totalRounds: rules.rounds, score: state.score, maxStreak: state.maxStreak,
      coinsGranted, xpGranted, eligible: computed.eligible,
      rewardNoteTh: notes.join(' · '), weekendMultiplier, wallet, durationSec,
      flagged: state.flagged, improvement,
    };
    saveRun(run, state, { status: 'finished', finishedAt: now, summary }, now);
    try {
      recordGameEvent(db, {
        uid: run.uid, eventId: `modes6:${run.id}`, mode: mode as never,
        correct: state.correct, answered: state.answered, score: state.score,
        win: state.correct >= 7, eligible: computed.eligible,
        displayName: req.verifiedPrincipal?.displayName ?? null,
        meta: { runId: run.id }, now,
        audit: logAudit, actorRole: req.verifiedPrincipal?.role ?? null, ipAddress: getClientIp(req),
      });
    } catch (err) { console.error('[game-modes6] event failed', run.id, err); }
    logAudit({ actorUserId: run.uid, actorRole: req.verifiedPrincipal?.role ?? null,
      eventType: 'MODES6_RUN_FINISHED', targetId: run.id, status: 'SUCCESS', ipAddress: getClientIp(req),
      detail: `Modes6 ${mode} correct=${state.correct}/${state.answered} granted=${coinsGranted}c/${xpGranted}xp` });
    return summary;
  };

  router.get('/game/weakness/profile', requireVerifiedUser(), (req: Modes6Request, res) => {
    const p = principalOf(req, res); if (!p) return;
    return res.json({ ok: true, ...weaknessProfile(db, p.id) });
  });

  router.post('/game/modes6/runs', requireVerifiedUser(), (req: Modes6Request, res) => {
    const p = principalOf(req, res); if (!p) return;
    const modeRaw = String((req.body ?? {}).mode ?? '');
    if (!['remedial', 'chart', 'geometry', 'idiom'].includes(modeRaw)) return fail(res, 400, 'โหมดเกมไม่ถูกต้อง', 'INVALID_MODE');
    const mode = modeRaw as Modes6Mode;
    const now = nowFn();
    if (deps.checkGate) {
      const gate = deps.checkGate(p, now);
      if (gate?.blocked) return res.status(403).json(gate.body ?? { ok: false, error: 'ยังเริ่มเล่นไม่ได้', code: 'GATE_BLOCKED' });
    }
    if (rateLimited(p.id, 'modes6-start', 30, now)) return fail(res, 429, 'เริ่มรอบถี่เกินไป', 'RATE_LIMITED');
    const grade: GradeLevel = getGradePlanStatus(db, p.id, now).grade ?? 'P6';
    const built = buildQueue(p.id, mode, grade, now);
    if (!built) return fail(res, 503, 'คลังคำถามไม่พร้อมใช้งาน', 'POOL_UNAVAILABLE');
    const state: State = {
      score: 0, streak: 0, maxStreak: 0, correct: 0, answered: 0, flagged: 0,
      index: 0, grade, promptStartedAt: now, queue: built.queue, ...built.extra,
    };
    db.prepare(`UPDATE game_modes6_runs SET status='abandoned', finished_at=? WHERE uid=? AND mode=? AND status='playing'`).run(now, p.id, mode);
    const runId = `modes6_${crypto.randomUUID()}`;
    db.prepare(`INSERT INTO game_modes6_runs (id,uid,mode,status,grade,state_json,started_at,last_activity_at,created_at)
      VALUES (?,?,?,'playing',?,?,?,?,?)`).run(runId, p.id, mode, grade, JSON.stringify(state), now, now, now);
    return res.json({ ok: true, runId, mode, prompt: promptFor(mode, state, now) });
  });

  router.post('/game/modes6/runs/:runId/answer', requireVerifiedUser(), (req: Modes6Request, res) => {
    const p = principalOf(req, res); if (!p) return;
    const now = nowFn();
    if (rateLimited(p.id, 'modes6-action', 300, now)) return fail(res, 429, 'ส่งคำตอบถี่เกินไป', 'RATE_LIMITED');
    const loaded = loadRun(req, res, p, now); if (!loaded) return;
    const { run, state } = loaded;
    const mode = run.mode;
    if (run.status === 'finished' && run.summary_json) return res.json({ ok: true, finished: true, summary: JSON.parse(run.summary_json) });
    if (run.status !== 'playing') return fail(res, 409, 'รอบนี้จบไปแล้ว', 'RUN_NOT_PLAYING');
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (Number(body.index) !== state.index) return fail(res, 409, 'คำตอบซ้ำหรือข้ามข้อ', 'ANSWER_OUT_OF_ORDER');
    const q = state.queue[state.index];
    if (!q) return fail(res, 409, 'ไม่พบคำถามปัจจุบัน', 'NO_QUESTION');
    const perMs = MODES6_RULES[mode].perQuestionSec * 1000;
    const elapsed = now - state.promptStartedAt;
    const timeout = elapsed > perMs + GRACE_MS;
    const flagged = !timeout && elapsed < FLAG_MS;
    let correct = false;
    if (q.answerType === 'typed') {
      const parsed = parseTypedNumber(body.text);
      if (parsed === null) return fail(res, 400, 'กรุณาตอบเป็นตัวเลข', 'INVALID_TEXT');
      correct = parsed === q.typedAnswer;
    } else {
      const choice = Number(body.choiceIndex);
      if (!Number.isInteger(choice) || choice < 0 || choice >= q.choices.length) return fail(res, 400, 'ตัวเลือกไม่ถูกต้อง', 'INVALID_CHOICE');
      correct = choice === q.correctIndex;
    }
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
    if (mode === 'remedial' && q.subject) {
      recordWeaknessAnswer(db, p.id, q.subject, q.topic ?? '', correct, now);
      state.runBySubject = state.runBySubject ?? {};
      const s = state.runBySubject[q.subject] ?? { correct: 0, answered: 0 };
      s.answered++; if (correct) s.correct++;
      state.runBySubject[q.subject] = s;
    }
    state.index += 1;
    const result = { ok: true, correct, flagged, timeout, points, score: state.score,
      streak: state.streak, correctCount: state.correct, answered: state.answered,
      correctAnswerTh: q.correctAnswerTh, explanationTh: q.explanationTh };
    if (state.answered >= MODES6_RULES[mode].rounds || state.index >= state.queue.length) {
      return res.json({ ...result, finished: true, summary: finalize(run, state, now, req) });
    }
    state.promptStartedAt = now;
    saveRun(run, state, {}, now);
    return res.json({ ...result, finished: false, nextPrompt: promptFor(mode, state, now) });
  });

  router.post('/game/modes6/runs/:runId/abandon', requireVerifiedUser(), (req: Modes6Request, res) => {
    const p = principalOf(req, res); if (!p) return;
    const now = nowFn();
    const loaded = loadRun(req, res, p, now); if (!loaded) return;
    if (loaded.run.status === 'playing') saveRun(loaded.run, loaded.state, { status: 'abandoned', finishedAt: now }, now);
    return res.json({ ok: true });
  });
}
