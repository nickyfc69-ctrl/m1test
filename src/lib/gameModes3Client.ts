import { firebaseAuth } from './firebaseClient';
import { getCachedIdToken } from './idTokenCache';

/**
 * Game modes 3 client: แผนที่ประเทศไทย (map) / เรียงประโยค (sentence) /
 * สัตว์เลี้ยงคู่หู (pet) / ลีกฤดูกาลรายเดือน (season).
 * Server-authoritative: this client only sends intents and renders
 * server responses; it never computes answers, scores or rewards.
 */

export type Modes3Mode = 'map' | 'sentence';

export interface Modes3Prompt {
  index: number;
  totalRounds: number;
  score: number;
  streak: number;
  correct: number;
  answered: number;
  perQuestionSec: number;
  timeLeftSec: number;
  // map
  type?: string;
  promptTh?: string;
  choices?: string[];
  mapRegion?: string | null;
  regions?: string[];
  // sentence
  lang?: string;
  chips?: string[];
  hintUsed?: boolean;
  hintCostSec?: number;
}

export interface Modes3Summary {
  runId: string;
  mode: string;
  correct: number;
  answered: number;
  totalRounds: number;
  score: number;
  maxStreak: number;
  coinsGranted: number;
  xpGranted: number;
  eligible: boolean;
  rewardNoteTh: string;
  weekendMultiplier: number;
  durationSec: number;
  flagged: number;
  wallet?: { coins: number; xp: number; level: number };
}

export interface Modes3AnswerResult {
  correct: boolean;
  flagged: boolean;
  timeout: boolean;
  points: number;
  score: number;
  streak: number;
  correctCount: number;
  answered: number;
  correctAnswerTh: string;
  finished: boolean;
  nextPrompt?: Modes3Prompt;
  summary?: Modes3Summary;
}

export interface PetState {
  name: string;
  happiness: number;
  moodTh: string;
  level: number;
  stage: number;
  stageLabelTh: string;
  stageEmoji: string;
  nextStage: { stage: number; labelTh: string; minLevel: number } | null;
  feedLeftToday: number;
  playLeftToday: number;
  feedMaxPerDay: number;
  playMaxPerDay: number;
  ownedAccessories: Array<{ id: string; labelTh: string }>;
  equippedAccessory: string | null;
  equippedAccessoryLabelTh: string | null;
}

export interface SeasonStanding { uid?: string; name: string; score: number; rank: number }

export interface SeasonState {
  seasonKey: string;
  labelTh: string;
  myRank: number | null;
  myScore: number;
  top: SeasonStanding[];
  rewards: number[];
  previous: {
    seasonKey: string;
    labelTh: string;
    myRank: number | null;
    myScore: number;
    claimable: boolean;
    claimed: boolean;
    reward: number;
    granted: number;
    badgeEarned: boolean;
  };
  archive: Array<{
    seasonKey: string;
    labelTh: string;
    top: SeasonStanding[];
    myRank: number | null;
    myScore: number;
    badgeEarned: boolean;
  }>;
}

export interface Modes3Me {
  weekend: { enabled: boolean; isWeekend: boolean; active: boolean; multiplier: number };
  rules: Record<string, Record<string, unknown>>;
  pet: PetState;
  season: SeasonState;
  wallet: { coins: number; xp: number; level: number };
}

export class GameModes3Error extends Error {
  readonly status: number | null;
  readonly code: string | null;
  constructor(message: string, status: number | null = null, code: string | null = null) {
    super(message);
    this.name = 'GameModes3Error';
    this.status = status;
    this.code = code;
  }
}

async function modes3Api<T>(path: string, init: { method: 'GET' | 'POST'; body?: unknown }): Promise<T> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new GameModes3Error('ต้องเข้าสู่ระบบก่อนจึงจะเล่นได้', 401, 'NOT_SIGNED_IN');
  const attempt = async (forceRefresh: boolean): Promise<Response> => {
    let idToken: string;
    try {
      idToken = await getCachedIdToken(user, { forceRefresh });
    } catch {
      throw new GameModes3Error('ยืนยันตัวตนไม่สำเร็จ กรุณาเข้าสู่ระบบใหม่', 401, 'AUTH_FAILED');
    }
    try {
      return await fetch(path, {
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
      throw new GameModes3Error('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ต', 0, 'OFFLINE');
    }
  };
  let res = await attempt(false);
  if (res.status === 401) res = await attempt(true);
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch { /* non-JSON */ }
  if (!res.ok || data.ok === false) {
    throw new GameModes3Error(
      typeof data.error === 'string' ? data.error : 'เกิดข้อผิดพลาด กรุณาลองใหม่',
      res.status,
      typeof data.code === 'string' ? data.code : null
    );
  }
  return data as T;
}

export const fetchModes3Me = () => modes3Api<Modes3Me>('/api/game/modes3/me', { method: 'GET' });

export const startModes3Run = (mode: Modes3Mode) =>
  modes3Api<{ runId: string; mode: Modes3Mode; prompt: Modes3Prompt }>(
    `/api/game/modes3/${mode}/start`, { method: 'POST', body: {} }
  );

export const answerModes3 = (mode: Modes3Mode, runId: string, body: Record<string, unknown>) =>
  modes3Api<Modes3AnswerResult>(`/api/game/modes3/${mode}/${runId}/answer`, { method: 'POST', body });

export const hintSentence = (runId: string) =>
  modes3Api<{ hintTh: string; firstToken: string; costSec: number; prompt: Modes3Prompt }>(
    `/api/game/modes3/sentence/${runId}/hint`, { method: 'POST', body: {} }
  );

export const finishModes3Run = (mode: Modes3Mode, runId: string) =>
  modes3Api<{ finished: boolean; summary: Modes3Summary }>(
    `/api/game/modes3/${mode}/${runId}/finish`, { method: 'POST', body: {} }
  );

export const abandonModes3Run = (mode: Modes3Mode, runId: string) =>
  modes3Api<{ abandoned: boolean }>(`/api/game/modes3/${mode}/${runId}/abandon`, { method: 'POST', body: {} });

export const petCareAction = (action: 'feed' | 'play') =>
  modes3Api<{ xpGranted: number; pet: PetState; wallet: { coins: number; xp: number; level: number } }>(
    `/api/game/pet/${action}`, { method: 'POST', body: {} }
  );

export const renamePet = (name: string) =>
  modes3Api<{ pet: PetState }>('/api/game/pet/rename', { method: 'POST', body: { name } });

export const equipPetAccessory = (accessoryId: string | null) =>
  modes3Api<{ pet: PetState }>('/api/game/pet/equip', { method: 'POST', body: { accessoryId } });

export const claimSeasonReward = (seasonKey: string) =>
  modes3Api<{ rank: number; reward: number; grantedCoins: number; replayed: boolean; season: SeasonState }>(
    '/api/game/season/claim', { method: 'POST', body: { seasonKey } }
  );
