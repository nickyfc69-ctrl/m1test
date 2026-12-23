import { firebaseAuth } from './firebaseClient';
import { getCachedIdToken } from './idTokenCache';

export async function adminApi<T>(path: string, init?: RequestInit): Promise<T> {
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
  if (!res.ok || !data) throw new Error(data?.error ?? 'เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ');
  return data;
}

export type AdminOverview = Record<string, any>;
export const fetchAdminOverview = () => adminApi<AdminOverview>('/api/admin/overview');
export const adminCurfewUnlock = (uid: string) =>
  adminApi(`/api/admin/users/${encodeURIComponent(uid)}/curfew-unlock`, { method: 'POST', body: '{}' });
export const adminPretestReset = (uid: string) =>
  adminApi(`/api/admin/users/${encodeURIComponent(uid)}/pretest-reset`, { method: 'POST', body: '{}' });
export const adminUserWallet = (uid: string) =>
  adminApi<any>(`/api/admin/users/${encodeURIComponent(uid)}/wallet`);
export const adminEconomyAdjust = (uid: string, coins: number, xp: number, reason: string) =>
  adminApi(`/api/admin/users/${encodeURIComponent(uid)}/economy-adjust`, {
    method: 'POST', body: JSON.stringify({ coins, xp, reason }),
  });
export const adminSearchQuestions = (params: Record<string, string>) =>
  adminApi<any>(`/api/admin/questions?${new URLSearchParams(params).toString()}`);
export const adminReviewQuestion = (id: string, action: 'approve' | 'reject', edits?: Record<string, unknown>) =>
  adminApi(`/api/admin/questions/${encodeURIComponent(id)}/review`, {
    method: 'POST', body: JSON.stringify({ action, edits }),
  });
export const fetchAnnouncement = () => adminApi<{ text: string; enabled: boolean }>('/api/announcement');
export const saveAnnouncement = (text: string, enabled: boolean) =>
  adminApi('/api/admin/announcement', { method: 'PUT', body: JSON.stringify({ text, enabled }) });

/* ---- QC batch review (Human QC) ---- */
export const fetchQcStats = () => adminApi<any>('/api/admin/qc/stats');
export const fetchQcBatch = (params: Record<string, string>) =>
  adminApi<any>(`/api/admin/qc/batch?${new URLSearchParams(params).toString()}`);
export const fetchQcGuidedSample = () => adminApi<any>('/api/admin/qc/guided-sample');
export const qcBatchReview = (body: {
  action: 'approve' | 'reject';
  ids: string[];
  attestation: boolean;
  subject?: string;
  notes?: Record<string, string>;
  mode?: 'batch' | 'guided_sample';
}) => adminApi<any>('/api/admin/qc/batch-review', { method: 'POST', body: JSON.stringify(body) });
export const qcApproveRest = (body: {
  subject: string;
  sampleIds?: string[];
  attestation: boolean;
  confirm: boolean;
}) => adminApi<any>('/api/admin/qc/approve-rest', { method: 'POST', body: JSON.stringify(body) });

export async function downloadQcCsv(): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error('กรุณาเข้าสู่ระบบก่อน');
  const token = await getCachedIdToken(user);
  const res = await fetch('/api/admin/qc/export.csv', {
    headers: { Authorization: `Bearer ${token}`, 'X-Requested-With': 'SmartM1Client' },
    credentials: 'include',
  });
  if (!res.ok) throw new Error('ดาวน์โหลด CSV ไม่สำเร็จ');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'qc-progress.csv';
  a.click();
  URL.revokeObjectURL(url);
}
