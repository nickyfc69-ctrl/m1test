import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { firebaseAuth, firestoreDb } from './firebaseClient';
import { MATCH_DECKS } from './gameArenaEngine';
import { OFFLINE_PRACTICE_POOL } from '../data/offlinePracticePool';
import { SUBJECT_MAP } from '../types/exam';
import type { SubjectKey } from '../types/exam';

/**
 * คำถาม + สถิติสำหรับโหมด PvP ดวลเรียลไทม์ 1v1
 *
 * คำถามหลักมาจากเซิร์ฟเวอร์ POST /api/pvp/questions (คลังข้อสอบหลัก
 * protected_questions, ต้องล็อกอินและบัญชี ACTIVE) ถ้าเรียกไม่สำเร็จทุกกรณี
 * (ออฟไลน์ / เซิร์ฟเวอร์ล่ม / ข้อไม่พอ) จะ fallback ไปคลังเกมฝั่ง client เดิม
 * (MATCH_DECKS + OFFLINE_PRACTICE_POOL) เพื่อให้เล่นต่อได้เสมอ
 */

export type PvpSubject =
  | 'all'
  | 'math'
  | 'science'
  | 'english'
  | 'thai'
  | 'social'
  | 'aptitude';

export const PVP_SUBJECTS: Array<{ key: PvpSubject; label: string }> = [
  { key: 'all', label: 'ทุกวิชา' },
  { key: 'math', label: 'คณิตศาสตร์' },
  { key: 'science', label: 'วิทยาศาสตร์' },
  { key: 'english', label: 'ภาษาอังกฤษ' },
  { key: 'thai', label: 'ภาษาไทย' },
  { key: 'social', label: 'สังคมศึกษา' },
  { key: 'aptitude', label: 'ความถนัดและเหตุผล' },
];

export interface PvpQuestion {
  id: string;
  subject: string;
  question: string;
  choices: [string, string, string, string];
  correctIndex: number;
  explanation?: string;
}

export type PvpQuestionSource = 'server' | 'local';

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const DECK_SUBJECT: Record<string, SubjectKey> = {
  english_onet: 'english',
  math_formulas: 'math',
  science_facts: 'science',
};

/** คลังสำรองฝั่ง client เดิม (ย้ายมาจาก PvpBattleMode) แยกตามวิชาได้ */
function buildLocalPvpPool(): PvpQuestion[] {
  const questions: PvpQuestion[] = [];

  for (const q of OFFLINE_PRACTICE_POOL) {
    if (typeof q.correctIndex !== 'number') continue;
    if (!Array.isArray(q.choices) || q.choices.length !== 4) continue;
    questions.push({
      id: q.id,
      subject: q.subject,
      question: q.question,
      choices: q.choices as [string, string, string, string],
      correctIndex: q.correctIndex,
      explanation: q.explanation,
    });
  }

  for (const deck of MATCH_DECKS) {
    for (const pair of deck.pairs) {
      const distractors = shuffle(
        deck.pairs.filter((p) => p.id !== pair.id).map((p) => p.rightText)
      ).slice(0, 3);
      if (distractors.length < 3) continue;
      const choices = shuffle([pair.rightText, ...distractors]) as [
        string,
        string,
        string,
        string,
      ];
      questions.push({
        id: `pvp-${pair.id}`,
        subject: DECK_SUBJECT[deck.id] ?? deck.id,
        question:
          deck.id === 'english_onet'
            ? `คำว่า "${pair.leftText}" หมายถึงข้อใด`
            : `"${pair.leftText}" ตรงกับข้อใด`,
        choices,
        correctIndex: choices.indexOf(pair.rightText),
      });
    }
  }

  return questions;
}

function localFallbackQuestions(subject: PvpSubject, count: number): PvpQuestion[] {
  const pool = buildLocalPvpPool();
  if (subject === 'all') return shuffle(pool).slice(0, count);
  // วิชาที่คลังสำรองมีน้อย (เช่น ภาษาไทย/สังคม มีอย่างละ 1 ข้อ) ให้เติมวิชาอื่น
  // จนครบจำนวนที่ห้องต้องการ แทนที่จะสร้างห้องไม่ได้
  const preferred = shuffle(pool.filter((q) => q.subject === subject));
  const rest = shuffle(pool.filter((q) => q.subject !== subject));
  return [...preferred, ...rest].slice(0, count);
}

function isValidPvpQuestion(raw: unknown): raw is PvpQuestion {
  if (!raw || typeof raw !== 'object') return false;
  const q = raw as Record<string, unknown>;
  return (
    typeof q.id === 'string' &&
    q.id.length > 0 &&
    typeof q.subject === 'string' &&
    typeof q.question === 'string' &&
    q.question.trim().length > 0 &&
    Array.isArray(q.choices) &&
    q.choices.length === 4 &&
    q.choices.every((c) => typeof c === 'string' && c.trim().length > 0) &&
    typeof q.correctIndex === 'number' &&
    Number.isInteger(q.correctIndex) &&
    q.correctIndex >= 0 &&
    q.correctIndex <= 3
  );
}

/**
 * ขอคำถาม PvP จากคลังหลักบนเซิร์ฟเวอร์ ถ้าพลาดทุกกรณีใช้คลังสำรองในเครื่อง
 * คืน source เพื่อแสดง/บันทึกในเอกสารห้องว่าคำถามชุดนี้มาจากไหน
 */
export async function fetchPvpQuestions(
  subject: PvpSubject = 'all',
  count = 10
): Promise<{ questions: PvpQuestion[]; source: PvpQuestionSource }> {
  const safeCount = Math.max(1, Math.min(15, Math.floor(count) || 10));
  try {
    const user = firebaseAuth.currentUser;
    if (!user) throw new Error('PvP questions require a signed-in user');
    const idToken = await user.getIdToken();
    const res = await fetch('/api/pvp/questions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SmartM1Client',
        Authorization: `Bearer ${idToken}`,
      },
      credentials: 'include',
      body: JSON.stringify({ subject, count: safeCount }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      questions?: unknown;
    } | null;
    if (!res.ok || !data?.ok || !Array.isArray(data.questions)) {
      throw new Error(`PvP question request failed (${res.status})`);
    }
    const questions = data.questions.filter(isValidPvpQuestion).slice(0, safeCount);
    if (questions.length < safeCount) {
      throw new Error('Server returned fewer PvP questions than requested');
    }
    return { questions, source: 'server' };
  } catch {
    return { questions: localFallbackQuestions(subject, safeCount), source: 'local' };
  }
}

export function pvpSubjectLabel(subject: string | undefined | null): string {
  if (!subject) return 'ทุกวิชา';
  const known = PVP_SUBJECTS.find((s) => s.key === subject);
  if (known) return known.label;
  return SUBJECT_MAP[subject as SubjectKey]?.nameTh ?? subject;
}

/* ==================== สถิติ PvP + กระดานอันดับ (Firestore pvp_stats) ==================== */

export interface PvpLeaderboardEntry {
  uid: string;
  displayName: string;
  wins: number;
  losses: number;
  draws: number;
  matches: number;
  points: number;
}

/**
 * บันทึกผลแข่ง 1 แมตช์ลง pvp_stats/{uid} ของตัวเองแบบ transaction
 * (บวกสะสม wins/losses/draws/matches/points ไม่ทับของเดิม)
 * ถ้ายังไม่ล็อกอินจะไม่บันทึก (rules อนุญาตเฉพาะเจ้าของเอกสาร)
 */
export async function recordPvpStats(
  result: 'win' | 'loss' | 'draw',
  points: number,
  displayName: string
): Promise<void> {
  const uid = firebaseAuth.currentUser?.uid;
  if (!uid) return;
  const safePoints = Math.max(0, Math.floor(Number(points) || 0));
  const ref = doc(firestoreDb, 'pvp_stats', uid);
  await runTransaction(firestoreDb, async (tx) => {
    const snap = await tx.get(ref);
    const prev = snap.exists() ? (snap.data() as Record<string, unknown>) : {};
    const num = (key: string) =>
      typeof prev[key] === 'number' && Number.isFinite(prev[key] as number)
        ? (prev[key] as number)
        : 0;
    tx.set(
      ref,
      {
        uid,
        displayName: (displayName || 'ผู้เล่น').slice(0, 80),
        wins: num('wins') + (result === 'win' ? 1 : 0),
        losses: num('losses') + (result === 'loss' ? 1 : 0),
        draws: num('draws') + (result === 'draw' ? 1 : 0),
        matches: num('matches') + 1,
        points: num('points') + safePoints,
        ...(snap.exists() ? {} : { createdAt: serverTimestamp() }),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  });
}

/** กระดานอันดับ PvP เรียงแต้มรวมมากไปน้อย */
export async function fetchPvpLeaderboard(limitCount = 20): Promise<PvpLeaderboardEntry[]> {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limitCount) || 20));
  const q = query(
    collection(firestoreDb, 'pvp_stats'),
    orderBy('points', 'desc'),
    limit(safeLimit)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data() as Record<string, unknown>;
    const num = (key: string) =>
      typeof data[key] === 'number' && Number.isFinite(data[key] as number)
        ? (data[key] as number)
        : 0;
    return {
      uid: typeof data.uid === 'string' ? data.uid : d.id,
      displayName:
        typeof data.displayName === 'string' && data.displayName.trim()
          ? data.displayName
          : 'ผู้เล่น',
      wins: num('wins'),
      losses: num('losses'),
      draws: num('draws'),
      matches: num('matches'),
      points: num('points'),
    };
  });
}
