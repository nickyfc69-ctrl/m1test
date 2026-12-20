import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface VerifiedFirebaseIdToken {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let certCache: CertCache | null = null;
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedProjectId: string | null = null;

function getFirebaseProjectId(): string {
  if (cachedProjectId) return cachedProjectId;
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  const parsed = JSON.parse(raw) as { projectId?: string };
  if (!parsed.projectId) {
    throw new Error('Firebase projectId is missing in firebase-applet-config.json');
  }
  cachedProjectId = parsed.projectId;
  return cachedProjectId;
}

async function fetchGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && certCache.expiresAtMs > now) {
    return certCache.certs;
  }

  const res = await fetch(FIREBASE_CERTS_URL, { method: 'GET' });
  if (!res.ok) {
    throw new Error(`Unable to fetch Google public certificates (HTTP ${res.status})`);
  }

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  const certs = (await res.json()) as Record<string, string>;

  certCache = {
    certs,
    expiresAtMs: now + maxAgeSec * 1000,
  };
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const jsonStr = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(jsonStr) as T;
}

/**
 * Cryptographically verifies a Firebase Auth ID Token (RS256) using Google's official x509 certs.
 * Requires zero IAM permissions and never trusts client-supplied user claims.
 */
export async function verifyFirebaseGoogleIdToken(
  idToken: string
): Promise<VerifiedFirebaseIdToken> {
  if (typeof idToken !== 'string' || idToken.split('.').length !== 3) {
    throw new Error('Invalid Firebase ID token format');
  }

  const [headerB64, payloadB64, signatureB64] = idToken.split('.');
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  }>(payloadB64);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported ID token algorithm or missing key ID');
  }

  const projectId = getFirebaseProjectId();
  const expectedIss = `https://securetoken.google.com/${projectId}`;
  const nowSec = Math.floor(Date.now() / 1000);

  if (payload.aud !== projectId) {
    throw new Error('ID token audience mismatch');
  }
  if (payload.iss !== expectedIss) {
    throw new Error('ID token issuer mismatch');
  }
  if (!payload.sub || payload.sub.length > 128) {
    throw new Error('ID token subject missing');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('ID token expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('ID token issued-at timestamp invalid');
  }

  const certs = await fetchGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Signing certificate not found for token kid');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureBuf = Buffer.from(signatureB64, 'base64url');
  const isSignatureValid = verifier.verify(certPem, signatureBuf);

  if (!isSignatureValid) {
    throw new Error('ID token cryptographic signature verification failed');
  }

  if (!payload.email) {
    throw new Error('Google account email is required');
  }

  return {
    sub: payload.sub,
    email: payload.email.trim().toLowerCase(),
    emailVerified: Boolean(payload.email_verified),
    name: (payload.name || payload.email.split('@')[0] || 'Google User').slice(0, 80),
  };
}
