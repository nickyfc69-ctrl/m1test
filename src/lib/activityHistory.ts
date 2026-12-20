import {
  addDoc, collection, deleteDoc, doc, getDocs, increment, limit, orderBy,
  query, serverTimestamp, setDoc, where, writeBatch, Timestamp,
} from 'firebase/firestore';
import { firebaseAuth, firestoreDb } from './firebaseClient';

export const EVENT_RETENTION_DAYS = 90;
export const SCREENSHOT_RETENTION_DAYS = 30;
export const MAX_SCREENSHOTS_PER_USER = 20;
export const MAX_SCREENSHOT_CHARS = 81920; // ~60KB binary as base64 data URL

export interface HistoryEvent {
  id?: string; category: string; eventType: string; moduleKey: string;
  title: string; detail: string; durationSec: number; pausedSec: number;
  dateKey: string; createdAtMs: number;
}
export interface HistoryScreenshot {
  id?: string; moduleKey: string; screenLabel: string; activityState: string;
  imageDataUrl: string; dateKey: string; createdAtMs: number;
}
export interface DailySummary {
  dateKey: string; playSec: number; restSec: number; examSec: number; gameSec: number;
}

export function bangkokDateKey(ms = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(ms));
}

interface QueuedEvent extends HistoryEvent { meta?: Record<string, unknown> }
let queue: QueuedEvent[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let lastSummaryFlushMs = 0;
let pendingSummary = { playSec: 0, restSec: 0, examSec: 0, gameSec: 0 };

async function flushQueue(): Promise<void> {
  const uid = firebaseAuth.currentUser?.uid;
  if (!uid || queue.length === 0) return;
  const batchItems = queue.splice(0, 100);
  try {
    const batch = writeBatch(firestoreDb);
    for (const ev of batchItems) {
      const ref = doc(collection(firestoreDb, 'activity_history', uid, 'events'));
      batch.set(ref, { ...ev, ownerUid: uid, createdAt: serverTimestamp() });
    }
    await batch.commit();
  } catch { /* history is best-effort; realtime path unaffected */ }
}

/** Throttled: events are batched (5s / 20 items), never one doc per heartbeat. */
export function recordHistoryEvent(ev: Omit<HistoryEvent, 'dateKey' | 'createdAtMs'> & { meta?: Record<string, unknown> }): void {
  if (!firebaseAuth.currentUser) return;
  const now = Date.now();
  const clean = { ...ev, title: ev.title.slice(0, 300), detail: (ev.detail ?? '').slice(0, 1000) };
  if (!clean.meta) delete clean.meta;
  queue.push({ ...clean, dateKey: bangkokDateKey(now), createdAtMs: now });
  if (queue.length >= 20) { void flushQueue(); return; }
  if (!flushTimer) flushTimer = setTimeout(() => { flushTimer = null; void flushQueue(); }, 5000);
}

/** Aggregate play/rest seconds; flushed at most once per 60s as increments. */
export function recordHeartbeatSummary(state: string, activeSec: number, pausedSec: number): void {
  pendingSummary.playSec += Math.max(0, activeSec);
  pendingSummary.restSec += Math.max(0, pausedSec);
  if (state === 'IN_EXAM') pendingSummary.examSec += Math.max(0, activeSec);
  if (state === 'IN_GAME') pendingSummary.gameSec += Math.max(0, activeSec);
  const now = Date.now();
  if (now - lastSummaryFlushMs < 60_000) return;
  const uid = firebaseAuth.currentUser?.uid;
  if (!uid) return;
  lastSummaryFlushMs = now;
  const delta = pendingSummary;
  pendingSummary = { playSec: 0, restSec: 0, examSec: 0, gameSec: 0 };
  const dateKey = bangkokDateKey(now);
  void setDoc(doc(firestoreDb, 'activity_history', uid, 'daily', dateKey), {
    ownerUid: uid, dateKey,
    playSec: increment(Math.round(delta.playSec)),
    restSec: increment(Math.round(delta.restSec)),
    examSec: increment(Math.round(delta.examSec)),
    gameSec: increment(Math.round(delta.gameSec)),
    updatedAt: serverTimestamp(),
  }, { merge: true }).catch(() => {});
}

export async function saveHistoryScreenshot(params: {
  moduleKey: string; screenLabel: string; activityState: string; imageDataUrl: string;
}): Promise<boolean> {
  const uid = firebaseAuth.currentUser?.uid;
  if (!uid || params.imageDataUrl.length > MAX_SCREENSHOT_CHARS) return false;
  const now = Date.now();
  try {
    await addDoc(collection(firestoreDb, 'activity_history', uid, 'screenshots'), {
      ...params, ownerUid: uid, dateKey: bangkokDateKey(now),
      createdAtMs: now, createdAt: serverTimestamp(),
    });
    // Keep last 20 + drop older than retention.
    const snap = await getDocs(query(
      collection(firestoreDb, 'activity_history', uid, 'screenshots'),
      orderBy('createdAtMs', 'desc'), limit(60),
    ));
    const cutoff = now - SCREENSHOT_RETENTION_DAYS * 86400_000;
    await Promise.all(snap.docs
      .filter((d, i) => i >= MAX_SCREENSHOTS_PER_USER || Number(d.data().createdAtMs ?? 0) < cutoff)
      .map((d) => deleteDoc(d.ref).catch(() => {})));
    return true;
  } catch { return false; }
}

/** Opportunistic cleanup of own events older than retention (called on login). */
export async function cleanupOwnHistory(): Promise<void> {
  const uid = firebaseAuth.currentUser?.uid;
  if (!uid) return;
  try {
    const cutoff = Date.now() - EVENT_RETENTION_DAYS * 86400_000;
    const snap = await getDocs(query(
      collection(firestoreDb, 'activity_history', uid, 'events'),
      where('createdAtMs', '<', cutoff), limit(100),
    ));
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref).catch(() => {})));
  } catch { /* ignore */ }
}

export async function adminLoadHistory(uid: string, fromKey: string, toKey: string): Promise<{
  events: HistoryEvent[]; screenshots: HistoryScreenshot[]; daily: DailySummary[];
}> {
  const [evSnap, shotSnap, dailySnap] = await Promise.all([
    getDocs(query(collection(firestoreDb, 'activity_history', uid, 'events'),
      where('dateKey', '>=', fromKey), where('dateKey', '<=', toKey),
      orderBy('dateKey', 'desc'), limit(500))),
    getDocs(query(collection(firestoreDb, 'activity_history', uid, 'screenshots'),
      where('dateKey', '>=', fromKey), where('dateKey', '<=', toKey),
      orderBy('dateKey', 'desc'), limit(60))),
    getDocs(query(collection(firestoreDb, 'activity_history', uid, 'daily'),
      where('dateKey', '>=', fromKey), where('dateKey', '<=', toKey),
      orderBy('dateKey', 'desc'), limit(92))),
  ]);
  const map = <T,>(s: typeof evSnap) => s.docs.map((d) => ({ id: d.id, ...d.data() } as T));
  return {
    events: map<HistoryEvent>(evSnap).sort((a, b) => b.createdAtMs - a.createdAtMs),
    screenshots: map<HistoryScreenshot>(shotSnap).sort((a, b) => b.createdAtMs - a.createdAtMs),
    daily: map<DailySummary>(dailySnap),
  };
}

export { Timestamp };
