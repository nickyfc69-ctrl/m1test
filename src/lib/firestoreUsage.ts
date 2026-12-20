/**
 * Client-side Firestore daily usage tracker calibrated to official Google Cloud Firestore
 * Standard Edition free-tier quotas (reset daily at midnight Pacific Time):
 *   - 50,000 document reads / day
 *   - 20,000 document writes / day
 *   - 20,000 document deletes / day
 *   - 1 GiB stored data total
 *   - 10 GiB outbound network egress / month
 *
 * Official Free-Tier Eligibility Rule:
 *   Cloud Firestore allows at most ONE free-tier database per Google Cloud / Firebase project
 *   (typically the "(default)" database). Additional named databases do NOT receive free-tier
 *   quotas and require billing unless designated as the project's single free-tier database.
 *   (Note: Firestore Enterprise Edition has 50,000 read units / 40,000 write units / 1 GiB free
 *   for the single designated free database.)
 */

export const FIRESTORE_FREE_TIER_DAILY_READ_LIMIT = 50_000;
export const FIRESTORE_FREE_TIER_DAILY_WRITE_LIMIT = 20_000;
export const FIRESTORE_FREE_TIER_DAILY_DELETE_LIMIT = 20_000;
export const FIRESTORE_FREE_TIER_STORAGE_GIB = 1;
export const FIRESTORE_FREE_TIER_EGRESS_GIB_MONTH = 10;
export const FIRESTORE_WARNING_THRESHOLD = 0.7;

export interface FirestoreUsageStats {
  dateKey: string;
  reads: number;
  writes: number;
  deletes: number;
  batches: number;
  quotaErrors: number;
  lastError: string | null;
  readLimit: number;
  writeLimit: number;
  deleteLimit: number;
  readPercent: number;
  writePercent: number;
  deletePercent: number;
  warningActive: boolean;
  updatedAt: string;
}

const USAGE_STORAGE_KEY = 'smart_m1_firestore_usage_v303';

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

interface StoredUsage {
  dateKey: string;
  reads: number;
  writes: number;
  deletes: number;
  batches: number;
  quotaErrors: number;
  lastError: string | null;
  updatedAt: string;
}

function loadStored(): StoredUsage {
  const today = todayKey();
  try {
    const raw = localStorage.getItem(USAGE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredUsage>;
      if (parsed.dateKey === today) {
        return {
          dateKey: today,
          reads: Number(parsed.reads) || 0,
          writes: Number(parsed.writes) || 0,
          deletes: Number(parsed.deletes) || 0,
          batches: Number(parsed.batches) || 0,
          quotaErrors: Number(parsed.quotaErrors) || 0,
          lastError: typeof parsed.lastError === 'string' ? parsed.lastError : null,
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return {
    dateKey: today,
    reads: 0,
    writes: 0,
    deletes: 0,
    batches: 0,
    quotaErrors: 0,
    lastError: null,
    updatedAt: new Date().toISOString(),
  };
}

let memoryUsage: StoredUsage = loadStored();
const listeners = new Set<() => void>();

function persistAndNotify(): void {
  memoryUsage.updatedAt = new Date().toISOString();
  try {
    localStorage.setItem(USAGE_STORAGE_KEY, JSON.stringify(memoryUsage));
  } catch {
    // ignore
  }
  listeners.forEach((fn) => fn());
}

function ensureToday(): void {
  const today = todayKey();
  if (memoryUsage.dateKey !== today) {
    memoryUsage = {
      dateKey: today,
      reads: 0,
      writes: 0,
      deletes: 0,
      batches: 0,
      quotaErrors: 0,
      lastError: null,
      updatedAt: new Date().toISOString(),
    };
  }
}

export function recordFirestoreRead(count = 1): void {
  ensureToday();
  memoryUsage.reads += Math.max(1, count);
  persistAndNotify();
}

export function recordFirestoreWrite(count = 1, isBatch = false): void {
  ensureToday();
  memoryUsage.writes += Math.max(1, count);
  if (isBatch) memoryUsage.batches += 1;
  persistAndNotify();
}

export function recordFirestoreDelete(count = 1): void {
  ensureToday();
  memoryUsage.deletes += Math.max(1, count);
  persistAndNotify();
}

export function recordFirestoreQuotaError(message: string): void {
  ensureToday();
  memoryUsage.quotaErrors += 1;
  memoryUsage.lastError = message.slice(0, 240);
  persistAndNotify();
}

export function getFirestoreUsageStats(): FirestoreUsageStats {
  ensureToday();
  const readPercent = Math.min(
    100,
    Math.round((memoryUsage.reads / FIRESTORE_FREE_TIER_DAILY_READ_LIMIT) * 1000) / 10
  );
  const writePercent = Math.min(
    100,
    Math.round((memoryUsage.writes / FIRESTORE_FREE_TIER_DAILY_WRITE_LIMIT) * 1000) / 10
  );
  const deletePercent = Math.min(
    100,
    Math.round((memoryUsage.deletes / FIRESTORE_FREE_TIER_DAILY_DELETE_LIMIT) * 1000) / 10
  );
  const warningActive =
    memoryUsage.reads / FIRESTORE_FREE_TIER_DAILY_READ_LIMIT >= FIRESTORE_WARNING_THRESHOLD ||
    memoryUsage.writes / FIRESTORE_FREE_TIER_DAILY_WRITE_LIMIT >= FIRESTORE_WARNING_THRESHOLD ||
    memoryUsage.deletes / FIRESTORE_FREE_TIER_DAILY_DELETE_LIMIT >= FIRESTORE_WARNING_THRESHOLD ||
    memoryUsage.quotaErrors > 0;

  return {
    ...memoryUsage,
    readLimit: FIRESTORE_FREE_TIER_DAILY_READ_LIMIT,
    writeLimit: FIRESTORE_FREE_TIER_DAILY_WRITE_LIMIT,
    deleteLimit: FIRESTORE_FREE_TIER_DAILY_DELETE_LIMIT,
    readPercent,
    writePercent,
    deletePercent,
    warningActive,
  };
}

export function subscribeFirestoreUsage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
