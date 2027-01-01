// Paul's version rule (2027-01-01): normal update round bumps patch + rev (v3.4.0 rev.01 -> v3.4.1 rev.02 -> v3.4.2 rev.03 ...); big system changes bump minor (v3.5.0).
// Bump package.json revision + fallbacks here + index.html title together each round.
import type { AcademicQcStatus } from '../types/exam';
import { SCHEMA_VERSION } from './storageEngine';

declare const __APP_VERSION__: string | undefined;
declare const __APP_REVISION__: string | undefined;
declare const __BUILD_TIME__: string | undefined;
declare const __COMMIT_SHA__: string | undefined;
declare const __DEPLOY_ENV__: string | undefined;

export interface ClientBuildInfo {
  appVersion: string;
  appRevision: string;
  versionTag: string;
  schemaVersion: string;
  buildTime: string;
  commitSha: string;
  deployEnv: string;
}

export interface ServerSystemVersionInfo {
  appVersion: string;
  appRevision?: string;
  versionTag?: string;
  schemaVersion?: string;
  runtimeEnv: string;
  commitSha: string;
  startedAt: string;
  lastUpdatedAt?: string;
  lastBankUpdatedAt?: string | null;
  lastMigrationKey?: string | null;
  lastMigrationAppliedAt?: string | null;
  questionBank: {
    total: number;
    activeCount: number;
    retiredCount: number;
    publishedCount: number;
    draftCount: number;
    reviewRequiredCount: number;
    approvedCount: number;
    rejectedCount: number;
    byQcStatus: Record<AcademicQcStatus, number>;
    bankVersion: string;
  };
}

const resolvedVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '3.4.1';
const resolvedRevision = typeof __APP_REVISION__ !== 'undefined' ? __APP_REVISION__ : 'rev.02';

export const APP_VERSION = resolvedVersion;
export const APP_REVISION = resolvedRevision;
export const APP_VERSION_TAG = `v.${APP_VERSION} ${APP_REVISION}`;
export const APP_BRAND_NAME = `SMART M.1 EXAM MASTER ${APP_VERSION_TAG}`;

export const CLIENT_BUILD_INFO: ClientBuildInfo = {
  appVersion: APP_VERSION,
  appRevision: APP_REVISION,
  versionTag: APP_VERSION_TAG,
  schemaVersion: SCHEMA_VERSION,
  buildTime: typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : '',
  commitSha: typeof __COMMIT_SHA__ !== 'undefined' ? __COMMIT_SHA__ : '',
  deployEnv: typeof __DEPLOY_ENV__ !== 'undefined' ? __DEPLOY_ENV__ : 'AI Studio',
};

export async function fetchServerSystemVersion(): Promise<ServerSystemVersionInfo | null> {
  try {
    const res = await fetch('/api/system/version', { credentials: 'include' });
    if (!res.ok) return null;
    return (await res.json()) as ServerSystemVersionInfo;
  } catch {
    return null;
  }
}
