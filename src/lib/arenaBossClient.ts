import { firebaseAuth } from './firebaseClient';
import { getCachedIdToken } from './idTokenCache';
import type { IllustrationType } from '../types/exam';

/**
 * Server-scored Boss Battle + Speed Blitz client.
 *
 * The server owns the whole run: it picks questions one at a time from the
 * main bank (no repeats until the pool is exhausted, then the cycle
 * resets), judges every answer, tracks boss HP / hearts / combo and the
 * blitz deadline, and grants capped coins/XP at the end. Questions sent to
 * the client never include the correct answer or the explanation — those
 * only come back in the verdict after the player answers.
 *
 * Reward caps (server-enforced, mirrored here only as display defaults):
 * boss <= 50 coins / 75 XP per run, daily source cap 150;
 * blitz <= 40 coins / 60 XP per run, daily source cap 120;
 * both inside the global 600 coins / 900 XP daily caps.
 * Blitz runs on a 60s server deadline; the server extends it by +5s when
 * the combo reaches a multiple of 3.
 */

export type ArenaBossMode = 'boss' | 'blitz';

/** A question as served during a run — no answer, no explanation. */
export interface ArenaBossQuestion {
  id: string;
  subject: string;
  subjectLabel: string;
  questionText: string;
  choices: string[];
  illustration_type: IllustrationType;
  illustration_data: Record<string, unknown> | null;
}

/** Authoritative run state snapshot from the server. */
export interface ArenaBossState {
  bossHp: number | null;
  maxHp: number | null;
  hearts: number | null;
  combo: number;
  maxCombo: number;
  correct: number;
  answered: number;
  /** Epoch milliseconds when the blitz clock runs out, if any. */
  deadlineAt: number | null;
  timeLeftSec: number | null;
}

export interface ArenaBossRewardRules {
  maxCoinsPerRun: number;
  maxXpPerRun: number;
  dailySourceCap: number;
}

export const DEFAULT_ARENA_BOSS_REWARD_RULES: Record<ArenaBossMode, ArenaBossRewardRules> = {
  boss: { maxCoinsPerRun: 50, maxXpPerRun: 75, dailySourceCap: 150 },
  blitz: { maxCoinsPerRun: 40, maxXpPerRun: 60, dailySourceCap: 120 },
};

/** Wallet snapshot returned with a run summary (display only). */
export interface ArenaBossWalletSnapshot {
  coins?: number;
  xp?: number;
  level?: number;
  [key: string]: unknown;
}

export interface ArenaBossRunSummary {
  runId: string;
  mode: ArenaBossMode;
  correct: number;
  answered: number;
  /** Percent 0-100 (normalized from a 0-1 fraction if the server sends one). */
  accuracy: number;
  maxCombo: number;
  victory: boolean;
  durationSec: number;
  coinsGranted: number;
  xpGranted: number;
  coinsRequested: number;
  xpRequested: number;
  eligible: boolean;
  rewardNoteTh: string;
  wallet: ArenaBossWalletSnapshot | null;
}

export interface StartArenaBossRunResponse {
  ok: true;
  runId: string;
  mode: ArenaBossMode;
  question: ArenaBossQuestion;
  state: ArenaBossState;
  poolSize: number;
  seenInCycle: number;
  cycleReset: boolean;
  rewardRules: ArenaBossRewardRules;
}

export interface AnswerArenaBossRunResponse {
  ok: true;
  correct: boolean;
  flagged: boolean;
  correctIndex: number;
  explanationTh: string;
  damage: number;
  speedCrit: boolean;
  gameOver: boolean;
  victory: boolean;
  nextQuestion: ArenaBossQuestion | null;
  state: ArenaBossState;
  summary: ArenaBossRunSummary | null;
}

export interface NextArenaBossRunResponse {
  ok: true;
  /** Present only if the server chooses to serve the question here. */
  nextQuestion: ArenaBossQuestion | null;
  state: ArenaBossState | null;
}

export interface FiftyArenaBossRunResponse {
  ok: true;
  eliminatedIndices: number[];
}

export interface HintArenaBossRunResponse {
  ok: true;
  /** Hint text for the current question (server field: hintTh). */
  hint: string;
}

export interface HeartBoostArenaBossRunResponse {
  ok: true;
  state: ArenaBossState;
}

export interface FinishArenaBossRunResponse {
  ok: true;
  summary: ArenaBossRunSummary;
}

export interface AbandonArenaBossRunResponse {
  ok: true;
  abandoned: true;
}

/** Error with the HTTP status attached so the UI can offer resync on 409. */
export class ArenaBossRunError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = 'ArenaBossRunError';
    this.status = status;
  }
}

function thaiMessageForStatus(status: number, serverError?: string): string {
  if (status === 401 || status === 403) {
    return 'เซสชันหมดอายุหรือบัญชีไม่มีสิทธิ์เล่น กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง';
  }
  if (status === 404) {
    return 'ไม่พบรอบเกมนี้บนเซิร์ฟเวอร์ (อาจหมดอายุแล้ว) กรุณาเริ่มรอบใหม่';
  }
  if (status === 409) {
    return 'สถานะรอบบนเซิร์ฟเวอร์เปลี่ยนไปแล้ว (อาจบันทึกการเล่นนี้ไปแล้ว) กรุณากดจบรอบเพื่อซิงก์สรุปผลจากเซิร์ฟเวอร์';
  }
  if (status === 429) {
    return 'เรียกเซิร์ฟเวอร์เกมถี่เกินไป กรุณารอสักครู่แล้วลองใหม่';
  }
  if (serverError) return serverError;
  return 'เซิร์ฟเวอร์เกมตอบกลับไม่สำเร็จ กรุณาลองใหม่อีกครั้ง';
}

async function postArenaBossRun<T extends Record<string, unknown>>(
  path: string,
  body: Record<string, unknown>,
  opts?: { preferServerError?: boolean }
): Promise<T> {
  const user = firebaseAuth.currentUser;
  if (!user) {
    throw new ArenaBossRunError(
      'โหมดปราบบอสและ Speed Blitz ต้องเข้าสู่ระบบก่อน กรุณาเข้าสู่ระบบแล้วลองอีกครั้ง'
    );
  }
  let idToken: string;
  try {
    idToken = await getCachedIdToken(user);
  } catch {
    throw new ArenaBossRunError('ยืนยันตัวตนไม่สำเร็จ กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง');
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
    throw new ArenaBossRunError(
      'เชื่อมต่อเซิร์ฟเวอร์เกมไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'
    );
  }
  const data = (await res.json().catch(() => null)) as
    | (T & { error?: string; message?: string })
    | null;
  if (!res.ok || !data || (data as { ok?: boolean }).ok === false) {
    const serverError =
      typeof data?.error === 'string'
        ? data.error
        : typeof data?.message === 'string'
          ? data.message
          : undefined;
    // Power-up calls surface the server's specific Thai 409 reason
    // (no item / no hint on this question / already used this run)
    // instead of the generic resync message.
    throw new ArenaBossRunError(
      opts?.preferServerError && serverError
        ? serverError
        : thaiMessageForStatus(res.status, serverError),
      res.status
    );
  }
  return data;
}

function malformed(): ArenaBossRunError {
  return new ArenaBossRunError('เซิร์ฟเวอร์เกมส่งข้อมูลรอบเกมไม่ครบ กรุณาลองใหม่อีกครั้ง');
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeDeadlineAt(value: unknown, timeLeftSec: number | null): number | null {
  // Prefer relative timeLeftSec: a device clock ahead of the server must not
  // make a fresh blitz run look already expired. Server judges real expiry.
  if (timeLeftSec !== null && timeLeftSec > 0) {
    return Date.now() + timeLeftSec * 1000;
  }
  const numeric = asNumber(value);
  if (numeric !== null && numeric > 0) {
    // Tolerate epoch seconds as well as epoch milliseconds.
    return numeric < 1e12 ? numeric * 1000 : numeric;
  }
  if (typeof value === 'string' && value) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (timeLeftSec !== null && timeLeftSec > 0) {
    return Date.now() + timeLeftSec * 1000;
  }
  return null;
}

type RawState = Partial<Record<keyof ArenaBossState, unknown>> | null | undefined;

function normalizeState(raw: RawState): ArenaBossState {
  const timeLeftSec = asNumber(raw?.timeLeftSec);
  return {
    bossHp: asNumber(raw?.bossHp),
    maxHp: asNumber(raw?.maxHp),
    hearts: asNumber(raw?.hearts),
    combo: asNumber(raw?.combo) ?? 0,
    maxCombo: asNumber(raw?.maxCombo) ?? 0,
    correct: asNumber(raw?.correct) ?? 0,
    answered: asNumber(raw?.answered) ?? 0,
    deadlineAt: normalizeDeadlineAt(raw?.deadlineAt, timeLeftSec),
    timeLeftSec,
  };
}

function normalizeQuestion(raw: unknown): ArenaBossQuestion | null {
  if (!raw || typeof raw !== 'object') return null;
  const q = raw as Record<string, unknown>;
  if (typeof q.id !== 'string' || !q.id) return null;
  const questionText =
    typeof q.questionText === 'string'
      ? q.questionText
      : typeof q.question === 'string'
        ? q.question
        : '';
  if (!questionText) return null;
  if (!Array.isArray(q.choices) || q.choices.length < 2) return null;
  const choices = q.choices.map((c) => (typeof c === 'string' ? c : String(c ?? '')));
  return {
    id: q.id,
    subject: typeof q.subject === 'string' ? q.subject : '',
    subjectLabel: typeof q.subjectLabel === 'string' ? q.subjectLabel : '',
    questionText,
    choices,
    illustration_type: (typeof q.illustration_type === 'string'
      ? q.illustration_type
      : 'none') as IllustrationType,
    illustration_data:
      q.illustration_data && typeof q.illustration_data === 'object'
        ? (q.illustration_data as Record<string, unknown>)
        : null,
  };
}

function normalizeSummary(
  raw: unknown,
  fallbackMode: ArenaBossMode
): ArenaBossRunSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  const correct = asNumber(s.correct) ?? 0;
  const answered = asNumber(s.answered) ?? 0;
  const rawAccuracy = asNumber(s.accuracy);
  const accuracy =
    rawAccuracy === null
      ? answered > 0
        ? Math.round((correct / answered) * 100)
        : 0
      : rawAccuracy <= 1
        ? Math.round(rawAccuracy * 100)
        : Math.round(rawAccuracy);
  return {
    runId: typeof s.runId === 'string' ? s.runId : '',
    mode: s.mode === 'boss' || s.mode === 'blitz' ? s.mode : fallbackMode,
    correct,
    answered,
    accuracy,
    maxCombo: asNumber(s.maxCombo) ?? 0,
    victory: Boolean(s.victory),
    durationSec: asNumber(s.durationSec) ?? 0,
    coinsGranted: asNumber(s.coinsGranted) ?? 0,
    xpGranted: asNumber(s.xpGranted) ?? 0,
    coinsRequested: asNumber(s.coinsRequested) ?? 0,
    xpRequested: asNumber(s.xpRequested) ?? 0,
    eligible: Boolean(s.eligible),
    rewardNoteTh: typeof s.rewardNoteTh === 'string' ? s.rewardNoteTh : '',
    wallet:
      s.wallet && typeof s.wallet === 'object'
        ? (s.wallet as ArenaBossWalletSnapshot)
        : null,
  };
}

export async function startArenaBossRun(params: {
  mode: ArenaBossMode;
  bossId?: string;
  subject?: string;
}): Promise<StartArenaBossRunResponse> {
  const body: Record<string, unknown> = { mode: params.mode };
  if (params.bossId) body.bossId = params.bossId;
  if (params.subject) body.subject = params.subject;
  const data = await postArenaBossRun<Record<string, unknown>>('/api/game/arena/runs', body);
  const question = normalizeQuestion(data.question);
  if (typeof data.runId !== 'string' || !data.runId || !question) throw malformed();
  const mode: ArenaBossMode = data.mode === 'blitz' ? 'blitz' : params.mode;
  return {
    ok: true,
    runId: data.runId,
    mode,
    question,
    state: normalizeState(data.state as RawState),
    poolSize: asNumber(data.poolSize) ?? 0,
    seenInCycle: asNumber(data.seenInCycle) ?? 0,
    cycleReset: Boolean(data.cycleReset),
    rewardRules: {
      ...DEFAULT_ARENA_BOSS_REWARD_RULES[mode],
      ...((data.rewardRules as Partial<ArenaBossRewardRules> | undefined) ?? {}),
    },
  };
}

export async function answerArenaBossRun(
  runId: string,
  mode: ArenaBossMode,
  questionId: string,
  selectedIndex: number
): Promise<AnswerArenaBossRunResponse> {
  const data = await postArenaBossRun<Record<string, unknown>>(
    `/api/game/arena/runs/${encodeURIComponent(runId)}/answer`,
    { questionId, selectedIndex }
  );
  if (typeof data.correct !== 'boolean') throw malformed();
  return {
    ok: true,
    correct: data.correct,
    flagged: Boolean(data.flagged),
    correctIndex: asNumber(data.correctIndex) ?? selectedIndex,
    explanationTh: typeof data.explanationTh === 'string' ? data.explanationTh : '',
    damage: asNumber(data.damage) ?? 0,
    speedCrit: Boolean(data.speedCrit),
    gameOver: Boolean(data.gameOver),
    victory: Boolean(data.victory),
    nextQuestion: normalizeQuestion(data.nextQuestion),
    state: normalizeState(data.state as RawState),
    summary: normalizeSummary(data.summary, mode),
  };
}

export async function nextArenaBossRun(
  runId: string,
  questionId: string
): Promise<NextArenaBossRunResponse> {
  const data = await postArenaBossRun<Record<string, unknown>>(
    `/api/game/arena/runs/${encodeURIComponent(runId)}/next`,
    { questionId }
  );
  return {
    ok: true,
    nextQuestion: normalizeQuestion(data.nextQuestion ?? data.question),
    state: data.state ? normalizeState(data.state as RawState) : null,
  };
}

/**
 * 50:50 lifeline. The server may answer 400 when fifty is unsupported for
 * this mode/run — callers should disable the button gracefully on that.
 */
export async function fiftyArenaBossRun(
  runId: string,
  questionId: string
): Promise<FiftyArenaBossRunResponse> {
  const data = await postArenaBossRun<Record<string, unknown>>(
    `/api/game/arena/runs/${encodeURIComponent(runId)}/fifty`,
    { questionId }
  );
  const eliminated = Array.isArray(data.eliminatedIndices)
    ? data.eliminatedIndices.filter(
        (i): i is number => typeof i === 'number' && Number.isInteger(i) && i >= 0 && i <= 3
      )
    : [];
  return { ok: true, eliminatedIndices: [...new Set(eliminated)] };
}

/**
 * Hint radar lifeline: once per run. The server consumes one hintRadar
 * item from the arena inventory only on success — a 409 (question has no
 * hint, no item in inventory, or already used this run) consumes nothing,
 * and its Thai reason is surfaced verbatim via ArenaBossRunError.message.
 */
export async function hintArenaBossRun(
  runId: string,
  questionId: string
): Promise<HintArenaBossRunResponse> {
  const data = await postArenaBossRun<Record<string, unknown>>(
    `/api/game/arena/runs/${encodeURIComponent(runId)}/hint`,
    { questionId },
    { preferServerError: true }
  );
  const hint =
    typeof data.hintTh === 'string' && data.hintTh.trim()
      ? data.hintTh
      : typeof data.hint === 'string' && data.hint.trim()
        ? data.hint
        : '';
  if (!hint) throw malformed();
  return { ok: true, hint };
}

/**
 * Heart/time boost lifeline: once per run. Boss hearts +1 with no cap;
 * blitz deadline +15s instead. The server consumes one heartTimeBoost
 * item only on success; a 409 consumes nothing and its Thai reason is
 * surfaced verbatim via ArenaBossRunError.message. The returned state is
 * authoritative — apply it (hearts/deadline) rather than guessing locally.
 */
export async function heartBoostArenaBossRun(
  runId: string
): Promise<HeartBoostArenaBossRunResponse> {
  const data = await postArenaBossRun<Record<string, unknown>>(
    `/api/game/arena/runs/${encodeURIComponent(runId)}/heart-boost`,
    {},
    { preferServerError: true }
  );
  if (!data.state || typeof data.state !== 'object') throw malformed();
  return { ok: true, state: normalizeState(data.state as RawState) };
}

export async function finishArenaBossRun(
  runId: string,
  mode: ArenaBossMode
): Promise<FinishArenaBossRunResponse> {
  const data = await postArenaBossRun<Record<string, unknown>>(
    `/api/game/arena/runs/${encodeURIComponent(runId)}/finish`,
    {}
  );
  const summary = normalizeSummary(data.summary, mode);
  if (!summary) throw malformed();
  return { ok: true, summary };
}

export async function abandonArenaBossRun(
  runId: string
): Promise<AbandonArenaBossRunResponse> {
  await postArenaBossRun<Record<string, unknown>>(
    `/api/game/arena/runs/${encodeURIComponent(runId)}/abandon`,
    {}
  );
  return { ok: true, abandoned: true };
}
