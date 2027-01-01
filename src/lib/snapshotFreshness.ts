/**
 * Snapshot freshness helpers for the admin activity monitor.
 * Adapted from upstream: an old snapshot must never be presented as
 * "online now" — label how old the picture actually is, and flag
 * online users whose snapshot stopped updating.
 */

/** Online but snapshot older than this = picture not updating. */
export const SNAPSHOT_STALE_MS = 180_000;

export function snapshotAgeMs(
  capturedAt: string | null | undefined,
  nowMs: number
): number | null {
  if (!capturedAt) return null;
  const t = Date.parse(capturedAt);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, nowMs - t);
}

/** "ภาพเมื่อ 45 วินาทีที่แล้ว" / "ภาพเมื่อ 24 นาทีที่แล้ว" / "ภาพเมื่อ 2 ชม. 5 นาทีที่แล้ว" */
export function snapshotAgeLabel(
  capturedAt: string | null | undefined,
  nowMs: number
): string {
  const age = snapshotAgeMs(capturedAt, nowMs);
  if (age === null) return 'ยังไม่มีภาพหน้าจอ';
  const sec = Math.floor(age / 1000);
  if (sec < 60) return `ภาพเมื่อ ${sec} วินาทีที่แล้ว`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `ภาพเมื่อ ${min} นาทีที่แล้ว`;
  const hrs = Math.floor(min / 60);
  return `ภาพเมื่อ ${hrs} ชม. ${min % 60} นาทีที่แล้ว`;
}

/** Online (not OFFLINE/PAUSED) but snapshot stale or missing. */
export function isSnapshotStaleWhileOnline(
  liveStatus: string,
  capturedAt: string | null | undefined,
  nowMs: number
): boolean {
  if (liveStatus === 'OFFLINE' || liveStatus === 'PAUSED') return false;
  const age = snapshotAgeMs(capturedAt, nowMs);
  return age === null || age > SNAPSHOT_STALE_MS;
}

/**
 * Next poll delay for the admin monitor: 60s normally, exponential
 * backoff on consecutive failures (60 → 120 → 240 → cap 300s) so a
 * struggling 512MB server is not hammered by an open admin tab.
 */
export function nextMonitorPollDelayMs(consecutiveFailures: number): number {
  if (consecutiveFailures <= 0) return 60_000;
  return Math.min(300_000, 60_000 * 2 ** consecutiveFailures);
}
