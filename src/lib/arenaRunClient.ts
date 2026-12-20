import { firebaseAuth } from './firebaseClient';
import { getCachedIdToken } from './idTokenCache';
import type { IllustrationType } from '../types/exam';

/**
 * Server-scored Arena runs client (Tower Climb + Match Blitz).
 *
 * The server owns the whole run: it picks questions/cards from the main
 * bank (no repeats until the pool is exhausted, then the cycle resets),
 * judges every answer/match attempt, tracks hearts/floor/combo/score and
 * the match clock, and grants capped coins/XP at the end. Questions sent
 * to the client never include the correct answer or explanation, and
 * match cards never include a pair id — those only come back in the
 * verdict after the player acts.
 *
 * Reward caps (server-enforced, mirrored here only as display defaults):
 * tower <= 60 coins / 90 XP per run, daily source cap 180;
 * match <= 40 coins / 60 XP per run, daily source cap 120;
 * both inside the global 600 coins / 900 XP daily caps.
 */

export type ArenaRunMode = 'tower' | 'match';

/** A tower question as served during a run — no answer, no explanation. */
export interface ArenaRunQuestion {
  id: string;
  subject: string;
  subjectLabel: string;
  questionText: string;
  choices: string[];
  illustration_type: IllustrationType;
  illustration_data: Record<string, unknown> | null;
}

/** A match card as served during a run — no pair id client-side. */
export interface ArenaRunCard {
  cardId: string;
  side: 'left' | 'right';
  text: string;
  categoryTag: string;
  matched: boolean;
}

/** Authoritative run state snapshot from the server. */
export interface ArenaRunState {
  hearts: number;
  combo: number;
  maxCombo: number;
  correct: number;
  answered: number;
  floor: number;
  floorsCleared: number;
  multiplier: number;
  score: number;
  pairsMatched: number;
  wavesCleared: number;
  /** Epoch milliseconds when the match clock runs out, if any. */
  deadlineAt: number | null;
  timeLeftSec: number | null;
}

export interface ArenaRewardRules {
  maxCoinsPerRun: number;
  maxXpPerRun: number;
  dailySourceCap: number;
}

export const DEFAULT_ARENA_REWARD_RULES: Record<ArenaRunMode, ArenaRewardRules> = {
  tower: { maxCoinsPerRun: 60, maxXpPerRun: 90, dailySourceCap: 180 },
  match: { maxCoinsPerRun: 40, maxXpPerRun: 60, dailySourceCap: 120 },
};

/** Wallet snapshot returned with a run summary (display only). */
export interface ArenaWalletSnapshot {
  coins?: number;
  xp?: number;
  level?: number;
  [key: string]: unknown;
}

export interface ArenaRunSummary {
  runId: string;
  mode: ArenaRunMode;
  correct: number;
  answered: number;
  accuracy: number;
  maxCombo: number;
  floorsCleared: number;
  pairsMatched: number;
  wavesCleared: number;
  score: number;
  victory: boolean;
  durationSec: number;
  coinsGranted: number;
  xpGranted: number;
  coinsRequested: number;
  xpRequested: number;
  eligible: boolean;
  rewardNoteTh: string;
  wallet: ArenaWalletSnapshot | null;
}

export interface StartArenaRunResponse {
  ok: true;
  runId: string;
  mode: ArenaRunMode;
  question: ArenaRunQuestion | null;
  cards: ArenaRunCard[] | null;
  /** Pre-dealt next match wave, sent with the start payload (preload). */
  nextCards: ArenaRunCard[] | null;
  state: ArenaRunState;
  poolSize: number;
  seenInCycle: number;
  cycleReset: boolean;
  rewardRules: ArenaRewardRules;
}

export interface AnswerArenaRunResponse {
  ok: true;
  correct: boolean;
  flagged: boolean;
  correctIndex: number;
  explanationTh: string;
  speedCrit: boolean;
  gameOver: boolean;
  victory: boolean;
  nextQuestion: ArenaRunQuestion | null;
  state: ArenaRunState;
  summary: ArenaRunSummary | null;
}

export interface PushArenaRunResponse {
  ok: true;
  state: ArenaRunState;
  nextQuestion: ArenaRunQuestion | null;
}

export interface FiftyArenaRunResponse {
  ok: true;
  eliminatedIndices: number[];
}

export interface HintArenaRunResponse {
  ok: true;
  /** Hint text for the current question (server field: hintTh). */
  hint: string;
}

export interface HeartBoostArenaRunResponse {
  ok: true;
  state: ArenaRunState;
}

export interface MatchAttemptResponse {
  ok: true;
  matched: boolean;
  flagged: boolean;
  score: number;
  combo: number;
  maxCombo: number;
  pairsMatched: number;
  wavesCleared: number;
  timeLeftSec: number | null;
  deadlineAt: number | null;
  cards: ArenaRunCard[] | null;
  nextCards: ArenaRunCard[] | null;
  poolSize: number;
  seenInCycle: number;
  cycleReset: boolean;
  waveCleared: boolean;
  gameOver: boolean;
  summary: ArenaRunSummary | null;
}

export interface FinishArenaRunResponse {
  ok: true;
  summary: ArenaRunSummary;
}

export interface AbandonArenaRunResponse {
  ok: true;
  abandoned: true;
}

/** Error with the HTTP status attached so the UI can offer resync on 409. */
export class ArenaRunError extends Error {
  readonly status: number | null;
  /** Machine code from the server, e.g. RUN_NOT_FOUND for a lost run. */
  readonly code: string | null;

  constructor(message: string, status: number | null = null, code: string | null = null) {
    super(message);
    this.name = 'ArenaRunError';
    this.status = status;
    this.code = code;
  }
}

export function isRunNotFoundError(err: unknown): boolean {
  return err instanceof ArenaRunError && (err.code === 'RUN_NOT_FOUND' || err.status === 404);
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

let warmPromise: Promise<void> | null = null;
/**
 * Warm the connection + auth token before the player taps start (call on
 * entering Game Arena / hovering or touching a match deck card), so the
 * start request reuses a live connection instead of paying DNS/TLS/token
 * latency on a cold Render instance.
 */
export function warmArenaConnection(): void {
  if (warmPromise) return;
  warmPromise = (async () => {
    try {
      const user = firebaseAuth.currentUser;
      if (user) await getCachedIdToken(user);
      await fetch('/api/health', { method: 'GET', credentials: 'include' });
    } catch {
      /* best-effort warm-up only */
    }
  })().finally(() => {
    // Allow re-warming after a while (connection may have gone idle).
    window.setTimeout(() => {
      warmPromise = null;
    }, 60_000);
  });
}

async function postArenaRun<T extends { ok: boolean }>(
  path: string,
  body: Record<string, unknown>,
  opts?: { preferServerError?: boolean }
): Promise<T> {
  const user = firebaseAuth.currentUser;
  if (!user) {
    throw new ArenaRunError(
      'โหมดเกมนี้ต้องเข้าสู่ระบบก่อน กรุณาเข้าสู่ระบบแล้วลองอีกครั้ง'
    );
  }

  const attemptFetch = async (forceRefresh: boolean): Promise<Response> => {
    let idToken: string;
    try {
      idToken = await getCachedIdToken(user, { forceRefresh });
    } catch {
      throw new ArenaRunError('ยืนยันตัวตนไม่สำเร็จ กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง');
    }
    try {
      return await fetch(path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Authorization: `Bearer ${idToken}`,
        },
        credentials: 'include',
        keepalive: true,
        body: JSON.stringify(body),
      });
    } catch {
      throw new ArenaRunError(
        'เชื่อมต่อเซิร์ฟเวอร์เกมไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'
      );
    }
  };

  let res = await attemptFetch(false);
  // A cached token can be rejected after a server restart/clock shift:
  // force one fresh token and retry instead of failing the flip.
  if (res.status === 401) {
    res = await attemptFetch(true);
  }
  const data = (await res.json().catch(() => null)) as
    | (T & { error?: string; message?: string; code?: string })
    | null;
  if (!res.ok || !data || data.ok === false) {
    const serverError =
      typeof data?.error === 'string'
        ? data.error
        : typeof data?.message === 'string'
          ? data.message
          : undefined;
    // Power-up calls surface the server's specific Thai 409 reason
    // (no item / no hint on this question / already used this run)
    // instead of the generic resync message.
    throw new ArenaRunError(
      opts?.preferServerError && serverError
        ? serverError
        : thaiMessageForStatus(res.status, serverError),
      res.status,
      typeof data?.code === 'string' ? data.code : null
    );
  }
  return data;
}

function malformed(): ArenaRunError {
  return new ArenaRunError('เซิร์ฟเวอร์เกมส่งข้อมูลรอบเกมไม่ครบ กรุณาลองใหม่อีกครั้ง');
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Accept epoch ms, epoch seconds, or an ISO string; always return epoch ms. */
function normalizeDeadlineAt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value > 1e11 ? value : value * 1000;
  }
  if (typeof value === 'string' && value) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

type RawState = Partial<Record<keyof ArenaRunState, unknown>> | null | undefined;

function normalizeState(raw: RawState, prev?: ArenaRunState): ArenaRunState {
  const base: ArenaRunState = prev ?? {
    hearts: 3,
    combo: 0,
    maxCombo: 0,
    correct: 0,
    answered: 0,
    floor: 1,
    floorsCleared: 0,
    multiplier: 1,
    score: 0,
    pairsMatched: 0,
    wavesCleared: 0,
    deadlineAt: null,
    timeLeftSec: null,
  };
  if (!raw || typeof raw !== 'object') return { ...base };
  return {
    hearts: num(raw.hearts, base.hearts),
    combo: num(raw.combo, base.combo),
    maxCombo: num(raw.maxCombo, base.maxCombo),
    correct: num(raw.correct, base.correct),
    answered: num(raw.answered, base.answered),
    floor: num(raw.floor, base.floor),
    floorsCleared: num(raw.floorsCleared, base.floorsCleared),
    multiplier: num(raw.multiplier, base.multiplier),
    score: num(raw.score, base.score),
    pairsMatched: num(raw.pairsMatched, base.pairsMatched),
    wavesCleared: num(raw.wavesCleared, base.wavesCleared),
    deadlineAt:
      raw.deadlineAt === undefined ? base.deadlineAt : normalizeDeadlineAt(raw.deadlineAt),
    timeLeftSec:
      raw.timeLeftSec === undefined
        ? base.timeLeftSec
        : typeof raw.timeLeftSec === 'number' && Number.isFinite(raw.timeLeftSec)
          ? raw.timeLeftSec
          : null,
  };
}

function normalizeSummary(
  raw: ArenaRunSummary | null | undefined,
  mode: ArenaRunMode
): ArenaRunSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    runId: typeof raw.runId === 'string' ? raw.runId : '',
    mode: raw.mode === 'match' || raw.mode === 'tower' ? raw.mode : mode,
    correct: num(raw.correct, 0),
    answered: num(raw.answered, 0),
    accuracy: num(raw.accuracy, 0),
    maxCombo: num(raw.maxCombo, 0),
    floorsCleared: num(raw.floorsCleared, 0),
    pairsMatched: num(raw.pairsMatched, 0),
    wavesCleared: num(raw.wavesCleared, 0),
    score: num(raw.score, 0),
    victory: Boolean(raw.victory),
    durationSec: num(raw.durationSec, 0),
    coinsGranted: num(raw.coinsGranted, 0),
    xpGranted: num(raw.xpGranted, 0),
    coinsRequested: num(raw.coinsRequested, num(raw.coinsGranted, 0)),
    xpRequested: num(raw.xpRequested, num(raw.xpGranted, 0)),
    eligible: raw.eligible !== false,
    rewardNoteTh: typeof raw.rewardNoteTh === 'string' ? raw.rewardNoteTh : '',
    wallet: raw.wallet && typeof raw.wallet === 'object' ? raw.wallet : null,
  };
}

function normalizeCards(raw: ArenaRunCard[] | null | undefined): ArenaRunCard[] | null {
  if (!Array.isArray(raw)) return null;
  const cards = raw
    .filter((c) => c && typeof c.cardId === 'string' && typeof c.text === 'string')
    .map((c) => ({
      cardId: c.cardId,
      side: c.side === 'right' ? ('right' as const) : ('left' as const),
      text: c.text,
      categoryTag: typeof c.categoryTag === 'string' ? c.categoryTag : '',
      matched: Boolean(c.matched),
    }));
  return cards.length > 0 ? cards : null;
}

function normalizeQuestion(
  raw: ArenaRunQuestion | null | undefined
): ArenaRunQuestion | null {
  if (!raw || typeof raw.id !== 'string' || !Array.isArray(raw.choices)) return null;
  return {
    id: raw.id,
    subject: typeof raw.subject === 'string' ? raw.subject : '',
    subjectLabel: typeof raw.subjectLabel === 'string' ? raw.subjectLabel : '',
    questionText: typeof raw.questionText === 'string' ? raw.questionText : '',
    choices: raw.choices.map((c) => String(c)),
    illustration_type: raw.illustration_type ?? 'none',
    illustration_data:
      raw.illustration_data && typeof raw.illustration_data === 'object'
        ? raw.illustration_data
        : null,
  };
}

export async function startArenaRun(params: {
  mode: ArenaRunMode;
  subject?: string;
  deckId?: string;
}): Promise<StartArenaRunResponse> {
  const body: Record<string, unknown> = { mode: params.mode };
  if (params.subject) body.subject = params.subject;
  if (params.deckId) body.deckId = params.deckId;
  const data = await postArenaRun<StartArenaRunResponse>('/api/game/arena/runs', body);
  if (!data.runId) throw malformed();
  const question = normalizeQuestion(data.question);
  const cards = normalizeCards(data.cards);
  const nextCards = normalizeCards(data.nextCards);
  if (params.mode === 'tower' && !question) throw malformed();
  if (params.mode === 'match' && !cards) throw malformed();
  return {
    ...data,
    mode: params.mode,
    question,
    cards,
    nextCards,
    state: normalizeState(data.state as RawState),
    poolSize: num(data.poolSize, 0),
    seenInCycle: num(data.seenInCycle, 0),
    cycleReset: Boolean(data.cycleReset),
    rewardRules: { ...DEFAULT_ARENA_REWARD_RULES[params.mode], ...(data.rewardRules ?? {}) },
  };
}

export async function answerArenaRun(
  runId: string,
  questionId: string,
  selectedIndex: number,
  prevState?: ArenaRunState
): Promise<AnswerArenaRunResponse> {
  const data = await postArenaRun<AnswerArenaRunResponse>(
    `/api/game/arena/runs/${encodeURIComponent(runId)}/answer`,
    { questionId, selectedIndex }
  );
  if (typeof data.correct !== 'boolean' || typeof data.correctIndex !== 'number') {
    throw malformed();
  }
  return {
    ...data,
    flagged: Boolean(data.flagged),
    explanationTh: typeof data.explanationTh === 'string' ? data.explanationTh : '',
    speedCrit: Boolean(data.speedCrit),
    gameOver: Boolean(data.gameOver),
    victory: Boolean(data.victory),
    nextQuestion: normalizeQuestion(data.nextQuestion),
    state: normalizeState(data.state as RawState, prevState),
    summary: normalizeSummary(data.summary, 'tower'),
  };
}

/** Tell the server the next question is now on screen (starts its clock). */
export async function nextArenaRunQuestion(
  runId: string,
  questionId: string
): Promise<{ ok: true }> {
  return postArenaRun<{ ok: true }>(
    `/api/game/arena/runs/${encodeURIComponent(runId)}/next`,
    { questionId }
  );
}

/** Tower milestone: push luck into the next tier instead of cashing out. */
export async function pushArenaRun(
  runId: string,
  prevState?: ArenaRunState
): Promise<PushArenaRunResponse> {
  const data = await postArenaRun<PushArenaRunResponse>(
    `/api/game/arena/runs/${encodeURIComponent(runId)}/push`,
    {}
  );
  return {
    ...data,
    state: normalizeState(data.state as RawState, prevState),
    nextQuestion: normalizeQuestion(data.nextQuestion),
  };
}

/**
 * 50:50 lifeline. The server may not support it yet and answer 400 —
 * callers must handle that gracefully (disable the button, keep playing).
 */
export async function fiftyArenaRun(
  runId: string,
  questionId: string
): Promise<FiftyArenaRunResponse> {
  const data = await postArenaRun<FiftyArenaRunResponse>(
    `/api/game/arena/runs/${encodeURIComponent(runId)}/fifty`,
    { questionId }
  );
  if (!Array.isArray(data.eliminatedIndices)) throw malformed();
  return {
    ...data,
    eliminatedIndices: data.eliminatedIndices.filter(
      (i) => typeof i === 'number' && Number.isInteger(i)
    ),
  };
}

/**
 * Hint radar lifeline: once per run. The server consumes one hintRadar
 * item from the arena inventory only on success — a 409 (question has no
 * hint, no item in inventory, or already used this run) consumes nothing,
 * and its Thai reason is surfaced verbatim via ArenaRunError.message.
 */
export async function hintArenaRun(
  runId: string,
  questionId: string
): Promise<HintArenaRunResponse> {
  const data = await postArenaRun<{ ok: true; hintTh?: unknown; hint?: unknown }>(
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
 * Heart/time boost lifeline: once per run. Tower (and boss) hearts +1
 * with no cap; blitz deadline +15s instead. The server consumes one
 * heartTimeBoost item only on success; a 409 consumes nothing and its
 * Thai reason is surfaced verbatim via ArenaRunError.message.
 */
export async function heartBoostArenaRun(
  runId: string,
  prevState?: ArenaRunState
): Promise<HeartBoostArenaRunResponse> {
  const data = await postArenaRun<HeartBoostArenaRunResponse>(
    `/api/game/arena/runs/${encodeURIComponent(runId)}/heart-boost`,
    {},
    { preferServerError: true }
  );
  return { ok: true, state: normalizeState(data.state as RawState, prevState) };
}

function normalizeMatchVerdict(data: MatchAttemptResponse): MatchAttemptResponse {
  return {
    ...data,
    flagged: Boolean(data.flagged),
    score: num(data.score, 0),
    combo: num(data.combo, 0),
    maxCombo: num(data.maxCombo, 0),
    pairsMatched: num(data.pairsMatched, 0),
    wavesCleared: num(data.wavesCleared, 0),
    timeLeftSec:
      typeof data.timeLeftSec === 'number' && Number.isFinite(data.timeLeftSec)
        ? data.timeLeftSec
        : null,
    deadlineAt: normalizeDeadlineAt(data.deadlineAt),
    cards: normalizeCards(data.cards),
    nextCards: normalizeCards(data.nextCards),
    poolSize: num(data.poolSize, 0),
    seenInCycle: num(data.seenInCycle, 0),
    cycleReset: Boolean(data.cycleReset),
    waveCleared: Boolean(data.waveCleared),
    gameOver: Boolean(data.gameOver),
    summary: normalizeSummary(data.summary, 'match'),
  };
}

export async function matchAttemptArenaRun(
  runId: string,
  cardA: string,
  cardB: string,
  clientAttemptAt: number = Date.now()
): Promise<MatchAttemptResponse> {
  const data = await postArenaRun<MatchAttemptResponse>(
    `/api/game/arena/runs/${encodeURIComponent(runId)}/match-attempt`,
    { cardA, cardB, clientAttemptAt }
  );
  if (typeof data.matched !== 'boolean') throw malformed();
  return normalizeMatchVerdict(data);
}

export interface MatchAttemptInput {
  cardA: string;
  cardB: string;
  clientAttemptAt: number;
}

/**
 * Batched match attempts: rapid taps are judged in ONE request instead
 * of a serialized round-trip per pair. Verdicts return in tap order;
 * entries the server rejected individually come back as null.
 */
export async function matchAttemptsArenaRun(
  runId: string,
  attempts: MatchAttemptInput[]
): Promise<(MatchAttemptResponse | null)[]> {
  const data = await postArenaRun<{
    ok: true;
    verdicts: (MatchAttemptResponse & { ok: boolean })[];
  }>(`/api/game/arena/runs/${encodeURIComponent(runId)}/match-attempts`, {
    attempts,
  });
  if (!Array.isArray(data.verdicts)) throw malformed();
  return data.verdicts.map((v) =>
    v && v.ok && typeof v.matched === 'boolean' ? normalizeMatchVerdict(v) : null
  );
}

export async function finishArenaRun(
  runId: string,
  mode: ArenaRunMode
): Promise<FinishArenaRunResponse> {
  const data = await postArenaRun<FinishArenaRunResponse>(
    `/api/game/arena/runs/${encodeURIComponent(runId)}/finish`,
    {}
  );
  const summary = normalizeSummary(data.summary, mode);
  if (!summary) throw malformed();
  return { ...data, summary };
}

export async function abandonArenaRun(runId: string): Promise<AbandonArenaRunResponse> {
  return postArenaRun<AbandonArenaRunResponse>(
    `/api/game/arena/runs/${encodeURIComponent(runId)}/abandon`,
    {}
  );
}

export interface MatchSyncResponse {
  ok: true;
  status: string;
  score: number;
  combo: number;
  maxCombo: number;
  pairsMatched: number;
  wavesCleared: number;
  timeLeftSec: number | null;
  deadlineAt: number | null;
  cards: ArenaRunCard[] | null;
  nextCards: ArenaRunCard[] | null;
  poolSize: number;
  seenInCycle: number;
  cycleReset: boolean;
  gameOver: boolean;
  summary: ArenaRunSummary | null;
}

/** Resync authoritative match state after a lost/failed attempt response. */
export async function syncMatchArenaRun(runId: string): Promise<MatchSyncResponse> {
  const data = await postArenaRun<MatchSyncResponse>(
    `/api/game/arena/runs/${encodeURIComponent(runId)}/sync`,
    {}
  );
  return {
    ...data,
    score: num(data.score, 0),
    combo: num(data.combo, 0),
    maxCombo: num(data.maxCombo, 0),
    pairsMatched: num(data.pairsMatched, 0),
    wavesCleared: num(data.wavesCleared, 0),
    timeLeftSec:
      typeof data.timeLeftSec === 'number' && Number.isFinite(data.timeLeftSec)
        ? data.timeLeftSec
        : null,
    deadlineAt: normalizeDeadlineAt(data.deadlineAt),
    cards: normalizeCards(data.cards),
    nextCards: normalizeCards(data.nextCards),
    poolSize: num(data.poolSize, 0),
    seenInCycle: num(data.seenInCycle, 0),
    cycleReset: Boolean(data.cycleReset),
    gameOver: Boolean(data.gameOver),
    summary: normalizeSummary(data.summary, 'match'),
  };
}
