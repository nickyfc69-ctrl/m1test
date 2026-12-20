import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AccountStatus, UserRole } from './db.ts';
import { verifyFirebaseGoogleIdToken } from './googleTokenVerify.ts';

export interface VerifiedExamPrincipal {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: AccountStatus;
  authSource: 'firebase' | 'sqlite_session';
}

interface FirebaseConfigLite {
  projectId: string;
  firestoreDatabaseId: string;
}

interface CachedPrincipal {
  principal: VerifiedExamPrincipal;
  expiresAtMs: number;
}

let cachedConfig: FirebaseConfigLite | null = null;
const principalCache = new Map<string, CachedPrincipal>();
const PRINCIPAL_CACHE_TTL_MS = 5000;
/**
 * Whole-token principal cache: game clients send many requests per minute
 * with the same ID token. Without this, every request paid RSA verify and,
 * once the 5s uid cache lapsed, two Firestore REST fetches (users+admins)
 * before the game logic even ran — the main per-flip latency. Keyed by
 * SHA-256 of the token (never the raw token), 30s TTL, so account
 * suspension still takes effect within half a minute.
 */
const tokenPrincipalCache = new Map<string, CachedPrincipal>();
const TOKEN_PRINCIPAL_CACHE_TTL_MS = 30_000;
const TOKEN_PRINCIPAL_CACHE_MAX = 500;

function tokenCacheKey(idToken: string): string {
  return crypto.createHash('sha256').update(idToken).digest('hex');
}

function loadFirebaseAppletConfig(): FirebaseConfigLite {
  if (cachedConfig) return cachedConfig;
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Partial<FirebaseConfigLite>;
  if (!raw.projectId || !raw.firestoreDatabaseId) {
    throw new Error('Missing projectId or firestoreDatabaseId in firebase-applet-config.json');
  }
  cachedConfig = {
    projectId: raw.projectId,
    firestoreDatabaseId: raw.firestoreDatabaseId,
  };
  return cachedConfig;
}

function readFirestoreStringField(
  docJson: { fields?: Record<string, { stringValue?: string }> } | null,
  field: string
): string | null {
  const val = docJson?.fields?.[field]?.stringValue;
  return typeof val === 'string' ? val : null;
}

async function fetchFirestoreDocWithUserToken(
  docPath: string,
  idToken: string
): Promise<{ fields?: Record<string, { stringValue?: string }> } | null> {
  const cfg = loadFirebaseAppletConfig();
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/${docPath}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  if (res.status === 404 || res.status === 403) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`Firestore identity check failed (HTTP ${res.status})`);
  }
  return (await res.json()) as { fields?: Record<string, { stringValue?: string }> };
}

/**
 * Cryptographically verifies a Firebase Auth ID token and fetches the user's authoritative
 * role & account status from Cloud Firestore `/users/{uid}` and `/admins/{uid}`.
 * Never trusts client-supplied roles or statuses.
 */
export async function resolveFirebaseBearerPrincipal(
  idToken: string,
  options: {
    bypassCache?: boolean;
    tokenVerifier?: typeof verifyFirebaseGoogleIdToken;
  } = {}
): Promise<VerifiedExamPrincipal> {
  const now = Date.now();
  const cacheKey = tokenCacheKey(idToken);
  if (!options.bypassCache) {
    const cachedByToken = tokenPrincipalCache.get(cacheKey);
    if (cachedByToken && cachedByToken.expiresAtMs > now) {
      return cachedByToken.principal;
    }
  }

  const verifier = options.tokenVerifier ?? verifyFirebaseGoogleIdToken;
  const verified = await verifier(idToken);

  if (!options.bypassCache) {
    const cached = principalCache.get(verified.sub);
    if (cached && cached.expiresAtMs > now) {
      return cached.principal;
    }
  }

  // Fetch authoritative /users/{uid} and /admins/{uid} using the caller's own verified token
  const [userDoc, adminDoc] = await Promise.all([
    fetchFirestoreDocWithUserToken(`users/${encodeURIComponent(verified.sub)}`, idToken),
    fetchFirestoreDocWithUserToken(`admins/${encodeURIComponent(verified.sub)}`, idToken),
  ]);

  if (!userDoc) {
    throw new Error('ACCOUNT_NOT_PROVISIONED');
  }

  const rawStatus = (readFirestoreStringField(userDoc, 'status') || 'PENDING_APPROVAL') as AccountStatus;
  const adminStatus = readFirestoreStringField(adminDoc, 'status') as AccountStatus | null;
  const adminRole = readFirestoreStringField(adminDoc, 'role') as UserRole | null;
  const userRole = (readFirestoreStringField(userDoc, 'role') || 'STUDENT') as UserRole;

  let authoritativeStatus: AccountStatus = rawStatus;
  let authoritativeRole: UserRole =
    userRole === 'STUDENT' || userRole === 'PARENT' ? userRole : 'STUDENT';

  // Authoritative admin role ONLY if /admins/{uid} exists, is ACTIVE, AND email is verified
  if (adminDoc && (adminRole === 'ADMIN' || adminRole === 'SUPER_ADMIN')) {
    if (adminStatus === 'SUSPENDED') {
      authoritativeStatus = 'SUSPENDED';
    } else if (adminStatus === 'ACTIVE') {
      if (!verified.emailVerified) {
        throw new Error('EMAIL_NOT_VERIFIED');
      }
      authoritativeRole = adminRole;
    }
  }

  // Non-active accounts (PENDING_APPROVAL / SUSPENDED) remain blocked by route middleware;
  // ACTIVE STUDENT/PARENT accounts are permitted whether activated via email verification OR Admin approval.
  const principal: VerifiedExamPrincipal = {
    id: verified.sub,
    email: verified.email,
    displayName: readFirestoreStringField(userDoc, 'displayName') || verified.name,
    role: authoritativeRole,
    status: authoritativeStatus,
    authSource: 'firebase',
  };

  principalCache.set(verified.sub, {
    principal,
    expiresAtMs: now + PRINCIPAL_CACHE_TTL_MS,
  });
  if (tokenPrincipalCache.size >= TOKEN_PRINCIPAL_CACHE_MAX) {
    // Drop expired first, then oldest insertions (Map preserves order).
    for (const [key, entry] of tokenPrincipalCache) {
      if (entry.expiresAtMs <= now) tokenPrincipalCache.delete(key);
    }
    while (tokenPrincipalCache.size >= TOKEN_PRINCIPAL_CACHE_MAX) {
      const oldest = tokenPrincipalCache.keys().next().value;
      if (oldest === undefined) break;
      tokenPrincipalCache.delete(oldest);
    }
  }
  tokenPrincipalCache.set(cacheKey, {
    principal,
    expiresAtMs: now + TOKEN_PRINCIPAL_CACHE_TTL_MS,
  });

  return principal;
}

export function clearVerifiedPrincipalCache(uid?: string): void {
  if (uid) {
    principalCache.delete(uid);
    for (const [key, entry] of tokenPrincipalCache) {
      if (entry.principal.id === uid) tokenPrincipalCache.delete(key);
    }
  } else {
    principalCache.clear();
    tokenPrincipalCache.clear();
  }
}
