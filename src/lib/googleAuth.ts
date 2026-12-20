import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

// OAuth scopes for the ADMIN cloud-install flow only (Drive/Sheets
// provisioning + automatic Apps Script deployment). Students never request
// these; the token lives in memory only.
export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/script.projects',
  'https://www.googleapis.com/auth/script.deployments',
] as const;

export type WorkspaceScope = (typeof WORKSPACE_SCOPES)[number];

export interface ScopeInspectionResult {
  inspectedAt: string;
  requestedScopes: WorkspaceScope[];
  grantedScopes: string[];
  missingScopes: WorkspaceScope[];
  hasDriveFile: boolean;
  hasSpreadsheets: boolean;
  hasScriptProjects: boolean;
  hasScriptDeployments: boolean;
  allRequiredGranted: boolean;
  expiresInSec: number | null;
  tokenInfoReachable: boolean;
  error?: string;
}

export interface WorkspaceAuthSnapshot {
  authenticated: boolean;
  authorized: boolean;
  user: User | null;
  hasToken: boolean;
  scopeInspection: ScopeInspectionResult | null;
}

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

// In-memory access token cache ONLY (never persisted to localStorage/sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedScopeInspection: ScopeInspectionResult | null = null;

/** Redacts any accidental OAuth access token from error messages or logs. */
export function redactSensitiveTokens(text: string): string {
  return text
    .replace(/ya29\.[A-Za-z0-9\-_]+/g, '[REDACTED_TOKEN]')
    .replace(/access_token=[^&\s"']+/gi, 'access_token=[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]');
}

function buildFreshProvider(options?: { forceSelectAccount?: boolean; loginHint?: string | null }): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  WORKSPACE_SCOPES.forEach((scope) => provider.addScope(scope));
  const customParams: Record<string, string> = {
    prompt: options?.forceSelectAccount ? 'consent select_account' : 'consent',
    include_granted_scopes: 'true',
  };
  if (options?.loginHint) {
    customParams.login_hint = options.loginHint;
  }
  provider.setCustomParameters(customParams);
  return provider;
}

/**
 * Inspects actually granted OAuth scopes for an access token via POST to Google tokeninfo.
 * Token is sent in POST body (never in URL query string) and never logged.
 */
export async function inspectAccessTokenScopes(token: string): Promise<ScopeInspectionResult> {
  const inspectedAt = new Date().toISOString();
  const requestedScopes: WorkspaceScope[] = [...WORKSPACE_SCOPES];

  try {
    const res = await fetch('https://oauth2.googleapis.com/tokeninfo', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ access_token: token }).toString(),
    });

    if (!res.ok) {
      return {
        inspectedAt,
        requestedScopes,
        grantedScopes: [],
        missingScopes: [...WORKSPACE_SCOPES],
        hasDriveFile: false,
        hasSpreadsheets: false,
        hasScriptProjects: false,
        hasScriptDeployments: false,
        allRequiredGranted: false,
        expiresInSec: null,
        tokenInfoReachable: true,
        error: `Token inspection rejected (HTTP ${res.status})`,
      };
    }

    const data = (await res.json()) as { scope?: string; expires_in?: string | number };
    const grantedScopes = typeof data.scope === 'string'
      ? data.scope.split(/\s+/).map((s) => s.trim()).filter(Boolean)
      : [];

    const hasDriveFile =
      grantedScopes.includes('https://www.googleapis.com/auth/drive.file') ||
      grantedScopes.includes('https://www.googleapis.com/auth/drive');
    const hasSpreadsheets = grantedScopes.includes('https://www.googleapis.com/auth/spreadsheets');
    const hasScriptProjects = grantedScopes.includes(
      'https://www.googleapis.com/auth/script.projects'
    );
    const hasScriptDeployments =
      grantedScopes.includes('https://www.googleapis.com/auth/script.deployments') ||
      hasScriptProjects;

    const missingScopes: WorkspaceScope[] = [];
    if (!hasDriveFile) missingScopes.push('https://www.googleapis.com/auth/drive.file');
    if (!hasSpreadsheets) missingScopes.push('https://www.googleapis.com/auth/spreadsheets');
    if (!hasScriptProjects) missingScopes.push('https://www.googleapis.com/auth/script.projects');
    if (!hasScriptDeployments)
      missingScopes.push('https://www.googleapis.com/auth/script.deployments');

    const expiresNum = Number(data.expires_in);
    return {
      inspectedAt,
      requestedScopes,
      grantedScopes,
      missingScopes,
      hasDriveFile,
      hasSpreadsheets,
      hasScriptProjects,
      hasScriptDeployments,
      allRequiredGranted: missingScopes.length === 0,
      expiresInSec: Number.isFinite(expiresNum) ? expiresNum : null,
      tokenInfoReachable: true,
    };
  } catch (err) {
    return {
      inspectedAt,
      requestedScopes,
      grantedScopes: [],
      missingScopes: [...WORKSPACE_SCOPES],
      hasDriveFile: false,
      hasSpreadsheets: false,
      hasScriptProjects: false,
      hasScriptDeployments: false,
      allRequiredGranted: false,
      expiresInSec: null,
      tokenInfoReachable: false,
      error: redactSensitiveTokens(err instanceof Error ? err.message : String(err)),
    };
  }
}

export function clearCachedAccessToken(): void {
  cachedAccessToken = null;
  cachedScopeInspection = null;
}

export const initGoogleAuth = (
  onAuthChange?: (snapshot: WorkspaceAuthSnapshot) => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (!user) {
      clearCachedAccessToken();
      onAuthChange?.({
        authenticated: false,
        authorized: false,
        user: null,
        hasToken: false,
        scopeInspection: null,
      });
      return;
    }

    if (!isSigningIn) {
      // On fresh page load Firebase restores user identity, but in-memory OAuth token is absent.
      // Report authenticated=true, authorized=false honestly until fresh consent grants token.
      const authorized = Boolean(
        cachedAccessToken && cachedScopeInspection?.allRequiredGranted
      );
      onAuthChange?.({
        authenticated: true,
        authorized,
        user,
        hasToken: Boolean(cachedAccessToken),
        scopeInspection: cachedScopeInspection,
      });
    }
  });
};

async function performPopupAuthorization(options?: {
  forceSelectAccount?: boolean;
  loginHint?: string | null;
}): Promise<{
  user: User;
  accessToken: string;
  scopeInspection: ScopeInspectionResult;
}> {
  // Always discard any stale token before requesting fresh authorization
  clearCachedAccessToken();

  try {
    isSigningIn = true;
    const freshProvider = buildFreshProvider(options);
    const result = await signInWithPopup(auth, freshProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('ไม่สามารถรับโทเค็นสิทธิ์ Google Drive, Google Sheets และ Apps Script ได้');
    }

    const token = credential.accessToken;
    const scopeInspection = await inspectAccessTokenScopes(token);

    if (scopeInspection.allRequiredGranted) {
      cachedAccessToken = token;
      cachedScopeInspection = scopeInspection;
    } else {
      // Discard insufficient token immediately so stale/under-scoped tokens cannot be used
      clearCachedAccessToken();
      cachedScopeInspection = scopeInspection;
    }

    return {
      user: result.user,
      accessToken: scopeInspection.allRequiredGranted ? token : '',
      scopeInspection,
    };
  } catch (err) {
    clearCachedAccessToken();
    throw new Error(redactSensitiveTokens(err instanceof Error ? err.message : String(err)));
  } finally {
    isSigningIn = false;
  }
}

export const signInWithGoogleWorkspace = async () => {
  return performPopupAuthorization({ forceSelectAccount: true });
};

/** Requests incremental/fresh consent for missing Drive & Sheets scopes, discarding stale tokens. */
export const reauthorizeGoogleWorkspace = async (emailHint?: string | null) => {
  return performPopupAuthorization({
    forceSelectAccount: !emailHint,
    loginHint: emailHint ?? auth.currentUser?.email ?? null,
  });
};

export const getWorkspaceAccessToken = (): string | null => {
  if (!cachedAccessToken || !cachedScopeInspection?.allRequiredGranted) {
    return null;
  }
  return cachedAccessToken;
};

export const getCachedScopeInspection = (): ScopeInspectionResult | null => cachedScopeInspection;

export const signOutGoogleWorkspace = async (): Promise<void> => {
  clearCachedAccessToken();
  await auth.signOut();
};
