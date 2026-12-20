import { firebaseAuth } from './firebaseClient';
import { SUBJECT_MAP } from '../types/exam';
import type { SubjectKey } from '../types/exam';

/**
 * Server-authoritative PvP match API client (anti-cheat)
 *
 * คำถาม เฉลย คะแนน เวลา และสถิติทั้งหมดอยู่บนเซิร์ฟเวอร์เท่านั้น
 * client ไม่เคยได้รับเฉลยล่วงหน้า (currentQuestion ไม่มีเฉลย) จะรู้ผล
 * ก็ต่อเมื่อเซิร์ฟเวอร์ตอบกลับหลังส่งคำตอบแล้วเท่านั้น
 * ไม่มี fallback ไปคลังคำถามในเครื่อง และไม่มีการบันทึกสถิติจากฝั่ง client
 * (สถิติ/กระดานอันดับเซิร์ฟเวอร์เป็นผู้บันทึกและคำนวณเอง)
 *
 * ทุก endpoint ใช้ Firebase ID token (Bearer) + X-Requested-With
 * เหมือน fetch คำถาม PvP เดิม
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

export function pvpSubjectLabel(subject: string | undefined | null): string {
  if (!subject) return 'ทุกวิชา';
  const known = PVP_SUBJECTS.find((s) => s.key === subject);
  if (known) return known.label;
  return SUBJECT_MAP[subject as SubjectKey]?.nameTh ?? subject;
}

/* ============================ ประเภทข้อมูลตาม contract ============================ */

export type PvpMatchMode = '1v1' | 'tournament' | '2v2' | 'ai';
export type PvpMatchStatus = 'waiting' | 'playing' | 'finished';
export type PvpPowerupType = 'fifty' | 'time';

/** เวลาจากเซิร์ฟเวอร์: epoch มิลลิวินาที หรือ ISO string (รองรับทั้งสองแบบ) */
export type ServerTime = number | string | null;

export interface PvpRosterEntry {
  uid: string;
  displayName: string;
  team?: string;
}

export interface CreateMatchInput {
  mode: PvpMatchMode;
  roomCode?: string;
  subject: PvpSubject | string;
  displayName: string;
  botLevel?: string;
  roster?: PvpRosterEntry[];
}

export interface PvpCurrentQuestion {
  index: number;
  id: string;
  subject: string;
  question: string;
  choices: string[];
}

export interface PvpMatchMe {
  uid: string;
  displayName: string;
  team: string | null;
  score: number;
  correctCount: number;
  currentIndex: number;
  finished: boolean;
  left: boolean;
  deadlineAt: ServerTime;
  fiftyUsed: boolean;
  timeUsed: boolean;
  flaggedCount: number;
}

export interface PvpMatchPlayer {
  uid: string;
  displayName: string;
  team: string | null;
  isBot: boolean;
  score: number;
  correctCount: number;
  currentIndex: number;
  finished: boolean;
  left: boolean;
}

export interface PvpMatchTeam {
  team: string;
  score: number;
  correctCount: number;
}

export interface PvpMatchRanking {
  uid: string;
  displayName: string;
  team: string | null;
  score: number;
  correctCount: number;
  rank: number;
}

export interface PvpMatchResult {
  rankings: PvpMatchRanking[];
  winnerUids: string[];
  winningTeam: string | null;
}

export interface PvpMatchState {
  matchId: string;
  mode: PvpMatchMode;
  roomCode: string | null;
  subject: string;
  status: PvpMatchStatus;
  hostUid: string;
  serverNow: ServerTime;
  startedAt: ServerTime;
  questionCount: number;
  perQuestionSec: number;
  me: PvpMatchMe;
  currentQuestion: PvpCurrentQuestion | null;
  players: PvpMatchPlayer[];
  teams: PvpMatchTeam[];
  result: PvpMatchResult | null;
}

export interface CreateMatchResult {
  matchId: string;
  state: PvpMatchState;
}

export interface SubmitAnswerResult {
  correct: boolean;
  /** เฉลยที่เซิร์ฟเวอร์เปิดเผยหลังตอบข้อนั้นแล้วเท่านั้น */
  correctIndex: number;
  explanation: string | null;
  pointsAwarded: number;
  timedOut: boolean;
  flagged: boolean;
  state: PvpMatchState;
}

export interface UsePowerupResult {
  eliminated?: number[];
  deadlineAt: ServerTime;
  state: PvpMatchState;
}

export interface PvpLeaderboardEntry {
  uid: string;
  displayName: string;
  wins: number;
  losses: number;
  draws: number;
  matches: number;
  points: number;
}

/** แปลงเวลาจากเซิร์ฟเวอร์เป็น epoch มิลลิวินาที (null ถ้าแปลงไม่ได้) */
export function serverTimeToMillis(value: ServerTime | undefined): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    // กันกรณีเซิร์ฟเวอร์ส่งเป็นวินาที
    return value > 0 && value < 1e11 ? value * 1000 : value;
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

/* ============================ ตัวเรียก API ============================ */

interface ApiErrorBody {
  ok?: boolean;
  error?: string | { message?: string; code?: string };
  message?: string;
}

function thaiErrorMessage(status: number, body: ApiErrorBody | null): string {
  const raw =
    typeof body?.error === 'string'
      ? body.error
      : body?.error?.message || body?.message || '';
  if (raw.trim()) return raw.trim();
  if (status === 401 || status === 403) {
    return 'เซสชันหมดอายุหรือบัญชีไม่มีสิทธิ์เล่นโหมดนี้ กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง';
  }
  if (status === 404) return 'ไม่พบแมตช์นี้บนเซิร์ฟเวอร์ อาจถูกปิดไปแล้ว';
  if (status === 409) return 'สถานะแมตช์เปลี่ยนไปแล้ว กรุณารอสักครู่แล้วลองใหม่';
  if (status === 429) return 'เรียกใช้ถี่เกินไป กรุณารอสักครู่แล้วลองใหม่';
  return 'เชื่อมต่อเซิร์ฟเวอร์เกมไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่';
}

async function pvpApi<T>(
  path: string,
  init: { method: 'GET' | 'POST'; body?: unknown }
): Promise<T> {
  const user = firebaseAuth.currentUser;
  if (!user) {
    throw new Error('โหมดแข่งต้องเข้าสู่ระบบก่อน กรุณาเข้าสู่ระบบแล้วลองอีกครั้ง');
  }
  let idToken: string;
  try {
    idToken = await user.getIdToken();
  } catch {
    throw new Error('ยืนยันตัวตนไม่สำเร็จ กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง');
  }
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method,
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SmartM1Client',
        Authorization: `Bearer ${idToken}`,
      },
      credentials: 'include',
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
  } catch {
    throw new Error('เชื่อมต่อเซิร์ฟเวอร์เกมไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่');
  }
  const data = (await res.json().catch(() => null)) as (ApiErrorBody & T) | null;
  if (!res.ok || !data || data.ok === false) {
    throw new Error(thaiErrorMessage(res.status, data));
  }
  return data;
}

const matchPath = (matchId: string, action?: string) =>
  `/api/pvp/matches/${encodeURIComponent(matchId)}${action ? `/${action}` : ''}`;

/**
 * สร้างแมตช์บนเซิร์ฟเวอร์
 * - 1v1: สถานะ waiting รอคู่แข่ง join แล้วเจ้าของห้องกด start
 * - tournament / 2v2: ต้องส่ง roster ครบ เริ่ม playing ทันที
 * - ai: playing ทันทีพร้อมบอทตาม botLevel
 */
export async function createMatch(input: CreateMatchInput): Promise<CreateMatchResult> {
  const data = await pvpApi<{ matchId: string; state: PvpMatchState }>('/api/pvp/matches', {
    method: 'POST',
    body: input,
  });
  return { matchId: data.matchId, state: data.state };
}

export async function joinMatch(
  matchId: string,
  displayName: string
): Promise<PvpMatchState> {
  const data = await pvpApi<{ state: PvpMatchState }>(matchPath(matchId, 'join'), {
    method: 'POST',
    body: { displayName },
  });
  return data.state;
}

/** เจ้าของห้อง 1v1 กดเริ่มเกม */
export async function startMatch(matchId: string): Promise<PvpMatchState> {
  const data = await pvpApi<{ state: PvpMatchState }>(matchPath(matchId, 'start'), {
    method: 'POST',
    body: {},
  });
  return data.state;
}

export async function fetchMatchState(matchId: string): Promise<PvpMatchState> {
  const data = await pvpApi<{ state: PvpMatchState }>(matchPath(matchId, 'state'), {
    method: 'GET',
  });
  return data.state;
}

/** ส่งคำตอบ choiceIndex -1 = หมดเวลา เซิร์ฟเวอร์เป็นผู้ตรวจและให้คะแนน */
export async function submitAnswer(
  matchId: string,
  questionIndex: number,
  choiceIndex: number
): Promise<SubmitAnswerResult> {
  return pvpApi<SubmitAnswerResult>(matchPath(matchId, 'answer'), {
    method: 'POST',
    body: { questionIndex, choiceIndex },
  });
}

export async function usePowerup(
  matchId: string,
  type: PvpPowerupType
): Promise<UsePowerupResult> {
  return pvpApi<UsePowerupResult>(matchPath(matchId, 'powerup'), {
    method: 'POST',
    body: { type },
  });
}

export async function leaveMatch(matchId: string): Promise<PvpMatchState> {
  const data = await pvpApi<{ state: PvpMatchState }>(matchPath(matchId, 'leave'), {
    method: 'POST',
    body: {},
  });
  return data.state;
}

/** กระดานอันดับจากเซิร์ฟเวอร์ (สถิติบันทึกโดยเซิร์ฟเวอร์เท่านั้น) */
export async function fetchPvpLeaderboard(
  limitCount = 20
): Promise<PvpLeaderboardEntry[]> {
  const data = await pvpApi<{ entries: PvpLeaderboardEntry[] }>('/api/pvp/leaderboard', {
    method: 'GET',
  });
  const entries = Array.isArray(data.entries) ? data.entries : [];
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limitCount) || 20));
  return entries.slice(0, safeLimit);
}
