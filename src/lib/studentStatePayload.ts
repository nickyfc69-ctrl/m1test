/**
 * Pure payload builders mirroring firestore.rules isValidStudentState.
 * Server economy (SQLite) is the source of truth for coins/xp/level, so
 * those keys must never be written into student_states.profile — legacy
 * docs that still carry them are cleaned on load and on every write.
 */
export const ECONOMY_PROFILE_KEYS = ['coins', 'xp', 'level', 'arenaCoins', 'arenaXp'] as const;

export const STUDENT_STATE_ALLOWED_KEYS = [
  'ownerUid', 'profile', 'activeSessions', 'wrongBook', 'dailyPretest',
  'studyPlan', 'targetSchools', 'legacyClaimedAt', 'createdAt', 'updatedAt',
] as const;

function isPlainMap(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function stripEconomyProfile(profile: unknown): Record<string, unknown> {
  if (!isPlainMap(profile)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(profile)) {
    if ((ECONOMY_PROFILE_KEYS as readonly string[]).includes(k)) continue;
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function asMap(v: unknown): Record<string, unknown> {
  return isPlainMap(v) ? v : {};
}

function asMapList(v: unknown, max: number): Record<string, unknown>[] {
  if (!Array.isArray(v)) return [];
  return v.filter(isPlainMap).slice(0, max);
}

export interface StudentStateCore {
  profile: Record<string, unknown>;
  activeSessions: Record<string, unknown>[];
  wrongBook: Record<string, unknown>;
  dailyPretest: Record<string, unknown>;
  studyPlan: Record<string, unknown>;
  targetSchools: Record<string, unknown>[];
}

export function buildStudentStateCore(payload: {
  profile?: unknown;
  activeSessions?: unknown;
  wrongBook?: unknown;
  dailyPretest?: unknown;
  studyPlan?: unknown;
  targetSchools?: unknown;
}): StudentStateCore {
  return {
    profile: stripEconomyProfile(payload.profile),
    activeSessions: asMapList(payload.activeSessions, 15),
    wrongBook: asMap(payload.wrongBook),
    dailyPretest: asMap(payload.dailyPretest),
    studyPlan: asMap(payload.studyPlan),
    targetSchools: asMapList(payload.targetSchools, 30),
  };
}

/** Top-level keys present in an existing doc but not allowed by rules. */
export function legacyExtraKeys(existing: Record<string, unknown>): string[] {
  return Object.keys(existing).filter(
    (k) => !(STUDENT_STATE_ALLOWED_KEYS as readonly string[]).includes(k),
  );
}

/** Mirror of rules isValidStudentState for the mutable core fields. */
export function validateStudentStateCore(core: StudentStateCore): string[] {
  const errors: string[] = [];
  if (!isPlainMap(core.profile)) errors.push('profile not map');
  for (const k of ECONOMY_PROFILE_KEYS) {
    if (k in core.profile) errors.push(`profile.${k} forbidden`);
  }
  if (!Array.isArray(core.activeSessions) || core.activeSessions.length > 20) errors.push('activeSessions');
  if (core.activeSessions.length && !isPlainMap(core.activeSessions[0])) errors.push('activeSessions[0]');
  if (!isPlainMap(core.wrongBook)) errors.push('wrongBook');
  if (!isPlainMap(core.dailyPretest)) errors.push('dailyPretest');
  if (!isPlainMap(core.studyPlan)) errors.push('studyPlan');
  if (!Array.isArray(core.targetSchools) || core.targetSchools.length > 30) errors.push('targetSchools');
  if (core.targetSchools.length && !isPlainMap(core.targetSchools[0])) errors.push('targetSchools[0]');
  return errors;
}
