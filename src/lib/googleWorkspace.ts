import { AppDatabase, BackupSnapshot, CloudProvisionState } from '../types/exam';
import { CloudUserMetadataPayload } from '../types/auth';
import { buildSourceCodeZipBlob } from './gasPackageBuilder';
import { deployAppsScriptProject } from './appsScriptDeploy';
import {
  ScopeInspectionResult,
  WORKSPACE_SCOPES,
  WorkspaceScope,
  clearCachedAccessToken,
  inspectAccessTokenScopes,
  redactSensitiveTokens,
} from './googleAuth';

const DRIVE_FOLDER_NAME = 'SMART_M1_EXAM_MASTER_V2.0';
const SPREADSHEET_NAME = 'SMART_M1_EXAM_MASTER_V2_DB';
const SOURCE_ZIP_NAME = 'SMART_M1_EXAM_MASTER_V2.0.zip';

const REQUIRED_TABS = [
  'Questions_100',
  'Exam_History',
  'Wrong_Answers',
  'Active_Sessions',
  'System_Logs',
  'Backups_Meta',
  'Daily_Pretest',
  'Study_Plan_90D',
  'Target_Schools',
  'Users_Directory',
  'Parent_Student_Links',
  'Auth_Audit_Log',
  'Student_Records_Index',
] as const;

const SHEETS_BATCH_ROW_SIZE = 500;

export interface ProvisionProgress {
  step: number;
  totalSteps: number;
  label: string;
  status: 'running' | 'done' | 'error';
  detail?: string;
}

export interface ApiVerificationResult {
  ok: boolean;
  scopeInspection: ScopeInspectionResult;
  driveApiVerified: boolean;
  sheetsApiVerified: boolean;
  missingScopes: WorkspaceScope[];
  message: string;
}

export class InsufficientScopeError extends Error {
  readonly code = 'INSUFFICIENT_SCOPES';
  readonly missingScopes: WorkspaceScope[];
  readonly status: number;

  constructor(message: string, missingScopes: WorkspaceScope[], status = 403) {
    super(redactSensitiveTokens(message));
    this.name = 'InsufficientScopeError';
    this.missingScopes = missingScopes;
    this.status = status;
  }
}

export function isInsufficientScopeResponse(status: number, bodyText: string): boolean {
  if (status !== 403 && status !== 401) return false;
  return /insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient authentication scopes|invalid_token|UNAUTHENTICATED/i.test(
    bodyText
  );
}

async function googleApiFetch(url: string, token: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const safeText = redactSensitiveTokens(text);
    if (isInsufficientScopeResponse(res.status, safeText)) {
      clearCachedAccessToken();
      throw new InsufficientScopeError(
        `สิทธิ์การเข้าถึงไม่เพียงพอ (HTTP ${res.status}): กรุณาอนุญาตสิทธิ์ Google Drive (drive.file), Google Sheets (spreadsheets) และ Apps Script (script.projects, script.deployments) ใหม่อีกครั้งโดยติ๊กทุกช่อง`,
        [...WORKSPACE_SCOPES],
        res.status
      );
    }
    throw new Error(`Google API error (${res.status}): ${safeText.slice(0, 240)}`);
  }
  return res.json();
}

/**
 * Preflight validation before provisioning:
 * 1. Inspects actually granted scopes via Google tokeninfo (no token in URL/logs).
 * 2. Verifies live Drive API access using a drive.file-compatible query (returns only app-scoped files).
 * 3. Verifies Sheets API scope (and live Sheets GET if a spreadsheetId already exists).
 */
export async function verifyWorkspaceApiAccess(
  token: string,
  existingSpreadsheetId?: string | null
): Promise<ApiVerificationResult> {
  const scopeInspection = await inspectAccessTokenScopes(token);

  if (!scopeInspection.allRequiredGranted) {
    clearCachedAccessToken();
    return {
      ok: false,
      scopeInspection,
      driveApiVerified: false,
      sheetsApiVerified: false,
      missingScopes: scopeInspection.missingScopes,
      message: `สิทธิ์ที่ได้รับยังไม่ครบ ขาด: ${scopeInspection.missingScopes.join(', ')}`,
    };
  }

  // Live Drive API probe (100% compatible with drive.file scope — only lists app-created files)
  let driveApiVerified = false;
  try {
    const driveProbeUrl =
      'https://www.googleapis.com/drive/v3/files?q=trashed%3Dfalse&pageSize=1&fields=files(id)';
    await googleApiFetch(driveProbeUrl, token);
    driveApiVerified = true;
  } catch (err) {
    if (err instanceof InsufficientScopeError) {
      return {
        ok: false,
        scopeInspection,
        driveApiVerified: false,
        sheetsApiVerified: false,
        missingScopes: ['https://www.googleapis.com/auth/drive.file'],
        message: err.message,
      };
    }
    return {
      ok: false,
      scopeInspection,
      driveApiVerified: false,
      sheetsApiVerified: false,
      missingScopes: [],
      message: redactSensitiveTokens(err instanceof Error ? err.message : String(err)),
    };
  }

  // Live Sheets API verification
  let sheetsApiVerified = scopeInspection.hasSpreadsheets;
  if (existingSpreadsheetId) {
    try {
      await googleApiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(existingSpreadsheetId)}?fields=spreadsheetId`,
        token
      );
      sheetsApiVerified = true;
    } catch (err) {
      if (err instanceof InsufficientScopeError) {
        return {
          ok: false,
          scopeInspection,
          driveApiVerified,
          sheetsApiVerified: false,
          missingScopes: ['https://www.googleapis.com/auth/spreadsheets'],
          message: err.message,
        };
      }
      // If previously stored spreadsheet was deleted/not found (404), keep sheetsApiVerified based on scope
      // so idempotent provisioning can recreate cleanly.
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('(404)')) {
        return {
          ok: false,
          scopeInspection,
          driveApiVerified,
          sheetsApiVerified: false,
          missingScopes: [],
          message: redactSensitiveTokens(msg),
        };
      }
    }
  }

  return {
    ok: driveApiVerified && sheetsApiVerified,
    scopeInspection,
    driveApiVerified,
    sheetsApiVerified,
    missingScopes: [],
    message: 'ยืนยันสิทธิ์ Drive API (drive.file), Sheets API (spreadsheets) และ Apps Script (script.projects, script.deployments) เรียบร้อยแล้ว',
  };
}

/** Checks if a previously provisioned Drive file/folder ID still exists and is not trashed (drive.file compatible). */
async function checkExistingFileById(
  token: string,
  fileId: string | null | undefined,
  expectedMimeType: string
): Promise<{ id: string; name: string } | null> {
  if (!fileId) return null;
  try {
    const data = await googleApiFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,trashed`,
      token
    );
    if (data && data.id && !data.trashed && data.mimeType === expectedMimeType) {
      return { id: data.id, name: data.name };
    }
    return null;
  } catch (err) {
    if (err instanceof InsufficientScopeError) throw err;
    return null;
  }
}

async function findFileByName(
  token: string,
  name: string,
  mimeType: string,
  parentId?: string
): Promise<{ id: string; name: string } | null> {
  const safeName = name.replace(/'/g, "\\'");
  const parentFilter = parentId ? ` and '${parentId}' in parents` : '';
  const q = `name='${safeName}' and mimeType='${mimeType}' and trashed=false${parentFilter}`;
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5&spaces=drive`;
  const data = await googleApiFetch(url, token);
  if (Array.isArray(data.files) && data.files.length > 0) {
    return data.files[0];
  }
  return null;
}

async function findOrCreateFolder(
  token: string,
  name: string,
  knownFolderId?: string | null
): Promise<{ id: string; created: boolean }> {
  const folderMime = 'application/vnd.google-apps.folder';
  const byId = await checkExistingFileById(token, knownFolderId, folderMime);
  if (byId) return { id: byId.id, created: false };

  const existing = await findFileByName(token, name, folderMime);
  if (existing) {
    return { id: existing.id, created: false };
  }
  const created = await googleApiFetch('https://www.googleapis.com/drive/v3/files?fields=id,name', token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      mimeType: folderMime,
    }),
  });
  return { id: created.id, created: true };
}

async function findOrCreateSpreadsheetInFolder(
  token: string,
  folderId: string,
  title: string,
  knownSpreadsheetId?: string | null
): Promise<{ id: string; created: boolean }> {
  const sheetMime = 'application/vnd.google-apps.spreadsheet';
  const byId = await checkExistingFileById(token, knownSpreadsheetId, sheetMime);
  if (byId) return { id: byId.id, created: false };

  const existing = await findFileByName(token, title, sheetMime, folderId);
  if (existing) {
    return { id: existing.id, created: false };
  }

  // Creating via Drive v3 with drive.file scope automatically binds folder parent & grants app access
  const created = await googleApiFetch('https://www.googleapis.com/drive/v3/files?fields=id,name', token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: title,
      mimeType: sheetMime,
      parents: [folderId],
    }),
  });
  return { id: created.id, created: true };
}

async function ensureSpreadsheetTabs(
  token: string,
  spreadsheetId: string,
  minRowCounts: Partial<Record<string, number>> = {}
): Promise<void> {
  const meta = await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties`,
    token
  );
  const existingSheets = new Map<
    string,
    { sheetId: number; rowCount: number; columnCount: number }
  >();
  for (const s of (meta.sheets ?? []) as Array<{
    properties?: {
      sheetId?: number;
      title?: string;
      gridProperties?: { rowCount?: number; columnCount?: number };
    };
  }>) {
    const title = s.properties?.title ?? '';
    if (title && typeof s.properties?.sheetId === 'number') {
      existingSheets.set(title, {
        sheetId: s.properties.sheetId,
        rowCount: s.properties.gridProperties?.rowCount ?? 1000,
        columnCount: s.properties.gridProperties?.columnCount ?? 26,
      });
    }
  }

  const requests: Record<string, unknown>[] = [];
  for (const tab of REQUIRED_TABS) {
    const desiredRows = Math.max(1000, Math.ceil(minRowCounts[tab] ?? 1000));
    const existing = existingSheets.get(tab);
    if (!existing) {
      requests.push({
        addSheet: {
          properties: {
            title: tab,
            gridProperties: {
              frozenRowCount: 1,
              rowCount: desiredRows,
              columnCount: 26,
            },
          },
        },
      });
    } else if (existing.rowCount < desiredRows || existing.columnCount < 20) {
      requests.push({
        updateSheetProperties: {
          properties: {
            sheetId: existing.sheetId,
            gridProperties: {
              rowCount: Math.max(existing.rowCount, desiredRows),
              columnCount: Math.max(existing.columnCount, 26),
            },
          },
          fields: 'gridProperties.rowCount,gridProperties.columnCount',
        },
      });
    }
  }

  if (requests.length > 0) {
    await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests }),
      }
    );
  }
}

export async function syncDatabaseToSheets(
  token: string,
  spreadsheetId: string,
  db: AppDatabase
): Promise<void> {

  const questionRows = [
    [
      'id',
      'code',
      'subject',
      'topic',
      'subtopic',
      'difficulty',
      'question',
      'choice_a',
      'choice_b',
      'choice_c',
      'choice_d',
      'correctIndex',
      'explanation',
      'recommendedSeconds',
      'active',
      'illustration_type',
      'illustration_data',
      'gradeLevel',
    ],
    ...db.questions.map((q) => [
      q.id,
      q.code,
      q.subject,
      q.topic,
      q.subtopic ?? q.topic,
      q.difficulty,
      q.question,
      q.choices?.[0] ?? '',
      q.choices?.[1] ?? '',
      q.choices?.[2] ?? '',
      q.choices?.[3] ?? '',
      q.correctIndex ?? '',
      q.explanation ?? '',
      q.recommendedSeconds,
      q.active,
      q.illustration_type ?? 'none',
      q.illustration_data ? JSON.stringify(q.illustration_data) : '',
      q.gradeLevel ?? '',
    ]),
  ];

  const historyRows = [
    ['id', 'mode', 'title', 'subjectFilter', 'score', 'totalQuestions', 'accuracy', 'elapsedSec', 'completedAt'],
    ...db.history.map((h) => [
      h.id,
      h.mode,
      h.title,
      h.subjectFilter,
      h.score,
      h.totalQuestions,
      h.accuracy,
      h.elapsedSec,
      h.completedAt ?? '',
    ]),
  ];

  const wrongRows = [
    ['questionId', 'wrongCount', 'lastWrongAt', 'mastered', 'reviewStage', 'nextReviewAt', 'repeatMistakeCount', 'note'],
    ...Object.values(db.wrongBook).map((w) => [
      w.questionId,
      w.wrongCount,
      w.lastWrongAt,
      w.mastered,
      w.reviewStage ?? 0,
      w.nextReviewAt ?? '',
      w.repeatMistakeCount ?? 0,
      w.note,
    ]),
  ];

  const sessionRows = [
    ['sessionId', 'mode', 'title', 'currentIndex', 'elapsedSec', 'updatedAt'],
    ...db.activeSessions.map((s) => [
      s.id,
      s.mode,
      s.title,
      s.currentIndex,
      s.elapsedSec,
      s.updatedAt,
    ]),
  ];

  const logRows = [
    ['timestamp', 'level', 'module', 'action', 'message'],
    ...db.logs.slice(0, 200).map((l) => [l.timestamp, l.level, l.module, l.action, l.message]),
  ];

  const backupRows = [
    ['backupId', 'version', 'createdAt', 'source', 'driveFileId', 'checksum'],
    ...db.backups.map((b) => [
      b.id,
      b.version,
      b.createdAt,
      b.source,
      b.driveFileId ?? '',
      b.checksum,
    ]),
  ];

  const dailyPretestRows = [
    ['date', 'sessionId', 'questionCount', 'score', 'accuracy', 'completedAt'],
    ...(db.dailyPretest?.records ?? []).map((r) => [
      r.date,
      r.sessionId,
      r.questionCount,
      r.score,
      r.accuracy,
      r.completedAt,
    ]),
  ];

  const studyPlanRows = [
    ['startDate', 'examDate', 'baseDailyQuestions', 'autoAdjustWorkload', 'currentStreak', 'longestStreak'],
    [
      db.studyPlan?.startDate ?? '',
      db.studyPlan?.examDate ?? '',
      db.studyPlan?.baseDailyQuestions ?? 20,
      db.studyPlan?.autoAdjustWorkload ?? true,
      db.dailyPretest?.currentStreak ?? 0,
      db.dailyPretest?.longestStreak ?? 0,
    ],
  ];

  const targetSchoolRows = [
    ['id', 'schoolName', 'program', 'examSubjects', 'applicationDates', 'examDate', 'officialSourceUrl', 'verificationStatus', 'selected'],
    ...(db.targetSchools ?? []).map((s) => [
      s.id,
      s.schoolName,
      s.program,
      s.examSubjects.join(','),
      s.applicationDates,
      s.examDate,
      s.officialSourceUrl,
      s.verificationStatus,
      s.selected,
    ]),
  ];

  // Ensure every tab exists AND has enough grid rows for the full dataset (+ buffer)
  await ensureSpreadsheetTabs(token, spreadsheetId, {
    Questions_100: questionRows.length + 200,
    Exam_History: historyRows.length + 100,
    Wrong_Answers: wrongRows.length + 100,
    Active_Sessions: sessionRows.length + 50,
    System_Logs: logRows.length + 50,
    Backups_Meta: backupRows.length + 50,
    Daily_Pretest: dailyPretestRows.length + 50,
    Study_Plan_90D: studyPlanRows.length + 20,
    Target_Schools: targetSchoolRows.length + 20,
  });

  // Clear tabs idempotently using unbounded column ranges (never exceeds grid row limits)
  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ranges: REQUIRED_TABS.map((t) => `${t}!A:Z`),
      }),
    }
  );

  // Batch-write Questions_100 in chunks of 500 rows for scalability up to 50,000 questions
  for (let start = 0; start < questionRows.length; start += SHEETS_BATCH_ROW_SIZE) {
    const chunk = questionRows.slice(start, start + SHEETS_BATCH_ROW_SIZE);
    const startRowNum = start + 1;
    await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: [{ range: `Questions_100!A${startRowNum}`, values: chunk }],
        }),
      }
    );
  }

  // Batch-write metadata & V3.0 student analytics tabs
  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: [
          { range: 'Exam_History!A1', values: historyRows },
          { range: 'Wrong_Answers!A1', values: wrongRows },
          { range: 'Active_Sessions!A1', values: sessionRows },
          { range: 'System_Logs!A1', values: logRows },
          { range: 'Backups_Meta!A1', values: backupRows },
          { range: 'Daily_Pretest!A1', values: dailyPretestRows },
          { range: 'Study_Plan_90D!A1', values: studyPlanRows },
          { range: 'Target_Schools!A1', values: targetSchoolRows },
        ],
      }),
    }
  );
}

/**
 * Builds strictly sanitized, non-secret Google Sheets rows for multi-user metadata tables.
 * NEVER includes passwords, password hashes, salts, recovery keys, or session tokens.
 */
export function buildSanitizedUserMetadataRows(meta: CloudUserMetadataPayload) {
  const usersRows = [
    ['UserID', 'Username', 'DisplayName', 'Role', 'Status', 'AuthProvider', 'EmailVerified', 'CreatedAt', 'LastLoginAt'],
    ...meta.usersDirectory.map((u) => [
      u.userId,
      u.username,
      u.displayName,
      u.role,
      u.status,
      u.authProvider,
      u.emailVerified ? 'YES' : 'NO',
      u.createdAt,
      u.lastLoginAt ?? '',
    ]),
  ];

  const linksRows = [
    ['LinkID', 'ParentUserID', 'StudentUserID', 'Status', 'LinkedAt', 'RevokedAt'],
    ...meta.linksDirectory.map((l) => [
      l.id,
      l.parent_id,
      l.student_id,
      l.status,
      l.linked_at,
      l.revoked_at ?? '',
    ]),
  ];

  const studentIndexRows = [
    ['OwnerUserID', 'LegacyClaimedAt', 'LastUpdatedAt'],
    ...meta.studentRecordsIndex.map((s) => [
      s.owner_user_id,
      s.legacy_claimed_at ?? '',
      s.updated_at,
    ]),
  ];

  const auditRows = [
    ['AuditID', 'Timestamp', 'ActorUserID', 'ActorRole', 'EventType', 'Status', 'Detail'],
    ...meta.recentAuditForCloud.map((a) => [
      a.id,
      a.timestamp,
      a.actor_user_id ?? '',
      a.actor_role ?? '',
      a.event_type,
      a.status,
      redactSensitiveTokens(a.detail),
    ]),
  ];

  return { usersRows, linksRows, studentIndexRows, auditRows };
}

/**
 * Idempotently syncs non-sensitive multi-user management metadata to existing Google Sheets DB.
 * Strictly Admin/Super-Admin triggered using existing Drive/Sheets OAuth token.
 */
export async function syncUserMetadataToSheets(
  token: string,
  spreadsheetId: string,
  meta: CloudUserMetadataPayload
): Promise<void> {
  const { usersRows, linksRows, studentIndexRows, auditRows } = buildSanitizedUserMetadataRows(meta);
  await ensureSpreadsheetTabs(token, spreadsheetId, {
    Users_Directory: usersRows.length + 100,
    Parent_Student_Links: linksRows.length + 100,
    Student_Records_Index: studentIndexRows.length + 100,
    Auth_Audit_Log: auditRows.length + 100,
  });

  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ranges: [
          'Users_Directory!A:Z',
          'Parent_Student_Links!A:Z',
          'Auth_Audit_Log!A:Z',
          'Student_Records_Index!A:Z',
        ],
      }),
    }
  );

  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: [
          { range: 'Users_Directory!A1', values: usersRows },
          { range: 'Parent_Student_Links!A1', values: linksRows },
          { range: 'Auth_Audit_Log!A1', values: auditRows },
          { range: 'Student_Records_Index!A1', values: studentIndexRows },
        ],
      }),
    }
  );
}

/**
 * Incremental Google Sheets sync for Question Bank Expansion Engine:
 * Appends only newly approved questions not yet in db.expansion.syncedQuestionIds
 * in chunks of 500 rows without rewriting existing rows.
 */
export async function syncIncrementalQuestionsToSheets(
  token: string,
  spreadsheetId: string,
  db: AppDatabase
): Promise<{ appendedCount: number; syncedIds: string[] }> {
  const syncedSet = new Set(db.expansion?.syncedQuestionIds ?? []);
  const deltaQuestions = db.questions.filter(
    (q) => (q.reviewStatus ?? 'approved') === 'approved' && !syncedSet.has(q.id)
  );

  if (deltaQuestions.length === 0) {
    return { appendedCount: 0, syncedIds: Array.from(syncedSet) };
  }

  await ensureSpreadsheetTabs(token, spreadsheetId, {
    Questions_100: db.questions.length + 200,
  });

  const rows = deltaQuestions.map((q) => [
    q.id,
    q.code,
    q.subject,
    q.topic,
    q.subtopic ?? q.topic,
    q.difficulty,
    q.question,
    q.choices?.[0] ?? '',
    q.choices?.[1] ?? '',
    q.choices?.[2] ?? '',
    q.choices?.[3] ?? '',
    q.correctIndex ?? '',
    q.explanation ?? '',
    q.recommendedSeconds,
    q.active,
    q.illustration_type ?? 'none',
    q.illustration_data ? JSON.stringify(q.illustration_data) : '',
    q.gradeLevel ?? '',
  ]);

  for (let i = 0; i < rows.length; i += SHEETS_BATCH_ROW_SIZE) {
    const chunk = rows.slice(i, i + SHEETS_BATCH_ROW_SIZE);
    await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent('Questions_100!A:R')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: chunk }),
      }
    );
  }

  for (const q of deltaQuestions) syncedSet.add(q.id);
  return { appendedCount: deltaQuestions.length, syncedIds: Array.from(syncedSet) };
}

async function uploadOrUpdateDriveBlob(
  token: string,
  folderId: string,
  fileName: string,
  mimeType: string,
  blob: Blob,
  knownFileId?: string | null
): Promise<{ id: string; url: string; updated: boolean }> {
  const byId = await checkExistingFileById(token, knownFileId, mimeType);
  const existing = byId ?? (await findFileByName(token, fileName, mimeType, folderId));

  const boundary = `smart_m1_${Date.now()}`;
  const metadata = existing
    ? { name: fileName, mimeType }
    : { name: fileName, mimeType, parents: [folderId] };

  const formBody = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify(metadata),
    `\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    blob,
    `\r\n--${boundary}--`,
  ]);

  const endpoint = existing
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existing.id)}?uploadType=multipart&fields=id,webViewLink`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink';

  const res = await fetch(endpoint, {
    method: existing ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: formBody,
  });

  if (!res.ok) {
    const errText = redactSensitiveTokens(await res.text().catch(() => ''));
    if (isInsufficientScopeResponse(res.status, errText)) {
      clearCachedAccessToken();
      throw new InsufficientScopeError(
        `สิทธิ์การอัปโหลดไฟล์ไปยัง Google Drive ไม่เพียงพอ (HTTP ${res.status})`,
        ['https://www.googleapis.com/auth/drive.file'],
        res.status
      );
    }
    throw new Error(`Drive upload failed (${res.status}): ${errText.slice(0, 200)}`);
  }
  const data = await res.json();
  return {
    id: data.id,
    url: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`,
    updated: Boolean(existing),
  };
}

export async function runAutomatedCloudProvisioning(
  token: string,
  userEmail: string | null,
  db: AppDatabase,
  onProgress: (p: ProvisionProgress) => void
): Promise<CloudProvisionState> {
  const totalSteps = 6;

  // Preflight: validate granted scopes + Drive/Sheets API access BEFORE Step 1
  onProgress({
    step: 1,
    totalSteps,
    label: 'ตรวจสอบสิทธิ์ Drive/Sheets API และค้นหาหรือสร้างโฟลเดอร์ Google Drive',
    status: 'running',
  });

  const preflight = await verifyWorkspaceApiAccess(token, db.cloud.spreadsheetId);
  if (!preflight.ok) {
    throw new InsufficientScopeError(
      preflight.message,
      preflight.missingScopes.length > 0 ? preflight.missingScopes : [...WORKSPACE_SCOPES],
      403
    );
  }

  const folder = await findOrCreateFolder(token, DRIVE_FOLDER_NAME, db.cloud.driveFolderId);
  onProgress({
    step: 1,
    totalSteps,
    label: folder.created
      ? 'ยืนยันสิทธิ์และสร้างโฟลเดอร์ Google Drive ใหม่สำเร็จ'
      : 'ยืนยันสิทธิ์และพบโฟลเดอร์เดิมใน Google Drive (ไม่สร้างซ้ำ)',
    status: 'done',
    detail: folder.id,
  });

  onProgress({ step: 2, totalSteps, label: 'สร้างหรือเชื่อมต่อฐานข้อมูล Google Sheets', status: 'running' });
  const sheet = await findOrCreateSpreadsheetInFolder(
    token,
    folder.id,
    SPREADSHEET_NAME,
    db.cloud.spreadsheetId
  );
  onProgress({
    step: 2,
    totalSteps,
    label: sheet.created
      ? 'สร้าง Google Spreadsheet สำเร็จ'
      : 'เชื่อมต่อ Google Spreadsheet เดิม (ไม่สร้างซ้ำ)',
    status: 'done',
    detail: sheet.id,
  });

  onProgress({ step: 3, totalSteps, label: `ตั้งค่าโครงสร้าง ${REQUIRED_TABS.length} แท็บ V3.0 และซิงก์ข้อสอบ ${db.questions.length} ข้อแบบ Batch`, status: 'running' });
  await syncDatabaseToSheets(token, sheet.id, db);
  onProgress({
    step: 3,
    totalSteps,
    label: `นำเข้าข้อสอบ ${db.questions.length} ข้อ และข้อมูล V3.0 ลง Google Sheets สำเร็จ`,
    status: 'done',
  });

  onProgress({ step: 4, totalSteps, label: 'สร้างและอัปโหลด Source Code ZIP (Google Apps Script)', status: 'running' });
  const zipBlob = await buildSourceCodeZipBlob(db.questions);
  const uploadedZip = await uploadOrUpdateDriveBlob(
    token,
    folder.id,
    SOURCE_ZIP_NAME,
    'application/zip',
    zipBlob,
    db.cloud.sourceZipFileId
  );
  onProgress({
    step: 4,
    totalSteps,
    label: uploadedZip.updated
      ? 'อัปเดตไฟล์ Source Code ZIP บน Google Drive สำเร็จ'
      : 'อัปโหลด Source Code ZIP ขึ้น Google Drive สำเร็จ',
    status: 'done',
    detail: uploadedZip.id,
  });

  // Step 5: automatic Apps Script project + web-app deployment.
  // Failure here does not roll back Drive/Sheets/ZIP; it is recorded
  // honestly and the ZIP + install.sh fallback remains available.
  onProgress({
    step: 5,
    totalSteps,
    label: db.cloud.appsScriptId
      ? 'อัปเดตโปรเจกต์ Google Apps Script เดิมและ deploy เวอร์ชันใหม่'
      : 'สร้างโปรเจกต์ Google Apps Script และ deploy Web App อัตโนมัติ',
    status: 'running',
  });
  let appsScriptFields: Partial<CloudProvisionState> = {
    appsScriptId: db.cloud.appsScriptId ?? null,
    appsScriptProjectUrl: db.cloud.appsScriptProjectUrl ?? null,
    appsScriptWebAppUrl: db.cloud.appsScriptWebAppUrl ?? null,
    appsScriptDeploymentId: db.cloud.appsScriptDeploymentId ?? null,
    appsScriptVersion: db.cloud.appsScriptVersion ?? null,
    appsScriptDeployedAt: db.cloud.appsScriptDeployedAt ?? null,
    appsScriptError: null,
  };
  try {
    const deployed = await deployAppsScriptProject(token, db.cloud.appsScriptId, fetch, sheet.id);
    appsScriptFields = {
      appsScriptId: deployed.scriptId,
      appsScriptProjectUrl: deployed.projectUrl,
      appsScriptWebAppUrl: deployed.webAppUrl,
      appsScriptDeploymentId: deployed.deploymentId,
      appsScriptVersion: deployed.versionNumber,
      appsScriptDeployedAt: deployed.deployedAt,
      appsScriptError: deployed.webAppUrl
        ? null
        : 'deploy สำเร็จแต่ API ไม่ได้คืน Web App URL — เปิดโปรเจกต์เพื่อตรวจ deployment',
    };
    onProgress({
      step: 5,
      totalSteps,
      label: deployed.createdProject
        ? 'สร้างโปรเจกต์ Apps Script และ deploy Web App สำเร็จ'
        : 'อัปเดตโปรเจกต์ Apps Script เดิมและ deploy เวอร์ชันใหม่สำเร็จ (ไม่สร้างซ้ำ)',
      status: 'done',
      detail: deployed.webAppUrl ?? deployed.projectUrl,
    });
  } catch (err) {
    const msg = redactSensitiveTokens(err instanceof Error ? err.message : String(err));
    appsScriptFields = { ...appsScriptFields, appsScriptError: msg };
    onProgress({
      step: 5,
      totalSteps,
      label: `deploy Apps Script อัตโนมัติไม่สำเร็จ: ${msg}`,
      status: 'error',
    });
  }

  onProgress({ step: 6, totalSteps, label: 'ยืนยันความสมบูรณ์และบันทึกจุดอ้างอิงคลาวด์', status: 'running' });
  const result: CloudProvisionState = {
    ...appsScriptFields,
    driveFolderId: folder.id,
    driveFolderUrl: `https://drive.google.com/drive/folders/${folder.id}`,
    spreadsheetId: sheet.id,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${sheet.id}/edit`,
    sourceZipFileId: uploadedZip.id,
    sourceZipUrl: uploadedZip.url,
    lastSyncedAt: new Date().toISOString(),
    installedVersion: '3.0.0',
    installRuns: (db.cloud.installRuns || 0) + 1,
    userEmail,
  };
  onProgress({ step: 6, totalSteps, label: 'ติดตั้งและตรวจสอบระบบคลาวด์เสร็จสมบูรณ์', status: 'done' });
  return result;
}

export async function uploadBackupSnapshotToDrive(
  token: string,
  folderId: string,
  snapshot: BackupSnapshot
): Promise<{ driveFileId: string; driveFileUrl: string }> {
  const preflight = await verifyWorkspaceApiAccess(token);
  if (!preflight.ok) {
    throw new InsufficientScopeError(
      preflight.message,
      preflight.missingScopes.length > 0 ? preflight.missingScopes : [...WORKSPACE_SCOPES],
      403
    );
  }
  const fileName = `SMART_M1_BACKUP_${snapshot.id}.json`;
  const blob = new Blob([snapshot.payloadJson], { type: 'application/json' });
  const uploaded = await uploadOrUpdateDriveBlob(token, folderId, fileName, 'application/json', blob);
  return { driveFileId: uploaded.id, driveFileUrl: uploaded.url };
}
