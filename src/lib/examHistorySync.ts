import { ExamSession } from '../types/exam';

export interface HistoryScopeMetadata {
  loadedCount: number;
  hasMore: boolean;
  maxLoadedCap: number;
}

export interface ExamHistorySyncAdapter {
  exists: (docId: string) => Promise<boolean>;
  create: (docId: string, session: ExamSession) => Promise<void>;
}

export interface ExamHistorySyncResult {
  createdCount: number;
  skippedExistingCount: number;
  recoveredConcurrentCount: number;
}

export interface ExamHistoryPageResult<TCursor> {
  items: Array<{ docId: string; session: ExamSession }>;
  lastCursor: TCursor | null;
  rawCount: number;
}

export interface ExamHistoryPaginationAdapter<TCursor> {
  fetchPage: (params: {
    cursor: TCursor | null;
    pageSize: number;
  }) => Promise<ExamHistoryPageResult<TCursor>>;
}

export interface PaginatedExamHistoryResult {
  history: ExamSession[];
  syncedDocIds: Set<string>;
  scope: HistoryScopeMetadata;
}

// Per-user in-process serialization chain so overlapping saves in the same tab never race.
const perUserSyncChain = new Map<string, Promise<unknown>>();

export function runSerializedForUser<T>(uid: string, task: () => Promise<T>): Promise<T> {
  const prev = perUserSyncChain.get(uid) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(() => task());
  const tracked = next.finally(() => {
    if (perUserSyncChain.get(uid) === tracked) {
      perUserSyncChain.delete(uid);
    }
  });
  perUserSyncChain.set(uid, tracked);
  return next;
}

export function clearExamHistorySyncQueues(): void {
  perUserSyncChain.clear();
}

export function isImmutableCreateRaceError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    code.includes('permission-denied') ||
    code.includes('already-exists') ||
    msg.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('already exists') ||
    msg.includes('already-exists')
  );
}

/**
 * Race-safe, per-document idempotent sync for immutable Firestore `exam_history/{sessionId}` docs
 * (`allow update: if false` in firestore.rules).
 *
 * Handles two concurrent requests (e.g. two tabs/devices or overlapping saves) that both read
 * `exists() === false` before either creates the document:
 *  - Request 1 creates the doc successfully.
 *  - Request 2 receives `permission-denied` / `already-exists` from Firestore -> re-verifies via
 *    `exists(docId)`. If the doc now exists, Request 2 marks it synced cleanly with zero failure
 *    and zero duplicate, and continues syncing any remaining sibling sessions.
 *  - If `exists(docId)` is still false (genuine permission denial / revoked access), throws loudly.
 */
export async function syncExamHistoryItemsIdempotent(params: {
  items: Array<{ docId: string; session: ExamSession }>;
  syncedSet: Set<string>;
  adapter: ExamHistorySyncAdapter;
}): Promise<ExamHistorySyncResult> {
  const { items, syncedSet, adapter } = params;
  let createdCount = 0;
  let skippedExistingCount = 0;
  let recoveredConcurrentCount = 0;
  let firstError: unknown = null;

  const seenInCall = new Set<string>();

  for (const item of items) {
    if (!item.docId || seenInCall.has(item.docId) || syncedSet.has(item.docId)) {
      continue;
    }
    seenInCall.add(item.docId);

    try {
      const alreadyExists = await adapter.exists(item.docId);
      if (alreadyExists) {
        syncedSet.add(item.docId);
        skippedExistingCount += 1;
        continue;
      }

      try {
        await adapter.create(item.docId, item.session);
        syncedSet.add(item.docId);
        createdCount += 1;
      } catch (createErr) {
        if (isImmutableCreateRaceError(createErr)) {
          // Concurrent create race recovery: check whether another tab/request created this exact doc.
          let existsNow = false;
          try {
            existsNow = await adapter.exists(item.docId);
          } catch {
            existsNow = false;
          }
          if (existsNow) {
            syncedSet.add(item.docId);
            recoveredConcurrentCount += 1;
            continue;
          }
        }
        throw createErr;
      }
    } catch (err) {
      if (firstError === null) {
        firstError = err;
      }
    }
  }

  if (firstError !== null) {
    throw firstError;
  }

  return {
    createdCount,
    skippedExistingCount,
    recoveredConcurrentCount,
  };
}

/**
 * Cursor-paginated loader for `student_states/{uid}/exam_history`.
 * Uses `startAfter` with `limit(pageSize)` (zero composite index required) up to `maxPages`,
 * then performs a 1-doc probe when hitting the cap so `scope.hasMore` is exact.
 */
export async function fetchPaginatedExamHistory<TCursor>(params: {
  adapter: ExamHistoryPaginationAdapter<TCursor>;
  pageSize?: number;
  maxPages?: number;
}): Promise<PaginatedExamHistoryResult> {
  const pageSize = Math.max(1, params.pageSize ?? 100);
  const maxPages = Math.max(1, params.maxPages ?? 10);
  const maxLoadedCap = pageSize * maxPages;

  const byId = new Map<string, ExamSession>();
  const syncedDocIds = new Set<string>();
  let cursor: TCursor | null = null;
  let hasMore = false;

  for (let page = 0; page < maxPages; page += 1) {
    const res = await params.adapter.fetchPage({ cursor, pageSize });
    for (const entry of res.items) {
      syncedDocIds.add(entry.docId);
      if (!byId.has(entry.session.id)) {
        byId.set(entry.session.id, entry.session);
      }
    }
    cursor = res.lastCursor;

    if (res.rawCount < pageSize || cursor === null) {
      hasMore = false;
      break;
    }

    if (page === maxPages - 1) {
      // Exact probe: check if at least 1 more doc exists beyond maxLoadedCap
      const probe = await params.adapter.fetchPage({ cursor, pageSize: 1 });
      hasMore = probe.rawCount > 0;
    }
  }

  const history = Array.from(byId.values()).sort((a, b) => {
    const aTs = a.completedAt ?? a.updatedAt ?? '';
    const bTs = b.completedAt ?? b.updatedAt ?? '';
    return bTs.localeCompare(aTs);
  });

  return {
    history,
    syncedDocIds,
    scope: {
      loadedCount: history.length,
      hasMore,
      maxLoadedCap,
    },
  };
}
