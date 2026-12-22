import { firebaseAuth } from './firebaseClient';
import { getCachedIdToken } from './idTokenCache';

/**
 * Game modes 4 client: ห้องทดลองวิทยาศาสตร์ (science) / ฟังเสียงคำศัพท์
 * (listening) / จับผิดภาพจำ (spot) / กิลด์ (guild).
 * Server-authoritative: this client only sends intents and renders
 * server responses; it never computes answers, scores or rewards.
 * Timers are seeded from the server-provided timeLeftSec / showMs and
 * counted down locally — the device clock never decides a deadline.
 */

export type Modes4Mode = 'science' | 'listening' | 'spot';

export interface SciencePromptData {
  titleTh: string;
  scenarioTh: string;
  variablesTh: string[];
  questionTh: string;
  choices: string[];
}

export interface ListeningPromptData {
  answerType: 'meaning' | 'spelling';
  choices: string[];
  replaysLeft: number;
  /**
   * The word to speak. SECURITY/FAIRNESS: never render this as text in
   * the DOM (including title / aria-label) before the answer is graded.
   * Keep it in a ref and hand it only to speechSynthesis.
   */
  speakWord: string;
}

export interface SpotCell {
  id: string;
  shape: string;
  color: string;
}

export interface SpotPromptData {
  grid: SpotCell[];
  gridSize: number;
  showMs: number;
  phase: 'memorize' | 'find';
}

export interface Modes4Prompt {
  index: number;
  totalRounds: number;
  score: number;
  streak: number;
  correct: number;
  answered: number;
  lives: number;
  perQuestionSec: number;
  timeLeftSec: number;
  science?: SciencePromptData;
  listening?: ListeningPromptData;
  spot?: SpotPromptData;
}

export interface Modes4Summary {
  coinsGranted: number;
  xpGranted: number;
  correct: number;
  answered: number;
  totalRounds: number;
  score: number;
  rewardNoteTh: string;
  // server may attach extra fields (maxStreak, wallet, flagged, ...)
  [key: string]: unknown;
}

/** Spot only, returned after answering: show before vs after grids. */
export interface SpotRevealData {
  gridSize: number;
  beforeGrid: SpotCell[];
  afterGrid: SpotCell[];
  changedCellId: string;
  selectedCellId: string | null;
}

export interface Modes4AnswerResult {
  correct: boolean;
  flagged: boolean;
  timeout: boolean;
  points: number;
  score: number;
  streak: number;
  correctCount: number;
  answered: number;
  lives: number;
  correctAnswerTh: string;
  explanationTh: string;
  finished: boolean;
  spotReveal?: SpotRevealData;
  nextPrompt?: Modes4Prompt;
  summary?: Modes4Summary;
}

export interface Modes4AnswerBody {
  index: number;
  choiceIndex?: number;
  text?: string;
  cellId?: string;
}

export interface GuildInfo {
  name: string;
  code: string;
  isLeader: boolean;
  memberCount: number;
  announcement: string;
}

export interface GuildMember {
  name: string;
  weeklyScore: number;
  isLeader: boolean;
}

export interface GuildMission {
  id: string;
  labelTh: string;
  progress: number;
  target: number;
  reward: number;
  completed: boolean;
  claimed: boolean;
}

export interface GuildLeaderboardEntry {
  name: string;
  memberCount: number;
  weeklyScore: number;
}

export interface GuildMe {
  guild: GuildInfo | null;
  members: GuildMember[];
  missions: GuildMission[];
  leaderboard: GuildLeaderboardEntry[];
}

export class GameModes4Error extends Error {
  readonly status: number | null;
  readonly code: string | null;
  constructor(message: string, status: number | null = null, code: string | null = null) {
    super(message);
    this.name = 'GameModes4Error';
    this.status = status;
    this.code = code;
  }
}

async function modes4Api<T>(path: string, init: { method: 'GET' | 'POST'; body?: unknown }): Promise<T> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new GameModes4Error('ต้องเข้าสู่ระบบก่อนจึงจะเล่นได้', 401, 'NOT_SIGNED_IN');
  const attempt = async (forceRefresh: boolean): Promise<Response> => {
    let idToken: string;
    try {
      idToken = await getCachedIdToken(user, { forceRefresh });
    } catch {
      throw new GameModes4Error('ยืนยันตัวตนไม่สำเร็จ กรุณาเข้าสู่ระบบใหม่', 401, 'AUTH_FAILED');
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
      throw new GameModes4Error('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ต', 0, 'OFFLINE');
    }
  };
  let res = await attempt(false);
  if (res.status === 401) res = await attempt(true);
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch { /* non-JSON */ }
  if (!res.ok || data.ok === false) {
    // Gate errors (403 pretest / curfew / grade) carry a Thai message
    // from the server — surface it verbatim.
    throw new GameModes4Error(
      typeof data.error === 'string' ? data.error : 'เกิดข้อผิดพลาด กรุณาลองใหม่',
      res.status,
      typeof data.code === 'string' ? data.code : null
    );
  }
  return data as T;
}

const runPath = (runId: string, action: string) =>
  `/api/game/modes4/runs/${encodeURIComponent(runId)}/${action}`;

export const startModes4Run = (mode: Modes4Mode) =>
  modes4Api<{ runId: string; mode: Modes4Mode; prompt: Modes4Prompt }>(
    '/api/game/modes4/runs', { method: 'POST', body: { mode } }
  );

/** Spot only: memorize phase -> find phase. */
export const advanceModes4Run = (runId: string, index: number) =>
  modes4Api<{ prompt: Modes4Prompt }>(runPath(runId, 'advance'), { method: 'POST', body: { index } });

/** Listening only: spend one replay, returns the word to speak again. */
export const replayListening = (runId: string, index: number) =>
  modes4Api<{ replaysLeft: number; speakWord: string }>(
    runPath(runId, 'replay'), { method: 'POST', body: { index } }
  );

export const answerModes4 = (runId: string, body: Modes4AnswerBody) =>
  modes4Api<Modes4AnswerResult>(runPath(runId, 'answer'), { method: 'POST', body });

export const abandonModes4Run = (runId: string) =>
  modes4Api<{ abandoned?: boolean }>(runPath(runId, 'abandon'), { method: 'POST', body: {} });

// ===== Guild =====

export const fetchGuildMe = () => modes4Api<GuildMe>('/api/game/guild/me', { method: 'GET' });

export const createGuild = (name: string) =>
  modes4Api<Record<string, unknown>>('/api/game/guild', { method: 'POST', body: { name } });

export const joinGuild = (code: string) =>
  modes4Api<Record<string, unknown>>('/api/game/guild/join', { method: 'POST', body: { code } });

export const leaveGuild = () =>
  modes4Api<Record<string, unknown>>('/api/game/guild/leave', { method: 'POST', body: {} });

export const setGuildAnnouncement = (text: string) =>
  modes4Api<Record<string, unknown>>('/api/game/guild/announcement', { method: 'POST', body: { text } });

export const claimGuildMission = (missionId: string) =>
  modes4Api<Record<string, unknown>>(
    '/api/game/guild/missions/claim', { method: 'POST', body: { missionId } }
  );
