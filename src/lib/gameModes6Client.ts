import { firebaseAuth } from './firebaseClient';
import { getCachedIdToken } from './idTokenCache';

export type Modes6Mode = 'remedial' | 'chart' | 'geometry' | 'idiom';
export interface Modes6Chart { kind: 'bar' | 'line' | 'pie' | 'table'; titleTh: string; unitTh: string; labels: string[]; values: number[] }
export interface Modes6Prompt {
  index: number; totalRounds: number; score: number; streak: number;
  correct: number; answered: number; perQuestionSec: number; timeLeftSec: number;
  targetedSubjectsTh?: string[];
  item: {
    questionTh: string; choices: string[]; answerType: 'choice' | 'typed';
    subjectTh?: string; topic?: string; idiom?: string;
    visual?: { kind: string; shape?: string; w?: number; h?: number; angleA?: number; total?: number; shapeName?: string; sides?: number; faces?: number; x?: number; y?: number };
    chart?: Modes6Chart;
  } | null;
}
export interface Modes6Summary {
  coinsGranted: number; xpGranted: number; correct: number; answered: number;
  totalRounds: number; score: number; rewardNoteTh: string;
  improvement?: Array<{ subjectTh: string; beforeAccuracyPct: number; runAccuracyPct: number; runCorrect: number; runAnswered: number; afterAccuracyPct: number }>;
  [k: string]: unknown;
}
export interface Modes6AnswerResult {
  correct: boolean; flagged: boolean; timeout: boolean; points: number; score: number;
  streak: number; correctCount: number; answered: number; correctAnswerTh: string;
  explanationTh: string; finished: boolean; nextPrompt?: Modes6Prompt; summary?: Modes6Summary;
}
export interface WeaknessProfile {
  hasData: boolean;
  subjects: Array<{ subject: string; subjectTh: string; correct: number; wrong: number; attempts: number; accuracy: number }>;
  weakestTopics: Array<{ subjectTh: string; topic: string; correct: number; wrong: number; attempts: number; accuracy: number }>;
}
export class GameModes6Error extends Error {
  readonly status: number | null; readonly code: string | null;
  constructor(message: string, status: number | null = null, code: string | null = null) {
    super(message); this.name = 'GameModes6Error'; this.status = status; this.code = code;
  }
}
async function api<T>(path: string, init: { method: 'GET' | 'POST'; body?: unknown }): Promise<T> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new GameModes6Error('ต้องเข้าสู่ระบบก่อนจึงจะเล่นได้', 401, 'NOT_SIGNED_IN');
  const attempt = async (forceRefresh: boolean): Promise<Response> => {
    let idToken: string;
    try { idToken = await getCachedIdToken(user, { forceRefresh }); }
    catch { throw new GameModes6Error('ยืนยันตัวตนไม่สำเร็จ กรุณาเข้าสู่ระบบใหม่', 401, 'AUTH_FAILED'); }
    try {
      return await fetch(path, {
        method: init.method,
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SmartM1Client', Authorization: `Bearer ${idToken}` },
        credentials: 'include',
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      });
    } catch { throw new GameModes6Error('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 0, 'OFFLINE'); }
  };
  let res = await attempt(false);
  if (res.status === 401) res = await attempt(true);
  let data: Record<string, unknown> = {};
  try { data = (await res.json()) as Record<string, unknown>; } catch { /* non-JSON */ }
  if (!res.ok || data.ok === false) {
    throw new GameModes6Error(typeof data.error === 'string' ? data.error : 'เกิดข้อผิดพลาด กรุณาลองใหม่', res.status, typeof data.code === 'string' ? data.code : null);
  }
  return data as T;
}
const runPath = (runId: string, action: string) => `/api/game/modes6/runs/${encodeURIComponent(runId)}/${action}`;
export const startModes6Run = (mode: Modes6Mode) =>
  api<{ runId: string; mode: Modes6Mode; prompt: Modes6Prompt }>('/api/game/modes6/runs', { method: 'POST', body: { mode } });
export const answerModes6 = (runId: string, body: { index: number; choiceIndex?: number; text?: string }) =>
  api<Modes6AnswerResult>(runPath(runId, 'answer'), { method: 'POST', body });
export const abandonModes6Run = (runId: string) =>
  api<{ ok: boolean }>(runPath(runId, 'abandon'), { method: 'POST', body: {} });
export const fetchWeaknessProfile = () => api<WeaknessProfile>('/api/game/weakness/profile', { method: 'GET' });
