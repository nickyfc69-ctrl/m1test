import { firebaseAuth } from './firebaseClient';
import type { IllustrationType } from '../types/exam';

/**
 * Server-scored Bomb Defusal client.
 *
 * The server owns the whole run: it picks statements from the main bank
 * (no repeats until the deck pool is exhausted, then the cycle resets),
 * runs the fuse clock, judges every answer, tracks shields/combo and
 * grants capped coins/XP. Statements sent to the client never include
 * the correct answer or the explanation — those only come back in the
 * verdict after the player answers.
 */

export type BombDeckKey = 'all' | 'math' | 'science' | 'lang';

/** A statement as served during a run — no answer, no explanation. */
export interface BombRunStatement {
  id: string;
  subject: string;
  subjectLabel: string;
  statement: string;
  illustration_type: IllustrationType;
  illustration_data: Record<string, unknown> | null;
}

export interface BombRewardRules {
  maxCoinsPerRun: number;
  maxXpPerRun: number;
  bombCoinDailyCap: number;
  minDefused: number;
}

export const DEFAULT_BOMB_REWARD_RULES: BombRewardRules = {
  maxCoinsPerRun: 60,
  maxXpPerRun: 90,
  bombCoinDailyCap: 180,
  minDefused: 5,
};

/** Wallet snapshot returned with a run summary (display only). */
export interface BombWalletSnapshot {
  coins?: number;
  xp?: number;
  level?: number;
  [key: string]: unknown;
}

export interface BombRunSummary {
  runId: string;
  deck: BombDeckKey;
  defused: number;
  attempted: number;
  accuracy: number;
  maxCombo: number;
  speedDefuses: number;
  wavesCleared: number;
  durationSec: number;
  coinsGranted: number;
  xpGranted: number;
  coinsRequested: number;
  xpRequested: number;
  eligible: boolean;
  rewardNoteTh: string;
  wallet: BombWalletSnapshot | null;
}

export interface StartBombRunResponse {
  ok: true;
  runId: string;
  deck: BombDeckKey;
  statement: BombRunStatement;
  fuseSec: number;
  shields: number;
  combo: number;
  defused: number;
  attempted: number;
  poolSize: number;
  seenInCycle: number;
  cycleReset: boolean;
  rewardRules: BombRewardRules;
}

export type BombAnswerValue = boolean | 'timeout';

export interface AnswerBombRunResponse {
  ok: true;
  outcome: 'defused' | 'wrong' | 'timeout';
  correct: boolean;
  flagged: boolean;
  explanationTh: string;
  shields: number;
  combo: number;
  maxCombo: number;
  defused: number;
  attempted: number;
  speedDefuses: number;
  wavesCleared: number;
  gameOver: boolean;
  nextStatement: BombRunStatement | null;
  poolSize: number;
  seenInCycle: number;
  cycleReset: boolean;
  summary: BombRunSummary | null;
}

export interface NextBombRunResponse {
  ok: true;
  fuseSec: number;
}

export interface FinishBombRunResponse {
  ok: true;
  summary: BombRunSummary;
}

export interface AbandonBombRunResponse {
  ok: true;
  abandoned: true;
}

/** Error with the HTTP status attached so the UI can offer resync on 409. */
export class BombRunError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = 'BombRunError';
    this.status = status;
  }
}

function thaiMessageForStatus(status: number, serverError?: string): string {
  if (status === 401 || status === 403) {
    return 'เซสชันหมดอายุหรือบัญชีไม่มีสิทธิ์เล่น กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง';
  }
  if (status === 404) {
    return 'ไม่พบรอบกู้ระเบิดนี้บนเซิร์ฟเวอร์ (อาจหมดอายุแล้ว) กรุณาเริ่มรอบใหม่';
  }
  if (status === 409) {
    return 'สถานะรอบบนเซิร์ฟเวอร์เปลี่ยนไปแล้ว (อาจบันทึกคำตอบนี้ไปแล้ว) กรุณากดจบรอบเพื่อซิงก์สรุปผลจากเซิร์ฟเวอร์';
  }
  if (status === 429) {
    return 'เรียกเซิร์ฟเวอร์เกมถี่เกินไป กรุณารอสักครู่แล้วลองใหม่';
  }
  if (serverError) return serverError;
  return 'เซิร์ฟเวอร์เกมตอบกลับไม่สำเร็จ กรุณาลองใหม่อีกครั้ง';
}

async function postBombRun<T extends { ok: boolean }>(
  path: string,
  body: Record<string, unknown>
): Promise<T> {
  const user = firebaseAuth.currentUser;
  if (!user) {
    throw new BombRunError(
      'โหมดกู้ระเบิดต้องเข้าสู่ระบบก่อน กรุณาเข้าสู่ระบบแล้วลองอีกครั้ง'
    );
  }
  let idToken: string;
  try {
    idToken = await user.getIdToken();
  } catch {
    throw new BombRunError('ยืนยันตัวตนไม่สำเร็จ กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง');
  }
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SmartM1Client',
        Authorization: `Bearer ${idToken}`,
      },
      credentials: 'include',
      body: JSON.stringify(body),
    });
  } catch {
    throw new BombRunError(
      'เชื่อมต่อเซิร์ฟเวอร์เกมไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'
    );
  }
  const data = (await res.json().catch(() => null)) as
    | (T & { error?: string; message?: string })
    | null;
  if (!res.ok || !data || data.ok === false) {
    const serverError =
      typeof data?.error === 'string'
        ? data.error
        : typeof data?.message === 'string'
          ? data.message
          : undefined;
    throw new BombRunError(thaiMessageForStatus(res.status, serverError), res.status);
  }
  return data;
}

function malformed(): BombRunError {
  return new BombRunError('เซิร์ฟเวอร์เกมส่งข้อมูลรอบกู้ระเบิดไม่ครบ กรุณาลองใหม่อีกครั้ง');
}

export async function startBombRun(deck: BombDeckKey): Promise<StartBombRunResponse> {
  const data = await postBombRun<StartBombRunResponse>('/api/game/bomb/runs', { deck });
  if (!data.runId || !data.statement || typeof data.statement.id !== 'string') {
    throw malformed();
  }
  return {
    ...data,
    rewardRules: { ...DEFAULT_BOMB_REWARD_RULES, ...(data.rewardRules ?? {}) },
  };
}

export async function answerBombRun(
  runId: string,
  questionId: string,
  answer: BombAnswerValue
): Promise<AnswerBombRunResponse> {
  const data = await postBombRun<AnswerBombRunResponse>(
    `/api/game/bomb/runs/${encodeURIComponent(runId)}/answer`,
    { questionId, answer }
  );
  if (!data.outcome) throw malformed();
  return data;
}

export async function nextBombRun(
  runId: string,
  questionId: string
): Promise<NextBombRunResponse> {
  const data = await postBombRun<NextBombRunResponse>(
    `/api/game/bomb/runs/${encodeURIComponent(runId)}/next`,
    { questionId }
  );
  if (typeof data.fuseSec !== 'number' || data.fuseSec <= 0) throw malformed();
  return data;
}

export async function finishBombRun(runId: string): Promise<FinishBombRunResponse> {
  const data = await postBombRun<FinishBombRunResponse>(
    `/api/game/bomb/runs/${encodeURIComponent(runId)}/finish`,
    {}
  );
  if (!data.summary) throw malformed();
  return data;
}

export async function abandonBombRun(runId: string): Promise<AbandonBombRunResponse> {
  return postBombRun<AbandonBombRunResponse>(
    `/api/game/bomb/runs/${encodeURIComponent(runId)}/abandon`,
    {}
  );
}
