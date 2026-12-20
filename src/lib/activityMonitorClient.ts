import { domToJpeg } from 'modern-screenshot';
import { firebaseAuth } from './firebaseClient';
import { recordHistoryEvent, recordHeartbeatSummary, saveHistoryScreenshot } from './activityHistory';

export type ActivityCategory =
  | 'NAV'
  | 'EXAM'
  | 'GAME'
  | 'PAUSE'
  | 'INTEGRITY'
  | 'AUTH'
  | 'SYSTEM';

export type ActivityLiveState = 'ACTIVE' | 'PAUSED' | 'IN_EXAM' | 'IN_GAME' | 'IDLE';

export type GameModeKey =
  | 'boss_battle'
  | 'tower_climb'
  | 'match_blitz'
  | 'speed_blitz'
  | 'bomb_defusal';

export type CoinLedgerSourceType =
  | 'boss_battle'
  | 'tower_climb'
  | 'match_blitz'
  | 'speed_blitz'
  | 'bomb_defusal'
  | 'quest_claim'
  | 'treasure_chest'
  | 'pet_feed'
  | 'shop_accessory'
  | 'shop_powerup'
  | 'evo_bonus'
  | 'system_reward';

export interface CoinBreakdownItem {
  label: string;
  coins: number;
}

export interface CoinLedgerRecord {
  id: string;
  userId: string;
  displayName: string;
  direction: 'EARN' | 'SPEND';
  sourceType: string;
  sourceLabel: string;
  deltaCoins: number;
  deltaXp: number;
  balanceAfter: number;
  detail: string;
  breakdown: CoinBreakdownItem[] | null;
  relatedRunId: string | null;
  createdAt: string;
}

export interface CoinLedgerSummary {
  totalEarned: number;
  totalSpent: number;
  netCoins: number;
  transactionCount: number;
  earnedBySource: Record<string, number>;
}

export interface MyGameLedgerResponse {
  generatedAt: string;
  userId: string;
  coinSummary: CoinLedgerSummary;
  coinLedger: CoinLedgerRecord[];
  gameRuns: UserGameRunRecord[];
  events: UserActivityEventRecord[];
}

export interface UserScreenSnapshotRecord {
  id: string;
  moduleKey: string;
  screenLabel: string;
  activityState: string;
  triggerReason: string;
  viewportWidth: number;
  viewportHeight: number;
  imageDataUrl: string;
  capturedAt: string;
}

export interface UserActivityEventRecord {
  id: string;
  userId: string;
  displayName: string;
  category: string;
  eventType: string;
  moduleKey: string;
  title: string;
  detail: string;
  durationSec: number;
  pausedSec: number;
  meta: Record<string, unknown> | null;
  createdAt: string;
}

export interface UserGameRunRecord {
  id: string;
  gameMode: string;
  title: string;
  subjectFilter: string;
  victory: boolean;
  score: number;
  totalItems: number;
  accuracy: number;
  maxCombo: number;
  floorsCleared: number;
  starsEarned: number;
  activeSec: number;
  pausedSec: number;
  coinsEarned: number;
  xpEarned: number;
  meta: Record<string, unknown> | null;
  completedAt: string;
}

export interface AdminExamSessionRecord {
  id: string;
  mode: string;
  title: string;
  subjectFilter: string;
  status: string;
  score: number;
  totalQuestions: number;
  answeredCount: number;
  accuracy: number;
  elapsedSec: number;
  pausedDurationSec: number;
  avgTimePerQuestionSec: number;
  isPaused: boolean;
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
  integritySummary: Record<string, unknown> | null;
  integrityAlertCount: number;
}

export interface AdminUserActivitySummary {
  userId: string;
  displayName: string;
  email: string;
  role: string;
  liveStatus: 'ONLINE' | 'PAUSED' | 'IN_EXAM' | 'IN_GAME' | 'OFFLINE';
  activityState: string;
  currentModule: string;
  currentLabel: string;
  lastSeenAt: string | null;
  totalActiveSec: number;
  totalPausedSec: number;
  totalPauseEvents: number;
  totalExams: number;
  completedExams: number;
  inProgressExams: number;
  totalGameRuns: number;
  totalEvents: number;
  integrityAlerts: number;
  gameProfile: Record<string, unknown> | null;
  latestSnapshot: UserScreenSnapshotRecord | null;
}

export interface AdminActivityOverviewResponse {
  generatedAt: string;
  users: AdminUserActivitySummary[];
  recentEvents: UserActivityEventRecord[];
}

export interface AdminUserActivityDetailResponse {
  generatedAt: string;
  userId: string;
  presence: {
    userId: string;
    displayName: string;
    email: string;
    role: string;
    currentModule: string;
    currentLabel: string;
    activityState: string;
    totalActiveSec: number;
    totalPausedSec: number;
    totalGameRuns: number;
    totalPauseEvents: number;
    gameProfile: Record<string, unknown> | null;
    lastSeenAt: string;
    updatedAt: string;
  } | null;
  snapshots: UserScreenSnapshotRecord[];
  events: UserActivityEventRecord[];
  gameRuns: UserGameRunRecord[];
  examSessions: AdminExamSessionRecord[];
  coinSummary?: CoinLedgerSummary;
  coinLedger?: CoinLedgerRecord[];
}

const MAX_UPLOAD_DATA_URL_CHARS = 440_000;
let isCapturingSnapshot = false;
let lastSnapshotUploadedAtMs = 0;

async function buildAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'SmartM1Client',
  };
  try {
    const token = await firebaseAuth.currentUser?.getIdToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Fallback to session cookie if Firebase token is unavailable
  }
  return headers;
}

async function activityFetch<T>(url: string, init: RequestInit): Promise<T> {
  const headers = await buildAuthHeaders();
  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    headers: {
      ...headers,
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(
      typeof (errBody as { error?: unknown }).error === 'string'
        ? (errBody as { error: string }).error
        : `HTTP ${res.status}`
    );
  }
  return (await res.json()) as T;
}

export async function sendActivityHeartbeat(payload: {
  currentModule: string;
  currentLabel: string;
  activityState: ActivityLiveState;
  deltaActiveSec: number;
  deltaPausedSec: number;
  gameProfile?: Record<string, unknown> | null;
}): Promise<void> {
  try {
    recordHeartbeatSummary(payload.activityState, payload.deltaActiveSec, payload.deltaPausedSec);
    await activityFetch('/api/activity/heartbeat', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-blocking background telemetry
  }
}

export async function logUserActivityEvent(payload: {
  category: ActivityCategory;
  eventType: string;
  moduleKey?: string;
  screenLabel?: string;
  activityState?: ActivityLiveState;
  title: string;
  detail?: string;
  durationSec?: number;
  pausedSec?: number;
  meta?: Record<string, unknown>;
}): Promise<void> {
  try {
    recordHistoryEvent({
      category: payload.category, eventType: payload.eventType,
      moduleKey: payload.moduleKey ?? '', title: payload.title,
      detail: payload.detail ?? '', durationSec: payload.durationSec ?? 0,
      pausedSec: payload.pausedSec ?? 0, meta: payload.meta,
    });
    await activityFetch('/api/activity/event', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  } catch {
    // Never interrupt student workflow if offline
  }
}

export async function logUserGameRun(payload: {
  gameMode: GameModeKey;
  title: string;
  subjectFilter?: string;
  victory: boolean;
  score: number;
  totalItems: number;
  accuracy: number;
  maxCombo: number;
  floorsCleared?: number;
  starsEarned?: number;
  activeSec: number;
  pausedSec?: number;
  coinsEarned: number;
  xpEarned: number;
  coinBreakdown?: CoinBreakdownItem[];
  balanceAfter?: number;
  meta?: Record<string, unknown>;
  gameProfile?: Record<string, unknown> | null;
}): Promise<void> {
  try {
    await activityFetch('/api/activity/game-run', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  } catch {
    // Never interrupt gameplay if offline
  }
}

export async function logUserCoinLedger(payload: {
  sourceType: CoinLedgerSourceType;
  sourceLabel: string;
  deltaCoins: number;
  deltaXp?: number;
  balanceAfter: number;
  detail?: string;
  breakdown?: CoinBreakdownItem[];
  relatedRunId?: string;
  gameProfile?: Record<string, unknown> | null;
}): Promise<void> {
  try {
    await activityFetch('/api/activity/coin-ledger', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-blocking background sync
  }
}

export async function fetchMyGameLedger(): Promise<MyGameLedgerResponse> {
  return activityFetch<MyGameLedgerResponse>('/api/activity/my-ledger', {
    method: 'GET',
  });
}

function hasVisiblePasswordInput(): boolean {
  if (typeof document === 'undefined') return false;
  const inputs = document.querySelectorAll('input[type="password"]');
  for (const el of Array.from(inputs)) {
    const htmlEl = el as HTMLElement;
    if (htmlEl.offsetParent !== null) return true;
  }
  return false;
}

async function shrinkJpegDataUrl(dataUrl: string, targetMaxWidth: number, quality: number): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, targetMaxWidth / Math.max(img.width, 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export async function captureAndUploadScreenSnapshot(params: {
  moduleKey: string;
  screenLabel: string;
  activityState: ActivityLiveState;
  triggerReason: string;
  force?: boolean;
}): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (document.visibilityState !== 'visible') return false;
  if (isCapturingSnapshot) return false;
  // Never capture screens containing active password / PIN entry fields
  if (hasVisiblePasswordInput()) return false;

  const nowMs = Date.now();
  if (!params.force && nowMs - lastSnapshotUploadedAtMs < 6_000) {
    return false;
  }

  isCapturingSnapshot = true;
  try {
    const targetNode = document.getElementById('root') || document.body;
    const vw = Math.max(320, Math.min(1600, window.innerWidth || 1280));
    const vh = Math.max(320, Math.min(1000, window.innerHeight || 720));
    const scale = Math.min(0.75, 840 / vw);

    let dataUrl = await domToJpeg(targetNode, {
      quality: 0.55,
      scale,
      width: vw,
      height: vh,
      backgroundColor: '#f8fafc',
      fetch: {
        requestInit: { mode: 'cors', credentials: 'same-origin' },
      },
      filter: (node) => {
        if (!(node instanceof Element)) return true;
        if (node.getAttribute('data-snapshot-ignore') === 'true') return false;
        if (node.tagName === 'INPUT' && (node as HTMLInputElement).type === 'password') {
          return false;
        }
        return true;
      },
    });

    if (dataUrl.length > MAX_UPLOAD_DATA_URL_CHARS) {
      dataUrl = await shrinkJpegDataUrl(dataUrl, 680, 0.42);
    }
    if (dataUrl.length > MAX_UPLOAD_DATA_URL_CHARS) {
      dataUrl = await shrinkJpegDataUrl(dataUrl, 520, 0.34);
    }
    if (!dataUrl.startsWith('data:image/jpeg;base64,') || dataUrl.length > MAX_UPLOAD_DATA_URL_CHARS) {
      return false;
    }

    await activityFetch('/api/activity/snapshot', {
      method: 'POST',
      body: JSON.stringify({
        moduleKey: params.moduleKey,
        screenLabel: params.screenLabel,
        activityState: params.activityState,
        triggerReason: params.triggerReason,
        viewportWidth: vw,
        viewportHeight: vh,
        imageDataUrl: dataUrl,
      }),
    });
    lastSnapshotUploadedAtMs = Date.now();
    // Durable thumbnail history (<=60KB, last 20) in Firestore.
    let thumb = dataUrl;
    if (thumb.length > 81920) thumb = await shrinkJpegDataUrl(thumb, 480, 0.32);
    if (thumb.length > 81920) thumb = await shrinkJpegDataUrl(thumb, 360, 0.28);
    void saveHistoryScreenshot({
      moduleKey: params.moduleKey, screenLabel: params.screenLabel,
      activityState: params.activityState, imageDataUrl: thumb,
    });
    return true;
  } catch {
    return false;
  } finally {
    isCapturingSnapshot = false;
  }
}

export async function adminFetchActivityOverview(): Promise<AdminActivityOverviewResponse> {
  return activityFetch<AdminActivityOverviewResponse>('/api/admin/activity/overview', {
    method: 'GET',
  });
}

export async function adminFetchUserActivityDetail(
  userId: string
): Promise<AdminUserActivityDetailResponse> {
  return activityFetch<AdminUserActivityDetailResponse>(
    `/api/admin/activity/user/${encodeURIComponent(userId)}`,
    { method: 'GET' }
  );
}
