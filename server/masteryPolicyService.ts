import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_MASTERY_POLICY,
  diffMasteryPolicies,
  isMatchingDefaultMasteryPolicy,
  P3_MASTERY_POLICY_VERSION,
  validateMasteryPolicyInput,
} from '../src/lib/masteryEngine.ts';
import { getBangkokDateKey } from '../src/lib/dateUtils.ts';
import type {
  MasteryPolicyConfig,
  MasteryPolicyEditableFields,
  MasteryPolicyHistoryRecord,
  MasteryPolicyMutationResult,
  MasteryPolicyPreviewResult,
  MasteryPolicyStateResponse,
  MasteryPolicyValidationError,
} from '../src/types/exam.ts';

interface AuditLogRow {
  id: string;
  timestamp: string;
  actor_user_id: string | null;
  actor_role: string | null;
  event_type: string;
  target_id: string | null;
  status: string;
  detail: string;
}

export class MasteryPolicyServiceError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly errors?: MasteryPolicyValidationError[];

  constructor(
    statusCode: number,
    code: string,
    message: string,
    errors?: MasteryPolicyValidationError[]
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.errors = errors;
  }
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function parseRevisionNumber(version: string): number {
  const m = /-p3\.(\d+)$/.exec(String(version || '').trim());
  if (!m) return 1;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

export function computeNextMasteryPolicyVersion(
  currentVersion: string,
  now: Date = new Date()
): string {
  const ymd = getBangkokDateKey(now);
  const nextRev = parseRevisionNumber(currentVersion) + 1;
  return `${ymd}-p3.${nextRev}`;
}

function parseHistoryRow(row: AuditLogRow): MasteryPolicyHistoryRecord | null {
  const d = safeParseJson<Record<string, unknown>>(row.detail, {});
  const afterRaw = d.after as MasteryPolicyConfig | undefined;
  const beforeRaw = d.before as MasteryPolicyConfig | undefined;
  if (!afterRaw || typeof afterRaw !== 'object') return null;

  const afterCheck = validateMasteryPolicyInput(afterRaw);
  if (!afterCheck.valid || !afterCheck.normalized) return null;

  const afterPolicy: MasteryPolicyConfig = {
    version:
      typeof afterRaw.version === 'string' && afterRaw.version.trim()
        ? afterRaw.version.trim()
        : row.target_id || P3_MASTERY_POLICY_VERSION,
    ...afterCheck.normalized,
  };

  const beforeCheck = beforeRaw ? validateMasteryPolicyInput(beforeRaw) : { valid: false };
  const beforePolicy: MasteryPolicyConfig =
    beforeRaw && beforeCheck.valid && 'normalized' in beforeCheck && beforeCheck.normalized
      ? {
          version:
            typeof beforeRaw.version === 'string' && beforeRaw.version.trim()
              ? beforeRaw.version.trim()
              : P3_MASTERY_POLICY_VERSION,
          ...beforeCheck.normalized,
        }
      : { ...DEFAULT_MASTERY_POLICY };

  return {
    auditId: typeof d.auditId === 'string' ? d.auditId : row.id,
    version: afterPolicy.version,
    action: d.action === 'reset_default' ? 'reset_default' : 'update',
    actorUserId:
      typeof d.actorUserId === 'string' ? d.actorUserId : row.actor_user_id || '',
    actorRole: typeof d.actorRole === 'string' ? d.actorRole : row.actor_role || '',
    actorEmail: typeof d.actorEmail === 'string' ? d.actorEmail : null,
    timestamp: typeof d.timestamp === 'string' ? d.timestamp : row.timestamp,
    reason: typeof d.reason === 'string' ? d.reason : '',
    before: beforePolicy,
    after: afterPolicy,
    changes: Array.isArray(d.changes)
      ? (d.changes as MasteryPolicyHistoryRecord['changes'])
      : diffMasteryPolicies(beforePolicy, afterPolicy),
  };
}

export function listMasteryPolicyHistoryFromDb(
  db: DatabaseSync,
  limit = 30
): MasteryPolicyHistoryRecord[] {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(Number(limit) || 30)));
  const rows = db
    .prepare(
      `SELECT id, timestamp, actor_user_id, actor_role, event_type, target_id, status, detail
       FROM audit_logs
       WHERE event_type = 'MASTERY_POLICY_UPDATED' AND status = 'SUCCESS'
       ORDER BY timestamp DESC, id DESC
       LIMIT ?`
    )
    .all(safeLimit) as unknown as AuditLogRow[];

  return rows
    .map(parseHistoryRow)
    .filter((item): item is MasteryPolicyHistoryRecord => item !== null);
}

export function getMasteryPolicyStateFromDb(
  db: DatabaseSync,
  historyLimit = 30
): MasteryPolicyStateResponse {
  const history = listMasteryPolicyHistoryFromDb(db, historyLimit);
  const latest = history[0] ?? null;
  const activePolicy: MasteryPolicyConfig = latest
    ? { ...latest.after }
    : { ...DEFAULT_MASTERY_POLICY };

  return {
    activePolicy,
    defaultPolicy: { ...DEFAULT_MASTERY_POLICY },
    isDefault: isMatchingDefaultMasteryPolicy(activePolicy),
    lastUpdatedAt: latest?.timestamp ?? null,
    lastUpdatedBy: latest?.actorUserId ?? null,
    lastUpdatedRole: latest?.actorRole ?? null,
    lastReason: latest?.reason ?? null,
    lastAuditId: latest?.auditId ?? null,
    history,
  };
}

/**
 * PURE READ-ONLY preview of a proposed MasteryPolicyConfig update or default reset.
 * Never mutates the database and never changes historical exam scores.
 */
export function previewMasteryPolicyUpdate(
  db: DatabaseSync,
  candidate: Partial<MasteryPolicyEditableFields> | Record<string, unknown>
): MasteryPolicyPreviewResult {
  const state = getMasteryPolicyStateFromDb(db, 1);
  const currentPolicy = state.activePolicy;
  const check = validateMasteryPolicyInput(candidate);

  if (!check.valid || !check.normalized) {
    return {
      valid: false,
      errors: check.errors,
      currentPolicy,
      hasChanges: false,
      isResetToDefault: false,
      changes: [],
      retroactiveScoreImpact: 'none',
      noticeTh:
        'พบค่าที่ไม่ถูกต้องตามเงื่อนไขเกณฑ์ Mastery / Hysteresis กรุณาแก้ไขก่อนบันทึก',
    };
  }

  const changes = diffMasteryPolicies(currentPolicy, check.normalized);
  const nextVersion = computeNextMasteryPolicyVersion(currentPolicy.version);
  const proposedPolicy: MasteryPolicyConfig = {
    version: changes.length > 0 ? nextVersion : currentPolicy.version,
    ...check.normalized,
  };
  const isResetToDefault = isMatchingDefaultMasteryPolicy(check.normalized);

  return {
    valid: true,
    errors: [],
    currentPolicy,
    proposedPolicy,
    nextVersion: proposedPolicy.version,
    hasChanges: changes.length > 0,
    isResetToDefault,
    changes,
    retroactiveScoreImpact: 'none',
    noticeTh:
      changes.length > 0
        ? 'การบันทึกจะสร้าง Policy Version ใหม่พร้อม Audit Trail โดยไม่เปลี่ยนแปลงคะแนนสอบหรือประวัติการสอบเดิมของนักเรียนโดยอัตโนมัติ'
        : 'ค่าที่กำหนดตรงกับนโยบายปัจจุบันอยู่แล้ว ยังไม่มีการเปลี่ยนแปลง',
  };
}

export interface SaveMasteryPolicyInput {
  candidate: Partial<MasteryPolicyEditableFields> | Record<string, unknown>;
  reason: string;
  confirmed: boolean;
  actorUserId: string;
  actorRole: string;
  actorEmail?: string | null;
  ipAddress?: string | null;
  isResetToDefault?: boolean;
}

/**
 * Atomically persists a new versioned MasteryPolicyConfig record into audit_logs (zero DB schema change).
 * Preserves full version history and NEVER alters historical student exam scores.
 */
export function saveMasteryPolicyConfig(
  db: DatabaseSync,
  input: SaveMasteryPolicyInput
): MasteryPolicyMutationResult {
  const actorUserId = String(input.actorUserId || '').trim();
  const actorRole = String(input.actorRole || '').trim();
  const reason = String(input.reason || '').trim().slice(0, 500);

  if (!actorUserId || (actorRole !== 'ADMIN' && actorRole !== 'SUPER_ADMIN')) {
    throw new MasteryPolicyServiceError(
      403,
      'ADMIN_REQUIRED',
      'เฉพาะผู้ดูแลระบบ (ADMIN / SUPER_ADMIN) เท่านั้นที่สามารถแก้ไขนโยบาย Mastery ได้'
    );
  }

  const validationErrors: MasteryPolicyValidationError[] = [];
  if (!input.confirmed) {
    validationErrors.push({
      field: 'confirmed',
      code: 'CONFIRMATION_REQUIRED',
      message: 'ต้องยืนยันการเปลี่ยนแปลงนโยบาย Mastery ก่อนบันทึก',
    });
  }
  if (reason.length < 5) {
    validationErrors.push({
      field: 'reason',
      code: 'REASON_REQUIRED',
      message: 'กรุณาระบุเหตุผลการปรับนโยบายอย่างน้อย 5 ตัวอักษร',
    });
  }

  const targetCandidate = input.isResetToDefault ? { ...DEFAULT_MASTERY_POLICY } : input.candidate;
  const check = validateMasteryPolicyInput(targetCandidate);
  if (!check.valid || !check.normalized) {
    validationErrors.push(...check.errors);
  }

  if (validationErrors.length > 0 || !check.normalized) {
    throw new MasteryPolicyServiceError(
      400,
      'INVALID_MASTERY_POLICY',
      validationErrors[0]?.message || 'ข้อมูลนโยบาย Mastery ไม่ถูกต้อง',
      validationErrors
    );
  }

  let inTx = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    inTx = true;

    const currentState = getMasteryPolicyStateFromDb(db, 1);
    const previousPolicy = currentState.activePolicy;
    const changes = diffMasteryPolicies(previousPolicy, check.normalized);

    if (changes.length === 0) {
      throw new MasteryPolicyServiceError(
        400,
        'NO_POLICY_CHANGES',
        'ไม่มีค่าใดเปลี่ยนแปลงจากนโยบายที่ใช้งานอยู่ในปัจจุบัน'
      );
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const nextVersion = computeNextMasteryPolicyVersion(previousPolicy.version, now);
    const auditId = `mp_${crypto.randomUUID().slice(0, 12)}`;
    const action: 'update' | 'reset_default' = input.isResetToDefault
      ? 'reset_default'
      : 'update';

    const activePolicy: MasteryPolicyConfig = {
      version: nextVersion,
      ...check.normalized,
    };

    const detailPayload = {
      auditId,
      version: nextVersion,
      action,
      actorUserId,
      actorRole,
      actorEmail: input.actorEmail ?? null,
      timestamp: nowIso,
      reason,
      before: previousPolicy,
      after: activePolicy,
      changes,
    };

    db.prepare(
      `INSERT INTO audit_logs (id, timestamp, actor_user_id, actor_role, event_type, target_id, status, ip_address, detail)
       VALUES (?, ?, ?, ?, 'MASTERY_POLICY_UPDATED', ?, 'SUCCESS', ?, ?)`
    ).run(
      auditId,
      nowIso,
      actorUserId,
      actorRole,
      nextVersion,
      input.ipAddress ?? null,
      JSON.stringify(detailPayload)
    );

    db.exec('COMMIT');
    inTx = false;

    return {
      ok: true,
      auditId,
      version: nextVersion,
      action,
      activePolicy,
      previousPolicy,
      changes,
      timestamp: nowIso,
      reason,
    };
  } catch (err) {
    if (inTx) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    throw err;
  }
}
