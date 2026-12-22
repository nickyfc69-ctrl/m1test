import { firebaseAuth } from './firebaseClient';
import { getCachedIdToken } from './idTokenCache';
import type { IllustrationType } from '../types/exam';

/**
 * Game expansion client: daily missions, badges, weekly leaderboard and
 * friend challenges. Everything is server-authoritative — this client only
 * sends intents (claim / create / join / start / answer) and renders what
 * the server returns. It never computes scores, rewards or results itself.
 *
 * Contract (server implemented in parallel; shapes normalized defensively
 * so wrapper/optional-field differences do not break the UI):
 *   GET  /api/game/expansion/me
 *   POST /api/game/expansion/weekly/claim
 *   POST /api/game/challenges {subject} -> {code, expiresAt}
 *   POST /api/game/challenges/:code/join
 *   POST /api/game/challenges/:code/start -> {question, timeLeftSec}
 *   POST /api/game/challenges/:code/answer {index, choice}
 *        -> {correct, score, nextQuestion|null, finished}
 *   GET  /api/game/challenges/:code
 */

export interface ExpansionMission {
  id: string;
  label: string;
  desc: string;
  target: number;
  progress: number;
  /** เหรียญรางวัล (0 ถ้าเซิร์ฟเวอร์ส่งรางวัลเป็นข้อความอย่างเดียว) */
  reward: number;
  rewardLabel: string;
  claimed: boolean;
  claimable: boolean;
}

export interface ExpansionBadge {
  id: string;
  label: string;
  desc: string;
  earned: boolean;
  earnedAt: string | null;
  reward: number;
  rewardLabel: string;
}

export interface WeeklyTopEntry {
  uid: string;
  name: string;
  score: number;
  rank: number;
}

export interface WeeklyPrevious {
  weekKey: string;
  myRank: number | null;
  claimable: boolean;
  claimed: boolean;
  reward: number;
  rewardLabel: string;
}

export interface ExpansionWeekly {
  weekKey: string;
  myRank: number | null;
  myScore: number;
  top: WeeklyTopEntry[];
  previous: WeeklyPrevious | null;
}

export interface ExpansionChallenge {
  code: string;
  status: string;
  subject: string;
  createdAt: string | null;
  expiresAt: string | null;
  myScore: number | null;
  opponentScore: number | null;
  opponentName: string;
  /** ผลดิบจากเซิร์ฟเวอร์ เช่น win/lose/draw หรือ '' ถ้ายังไม่ตัดสิน */
  result: string;
  myFinished: boolean;
  opponentFinished: boolean;
}

export interface GameExpansionMe {
  missions: ExpansionMission[];
  badges: ExpansionBadge[];
  weekly: ExpansionWeekly;
  challenges: ExpansionChallenge[];
}

export interface ChallengeQuestion {
  index: number;
  total: number;
  stem: string;
  choices: string[];
  illustrationType: IllustrationType;
  illustrationData: Record<string, unknown> | null;
}

export interface ChallengeStartResult {
  question: ChallengeQuestion;
  timeLeftSec: number | null;
  challenge: ExpansionChallenge | null;
}

export interface ChallengeAnswerResult {
  correct: boolean;
  score: number;
  nextQuestion: ChallengeQuestion | null;
  finished: boolean;
  correctIndex: number | null;
  explanation: string;
  timeLeftSec: number | null;
  challenge: ExpansionChallenge | null;
}

export interface WeeklyClaimResult {
  reward: number;
  rewardLabel: string;
  message: string;
}

export class GameExpansionError extends Error {
  readonly status: number | null;
  readonly code: string | null;
  constructor(message: string, status: number | null = null, code: string | null = null) {
    super(message);
    this.name = 'GameExpansionError';
    this.status = status;
    this.code = code;
  }
}

/** เซิร์ฟเวอร์ยังไม่มี endpoint นี้ (ยังไม่ deploy) — UI แสดงข้อความพร้อมปุ่มลองใหม่ */
export function isExpansionNotDeployedError(err: unknown): boolean {
  return err instanceof GameExpansionError && err.status === 404;
}

/* ============================ normalize ============================ */

type Raw = Record<string, unknown>;

function asRecord(v: unknown): Raw | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : null;
}
function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : fallback;
}
function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : null;
}
function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}
function bool(v: unknown): boolean {
  return v === true;
}

/** วันที่จากเซิร์ฟเวอร์: ISO string / epoch ms / epoch sec -> ISO string */
function dateStr(v: unknown): string | null {
  if (typeof v === 'string' && v.trim()) {
    const parsed = Date.parse(v);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : v;
  }
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
    const ms = v > 1e11 ? v : v * 1000;
    return new Date(ms).toISOString();
  }
  return null;
}

/** รางวัลอาจเป็นตัวเลขเหรียญ, ข้อความ หรือ {coins, xp, label} */
function normalizeReward(v: unknown): { reward: number; rewardLabel: string } {
  if (typeof v === 'number' && Number.isFinite(v)) {
    const coins = Math.max(0, Math.floor(v));
    return { reward: coins, rewardLabel: coins > 0 ? `${coins} เหรียญ` : '' };
  }
  if (typeof v === 'string' && v.trim()) return { reward: 0, rewardLabel: v.trim() };
  const rec = asRecord(v);
  if (rec) {
    const coins = Math.max(0, num(rec.coins, num(rec.rewardCoins, num(rec.amount))));
    const xp = Math.max(0, num(rec.xp, num(rec.rewardXp)));
    const label = str(rec.label) || str(rec.labelTh) || str(rec.titleTh);
    if (label) return { reward: coins, rewardLabel: label };
    const parts: string[] = [];
    if (coins > 0) parts.push(`${coins} เหรียญ`);
    if (xp > 0) parts.push(`${xp} XP`);
    return { reward: coins, rewardLabel: parts.join(' + ') };
  }
  return { reward: 0, rewardLabel: '' };
}

function normalizeMission(raw: unknown): ExpansionMission | null {
  const rec = asRecord(raw);
  if (!rec || typeof rec.id !== 'string' || !rec.id) return null;
  const target = Math.max(1, num(rec.target, 1));
  const progress = Math.max(0, num(rec.progress));
  const claimed = bool(rec.claimed);
  const { reward, rewardLabel } = normalizeReward(
    rec.reward ?? rec.rewardCoins ?? rec.coins
  );
  return {
    id: rec.id,
    label: str(rec.label) || str(rec.labelTh) || str(rec.titleTh) || rec.id,
    desc: str(rec.desc) || str(rec.description) || str(rec.descTh),
    target,
    progress,
    reward,
    rewardLabel,
    claimed,
    claimable:
      typeof rec.claimable === 'boolean' ? rec.claimable && !claimed : progress >= target && !claimed,
  };
}

function normalizeBadge(raw: unknown): ExpansionBadge | null {
  const rec = asRecord(raw);
  if (!rec || typeof rec.id !== 'string' || !rec.id) return null;
  const earnedAt = dateStr(rec.earnedAt ?? rec.unlockedAt);
  const { reward, rewardLabel } = normalizeReward(rec.reward ?? rec.rewardCoins);
  return {
    id: rec.id,
    label: str(rec.label) || str(rec.labelTh) || str(rec.titleTh) || rec.id,
    desc: str(rec.desc) || str(rec.description) || str(rec.descTh),
    earned: bool(rec.earned) || bool(rec.unlocked) || earnedAt !== null,
    earnedAt,
    reward,
    rewardLabel,
  };
}

function normalizeWeekly(raw: unknown): ExpansionWeekly {
  const rec = asRecord(raw) ?? {};
  const topRaw = Array.isArray(rec.top) ? rec.top : Array.isArray(rec.leaderboard) ? rec.leaderboard : [];
  const top = topRaw
    .map((entry, i) => {
      const e = asRecord(entry);
      if (!e) return null;
      return {
        uid: str(e.uid) || str(e.userId) || str(e.id),
        name: str(e.name) || str(e.displayName) || str(e.studentName) || 'เพื่อนนักเรียน',
        score: Math.max(0, num(e.score)),
        rank: Math.max(1, num(e.rank, i + 1)),
      } satisfies WeeklyTopEntry;
    })
    .filter((e): e is WeeklyTopEntry => e !== null)
    .sort((a, b) => a.rank - b.rank);
  const prev = asRecord(rec.previous);
  const previous: WeeklyPrevious | null = prev
    ? {
        weekKey: str(prev.weekKey),
        myRank: numOrNull(prev.myRank ?? prev.rank),
        claimable: bool(prev.claimable),
        claimed: bool(prev.claimed),
        ...normalizeReward(prev.reward ?? prev.rewardCoins),
      }
    : null;
  return {
    weekKey: str(rec.weekKey),
    myRank: numOrNull(rec.myRank ?? rec.rank),
    myScore: Math.max(0, num(rec.myScore ?? rec.score)),
    top,
    previous,
  };
}

/** ผลการแข่งขันอาจเป็น string หรือ object {outcome/result/winner} */
function normalizeResult(v: unknown): string {
  if (typeof v === 'string') return v.trim().toLowerCase();
  const rec = asRecord(v);
  if (rec) {
    return (
      str(rec.outcome) || str(rec.result) || str(rec.status) || str(rec.winner)
    )
      .trim()
      .toLowerCase();
  }
  return '';
}

export function normalizeChallenge(raw: unknown): ExpansionChallenge | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const nested = asRecord(rec.challenge);
  const c = nested && (typeof nested.code === 'string' || typeof rec.code !== 'string') ? nested : rec;
  const code = str(c.code).trim().toUpperCase();
  if (!code) return null;
  return {
    code,
    status: (str(c.status) || 'waiting').trim().toLowerCase(),
    subject: str(c.subject),
    createdAt: dateStr(c.createdAt),
    expiresAt: dateStr(c.expiresAt),
    myScore: numOrNull(c.myScore ?? c.score),
    opponentScore: numOrNull(c.opponentScore),
    opponentName: str(c.opponentName) || str(c.opponentDisplayName),
    result: normalizeResult(c.result),
    myFinished:
      bool(c.myFinished) ||
      bool(c.finishedByMe) ||
      ['waiting_opponent', 'awaiting_opponent', 'my_finished', 'finished_by_me'].includes(
        (str(c.status) || '').trim().toLowerCase()
      ) ||
      ['win', 'won', 'victory', 'lose', 'loss', 'lost', 'defeat', 'draw', 'tie'].includes(
        normalizeResult(c.result)
      ),
    opponentFinished: bool(c.opponentFinished),
  };
}

const ILLUSTRATION_TYPES: IllustrationType[] = [
  'none',
  'geometry',
  'bar_model',
  'fraction_number_line',
  'science_experiment',
  'circuit',
  'human_body',
  'chart_table',
  'map_timeline',
  'english_scene',
  'thai_reading',
  'aptitude_pattern',
];

/**
 * illustration อาจเป็น null, string ชนิดภาพ หรือ object
 * {type, data} / {illustration_type, illustration_data}
 */
function normalizeIllustration(v: unknown): {
  illustrationType: IllustrationType;
  illustrationData: Record<string, unknown> | null;
} {
  const toType = (s: string): IllustrationType =>
    ILLUSTRATION_TYPES.includes(s as IllustrationType) ? (s as IllustrationType) : 'none';
  if (typeof v === 'string') return { illustrationType: toType(v), illustrationData: null };
  const rec = asRecord(v);
  if (rec) {
    const type = toType(str(rec.type) || str(rec.illustration_type) || str(rec.illustrationType));
    const data = asRecord(rec.data) ?? asRecord(rec.illustration_data) ?? asRecord(rec.illustrationData);
    return { illustrationType: type, illustrationData: data };
  }
  return { illustrationType: 'none', illustrationData: null };
}

export function normalizeChallengeQuestion(raw: unknown): ChallengeQuestion | null {
  const rec = asRecord(raw);
  if (!rec || !Array.isArray(rec.choices) || rec.choices.length === 0) return null;
  const stem = str(rec.stem) || str(rec.questionText) || str(rec.question) || str(rec.text);
  if (!stem) return null;
  const illustration =
    rec.illustration !== undefined
      ? normalizeIllustration(rec.illustration)
      : normalizeIllustration({
          type: rec.illustration_type ?? rec.illustrationType,
          data: rec.illustration_data ?? rec.illustrationData,
        });
  return {
    index: Math.max(0, num(rec.index)),
    total: Math.max(1, num(rec.total, 10)),
    stem,
    choices: rec.choices.map((c) => String(c)),
    ...illustration,
  };
}

function normalizeMe(raw: unknown): GameExpansionMe | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const root =
    asRecord(rec.me) ?? asRecord(rec.expansion) ?? asRecord(rec.data) ?? rec;
  if (
    !Array.isArray(root.missions) &&
    !Array.isArray(root.badges) &&
    !asRecord(root.weekly) &&
    !Array.isArray(root.challenges)
  ) {
    return null;
  }
  return {
    missions: (Array.isArray(root.missions) ? root.missions : [])
      .map(normalizeMission)
      .filter((m): m is ExpansionMission => m !== null),
    badges: (Array.isArray(root.badges) ? root.badges : [])
      .map(normalizeBadge)
      .filter((b): b is ExpansionBadge => b !== null),
    weekly: normalizeWeekly(root.weekly),
    challenges: (Array.isArray(root.challenges) ? root.challenges : [])
      .map(normalizeChallenge)
      .filter((c): c is ExpansionChallenge => c !== null),
  };
}

/* ============================ fetch ============================ */

function thaiMessageForStatus(status: number, serverError?: string): string {
  if (status === 401 || status === 403) {
    return 'เซสชันหมดอายุหรือบัญชีไม่มีสิทธิ์ กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง';
  }
  if (status === 404) {
    return 'ฟีเจอร์นี้ยังไม่เปิดใช้งานบนเซิร์ฟเวอร์ (อาจอยู่ระหว่างอัปเดต) กรุณารอสักครู่แล้วกดลองใหม่';
  }
  if (status === 429) return 'ทำรายการถี่เกินไป กรุณารอสักครู่แล้วลองใหม่';
  if (serverError) return serverError;
  return 'เซิร์ฟเวอร์ตอบกลับไม่สำเร็จ กรุณาลองใหม่อีกครั้ง';
}

async function expansionApi(
  path: string,
  init: { method: 'GET' | 'POST'; body?: unknown }
): Promise<Raw> {
  const user = firebaseAuth.currentUser;
  if (!user) {
    throw new GameExpansionError(
      'ต้องเข้าสู่ระบบก่อนจึงจะใช้ภารกิจ เหรียญตรา และท้าทายเพื่อนได้',
      401,
      'NOT_SIGNED_IN'
    );
  }
  const attemptFetch = async (forceRefresh: boolean): Promise<Response> => {
    let idToken: string;
    try {
      idToken = await getCachedIdToken(user, { forceRefresh });
    } catch {
      throw new GameExpansionError(
        'ยืนยันตัวตนไม่สำเร็จ กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง',
        401,
        'AUTH_FAILED'
      );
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
      throw new GameExpansionError(
        'เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่',
        0,
        'OFFLINE'
      );
    }
  };

  let res = await attemptFetch(false);
  if (res.status === 401) res = await attemptFetch(true);
  const data = (await res.json().catch(() => null)) as Raw | null;
  if (!res.ok || !data || data.ok === false) {
    const serverError =
      typeof data?.error === 'string'
        ? data.error
        : typeof asRecord(data?.error)?.message === 'string'
          ? (asRecord(data?.error)?.message as string)
          : typeof data?.message === 'string'
            ? data.message
            : undefined;
    const code =
      typeof data?.code === 'string'
        ? data.code
        : typeof asRecord(data?.error)?.code === 'string'
          ? (asRecord(data?.error)?.code as string)
          : null;
    // 400/409: เหตุผลเฉพาะจากเซิร์ฟเวอร์ (เช่น โค้ดหมดอายุ / รับรางวัลไปแล้ว) สำคัญกว่าข้อความทั่วไป
    throw new GameExpansionError(
      (res.status === 400 || res.status === 409) && serverError
        ? serverError
        : thaiMessageForStatus(res.status, serverError),
      res.status,
      code
    );
  }
  return data;
}

function malformed(): GameExpansionError {
  return new GameExpansionError('เซิร์ฟเวอร์ส่งข้อมูลมาไม่ครบ กรุณาลองใหม่อีกครั้ง');
}

export async function fetchGameExpansionMe(): Promise<GameExpansionMe> {
  const data = await expansionApi('/api/game/expansion/me', { method: 'GET' });
  const me = normalizeMe(data);
  if (!me) throw malformed();
  return me;
}

export async function claimWeeklyReward(): Promise<WeeklyClaimResult> {
  const data = await expansionApi('/api/game/expansion/weekly/claim', {
    method: 'POST',
    body: {},
  });
  const { reward, rewardLabel } = normalizeReward(
    data.reward ?? data.rewardCoins ?? data.coinsAwarded
  );
  return {
    reward,
    rewardLabel,
    message: str(data.message) || str(data.messageTh),
  };
}

export async function createChallenge(subject: string): Promise<ExpansionChallenge> {
  const data = await expansionApi('/api/game/challenges', {
    method: 'POST',
    body: { subject },
  });
  const challenge = normalizeChallenge(data) ??
    (typeof data.code === 'string'
      ? normalizeChallenge({ code: data.code, expiresAt: data.expiresAt, subject, status: 'waiting' })
      : null);
  if (!challenge) throw malformed();
  return challenge;
}

export async function joinChallenge(code: string): Promise<ExpansionChallenge> {
  const clean = code.trim().toUpperCase();
  const data = await expansionApi(`/api/game/challenges/${encodeURIComponent(clean)}/join`, {
    method: 'POST',
    body: {},
  });
  return normalizeChallenge(data) ?? { ...emptyChallenge(clean), status: 'joined' };
}

export async function fetchChallenge(code: string): Promise<ExpansionChallenge> {
  const clean = code.trim().toUpperCase();
  const data = await expansionApi(`/api/game/challenges/${encodeURIComponent(clean)}`, {
    method: 'GET',
  });
  const challenge = normalizeChallenge(data);
  if (!challenge) throw malformed();
  return challenge;
}

export async function startChallenge(code: string): Promise<ChallengeStartResult> {
  const clean = code.trim().toUpperCase();
  const data = await expansionApi(`/api/game/challenges/${encodeURIComponent(clean)}/start`, {
    method: 'POST',
    body: {},
  });
  const question = normalizeChallengeQuestion(data.question);
  if (!question) throw malformed();
  return {
    question,
    timeLeftSec: numOrNull(data.timeLeftSec),
    challenge: normalizeChallenge(data.challenge),
  };
}

export async function answerChallenge(
  code: string,
  index: number,
  choice: number
): Promise<ChallengeAnswerResult> {
  const clean = code.trim().toUpperCase();
  const data = await expansionApi(`/api/game/challenges/${encodeURIComponent(clean)}/answer`, {
    method: 'POST',
    body: { index, choice },
  });
  if (typeof data.correct !== 'boolean') throw malformed();
  return {
    correct: data.correct,
    score: Math.max(0, num(data.score)),
    nextQuestion: normalizeChallengeQuestion(data.nextQuestion),
    finished: bool(data.finished) || data.nextQuestion === null,
    correctIndex: numOrNull(data.correctIndex),
    explanation: str(data.explanation) || str(data.explanationTh),
    timeLeftSec: numOrNull(data.timeLeftSec),
    challenge: normalizeChallenge(data.challenge),
  };
}

function emptyChallenge(code: string): ExpansionChallenge {
  return {
    code,
    status: 'waiting',
    subject: '',
    createdAt: null,
    expiresAt: null,
    myScore: null,
    opponentScore: null,
    opponentName: '',
    result: '',
    myFinished: false,
    opponentFinished: false,
  };
}
