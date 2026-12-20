import { firebaseAuth } from './firebaseClient';
import { getCachedIdToken } from './idTokenCache';
import type { IllustrationType } from '../types/exam';

export interface DailyPretestSettings {
  enabled: boolean;
  gateHour: number;
  gateMinute: number;
  questionCount: number;
  passCount: number;
}

export interface CurfewStatus {
  dateKey: string;
  weekday: boolean;
  settings: { enabled: boolean; hour: number; minute: number; adminCodeSet: boolean };
  active: boolean;
  warning: boolean;
  unlockedTonight: boolean;
  blocked: boolean;
  codeAvailable: boolean;
}

export interface DailyPretestStatus {
  dateKey: string;
  attempts: number;
  bestScore: number;
  passed: boolean;
  passedAt: number | null;
  lastScore: number | null;
  gateActive: boolean;
  blocked: boolean;
  exempt: boolean;
  settings: DailyPretestSettings;
  curfew?: CurfewStatus;
}

export interface DailyPretestQuestion {
  id: string;
  subject: string;
  subjectLabel: string;
  questionText: string;
  choices: string[];
  illustration_type: IllustrationType;
  illustration_data: Record<string, unknown> | null;
}

export interface DailyPretestReviewItem {
  id: string;
  subjectLabel: string;
  questionText: string;
  choices: string[];
  selectedIndex: number | null;
  correctIndex: number;
  correct: boolean;
  explanationTh: string;
}

export interface DailyPretestSubmitResult {
  score: number;
  questionCount: number;
  passCount: number;
  passed: boolean;
  reward: { coinsGranted: number; xpGranted: number; onTimeBonus: boolean } | null;
  review: DailyPretestReviewItem[];
  status: DailyPretestStatus;
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error('กรุณาเข้าสู่ระบบก่อน');
  const token = await getCachedIdToken(user);
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'SmartM1Client',
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
    credentials: 'include',
  });
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !data) {
    throw new Error(data?.error ?? 'เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่');
  }
  return data;
}

export async function fetchDailyPretestStatus(): Promise<DailyPretestStatus> {
  return api<DailyPretestStatus>('/api/daily-pretest/status');
}

export async function startDailyPretest(): Promise<{
  sessionId: string;
  questions: DailyPretestQuestion[];
  questionCount: number;
  passCount: number;
  status: DailyPretestStatus;
}> {
  return api('/api/daily-pretest/start', { method: 'POST', body: '{}' });
}

export async function submitDailyPretest(
  sessionId: string,
  answers: Record<string, number>
): Promise<DailyPretestSubmitResult> {
  return api(`/api/daily-pretest/sessions/${encodeURIComponent(sessionId)}/submit`, {
    method: 'POST',
    body: JSON.stringify({ answers }),
  });
}

export async function unlockCurfew(code: string): Promise<{ source: string }> {
  return api('/api/curfew/unlock', { method: 'POST', body: JSON.stringify({ code }) });
}

export function curfewTimeLabel(curfew: CurfewStatus): string {
  return `${String(curfew.settings.hour).padStart(2, '0')}:${String(curfew.settings.minute).padStart(2, '0')}`;
}

export function gateTimeLabel(settings: DailyPretestSettings): string {
  return `${String(settings.gateHour).padStart(2, '0')}:${String(settings.gateMinute).padStart(2, '0')}`;
}
