import { firebaseAuth } from './firebaseClient';
import { getCachedIdToken } from './idTokenCache';
import type { GradeLevel } from '../types/exam';

export type { GradeLevel };

export interface DailyPlanTask {
  key: string;
  label: string;
  target: string;
}

export interface GradePlanStatus {
  needsGrade: boolean;
  grade: GradeLevel | null;
  gradeLabel: string | null;
  graduated: boolean;
  examDate: string | null;
  daysRemaining: number | null;
  phase: string;
  phaseLabel: string;
  tasks: DailyPlanTask[];
  p6ExamDate: string;
  exempt?: boolean;
}

export const PENDING_GRADE_KEY = 'smart_m1_pending_grade_level';

export function savePendingGrade(grade: GradeLevel): void {
  try {
    localStorage.setItem(PENDING_GRADE_KEY, grade);
  } catch {
    /* ignore */
  }
}

export function readPendingGrade(): GradeLevel | null {
  try {
    const v = localStorage.getItem(PENDING_GRADE_KEY);
    return v === 'P4' || v === 'P5' || v === 'P6' ? v : null;
  } catch {
    return null;
  }
}

export function clearPendingGrade(): void {
  try {
    localStorage.removeItem(PENDING_GRADE_KEY);
  } catch {
    /* ignore */
  }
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

export async function fetchGradePlan(): Promise<GradePlanStatus> {
  return api<GradePlanStatus>('/api/grade-plan/me');
}

export async function setMyGrade(grade: GradeLevel): Promise<GradePlanStatus> {
  const res = await api<GradePlanStatus>('/api/grade-plan/me', {
    method: 'POST',
    body: JSON.stringify({ grade }),
  });
  clearPendingGrade();
  return res;
}

export async function fetchChildrenGradePlans(): Promise<
  (GradePlanStatus & { studentId: string })[]
> {
  const res = await api<{ children: (GradePlanStatus & { studentId: string })[] }>(
    '/api/grade-plan/children'
  );
  return res.children ?? [];
}

export async function fetchAdminGradeOverview(): Promise<{
  p6ExamDate: string;
  counts: Record<string, number>;
  totalWithGrade: number;
}> {
  return api('/api/admin/grade-plan/overview');
}

export async function saveAdminP6ExamDate(p6ExamDate: string): Promise<{ p6ExamDate: string }> {
  return api('/api/admin/grade-plan/settings', {
    method: 'PUT',
    body: JSON.stringify({ p6ExamDate }),
  });
}

export async function adminSetStudentGrade(
  uid: string,
  grade: GradeLevel
): Promise<GradePlanStatus & { studentId: string }> {
  return api(`/api/admin/grade-plan/students/${encodeURIComponent(uid)}`, {
    method: 'PUT',
    body: JSON.stringify({ grade }),
  });
}

export function thaiDateLabel(dateKey: string | null): string {
  if (!dateKey) return '-';
  const [y, m, d] = dateKey.split('-').map(Number);
  const months = [
    'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
    'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
  ];
  return `${d} ${months[m - 1] ?? ''} ${y + 543}`;
}
