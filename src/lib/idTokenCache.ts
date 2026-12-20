import type { User } from 'firebase/auth';

/**
 * Client-side Firebase ID-token cache for game API calls.
 *
 * getIdToken() is normally served from the SDK's own cache, but awaiting
 * it on every flip still adds scheduling/IndexedDB work in the hot path.
 * Cache the token string until 5 minutes before its `exp`, keyed by uid
 * so an account switch never reuses another user's token. Callers that
 * get a 401 should retry once with forceRefresh.
 */

interface CachedToken {
  uid: string;
  token: string;
  expiresAtMs: number;
}

let cached: CachedToken | null = null;
let inflight: Promise<string> | null = null;

function tokenExpiryMs(token: string): number {
  try {
    const payload = token.split('.')[1];
    if (!payload) return 0;
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === 'number' ? exp * 1000 : 0;
  } catch {
    return 0;
  }
}

export async function getCachedIdToken(
  user: User,
  opts?: { forceRefresh?: boolean }
): Promise<string> {
  const now = Date.now();
  if (
    !opts?.forceRefresh &&
    cached &&
    cached.uid === user.uid &&
    cached.expiresAtMs - now > 5 * 60 * 1000
  ) {
    return cached.token;
  }
  if (!opts?.forceRefresh && inflight) return inflight;
  const request = user
    .getIdToken(Boolean(opts?.forceRefresh))
    .then((token) => {
      cached = { uid: user.uid, token, expiresAtMs: tokenExpiryMs(token) };
      return token;
    })
    .finally(() => {
      if (inflight === request) inflight = null;
    });
  if (!opts?.forceRefresh) inflight = request;
  return request;
}

export function clearCachedIdToken(): void {
  cached = null;
  inflight = null;
}
