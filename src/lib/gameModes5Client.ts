import { firebaseAuth } from './firebaseClient';
import { getCachedIdToken } from './idTokenCache';

export type Modes5Mode = 'reading' | 'fraction' | 'history' | 'quest';
export interface Modes5Prompt {
  index: number; totalRounds: number; score: number; streak: number;
  correct: number; answered: number; perQuestionSec: number; timeLeftSec: number;
  reading?: { phase: 'read' | 'question'; lang: string; title: string; passage?: string; question?: string; choices?: string[]; minReadSec?: number; questionNumber?: number; passageNumber: number; totalPassages: number };
  fraction?: { kind: string; answerType: 'choice' | 'typed'; questionTh: string; visual: { kind: string; numerator: number; denominator: number; numerator2?: number; denominator2?: number }; choices: string[] };
  history?: { title: string; events: Array<{ id: string; label: string }> };
  quest?: { stage: number; titleTh: string; storyTh: string; landNameTh: string; boss: boolean; stem: string; choices: string[] };
}
export interface Modes5Summary { coinsGranted: number; xpGranted: number; correct: number; answered: number; totalRounds: number; score: number; rewardNoteTh: string; quest?: { stage: number; passed: boolean; unlockedStage: number }; [k: string]: unknown }
export interface Modes5AnswerResult {
  correct: boolean; flagged: boolean; timeout: boolean; points: number; score: number;
  streak: number; correctCount: number; answered: number; correctAnswerTh: string;
  explanationTh: string; finished: boolean; nextPrompt?: Modes5Prompt; summary?: Modes5Summary;
}
export interface QuestStage { stage: number; titleTh: string; storyTh: string; landNameTh: string; boss: boolean; status: 'cleared' | 'unlocked' | 'locked' }
export interface QuestMap { unlockedStage: number; clearedStages: number[]; stages: QuestStage[] }

export class GameModes5Error extends Error {
  readonly status: number | null; readonly code: string | null;
  constructor(message: string, status: number | null = null, code: string | null = null) {
    super(message); this.name = 'GameModes5Error'; this.status = status; this.code = code;
  }
}
async function api<T>(path: string, init: { method: 'GET' | 'POST'; body?: unknown }): Promise<T> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new GameModes5Error('ต้องเข้าสู่ระบบก่อนจึงจะเล่นได้', 401, 'NOT_SIGNED_IN');
  const attempt = async (forceRefresh: boolean): Promise<Response> => {
    let idToken: string;
    try { idToken = await getCachedIdToken(user, { forceRefresh }); }
    catch { throw new GameModes5Error('ยืนยันตัวตนไม่สำเร็จ กรุณาเข้าสู่ระบบใหม่', 401, 'AUTH_FAILED'); }
    try {
      return await fetch(path, {
        method: init.method,
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SmartM1Client', Authorization: `Bearer ${idToken}` },
        credentials: 'include',
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      });
    } catch { throw new GameModes5Error('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 0, 'OFFLINE'); }
  };
  let res = await attempt(false);
  if (res.status === 401) res = await attempt(true);
  let data: Record<string, unknown> = {};
  try { data = (await res.json()) as Record<string, unknown>; } catch { /* non-JSON */ }
  if (!res.ok || data.ok === false) {
    throw new GameModes5Error(typeof data.error === 'string' ? data.error : 'เกิดข้อผิดพลาด กรุณาลองใหม่', res.status, typeof data.code === 'string' ? data.code : null);
  }
  return data as T;
}
const runPath = (runId: string, action: string) => `/api/game/modes5/runs/${encodeURIComponent(runId)}/${action}`;
export const startModes5Run = (mode: Modes5Mode, stage?: number) =>
  api<{ runId: string; mode: Modes5Mode; prompt: Modes5Prompt }>('/api/game/modes5/runs', { method: 'POST', body: { mode, stage } });
export const advanceModes5Run = (runId: string, index: number) =>
  api<{ prompt: Modes5Prompt }>(runPath(runId, 'advance'), { method: 'POST', body: { index } });
export const answerModes5 = (runId: string, body: { index: number; choiceIndex?: number; text?: string; order?: string[] }) =>
  api<Modes5AnswerResult>(runPath(runId, 'answer'), { method: 'POST', body });
export const abandonModes5Run = (runId: string) =>
  api<{ ok: boolean }>(runPath(runId, 'abandon'), { method: 'POST', body: {} });
export const fetchQuestMap = () => api<QuestMap>('/api/game/quest/map', { method: 'GET' });
