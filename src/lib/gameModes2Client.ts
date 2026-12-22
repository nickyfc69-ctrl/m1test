import { firebaseAuth } from './firebaseClient';
import { getCachedIdToken } from './idTokenCache';

/**
 * Game modes 2 client: คิดเลขไว (mental) / ความจำลำดับ (sequence) /
 * พิมพ์ศัพท์ (vocab) / ลีกห้องเรียน (league) / อีเวนต์เหรียญคูณ 2 สุดสัปดาห์
 *
 * Everything is server-authoritative — this client only sends intents
 * (start / answer / finish / abandon / join / leave) and renders what the
 * server returns. It never computes scores, correct answers or rewards.
 *
 * Contract (server implemented in parallel; shapes normalized defensively
 * so wrapper/optional-field differences do not break the UI):
 *   GET  /api/game/modes2/me -> {weekend, league:{myTeam,teams}, rules}
 *   POST /api/game/modes2/:mode/start -> {runId, mode, timeLeftSec, prompt}
 *   POST /api/game/modes2/:mode/:runId/answer
 *        mental/vocab {index, answer} · sequence {round, sequence:string[]}
 *        -> {correct, flagged, timeout, score, streak, correctCount,
 *            answered, lives, round, timeLeftSec, finished, nextPrompt,
 *            summary, correctAnswer}
 *   POST /api/game/modes2/:mode/:runId/finish -> {finished, summary}
 *   POST /api/game/modes2/:mode/:runId/abandon -> {abandoned}
 *   GET  /api/game/league
 *   POST /api/game/league/teams {name}   (admin/teacher only)
 *   POST /api/game/league/join {code}
 *   POST /api/game/league/leave
 *   GET/PUT /api/admin/game-event/weekend {enabled}
 * Errors: {ok:false, error, code} with Thai messages; gate blocks are 403
 * with the reason in `error` (shown to the student as-is).
 */

export type Modes2Mode = 'mental' | 'sequence' | 'vocab';

export interface WeekendInfo {
  enabled: boolean;
  isWeekend: boolean;
  active: boolean;
  multiplier: number;
}

export interface LeagueMember {
  uid: string;
  name: string;
  weeklyScore: number;
}

export interface LeagueTeam {
  id: string;
  name: string;
  memberCount: number;
  weeklyScore: number;
  rank: number | null;
}

export interface MyLeagueTeam extends LeagueTeam {
  code: string;
  members: LeagueMember[];
}

export interface Modes2Me {
  weekend: WeekendInfo;
  myTeam: MyLeagueTeam | null;
  teams: LeagueTeam[];
  /** ข้อความกติกาภาษาไทยจากเซิร์ฟเวอร์ (ถ้าส่งมา) */
  ruleLinesTh: string[];
}

export interface LeagueState {
  weekKey: string;
  myTeam: MyLeagueTeam | null;
  teams: LeagueTeam[];
}

export interface MentalPrompt {
  kind: 'mental';
  index: number;
  text: string;
  streak: number;
  score: number;
  correct: number;
  answered: number;
}

export interface VocabPrompt {
  kind: 'vocab';
  index: number;
  thai: string;
  wordLength: number;
  streak: number;
  score: number;
  correct: number;
  answered: number;
}

export interface SequenceItem {
  value: string;
  label: string;
  color: string;
}

export interface SequencePrompt {
  kind: 'sequence';
  round: number;
  sequence: SequenceItem[];
  lives: number | null;
  score: number;
  showMs: number;
  recallSec: number | null;
}

export type Modes2Prompt = MentalPrompt | VocabPrompt | SequencePrompt;

export interface Modes2Summary {
  runId: string;
  mode: string;
  correct: number;
  answered: number;
  score: number;
  maxStreak: number;
  roundsCleared: number;
  coinsGranted: number;
  xpGranted: number;
  eligible: boolean;
  rewardNoteTh: string;
  weekendMultiplier: number;
  /** ยอดเหรียญในกระเป๋าหลังจบเกม ถ้าเซิร์ฟเวอร์ส่งมา */
  walletCoins: number | null;
}

export interface Modes2StartResult {
  runId: string;
  mode: Modes2Mode;
  timeLeftSec: number | null;
  prompt: Modes2Prompt | null;
}

export interface Modes2AnswerResult {
  correct: boolean | null;
  flagged: boolean;
  timeout: boolean;
  score: number;
  streak: number;
  correctCount: number;
  answered: number;
  lives: number | null;
  round: number | null;
  timeLeftSec: number | null;
  finished: boolean;
  nextPrompt: Modes2Prompt | null;
  summary: Modes2Summary | null;
  correctAnswer: string | null;
}

export interface Modes2FinishResult {
  finished: boolean;
  summary: Modes2Summary | null;
}

export class GameModes2Error extends Error {
  readonly status: number | null;
  readonly code: string | null;
  constructor(message: string, status: number | null = null, code: string | null = null) {
    super(message);
    this.name = 'GameModes2Error';
    this.status = status;
    this.code = code;
  }
}

/** เซิร์ฟเวอร์ยังไม่มี endpoint นี้ (ยังไม่ deploy) — UI แสดงข้อความพร้อมปุ่มลองใหม่ */
export function isModes2NotDeployedError(err: unknown): boolean {
  return err instanceof GameModes2Error && err.status === 404;
}

/* ============================ normalize ============================ */

type Raw = Record<string, unknown>;

function asRecord(v: unknown): Raw | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : null;
}
function num(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.floor(v);
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) {
    return Math.floor(Number(v));
  }
  return fallback;
}
function numOrNull(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.floor(v);
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) {
    return Math.floor(Number(v));
  }
  return null;
}
function str(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return fallback;
}
function bool(v: unknown): boolean {
  return v === true;
}

export function normalizeWeekend(raw: unknown): WeekendInfo {
  const rec = asRecord(raw) ?? {};
  const enabled = bool(rec.enabled);
  const isWeekend = bool(rec.isWeekend) || bool(rec.weekendNow);
  const multiplierRaw =
    typeof rec.multiplier === 'number' && Number.isFinite(rec.multiplier)
      ? rec.multiplier
      : num(rec.multiplier, 0);
  const active =
    typeof rec.active === 'boolean' ? rec.active : enabled && isWeekend;
  return {
    enabled,
    isWeekend,
    active,
    multiplier: multiplierRaw > 0 ? multiplierRaw : active ? 2 : 1,
  };
}

function normalizeLeagueMember(raw: unknown): LeagueMember | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  return {
    uid: str(rec.uid) || str(rec.userId) || str(rec.id),
    name: str(rec.name) || str(rec.displayName) || str(rec.studentName) || 'เพื่อนนักเรียน',
    weeklyScore: Math.max(0, num(rec.weeklyScore ?? rec.score)),
  };
}

function normalizeLeagueTeam(raw: unknown, fallbackRank: number): LeagueTeam | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const nested = asRecord(rec.team);
  const t = nested && !str(rec.name) ? nested : rec;
  const name = str(t.name) || str(t.teamName);
  if (!name && !str(t.id)) return null;
  const members = Array.isArray(t.members) ? t.members : [];
  return {
    id: str(t.id) || str(t.teamId),
    name: name || 'ทีมห้องเรียน',
    memberCount: Math.max(0, num(t.memberCount ?? t.membersCount, members.length)),
    weeklyScore: Math.max(0, num(t.weeklyScore ?? t.score)),
    rank: numOrNull(t.rank) ?? fallbackRank,
  };
}

function normalizeMyTeam(raw: unknown): MyLeagueTeam | null {
  const base = normalizeLeagueTeam(raw, 0);
  if (!base) return null;
  const rec = asRecord(raw) ?? {};
  const nested = asRecord(rec.team);
  const t = nested && !str(rec.name) ? nested : rec;
  const members = (Array.isArray(t.members) ? t.members : [])
    .map(normalizeLeagueMember)
    .filter((m): m is LeagueMember => m !== null)
    .sort((a, b) => b.weeklyScore - a.weeklyScore);
  return {
    ...base,
    rank: base.rank && base.rank > 0 ? base.rank : null,
    memberCount: base.memberCount > 0 ? base.memberCount : members.length,
    code: (str(t.code) || str(t.joinCode) || str(t.inviteCode)).trim().toUpperCase(),
    members,
  };
}

function normalizeTeams(raw: unknown): LeagueTeam[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry, i) => normalizeLeagueTeam(entry, i + 1))
    .filter((t): t is LeagueTeam => t !== null)
    .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999) || b.weeklyScore - a.weeklyScore);
}

/** เก็บเฉพาะข้อความกติกาภาษาไทยจาก rules (รูปแบบใดก็ได้) ไม่เกิน 6 บรรทัด */
function normalizeRuleLines(raw: unknown): string[] {
  const lines: string[] = [];
  const visit = (v: unknown, depth: number): void => {
    if (lines.length >= 6 || depth > 3) return;
    if (typeof v === 'string') {
      const text = v.trim();
      if (text && /[฀-๿]/.test(text) && !lines.includes(text)) lines.push(text);
      return;
    }
    if (Array.isArray(v)) {
      v.forEach((item) => visit(item, depth + 1));
      return;
    }
    const rec = asRecord(v);
    if (rec) Object.values(rec).forEach((item) => visit(item, depth + 1));
  };
  visit(raw, 0);
  return lines;
}

function normalizeSequenceItem(raw: unknown): SequenceItem | null {
  if (typeof raw === 'string' || typeof raw === 'number') {
    const value = String(raw);
    return value ? { value, label: value, color: '' } : null;
  }
  const rec = asRecord(raw);
  if (!rec) return null;
  const value = str(rec.value) || str(rec.id) || str(rec.label) || str(rec.text);
  if (!value) return null;
  return {
    value,
    label: str(rec.label) || str(rec.text) || value,
    color: str(rec.color) || str(rec.colorKey),
  };
}

export function normalizeModes2Prompt(
  mode: Modes2Mode,
  raw: unknown
): Modes2Prompt | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  if (mode === 'mental') {
    const text = str(rec.text) || str(rec.expression) || str(rec.question) || str(rec.stem);
    if (!text) return null;
    return {
      kind: 'mental',
      index: Math.max(0, num(rec.index)),
      text,
      streak: Math.max(0, num(rec.streak)),
      score: Math.max(0, num(rec.score)),
      correct: Math.max(0, num(rec.correct ?? rec.correctCount)),
      answered: Math.max(0, num(rec.answered)),
    };
  }
  if (mode === 'vocab') {
    const thai = str(rec.thai) || str(rec.meaningTh) || str(rec.meaning) || str(rec.text);
    if (!thai) return null;
    return {
      kind: 'vocab',
      index: Math.max(0, num(rec.index)),
      thai,
      wordLength: Math.max(0, num(rec.wordLength ?? rec.length)),
      streak: Math.max(0, num(rec.streak)),
      score: Math.max(0, num(rec.score)),
      correct: Math.max(0, num(rec.correct ?? rec.correctCount)),
      answered: Math.max(0, num(rec.answered)),
    };
  }
  const sequenceRaw = Array.isArray(rec.sequence)
    ? rec.sequence
    : Array.isArray(rec.items)
      ? rec.items
      : [];
  const sequence = sequenceRaw
    .map(normalizeSequenceItem)
    .filter((item): item is SequenceItem => item !== null);
  if (sequence.length === 0) return null;
  return {
    kind: 'sequence',
    round: Math.max(1, num(rec.round, 1)),
    sequence,
    lives: numOrNull(rec.lives),
    score: Math.max(0, num(rec.score)),
    showMs: Math.min(30000, Math.max(800, num(rec.showMs, 3000))),
    recallSec: numOrNull(rec.recallSec),
  };
}

export function normalizeModes2Summary(raw: unknown): Modes2Summary | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const wallet = asRecord(rec.wallet);
  return {
    runId: str(rec.runId),
    mode: str(rec.mode),
    correct: Math.max(0, num(rec.correct ?? rec.correctCount)),
    answered: Math.max(0, num(rec.answered)),
    score: Math.max(0, num(rec.score)),
    maxStreak: Math.max(0, num(rec.maxStreak)),
    roundsCleared: Math.max(0, num(rec.roundsCleared ?? rec.rounds)),
    coinsGranted: Math.max(0, num(rec.coinsGranted ?? rec.coins)),
    xpGranted: Math.max(0, num(rec.xpGranted ?? rec.xp)),
    eligible: typeof rec.eligible === 'boolean' ? rec.eligible : true,
    rewardNoteTh: str(rec.rewardNoteTh) || str(rec.rewardNote) || str(rec.noteTh),
    weekendMultiplier:
      typeof rec.weekendMultiplier === 'number' && rec.weekendMultiplier > 0
        ? rec.weekendMultiplier
        : 1,
    walletCoins: wallet
      ? numOrNull(wallet.coins ?? wallet.balance ?? wallet.coinBalance)
      : numOrNull(rec.walletCoins),
  };
}

/* ============================ fetch ============================ */

function thaiMessageForStatus(status: number, serverError?: string): string {
  // 403 อาจเป็น gate block (Daily Pretest / เคอร์ฟิว) หรือไม่มีสิทธิ์สร้างทีมลีก
  // เหตุผลจากเซิร์ฟเวอร์สำคัญที่สุด แสดงตามนั้น
  if ((status === 400 || status === 403 || status === 409) && serverError) {
    return serverError;
  }
  if (status === 401) {
    return 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง';
  }
  if (status === 403) {
    return 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้ หรือยังติดเงื่อนไขก่อนเล่นเกม กรุณาตรวจสอบแล้วลองใหม่';
  }
  if (status === 404) {
    return 'โหมดเกมนี้ยังไม่เปิดใช้งานบนเซิร์ฟเวอร์ (อาจอยู่ระหว่างอัปเดต) กรุณารอสักครู่แล้วกดลองใหม่';
  }
  if (status === 429) return 'ทำรายการถี่เกินไป กรุณารอสักครู่แล้วลองใหม่';
  if (serverError) return serverError;
  return 'เซิร์ฟเวอร์ตอบกลับไม่สำเร็จ กรุณาลองใหม่อีกครั้ง';
}

async function modes2Api(
  path: string,
  init: { method: 'GET' | 'POST' | 'PUT'; body?: unknown }
): Promise<Raw> {
  const user = firebaseAuth.currentUser;
  if (!user) {
    throw new GameModes2Error(
      'ต้องเข้าสู่ระบบก่อนจึงจะเล่นโหมดเกมใหม่และลีกห้องเรียนได้',
      401,
      'NOT_SIGNED_IN'
    );
  }
  const attemptFetch = async (forceRefresh: boolean): Promise<Response> => {
    let idToken: string;
    try {
      idToken = await getCachedIdToken(user, { forceRefresh });
    } catch {
      throw new GameModes2Error(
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
      throw new GameModes2Error(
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
    throw new GameModes2Error(
      thaiMessageForStatus(res.status, serverError),
      res.status,
      code
    );
  }
  return data;
}

function malformed(): GameModes2Error {
  return new GameModes2Error('เซิร์ฟเวอร์ส่งข้อมูลมาไม่ครบ กรุณาลองใหม่อีกครั้ง');
}

/* ============================ modes2 ============================ */

export async function fetchModes2Me(): Promise<Modes2Me> {
  const data = await modes2Api('/api/game/modes2/me', { method: 'GET' });
  const root = asRecord(data.me) ?? asRecord(data.data) ?? data;
  const league = asRecord(root.league) ?? {};
  return {
    weekend: normalizeWeekend(root.weekend),
    myTeam: normalizeMyTeam(league.myTeam ?? root.myTeam),
    teams: normalizeTeams(league.teams ?? root.teams),
    ruleLinesTh: normalizeRuleLines(root.rules),
  };
}

export async function startModes2Run(mode: Modes2Mode): Promise<Modes2StartResult> {
  const data = await modes2Api(`/api/game/modes2/${mode}/start`, {
    method: 'POST',
    body: {},
  });
  const runId = str(data.runId) || str(asRecord(data.run)?.id) || str(data.id);
  if (!runId) throw malformed();
  return {
    runId,
    mode,
    timeLeftSec: numOrNull(data.timeLeftSec),
    prompt: normalizeModes2Prompt(mode, data.prompt ?? data.question ?? data.nextPrompt),
  };
}

export async function answerModes2(
  mode: Modes2Mode,
  runId: string,
  body: { index: number; answer: string | number } | { round: number; sequence: string[] }
): Promise<Modes2AnswerResult> {
  const data = await modes2Api(
    `/api/game/modes2/${mode}/${encodeURIComponent(runId)}/answer`,
    { method: 'POST', body }
  );
  const summary = normalizeModes2Summary(data.summary);
  const nextPrompt = normalizeModes2Prompt(
    mode,
    data.nextPrompt ?? data.prompt ?? data.question
  );
  const correctAnswerRaw = data.correctAnswer;
  return {
    correct: typeof data.correct === 'boolean' ? data.correct : null,
    flagged: bool(data.flagged),
    timeout: bool(data.timeout),
    score: Math.max(0, num(data.score)),
    streak: Math.max(0, num(data.streak)),
    correctCount: Math.max(0, num(data.correctCount ?? data.correct)),
    answered: Math.max(0, num(data.answered)),
    lives: numOrNull(data.lives),
    round: numOrNull(data.round),
    timeLeftSec: numOrNull(data.timeLeftSec),
    finished: bool(data.finished) || summary !== null || nextPrompt === null,
    nextPrompt,
    summary,
    correctAnswer:
      typeof correctAnswerRaw === 'string' && correctAnswerRaw.trim()
        ? correctAnswerRaw.trim()
        : typeof correctAnswerRaw === 'number' && Number.isFinite(correctAnswerRaw)
          ? String(correctAnswerRaw)
          : null,
  };
}

export async function finishModes2Run(
  mode: Modes2Mode,
  runId: string
): Promise<Modes2FinishResult> {
  const data = await modes2Api(
    `/api/game/modes2/${mode}/${encodeURIComponent(runId)}/finish`,
    { method: 'POST', body: {} }
  );
  return {
    finished: bool(data.finished) || data.summary != null,
    summary: normalizeModes2Summary(data.summary ?? data),
  };
}

export async function abandonModes2Run(
  mode: Modes2Mode,
  runId: string
): Promise<void> {
  await modes2Api(`/api/game/modes2/${mode}/${encodeURIComponent(runId)}/abandon`, {
    method: 'POST',
    body: {},
  });
}

/* ============================ league ============================ */

function normalizeLeagueState(data: Raw): LeagueState {
  const root = asRecord(data.league) ?? asRecord(data.data) ?? data;
  return {
    weekKey: str(root.weekKey),
    myTeam: normalizeMyTeam(root.myTeam),
    teams: normalizeTeams(root.teams),
  };
}

export async function fetchLeague(): Promise<LeagueState> {
  const data = await modes2Api('/api/game/league', { method: 'GET' });
  return normalizeLeagueState(data);
}

export async function createLeagueTeam(name: string): Promise<MyLeagueTeam | null> {
  const data = await modes2Api('/api/game/league/teams', {
    method: 'POST',
    body: { name: name.trim() },
  });
  return normalizeMyTeam(data.team ?? data);
}

export async function joinLeagueTeam(code: string): Promise<MyLeagueTeam | null> {
  const data = await modes2Api('/api/game/league/join', {
    method: 'POST',
    body: { code: code.trim().toUpperCase() },
  });
  return normalizeMyTeam(data.team ?? data.myTeam ?? data);
}

export async function leaveLeagueTeam(): Promise<void> {
  await modes2Api('/api/game/league/leave', { method: 'POST', body: {} });
}

/* ============================ weekend event (admin) ============================ */

export async function fetchWeekendAdmin(): Promise<WeekendInfo> {
  const data = await modes2Api('/api/admin/game-event/weekend', { method: 'GET' });
  return normalizeWeekend(data.weekend ?? data);
}

export async function updateWeekendAdmin(enabled: boolean): Promise<WeekendInfo> {
  const data = await modes2Api('/api/admin/game-event/weekend', {
    method: 'PUT',
    body: { enabled },
  });
  return normalizeWeekend(data.weekend ?? data);
}
