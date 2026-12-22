import { firebaseAuth } from './firebaseClient';
import { getCachedIdToken } from './idTokenCache';

export type Modes7Mode = 'wordproblem' | 'sciencevisual' | 'dialogue' | 'civics';
export interface Modes7Visual {
  components?: string[]; bulbs?: number; arrangement?: string;
  organ?: string; highlight?: string; chain?: string[]; stage?: string;
  [k: string]: unknown;
}
export interface Modes7Prompt {
  index: number; totalRounds: number; score: number; streak: number;
  correct: number; answered: number; perQuestionSec: number; timeLeftSec: number;
  phase: 0 | 1;
  item: {
    questionTh: string; choices: string[]; phaseLabelTh?: string;
    visualKind?: 'circuit' | 'body' | 'foodchain' | 'watercycle';
    visual?: Modes7Visual;
    situationTh?: string; dialogueEn?: string; topic?: string;
  } | null;
}
export interface Modes7Summary {
  coinsGranted: number; xpGranted: number; correct: number; answered: number;
  totalRounds: number; score: number; rewardNoteTh: string; equationCorrectCount?: number;
  [k: string]: unknown;
}
export interface Modes7AnswerResult {
  correct?: boolean; flagged: boolean; timeout: boolean; points: number; score: number;
  streak?: number; correctCount?: number; answered?: number; correctAnswerTh?: string;
  explanationTh?: string; finished: boolean; nextPrompt?: Modes7Prompt; summary?: Modes7Summary;
  phaseResult?: boolean; equationCorrect?: boolean | null;
}
export class GameModes7Error extends Error {
  readonly status: number | null; readonly code: string | null;
  constructor(message: string, status: number | null = null, code: string | null = null) {
    super(message); this.name = 'GameModes7Error'; this.status = status; this.code = code;
  }
}
async function api<T>(path: string, init: { method: 'GET' | 'POST'; body?: unknown }): Promise<T> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new GameModes7Error('ต้องเข้าสู่ระบบก่อนจึงจะเล่นได้', 401, 'NOT_SIGNED_IN');
  const attempt = async (forceRefresh: boolean): Promise<Response> => {
    let idToken: string;
    try { idToken = await getCachedIdToken(user, { forceRefresh }); }
    catch { throw new GameModes7Error('ยืนยันตัวตนไม่สำเร็จ กรุณาเข้าสู่ระบบใหม่', 401, 'AUTH_FAILED'); }
    try {
      return await fetch(path, {
        method: init.method,
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SmartM1Client', Authorization: `Bearer ${idToken}` },
        credentials: 'include',
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      });
    } catch { throw new GameModes7Error('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 0, 'OFFLINE'); }
  };
  let res = await attempt(false);
  if (res.status === 401) res = await attempt(true);
  let data: Record<string, unknown> = {};
  try { data = (await res.json()) as Record<string, unknown>; } catch { /* non-JSON */ }
  if (!res.ok || data.ok === false) {
    throw new GameModes7Error(typeof data.error === 'string' ? data.error : 'เกิดข้อผิดพลาด กรุณาลองใหม่', res.status, typeof data.code === 'string' ? data.code : null);
  }
  return data as T;
}
const runPath = (runId: string, action: string) => `/api/game/modes7/runs/${encodeURIComponent(runId)}/${action}`;
export const startModes7Run = (mode: Modes7Mode) =>
  api<{ runId: string; mode: Modes7Mode; prompt: Modes7Prompt }>('/api/game/modes7/runs', { method: 'POST', body: { mode } });
export const answerModes7 = (runId: string, body: { index: number; phase: number; choiceIndex: number }) =>
  api<Modes7AnswerResult>(runPath(runId, 'answer'), { method: 'POST', body });
export const abandonModes7Run = (runId: string) =>
  api<{ ok: boolean }>(runPath(runId, 'abandon'), { method: 'POST', body: {} });
