import { inspectQuestionBank } from './questionInspect';
import { DEFAULT_TARGET_SCHOOLS } from '../data/schoolTargets';
import { DEFAULT_LEARNING_RESOURCES } from '../data/learningResources';
import { createDefaultStudyPlan } from './studyPlanner';
import { getLocalDateKey, normalizeWrongEntry } from './adaptiveEngine';
import { BANGKOK_TIMEZONE } from './dateUtils';
import { inferSubjectFromQuestionId, isAttemptCounted } from './reportMetrics';
import {
  AppDatabase,
  BackupSnapshot,
  ExamModeType,
  ExamSession,
  LogLevel,
  MAX_QUESTION_BANK_CAPACITY,
  Question,
  QuestionAttempt,
  SUBJECTS,
  SubjectKey,
  SystemLogEntry,
  WatchdogReport,
  WrongAnswerEntry,
  normalizeDifficulty,
} from '../types/exam';

export const STORAGE_KEY = 'smart_m1_exam_master_v2_db';
export const SCHEMA_VERSION = '3.0.5';
const ADMIN_PIN_SALT = 'smart-m1-v3-admin-guard::';

export function hashAdminPinSync(pin: string): string {
  const salted = `${ADMIN_PIN_SALT}${pin.trim()}`;
  let h1 = 0xdeadbeef ^ salted.length;
  let h2 = 0x41c6ce57 ^ salted.length;
  for (let i = 0; i < salted.length; i++) {
    const ch = salted.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export function verifyAdminPin(pin: string, expectedHash: string): boolean {
  return hashAdminPinSync(pin) === expectedHash;
}

function computeSyncChecksum(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function formatSeconds(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatMinutesSecondsTh(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h} ชม. ${m} น. ${String(s).padStart(2, '0')} วิ`;
  }
  return `${m} น. ${String(s).padStart(2, '0')} วิ`;
}

export function formatCompactQuestionTime(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  if (safe === 0) return '—';
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  if (m === 0) return `${s}วิ`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatDateTimeTh(iso: string | null): string {
  if (!iso) return '-';
  try {
    return new Intl.DateTimeFormat('th-TH', {
      timeZone: BANGKOK_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export async function computeChecksum(input: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const buf = new TextEncoder().encode(input);
      const hashBuf = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(hashBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 16);
    }
  } catch {
    // Fallback deterministic FNV-1a hash
  }
  return computeSyncChecksum(input);
}

export function createLogEntry(
  level: LogLevel,
  module: string,
  action: string,
  message: string
): SystemLogEntry {
  return {
    id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    level,
    module,
    action,
    message,
  };
}

/**
 * Strips all protected answer keys, explanations, and revealed answer payloads
 * before any local browser storage write (Phase 1 / T04 protection).
 */
export function sanitizeDatabaseForBrowserStorage(db: AppDatabase): AppDatabase {
  const stripProtectedQuestion = (q: Question): Question => {
    const clean: Question = {
      ...q,
      choices: Array.isArray(q.choices)
        ? ([...q.choices] as [string, string, string, string])
        : ['', '', '', ''],
    };
    if (q.pool !== 'OFFLINE_PRACTICE') {
      clean.question = '';
      clean.choices = ['', '', '', ''];
      clean.hint = '';
      delete clean.correctIndex;
      delete clean.explanation;
      delete clean.acceptedAnswers;
      delete clean.explanation_illustration_data;
    }
    return clean;
  };

  const stripSessionAnswers = (s: ExamSession): ExamSession => {
    const clean = { ...s };
    delete clean.revealedAnswers;
    return clean;
  };

  return {
    ...db,
    questions: db.questions.map(stripProtectedQuestion),
    activeSessions: db.activeSessions.map(stripSessionAnswers),
    history: db.history.map(stripSessionAnswers),
    expansion: {
      ...db.expansion,
      pendingQuestions: [],
    },
  };
}

/**
 * V3.0.4: Client starts with ZERO bundled protected questions or answer keys.
 * Metadata index is hydrated from the authenticated server endpoint `/api/questions/metadata`.
 */
export function createInitialDatabase(): AppDatabase {
  const nowIso = new Date().toISOString();
  const today = getLocalDateKey();
  return {
    schemaVersion: SCHEMA_VERSION,
    profile: {
      name: 'นักเรียนเตรียมสอบ ม.1',
      grade: 'ประถมศึกษาปีที่ 6',
      targetSchool: DEFAULT_TARGET_SCHOOLS[0].schoolName,
      dailyGoalQuestions: 20,
      parentPin: '1234',
    },
    questions: [],
    activeSessions: [],
    history: [],
    wrongBook: {},
    backups: [],
    cloud: {
      driveFolderId: null,
      driveFolderUrl: null,
      spreadsheetId: null,
      spreadsheetUrl: null,
      sourceZipFileId: null,
      sourceZipUrl: null,
      appsScriptId: null,
      appsScriptProjectUrl: null,
      appsScriptWebAppUrl: null,
      appsScriptDeploymentId: null,
      appsScriptVersion: null,
      appsScriptDeployedAt: null,
      appsScriptError: null,
      lastSyncedAt: null,
      installedVersion: SCHEMA_VERSION,
      installRuns: 0,
      userEmail: null,
    },
    logs: [
      createLogEntry(
        'INFO',
        'System',
        'INIT_V304',
        'เริ่มต้นระบบ SMART M.1 EXAM MASTER (Server-Only Protected Question Bank & Secure Exam Engine)'
      ),
    ],
    lastWatchdog: null,
    dailyPretest: {
      defaultCount: 6,
      reminderEnabled: true,
      reminderTime: '19:00',
      currentStreak: 0,
      longestStreak: 0,
      lastCompletedDate: null,
      records: [],
    },
    studyPlan: createDefaultStudyPlan(today),
    targetSchools: DEFAULT_TARGET_SCHOOLS.map((s) => ({ ...s })),
    learningResources: DEFAULT_LEARNING_RESOURCES.map((r) => ({ ...r })),
    expansion: {
      maxCapacity: MAX_QUESTION_BANK_CAPACITY,
      pendingQuestions: [],
      totalGeneratedCount: 0,
      lastGeneratedAt: null,
      syncedQuestionIds: [],
      lastIncrementalSyncAt: null,
    },
    adminSecurity: {
      pinRequired: true,
      pinHash: hashAdminPinSync('1234'),
      isDefaultPin: true,
      updatedAt: nowIso,
    },
  };
}

/**
 * Idempotent schema migration helper (preserves history, wrongBook, cloud IDs, and strips any stale local answer keys).
 */
export function migrateDatabaseToV30(db: AppDatabase): {
  db: AppDatabase;
  migrated: boolean;
  addedCount: number;
  upgradedCount: number;
  backupCreatedId: string | null;
} {
  const needsV3Sections =
    db.schemaVersion !== SCHEMA_VERSION ||
    !db.dailyPretest ||
    !db.studyPlan ||
    !Array.isArray(db.targetSchools) ||
    !Array.isArray(db.learningResources) ||
    !db.expansion ||
    !db.adminSecurity;

  const needsWrongSrUpgrade = Object.values(db.wrongBook).some(
    (w) => typeof w.reviewStage !== 'number'
  );

  if (!needsV3Sections && !needsWrongSrUpgrade) {
    return { db, migrated: false, addedCount: 0, upgradedCount: 0, backupCreatedId: null };
  }

  const migratedWrongBook: Record<string, WrongAnswerEntry> = {};
  for (const [k, entry] of Object.entries(db.wrongBook)) {
    migratedWrongBook[k] = normalizeWrongEntry(entry);
  }

  let upgradedCount = 0;
  const sanitizedQuestions = db.questions.map((q) => {
    const normalizedDiff = normalizeDifficulty(q.difficulty as string);
    if (normalizedDiff !== q.difficulty) upgradedCount += 1;
    const clean: Question = {
      ...q,
      subtopic: q.subtopic || q.topic,
      difficulty: normalizedDiff,
      illustration_type: q.illustration_type ?? 'none',
    };
    if (clean.pool !== 'OFFLINE_PRACTICE') {
      delete clean.correctIndex;
      delete clean.explanation;
      delete clean.acceptedAnswers;
      delete clean.explanation_illustration_data;
    }
    return clean;
  });

  const defaults = createInitialDatabase();
  const nextDb: AppDatabase = {
    ...db,
    schemaVersion: SCHEMA_VERSION,
    questions: sanitizedQuestions,
    wrongBook: migratedWrongBook,
    dailyPretest: db.dailyPretest ?? defaults.dailyPretest,
    studyPlan: db.studyPlan ?? defaults.studyPlan,
    targetSchools:
      Array.isArray(db.targetSchools) && db.targetSchools.length > 0
        ? db.targetSchools
        : defaults.targetSchools,
    learningResources:
      Array.isArray(db.learningResources) && db.learningResources.length > 0
        ? db.learningResources
        : defaults.learningResources,
    expansion: db.expansion
      ? {
          ...defaults.expansion,
          ...db.expansion,
          maxCapacity: MAX_QUESTION_BANK_CAPACITY,
        }
      : defaults.expansion,
    adminSecurity: db.adminSecurity ?? defaults.adminSecurity,
  };

  return {
    db: nextDb,
    migrated: true,
    addedCount: 0,
    upgradedCount,
    backupCreatedId: null,
  };
}

export const migrateDatabaseToV21 = migrateDatabaseToV30;

export function loadDatabase(): AppDatabase {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return createInitialDatabase();
    }
    const parsed = JSON.parse(raw) as Partial<AppDatabase>;
    const base = createInitialDatabase();
    const hydrated: AppDatabase = {
      ...base,
      ...parsed,
      schemaVersion: parsed.schemaVersion || '2.0.0',
      profile: { ...base.profile, ...(parsed.profile ?? {}) },
      cloud: { ...base.cloud, ...(parsed.cloud ?? {}) },
      questions: [],
      activeSessions: Array.isArray(parsed.activeSessions) ? parsed.activeSessions : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      wrongBook: parsed.wrongBook && typeof parsed.wrongBook === 'object' ? parsed.wrongBook : {},
      backups: Array.isArray(parsed.backups) ? parsed.backups : [],
      logs: Array.isArray(parsed.logs) ? parsed.logs.slice(0, 300) : base.logs,
      dailyPretest: parsed.dailyPretest
        ? { ...base.dailyPretest, ...parsed.dailyPretest }
        : base.dailyPretest,
      studyPlan: parsed.studyPlan ? { ...base.studyPlan, ...parsed.studyPlan } : base.studyPlan,
      targetSchools:
        Array.isArray(parsed.targetSchools) && parsed.targetSchools.length > 0
          ? parsed.targetSchools
          : base.targetSchools,
      learningResources:
        Array.isArray(parsed.learningResources) && parsed.learningResources.length > 0
          ? parsed.learningResources
          : base.learningResources,
      expansion: parsed.expansion ? { ...base.expansion, ...parsed.expansion } : base.expansion,
      adminSecurity: parsed.adminSecurity
        ? { ...base.adminSecurity, ...parsed.adminSecurity }
        : base.adminSecurity,
    };

    const result = migrateDatabaseToV30(hydrated);
    return result.db;
  } catch {
    return createInitialDatabase();
  }
}

export function saveDatabase(db: AppDatabase): void {
  try {
    const safe = sanitizeDatabaseForBrowserStorage(db);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(safe));
  } catch (err) {
    console.error('Failed to persist database:', err);
  }
}

/**
 * Local session constructor — used ONLY for the isolated OFFLINE_PRACTICE_POOL.
 * Protected examination sessions are created exclusively on the server via POST /api/exam/sessions.
 */
export function createExamSession(params: {
  mode: ExamModeType;
  title: string;
  subjectFilter: SubjectKey | 'all';
  questions: Question[];
  timeLimitSec: number | null;
  perQuestionTargetSec?: number | null;
}): ExamSession {
  const now = new Date().toISOString();
  const attempts: Record<string, QuestionAttempt> = {};
  for (const q of params.questions) {
    attempts[q.id] = {
      questionId: q.id,
      selectedIndex: null,
      textAnswer: null,
      isUnknown: false,
      skipped: false,
      isCorrect: null,
      timeSpentSec: 0,
      flagged: false,
      answeredAt: null,
    };
  }

  return {
    id: `OFF-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    mode: params.mode,
    title: params.title,
    subjectFilter: params.subjectFilter,
    questionIds: params.questions.map((q) => q.id),
    attempts,
    currentIndex: 0,
    elapsedSec: 0,
    timeLimitSec: params.timeLimitSec,
    perQuestionTargetSec: params.perQuestionTargetSec ?? null,
    isPaused: false,
    status: 'in_progress',
    startedAt: now,
    updatedAt: now,
    completedAt: null,
    score: 0,
    totalQuestions: params.questions.length,
    accuracy: 0,
    avgTimePerQuestionSec: 0,
    serverManaged: false,
  };
}

/**
 * Local evaluation ONLY for isolated OFFLINE_PRACTICE_POOL questions (`q.pool === 'OFFLINE_PRACTICE'`).
 * Protected exam questions are graded exclusively on the server via POST /api/exam/sessions/:id/submit.
 */
export function finalizeExamSession(
  session: ExamSession,
  questionMap: Map<string, Question>
): ExamSession {
  let score = 0;
  let totalTime = 0;
  const updatedAttempts: Record<string, QuestionAttempt> = {};
  const revealedAnswers: ExamSession['revealedAnswers'] = {};

  for (const qId of session.questionIds) {
    const q = questionMap.get(qId);
    const existing = session.attempts[qId] ?? {
      questionId: qId,
      selectedIndex: null,
      textAnswer: null,
      isUnknown: false,
      skipped: false,
      isCorrect: false,
      timeSpentSec: 0,
      flagged: false,
      answeredAt: null,
    };

    const isOfflinePractice = q?.pool === 'OFFLINE_PRACTICE' && typeof q.correctIndex === 'number';
    const scoredSelectedIndex =
      existing.firstAttempt ? existing.firstAttempt.selectedIndex : existing.selectedIndex;
    const isCorrect =
      isOfflinePractice &&
      !existing.isUnknown &&
      !existing.skipped &&
      scoredSelectedIndex !== null &&
      scoredSelectedIndex === q.correctIndex;

    if (isCorrect) score += 1;
    totalTime += existing.timeSpentSec;
    updatedAttempts[qId] = { ...existing, selectedIndex: scoredSelectedIndex, isCorrect };

    if (isOfflinePractice && typeof q.correctIndex === 'number') {
      revealedAnswers[qId] = {
        questionId: q.id,
        isCorrect,
        correctIndex: q.correctIndex,
        explanation: q.explanation ?? '',
        explanation_illustration_data: q.explanation_illustration_data,
      };
    }
  }

  const totalQuestions = session.questionIds.length;
  const accuracy = totalQuestions > 0 ? Math.round((score / totalQuestions) * 1000) / 10 : 0;
  const avgTimePerQuestionSec =
    totalQuestions > 0
      ? Math.round((Math.max(totalTime, session.elapsedSec) / totalQuestions) * 10) / 10
      : 0;
  const now = new Date().toISOString();
  const baseInt = session.integrity;
  const computedIntegrity = baseInt
    ? (() => {
        const pasteCnt = baseInt.pasteAttemptCount ?? 0;
        const shortcutCnt = baseInt.shortcutAttemptCount ?? 0;
        const splitCnt = baseInt.splitScreenCount ?? 0;
        const switchCnt = baseInt.switchAfterRevealAttemptCount ?? 0;
        const awaySec = baseInt.awayTotalSec ?? 0;
        const rapidCnt = session.questionIds.filter((id) => {
          const a = updatedAttempts[id];
          return a && a.selectedIndex !== null && !a.isUnknown && !a.skipped && a.timeSpentSec <= 4;
        }).length;
        const level: 'CLEAN' | 'NOTICE' | 'WARNING' =
          baseInt.idleLocked ||
          baseInt.violationLocked ||
          baseInt.tabSwitchCount >= 2 ||
          awaySec >= 20 ||
          baseInt.copyAttemptCount >= 2 ||
          pasteCnt >= 1 ||
          shortcutCnt >= 1 ||
          splitCnt >= 1 ||
          switchCnt >= 1
            ? 'WARNING'
            : baseInt.tabSwitchCount >= 1 || baseInt.copyAttemptCount >= 1 || rapidCnt >= 2
              ? 'NOTICE'
              : 'CLEAN';
        return {
          ...baseInt,
          rapidGuessCount: rapidCnt,
          integrityLevel: level,
        };
      })()
    : undefined;

  return {
    ...session,
    attempts: updatedAttempts,
    revealedAnswers,
    ...(computedIntegrity ? { integrity: computedIntegrity } : {}),
    isPaused: false,
    status: 'completed',
    updatedAt: now,
    completedAt: now,
    score,
    totalQuestions,
    accuracy,
    avgTimePerQuestionSec,
  };
}

export async function buildBackupSnapshot(
  db: AppDatabase,
  source: 'local' | 'google_drive' = 'local'
): Promise<BackupSnapshot> {
  const safeDb = sanitizeDatabaseForBrowserStorage(db);
  const payload = {
    schemaVersion: safeDb.schemaVersion,
    profile: safeDb.profile,
    questions: safeDb.questions,
    activeSessions: safeDb.activeSessions,
    history: safeDb.history,
    wrongBook: safeDb.wrongBook,
    dailyPretest: safeDb.dailyPretest,
    studyPlan: safeDb.studyPlan,
    targetSchools: safeDb.targetSchools,
    learningResources: safeDb.learningResources,
    expansion: safeDb.expansion,
    adminSecurity: safeDb.adminSecurity,
  };
  const payloadJson = JSON.stringify(payload);
  const checksum = await computeChecksum(payloadJson);
  return {
    id: `BKP-${Date.now()}`,
    version: safeDb.schemaVersion,
    createdAt: new Date().toISOString(),
    checksum,
    source,
    summary: {
      questionCount: safeDb.questions.length,
      historyCount: safeDb.history.length,
      wrongCount: Object.keys(safeDb.wrongBook).length,
      activeSessionCount: safeDb.activeSessions.length,
    },
    payloadJson,
  };
}

export function runWatchdogAndRepair(db: AppDatabase): {
  nextDb: AppDatabase;
  report: WatchdogReport;
} {
  const details: string[] = [];
  let repairedItems = 0;

  const codeMap = new Map<string, Question>();
  let duplicateCodes = 0;
  let invalidSchemas = 0;

  for (const q of db.questions) {
    if (!q.code || !q.id) {
      invalidSchemas += 1;
      continue;
    }
    if (codeMap.has(q.code)) {
      duplicateCodes += 1;
      repairedItems += 1;
      continue;
    }
    codeMap.set(q.code, q);
  }

  const repairedQuestions = Array.from(codeMap.values());
  const validQuestionIds = new Set(repairedQuestions.map((q) => q.id));

  const nextWrongBook = { ...db.wrongBook };
  let orphanedWrongRefs = 0;
  if (validQuestionIds.size > 0) {
    for (const qId of Object.keys(nextWrongBook)) {
      if (!validQuestionIds.has(qId) && !qId.startsWith('q-off-')) {
        delete nextWrongBook[qId];
        orphanedWrongRefs += 1;
        repairedItems += 1;
      }
    }
  }

  let corruptedSessions = 0;
  const cleanActiveSessions = db.activeSessions.filter((s) => {
    const valid = Boolean(s.id) && Array.isArray(s.questionIds) && s.questionIds.length > 0;
    if (!valid) {
      corruptedSessions += 1;
      repairedItems += 1;
    }
    return valid;
  });

  const inspection = inspectQuestionBank(repairedQuestions);
  const healthy =
    inspection.isValid &&
    duplicateCodes === 0 &&
    invalidSchemas === 0 &&
    orphanedWrongRefs === 0 &&
    corruptedSessions === 0;

  if (details.length === 0) {
    details.push(
      healthy
        ? `ดัชนีคลังข้อสอบฝั่งเซิร์ฟเวอร์สมบูรณ์ — ${repairedQuestions.length} ข้อ (6 วิชาครบถ้วน, ไม่มีเฉลยรั่วไหลฝั่งไคลเอนต์)`
        : `ตรวจพบและซ่อมแซมอัตโนมัติแล้ว ${repairedItems} รายการ`
    );
  }

  const report: WatchdogReport = {
    checkedAt: new Date().toISOString(),
    healthy: inspection.isValid,
    totalQuestions: repairedQuestions.length,
    activeQuestions: inspection.activeCount,
    duplicateCodes,
    invalidSchemas,
    orphanedWrongRefs,
    corruptedSessions,
    repairedItems,
    details,
  };

  const nextDb: AppDatabase = {
    ...db,
    questions: repairedQuestions,
    wrongBook: nextWrongBook,
    activeSessions: cleanActiveSessions,
    lastWatchdog: report,
    logs: [
      createLogEntry(
        repairedItems > 0 ? 'WARN' : 'SUCCESS',
        'Watchdog',
        'HEALTH_CHECK',
        `ตรวจสอบระบบแล้ว: ข้อสอบ ${repairedQuestions.length} ข้อ ซ่อมแซมอัตโนมัติ ${repairedItems} รายการ`
      ),
      ...db.logs,
    ].slice(0, 300),
  };

  return { nextDb, report };
}

export interface TopicStat {
  subject: SubjectKey;
  topic: string;
  attempted: number;
  correct: number;
  accuracy: number;
  avgTimeSec: number;
  recommendedSec: number;
  questionIds: string[];
  status: 'weak' | 'moderate' | 'strong' | 'untested';
}

export interface SubjectStat {
  subject: SubjectKey;
  nameTh: string;
  attempted: number;
  correct: number;
  accuracy: number;
  avgTimeSec: number;
  totalQuestionsInBank: number;
}

export function computePerformanceAnalytics(db: AppDatabase): {
  subjectStats: SubjectStat[];
  topicStats: TopicStat[];
  overallAccuracy: number;
  totalAttempts: number;
  avgTimeSec: number;
  readinessScore: number;
} {
  const qMap = new Map(db.questions.map((q) => [q.id, q]));

  const subjAccum: Record<
    SubjectKey,
    { attempted: number; correct: number; totalSec: number; bankCount: number }
  > = {
    math: { attempted: 0, correct: 0, totalSec: 0, bankCount: 0 },
    science: { attempted: 0, correct: 0, totalSec: 0, bankCount: 0 },
    english: { attempted: 0, correct: 0, totalSec: 0, bankCount: 0 },
    thai: { attempted: 0, correct: 0, totalSec: 0, bankCount: 0 },
    social: { attempted: 0, correct: 0, totalSec: 0, bankCount: 0 },
    aptitude: { attempted: 0, correct: 0, totalSec: 0, bankCount: 0 },
  };

  const topicMap = new Map<
    string,
    {
      subject: SubjectKey;
      topic: string;
      attempted: number;
      correct: number;
      totalSec: number;
      recTotal: number;
      recCount: number;
      questionIds: string[];
    }
  >();

  for (const q of db.questions) {
    subjAccum[q.subject].bankCount += 1;
    const key = `${q.subject}::${q.topic}`;
    if (!topicMap.has(key)) {
      topicMap.set(key, {
        subject: q.subject,
        topic: q.topic,
        attempted: 0,
        correct: 0,
        totalSec: 0,
        recTotal: 0,
        recCount: 0,
        questionIds: [],
      });
    }
    const entry = topicMap.get(key)!;
    entry.questionIds.push(q.id);
    entry.recTotal += q.recommendedSeconds;
    entry.recCount += 1;
  }

  let totalAttempts = 0;
  let totalCorrect = 0;
  let totalSecAll = 0;

  for (const session of db.history) {
    if (session.status !== 'completed') continue;
    for (const qId of session.questionIds) {
      const q = qMap.get(qId);
      const att = session.attempts[qId];
      if (!isAttemptCounted(att)) continue;
      totalAttempts += 1;
      if (att.isCorrect) totalCorrect += 1;
      totalSecAll += att.timeSpentSec;

      const resolvedSubject: SubjectKey | null =
        q?.subject ??
        inferSubjectFromQuestionId(qId) ??
        (session.subjectFilter !== 'all' ? session.subjectFilter : null);

      if (resolvedSubject && subjAccum[resolvedSubject]) {
        subjAccum[resolvedSubject].attempted += 1;
        if (att.isCorrect) subjAccum[resolvedSubject].correct += 1;
        subjAccum[resolvedSubject].totalSec += att.timeSpentSec;
      }

      if (q) {
        const tEntry = topicMap.get(`${q.subject}::${q.topic}`);
        if (tEntry) {
          tEntry.attempted += 1;
          if (att.isCorrect) tEntry.correct += 1;
          tEntry.totalSec += att.timeSpentSec;
        }
      }
    }
  }

  const subjectStats: SubjectStat[] = SUBJECTS.map((s) => {
    const a = subjAccum[s.key];
    return {
      subject: s.key,
      nameTh: s.nameTh,
      attempted: a.attempted,
      correct: a.correct,
      accuracy: a.attempted > 0 ? Math.round((a.correct / a.attempted) * 1000) / 10 : 0,
      avgTimeSec: a.attempted > 0 ? Math.round((a.totalSec / a.attempted) * 10) / 10 : 0,
      totalQuestionsInBank: a.bankCount,
    };
  });

  const topicStats: TopicStat[] = Array.from(topicMap.values()).map((t) => {
    const accuracy = t.attempted > 0 ? Math.round((t.correct / t.attempted) * 1000) / 10 : 0;
    const avgTimeSec = t.attempted > 0 ? Math.round((t.totalSec / t.attempted) * 10) / 10 : 0;
    const recommendedSec = t.recCount > 0 ? Math.round(t.recTotal / t.recCount) : 60;
    let status: TopicStat['status'] = 'untested';
    if (t.attempted > 0) {
      if (accuracy < 65 || avgTimeSec > recommendedSec * 1.4) status = 'weak';
      else if (accuracy < 85) status = 'moderate';
      else status = 'strong';
    }
    return {
      subject: t.subject,
      topic: t.topic,
      attempted: t.attempted,
      correct: t.correct,
      accuracy,
      avgTimeSec,
      recommendedSec,
      questionIds: t.questionIds,
      status,
    };
  });

  const overallAccuracy =
    totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 1000) / 10 : 0;
  const avgTimeSec = totalAttempts > 0 ? Math.round((totalSecAll / totalAttempts) * 10) / 10 : 0;
  const coverageRatio = Math.min(1, totalAttempts / Math.max(1, db.questions.length));
  const readinessScore =
    totalAttempts > 0
      ? Math.round(overallAccuracy * 0.75 + coverageRatio * 25)
      : 0;

  return {
    subjectStats,
    topicStats,
    overallAccuracy,
    totalAttempts,
    avgTimeSec,
    readinessScore,
  };
}
