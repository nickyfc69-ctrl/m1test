import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard,
  ClipboardCheck,
  Database,
  BookOpen,
  FileSpreadsheet,
  Target,
  Zap,
  BookMarked,
  History,
  Sparkles,
  Users,
  Settings,
  Menu,
  X,
  Play,
  Flame,
  Calendar,
  School,
  Library,
  ShieldCheck,
  LogOut,
  Bell,
  Gamepad2,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  AdminSecurityState,
  AppDatabase,
  CloudProvisionState,
  DailyPretestState,
  Difficulty,
  ErrorCauseKey,
  ExamModeType,
  ExamSession,
  GRADE_LEVEL_LABELS,
  GradeLevel,
  LearningResourceItem,
  ModuleKey,
  Question,
  SUBJECTS,
  StudentProfile,
  StudyPlanState,
  SubjectKey,
  TargetSchool,
  UnseenShortfallProposal,
  UnseenShortfallResolution,
  normalizeGradeLevel,
} from './types/exam';
import { AuthUser, UserRole } from './types/auth';
import {
  STORAGE_KEY,
  buildBackupSnapshot,
  computeChecksum,
  createExamSession,
  createInitialDatabase,
  createLogEntry,
  finalizeExamSession,
  runWatchdogAndRepair,
} from './lib/storageEngine';
import { APP_BRAND_NAME, APP_VERSION_TAG } from './lib/appVersion';
import {
  ScopeInspectionResult,
  clearCachedAccessToken,
  getCachedScopeInspection,
  getWorkspaceAccessToken,
  initGoogleAuth,
  reauthorizeGoogleWorkspace,
  signInWithGoogleWorkspace,
  signOutGoogleWorkspace,
} from './lib/googleAuth';
import {
  ApiVerificationResult,
  syncIncrementalQuestionsToSheets,
  verifyWorkspaceApiAccess,
} from './lib/googleWorkspace';
import {
  applySpacedRepetitionResult,
  buildDailyPretestQuestions,
  recordDailyPretestCompletion,
} from './lib/adaptiveEngine';
import { inferSystemErrorCause } from './lib/masteryEngine';
import {
  PersistentAuthResult,
  approveAdminQuestion,
  getSharedQuestions,
  loadStudentState,
  logoutSession,
  queueAdminQuestions,
  rejectAdminQuestion,
  saveStudentState,
  subscribeAuthSession,
} from './lib/authClient';
import {
  createSecureExamSession,
  deleteSecureExamSession,
  fetchActiveMasteryPolicy,
  fetchQuestionMetadata,
  getSecureExamResult,
  getSecureExamSession,
  listSecureExamSessions,
  markSecureExamUnknown,
  restoreSecureExamSession,
  saveSecureExamAnswer,
  skipSecureExamQuestion,
  submitSecureExamSession,
  syncSecureExamProgress,
} from './lib/secureExamClient';
import {
  ActivityLiveState,
  captureAndUploadScreenSnapshot,
  logUserActivityEvent,
  sendActivityHeartbeat,
} from './lib/activityMonitorClient';
import { getLevelInfo, loadArenaProfile } from './lib/gameArenaEngine';
import { setActiveMasteryPolicy } from './lib/masteryEngine';
import { normalizeCalendarDateYmd } from './lib/dateUtils';
import { isAttemptCounted } from './lib/reportMetrics';
import { OFFLINE_PRACTICE_POOL } from './data/offlinePracticePool';
import { testFirestoreConnection } from './lib/firebaseClient';
import {
  BrowserNotificationPermissionState,
  dismissReminderToday,
  dispatchScheduledBrowserNotifications,
  evaluateExamReminders,
  getBrowserNotificationPermission,
  isReminderDismissedToday,
  requestBrowserNotificationPermission,
} from './lib/reminderEngine';
import { ExamRunner } from './components/ExamRunner';
import { UnseenShortfallDialog } from './components/UnseenShortfallDialog';
import { DashboardView } from './views/DashboardView';
import { ExamCenterView } from './views/ExamCenterView';
import { QuestionBankView } from './views/QuestionBankView';
import {
  ExamHistoryView,
  SmartLearningView,
  WeakPointView,
  WrongBookView,
} from './views/LearningModulesView';
import { ParentDashboardView } from './views/ParentDashboardView';
import { AdminCenterView } from './views/AdminCenterView';
import {
  DailyPretestView,
  LearningResourcesView,
  SchoolTargetsView,
  StudyPlanner90View,
} from './views/V30ModulesView';
import { AuthView } from './views/AuthView';
import {
  DailyPretestBanner,
  DailyPretestLockedScreen,
  DailyPretestRunner,
  useDailyPretestStatus,
} from './components/DailyPretestGate';
import { AccountSecurityView } from './views/AccountSecurityView';
import {
  GradeCountdownCard,
  GradeSelectModal,
  useGradePlan,
} from './components/GradeCountdownCard';
import { GameArenaView } from './views/GameArenaView';

const ADMIN_CLOUD_CONFIG_KEY = 'smart_m1_admin_cloud_config_v3';

interface NavItem {
  key: ModuleKey;
  label: string;
  group: 'หลัก' | 'โหมดสอบและฝึกฝน' | 'วิเคราะห์และจัดการ';
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { key: 'dashboard', label: 'Dashboard', group: 'หลัก', icon: LayoutDashboard },
  { key: 'game_arena', label: 'Game Arena · ลานเกม', group: 'หลัก', icon: Gamepad2 },
  { key: 'daily_pretest', label: 'Daily Pretest', group: 'หลัก', icon: Flame },
  { key: 'study_planner', label: '90-Day Planner', group: 'หลัก', icon: Calendar },
  { key: 'exam_center', label: 'Exam Center', group: 'หลัก', icon: ClipboardCheck },
  { key: 'question_bank', label: 'Question Bank', group: 'หลัก', icon: Database },
  { key: 'practice', label: 'Practice Mode', group: 'โหมดสอบและฝึกฝน', icon: BookOpen },
  { key: 'exam', label: 'Exam Mode', group: 'โหมดสอบและฝึกฝน', icon: FileSpreadsheet },
  { key: 'speed_training', label: 'Speed Training', group: 'โหมดสอบและฝึกฝน', icon: Zap },
  { key: 'weak_point', label: 'Weak Point', group: 'วิเคราะห์และจัดการ', icon: Target },
  { key: 'wrong_book', label: 'Wrong Answer Book', group: 'วิเคราะห์และจัดการ', icon: BookMarked },
  { key: 'history', label: 'Exam History', group: 'วิเคราะห์และจัดการ', icon: History },
  { key: 'smart_learning', label: 'Smart Learning', group: 'วิเคราะห์และจัดการ', icon: Sparkles },
  { key: 'school_targets', label: 'Target Schools', group: 'วิเคราะห์และจัดการ', icon: School },
  { key: 'resources', label: 'Learning Resources', group: 'วิเคราะห์และจัดการ', icon: Library },
  { key: 'parent', label: 'Parent Dashboard', group: 'วิเคราะห์และจัดการ', icon: Users },
  { key: 'admin', label: 'Admin Center', group: 'วิเคราะห์และจัดการ', icon: Settings },
  { key: 'account', label: 'Account & Privacy', group: 'วิเคราะห์และจัดการ', icon: ShieldCheck },
];

function isModuleAllowedForRole(mod: ModuleKey, role: UserRole): boolean {
  if (role === 'ADMIN' || role === 'SUPER_ADMIN') return true;
  if (role === 'PARENT') {
    return mod === 'parent' || mod === 'school_targets' || mod === 'resources' || mod === 'account';
  }
  // STUDENT role: isolated from Admin Center, Parent Dashboard, Question Bank, and redundant mode links
  return (
    mod !== 'admin' &&
    mod !== 'parent' &&
    mod !== 'question_bank' &&
    mod !== 'practice' &&
    mod !== 'exam' &&
    mod !== 'speed_training'
  );
}

function countAnsweredQuestions(session: ExamSession): number {
  return Object.values(session.attempts ?? {}).filter(
    (a) => a.selectedIndex !== null || Boolean(a.textAnswer) || a.isUnknown
  ).length;
}

function getDefaultModuleForRole(role: UserRole): ModuleKey {
  if (role === 'PARENT') return 'parent';
  if (role === 'ADMIN' || role === 'SUPER_ADMIN') return 'admin';
  return 'dashboard';
}

function loadSavedAdminCloudConfig(): Partial<CloudProvisionState> | null {
  try {
    const dedicated = localStorage.getItem(ADMIN_CLOUD_CONFIG_KEY);
    if (dedicated) return JSON.parse(dedicated) as Partial<CloudProvisionState>;
    // Backward-compatible read of existing Drive Folder ID & Spreadsheet ID from legacy key (never student records)
    const legacyRaw = localStorage.getItem(STORAGE_KEY);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw) as Partial<AppDatabase>;
      if (parsed.cloud && (parsed.cloud.spreadsheetId || parsed.cloud.driveFolderId)) {
        return parsed.cloud;
      }
    }
  } catch {
    // ignore corrupted local storage
  }
  return null;
}

function saveAdminCloudConfig(cloud: CloudProvisionState): void {
  try {
    localStorage.setItem(ADMIN_CLOUD_CONFIG_KEY, JSON.stringify(cloud));
  } catch {
    // ignore storage quota errors
  }
}

function inspectLegacyPreAuthRecords(): {
  summary: { historyCount: number; wrongCount: number };
  payload: { history: unknown[]; wrongBook: Record<string, unknown> };
} | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppDatabase>;
    const history = Array.isArray(parsed.history) ? parsed.history : [];
    const wrongBook =
      parsed.wrongBook && typeof parsed.wrongBook === 'object' ? parsed.wrongBook : {};
    const wrongCount = Object.keys(wrongBook).length;
    if (history.length === 0 && wrongCount === 0) return null;
    return {
      summary: { historyCount: history.length, wrongCount },
      payload: { history, wrongBook },
    };
  } catch {
    return null;
  }
}

export default function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [pendingAuthState, setPendingAuthState] = useState<PersistentAuthResult | null>(null);
  const [firestoreOfflineMsg, setFirestoreOfflineMsg] = useState<string | null>(null);
  const [hydratedUserId, setHydratedUserId] = useState<string | null>(null);
  const [legacyData, setLegacyData] = useState<{
    summary: { historyCount: number; wrongCount: number };
    payload: { history: unknown[]; wrongBook: Record<string, unknown> };
  } | null>(null);

  const [db, setDb] = useState<AppDatabase>(() => createInitialDatabase());
  const [sessionQuestionsMap, setSessionQuestionsMap] = useState<Map<string, Question>>(
    () => new Map(OFFLINE_PRACTICE_POOL.map((q) => [q.id, q]))
  );
  const [activeModule, setActiveModule] = useState<ModuleKey>('dashboard');
  const [runningSessionId, setRunningSessionId] = useState<string | null>(null);
  const [completedPreviewSession, setCompletedPreviewSession] = useState<ExamSession | null>(null);
  const [isSubmittingExam, setIsSubmittingExam] = useState(false);
  const [examErrorBanner, setExamErrorBanner] = useState<string | null>(null);
  const [pendingShortfall, setPendingShortfall] = useState<{
    params: {
      mode: ExamModeType;
      title: string;
      subject?: SubjectKey | 'all';
      difficulty?: Difficulty | 'all';
      gradeLevel?: GradeLevel | 'all';
      examTrack?: 'all' | 'pretest' | 'general' | 'gifted';
      count?: number;
      questionIds?: string[];
      timeLimitSec?: number | null;
      perQuestionTargetSec?: number | null;
    };
    proposal: UnseenShortfallProposal;
  } | null>(null);
  const [resolvingShortfall, setResolvingShortfall] = useState(false);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState<string | null>(null);
  useEffect(() => { if (!authUser) return; let on = true; import('./lib/activityHistory').then((m) => m.cleanupOwnHistory()).catch(() => {}); import('./lib/adminOverviewClient').then(({ fetchAnnouncement }) => fetchAnnouncement()).then((a) => { if (on && a.enabled && a.text) setAnnouncement(a.text); }).catch(() => {}); return () => { on = false; }; }, [authUser?.id]);
  const [retryingCloudSync, setRetryingCloudSync] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Admin-only Google Workspace Auth state (access token stored strictly in memory)
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(() => getWorkspaceAccessToken());
  const [scopeInspection, setScopeInspection] = useState<ScopeInspectionResult | null>(() =>
    getCachedScopeInspection()
  );
  const [apiVerification, setApiVerification] = useState<ApiVerificationResult | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  // Push & In-App Reminder state (Daily Pretest + 90-Day Planner Exam Countdown)
  const [reminderTick, setReminderTick] = useState(0);
  const [reminderMenuOpen, setReminderMenuOpen] = useState(false);
  const [dismissedRemindersVersion, setDismissedRemindersVersion] = useState(0);
  const [browserNotifPerm, setBrowserNotifPerm] = useState<BrowserNotificationPermissionState>(() =>
    getBrowserNotificationPermission()
  );

  const isAdminRole = authUser?.role === 'ADMIN' || authUser?.role === 'SUPER_ADMIN';
  const saveTimerRef = useRef<number | null>(null);
  const dbRef = useRef<AppDatabase>(db);
  dbRef.current = db;

  // WP-05: Hydrate server-authoritative versioned MasteryPolicyConfig once on startup
  useEffect(() => {
    let active = true;
    void fetchActiveMasteryPolicy()
      .then((res) => {
        if (active && res?.activePolicy) {
          setActiveMasteryPolicy(res.activePolicy);
        }
      })
      .catch(() => {
        // Fallback gracefully to DEFAULT_MASTERY_POLICY when offline
      });
    return () => {
      active = false;
    };
  }, []);

  // Hydrate strictly isolated per-user state from the authenticated backend
  const hydrateUserWorkspace = useCallback(async (user: AuthUser) => {
    const freshBase = createInitialDatabase();
    const savedCloud =
      user.role === 'ADMIN' || user.role === 'SUPER_ADMIN' ? loadSavedAdminCloudConfig() : null;

    if (savedCloud) {
      freshBase.cloud = { ...freshBase.cloud, ...savedCloud };
    }

    let firestoreLoadError: string | null = null;
    let needsHistoryBackfill = false;

    try {
      const [studentRes, metaRes, serverSessionsRes, sharedQ] = await Promise.all([
        loadStudentState().catch((err) => {
          firestoreLoadError =
            err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลนักเรียนจากคลาวด์ได้';
          return null;
        }),
        fetchQuestionMetadata(5000, 0).catch(() => null),
        listSecureExamSessions().catch(() => ({
          activeSessions: [] as ExamSession[],
          completedSessions: [] as ExamSession[],
        })),
        user.role === 'ADMIN' || user.role === 'SUPER_ADMIN'
          ? getSharedQuestions().catch(() => ({ approved: [] as Question[], pending: [] as Question[] }))
          : Promise.resolve({ approved: [] as Question[], pending: [] as Question[] }),
      ]);

      // Hydrate lightweight metadata index ONLY (zero question stems/choices/answers in client state)
      if (metaRes && Array.isArray(metaRes.items)) {
        freshBase.questions = metaRes.items.map((m) => ({
          id: m.id,
          code: m.code,
          subject: m.subject,
          topic: m.topic,
          subtopic: m.subtopic,
          difficulty: m.difficulty,
          gradeLevel: normalizeGradeLevel(m.gradeLevel),
          question: '',
          choices: ['', '', '', ''] as [string, string, string, string],
          hint: '',
          recommendedSeconds: m.recommendedSeconds,
          active: m.active,
          illustration_type: m.illustration_type ?? 'none',
          questionType: m.questionType ?? 'mcq',
          qcStatus: m.qcStatus,
          pool: m.pool ?? 'SECURE_EXAM',
        }));
      }

      if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') {
        freshBase.expansion.pendingQuestions = sharedQ.pending;
      }

      if (studentRes) {
        freshBase.profile = {
          ...freshBase.profile,
          ...(studentRes.profile ?? {}),
          name: studentRes.profile?.name || user.displayName,
        };

        // 1) Merge completed history FIRST (preserving Firestore + SQLite server sessions)
        const firestoreHistoryIds = new Set<string>(
          Array.isArray(studentRes.history) ? studentRes.history.map((h) => h.id) : []
        );
        const historyMap = new Map<string, ExamSession>();
        for (const s of serverSessionsRes.completedSessions) {
          historyMap.set(s.id, s);
          if (!firestoreHistoryIds.has(s.id)) {
            needsHistoryBackfill = true;
          }
        }
        if (Array.isArray(studentRes.history)) {
          for (const h of studentRes.history) {
            if (!historyMap.has(h.id)) {
              historyMap.set(h.id, h);
            }
          }
        }
        freshBase.history = Array.from(historyMap.values()).sort(
          (a, b) =>
            new Date(b.completedAt ?? b.updatedAt).getTime() -
            new Date(a.completedAt ?? a.updatedAt).getTime()
        );
        if (studentRes.historyScope) {
          freshBase.historyScope = {
            ...studentRes.historyScope,
            loadedCount: freshBase.history.length,
          };
        }

        // 2) Merge ALL in-progress/interrupted sessions from both SQLite and Firestore
        //    so Render restarts or network drops never erase in-progress work
        const activeMap = new Map<string, ExamSession>();
        for (const s of serverSessionsRes.activeSessions) {
          if (!historyMap.has(s.id)) activeMap.set(s.id, s);
        }
        if (Array.isArray(studentRes.activeSessions)) {
          for (const fsSession of studentRes.activeSessions) {
            if (!fsSession || !fsSession.id || fsSession.status === 'completed' || historyMap.has(fsSession.id)) {
              continue;
            }
            const existing = activeMap.get(fsSession.id);
            if (!existing) {
              activeMap.set(fsSession.id, fsSession);
            } else {
              const fsAnswered = countAnsweredQuestions(fsSession);
              const srvAnswered = countAnsweredQuestions(existing);
              const fsUpdated = new Date(fsSession.updatedAt || 0).getTime();
              const srvUpdated = new Date(existing.updatedAt || 0).getTime();
              if (fsAnswered > srvAnswered || (fsAnswered === srvAnswered && fsUpdated > srvUpdated)) {
                activeMap.set(fsSession.id, fsSession);
              }
            }
          }
        }
        freshBase.activeSessions = Array.from(activeMap.values()).sort(
          (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
        );
        freshBase.wrongBook = studentRes.wrongBook ?? {};
        const rawDp = (studentRes.dailyPretest ?? {}) as Record<string, unknown>;
        freshBase.dailyPretest = {
          ...freshBase.dailyPretest,
          ...(studentRes.dailyPretest ?? {}),
          defaultCount:
            typeof rawDp.defaultCount === 'number'
              ? rawDp.defaultCount
              : typeof rawDp.configuredCount === 'number'
                ? rawDp.configuredCount
                : freshBase.dailyPretest.defaultCount,
          records: Array.isArray(studentRes.dailyPretest?.records)
            ? studentRes.dailyPretest.records
            : [],
        };
        const rawPlan = (studentRes.studyPlan ?? {}) as Record<string, unknown>;
        freshBase.studyPlan = {
          ...freshBase.studyPlan,
          ...(studentRes.studyPlan ?? {}),
          startDate: normalizeCalendarDateYmd(
            (rawPlan.startDate as string | undefined) ?? (rawPlan.startedAt as string | undefined),
            freshBase.studyPlan.startDate
          ),
          examDate: normalizeCalendarDateYmd(
            rawPlan.examDate as string | undefined,
            freshBase.studyPlan.examDate
          ),
        };
        if (Array.isArray(studentRes.targetSchools) && studentRes.targetSchools.length > 0) {
          freshBase.targetSchools = studentRes.targetSchools;
        }

        if (user.role === 'STUDENT' && !studentRes.legacyClaimedAt) {
          setLegacyData(inspectLegacyPreAuthRecords());
        } else {
          setLegacyData(null);
        }
      } else {
        freshBase.profile.name = user.displayName;
        freshBase.activeSessions = serverSessionsRes.activeSessions;
        freshBase.history = serverSessionsRes.completedSessions;
        setLegacyData(null);
      }
    } catch (err) {
      freshBase.profile.name = user.displayName;
      firestoreLoadError =
        err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลบัญชีจากคลาวด์ได้';
    }

    setCloudSyncError(
      firestoreLoadError
        ? `โหลดข้อมูลจากคลาวด์ไม่สำเร็จ: ${firestoreLoadError}`
        : null
    );
    setDb(freshBase);
    setHydratedUserId(user.id);
    setActiveModule((prev) =>
      isModuleAllowedForRole(prev, user.role) ? prev : getDefaultModuleForRole(user.role)
    );

    // If SQLite holds completed exams not yet synced to Firestore, backfill them immediately so Parent Dashboard matches
    if (needsHistoryBackfill && user.role !== 'PARENT') {
      void saveStudentState({
        profile: freshBase.profile,
        activeSessions: freshBase.activeSessions,
        history: freshBase.history,
        wrongBook: freshBase.wrongBook,
        dailyPretest: freshBase.dailyPretest,
        studyPlan: freshBase.studyPlan,
        targetSchools: freshBase.targetSchools,
      }).catch((err) => {
        setCloudSyncError(
          err instanceof Error
            ? `ซิงก์ประวัติการสอบย้อนหลังขึ้นคลาวด์ไม่สำเร็จ: ${err.message}`
            : 'ซิงก์ประวัติการสอบย้อนหลังขึ้นคลาวด์ไม่สำเร็จ'
        );
      });
    }
  }, []);

  // Persistent Firebase Auth Readiness Gate + Startup Cloud Firestore Connectivity Check
  useEffect(() => {
    let active = true;
    void testFirestoreConnection().then((status) => {
      if (active && status.offline) {
        setFirestoreOfflineMsg(status.message);
      }
    });

    const unsub = subscribeAuthSession((res) => {
      if (!active) return;
      if (res.user) {
        setPendingAuthState(null);
        setAuthUser(res.user);
        setActiveModule((prev) =>
          isModuleAllowedForRole(prev, res.user!.role) ? prev : getDefaultModuleForRole(res.user!.role)
        );
        void hydrateUserWorkspace(res.user);
      } else {
        setAuthUser(null);
        setHydratedUserId(null);
        setPendingAuthState(
          res.requiresEmailVerification || res.needsOwnerBootstrap ? res : null
        );
      }
      setAuthChecked(true);
    });

    return () => {
      active = false;
      unsub();
    };
  }, [hydrateUserWorkspace]);

  // Only initialize Admin Workspace Drive/Sheets OAuth listener for ADMIN / SUPER_ADMIN
  useEffect(() => {
    if (!isAdminRole) return;
    const unsub = initGoogleAuth((snapshot) => {
      setGoogleUser(snapshot.user);
      setScopeInspection(snapshot.scopeInspection);
      if (!snapshot.hasToken || !snapshot.authorized) {
        setAccessToken(null);
        setApiVerification(null);
      } else {
        setAccessToken(getWorkspaceAccessToken());
      }
    });
    return () => unsub();
  }, [isAdminRole]);

  const flushStudentStateToCloud = useCallback(
    async (snapshot?: AppDatabase): Promise<boolean> => {
      if (!authUser || hydratedUserId !== authUser.id) return false;
      if (authUser.role === 'PARENT') return true;
      const target = snapshot ?? dbRef.current;
      try {
        await saveStudentState({
          profile: target.profile,
          activeSessions: target.activeSessions,
          history: target.history,
          wrongBook: target.wrongBook,
          dailyPretest: target.dailyPretest,
          studyPlan: target.studyPlan,
          targetSchools: target.targetSchools,
        });
        setCloudSyncError(null);
        return true;
      } catch (err) {
        console.error('[Firestore Sync] Failed to save student state/history:', err);
        const detail = err instanceof Error ? err.message : '';
        setCloudSyncError(
          `ไม่สามารถบันทึกข้อมูลและประวัติการสอบขึ้นระบบคลาวด์ได้ชั่วคราว${detail ? ` (${detail})` : ''} กรุณากดปุ่มซิงก์อีกครั้ง`
        );
        return false;
      }
    },
    [authUser, hydratedUserId]
  );

  // Persist isolated student state strictly to authenticated Firestore backend
  useEffect(() => {
    if (!authUser || hydratedUserId !== authUser.id) return;
    if (authUser.role === 'PARENT') return; // Parents edit linked child goals via /api/parent/children/:id/goals

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      flushStudentStateToCloud();
    }, 1200);

    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [
    authUser,
    hydratedUserId,
    flushStudentStateToCloud,
    db.profile,
    db.activeSessions,
    db.history,
    db.wrongBook,
    db.dailyPretest,
    db.studyPlan,
    db.targetSchools,
  ]);

  // Flush pending Firestore writes immediately when the tab hides (prevents losing answers on abrupt close/disconnect)
  useEffect(() => {
    if (!authUser || hydratedUserId !== authUser.id || authUser.role === 'PARENT') return;
    const onVisibility = () => {
      if (document.hidden) {
        if (saveTimerRef.current !== null) {
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        flushStudentStateToCloud();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [authUser, hydratedUserId, flushStudentStateToCloud]);

  // Persist Admin cloud IDs separately (zero student data, zero tokens)
  useEffect(() => {
    if (isAdminRole && (db.cloud.spreadsheetId || db.cloud.driveFolderId)) {
      saveAdminCloudConfig(db.cloud);
    }
  }, [isAdminRole, db.cloud]);

  // Evaluate Daily Pretest & 90-Day Planner exam countdown reminders every 30s
  useEffect(() => {
    if (!authUser || authUser.role === 'PARENT') return;
    const timer = window.setInterval(() => {
      setReminderTick((t) => t + 1);
    }, 30000);
    return () => window.clearInterval(timer);
  }, [authUser]);

  const reminderEvaluation = useMemo(() => {
    void reminderTick;
    return evaluateExamReminders(db, new Date());
  }, [db, reminderTick]);

  // Dispatch real Browser Push Notifications once per day/milestone when granted
  useEffect(() => {
    if (!authUser || authUser.role === 'PARENT') return;
    if (reminderEvaluation.reminders.length === 0) return;
    dispatchScheduledBrowserNotifications(reminderEvaluation.reminders, new Date());
  }, [authUser, reminderEvaluation.reminders]);

  const visibleInAppReminders = useMemo(() => {
    void dismissedRemindersVersion;
    return reminderEvaluation.reminders.filter((r) => !isReminderDismissedToday(r.id));
  }, [reminderEvaluation.reminders, dismissedRemindersVersion]);

  const handleRequestPushNotifications = useCallback(async () => {
    const nextPerm = await requestBrowserNotificationPermission();
    setBrowserNotifPerm(nextPerm);
    if (nextPerm === 'granted') {
      dispatchScheduledBrowserNotifications(reminderEvaluation.reminders, new Date());
    }
  }, [reminderEvaluation.reminders]);

  const handleRefreshQuestionMetadata = useCallback(async () => {
    try {
      const metaRes = await fetchQuestionMetadata(5000, 0);
      if (metaRes && Array.isArray(metaRes.items)) {
        setDb((prev) => ({
          ...prev,
          questions: metaRes.items.map((m) => ({
            id: m.id,
            code: m.code,
            subject: m.subject,
            topic: m.topic,
            subtopic: m.subtopic,
            difficulty: m.difficulty,
            gradeLevel: normalizeGradeLevel(m.gradeLevel),
            question: '',
            choices: ['', '', '', ''] as [string, string, string, string],
            hint: '',
            recommendedSeconds: m.recommendedSeconds,
            active: m.active,
            illustration_type: m.illustration_type ?? 'none',
            questionType: m.questionType ?? 'mcq',
            qcStatus: m.qcStatus,
            pool: m.pool ?? 'SECURE_EXAM',
          })),
        }));
      }
    } catch {
      // non-blocking metadata refresh
    }
  }, []);

  const handleAuthenticated = useCallback(
    (user: AuthUser) => {
      setAuthUser(user);
      setRunningSessionId(null);
      setCompletedPreviewSession(null);
      setActiveModule(getDefaultModuleForRole(user.role));
      void hydrateUserWorkspace(user);
      void logUserActivityEvent({
        category: 'AUTH',
        eventType: 'USER_LOGIN',
        moduleKey: getDefaultModuleForRole(user.role),
        screenLabel: 'เข้าสู่ระบบ',
        activityState: 'ACTIVE',
        title: `${user.displayName} เข้าสู่ระบบ (${user.role})`,
        detail: `เริ่มใช้งานระบบด้วยบัญชี ${user.email}`,
      });
    },
    [hydrateUserWorkspace]
  );

  const handleLogout = useCallback(async () => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    if (authUser) {
      await logUserActivityEvent({
        category: 'AUTH',
        eventType: 'USER_LOGOUT',
        moduleKey: activeModule,
        screenLabel: 'ออกจากระบบ',
        activityState: 'IDLE',
        title: `${authUser.displayName} ออกจากระบบ`,
        detail: 'ผู้ใช้งานกดออกจากระบบเรียบร้อย',
      });
    }
    await logoutSession();
    clearCachedAccessToken();
    setAuthUser(null);
    setHydratedUserId(null);
    setLegacyData(null);
    setRunningSessionId(null);
    setCompletedPreviewSession(null);
    setMobileMenuOpen(false);
    setGoogleUser(null);
    setAccessToken(null);
    setApiVerification(null);
    setDb(createInitialDatabase());
  }, [activeModule, authUser]);

  const questionMap = useMemo(() => {
    const map = new Map<string, Question>();
    for (const q of db.questions) {
      map.set(q.id, q);
    }
    for (const [id, q] of sessionQuestionsMap.entries()) {
      map.set(id, q);
    }
    return map;
  }, [db.questions, sessionQuestionsMap]);

  const runningSession: ExamSession | null = useMemo(() => {
    if (completedPreviewSession) return completedPreviewSession;
    if (!runningSessionId) return null;
    return db.activeSessions.find((s) => s.id === runningSessionId) ?? null;
  }, [db.activeSessions, runningSessionId, completedPreviewSession]);

  // Global user activity, pause/play duration, and screen snapshot monitor (Admin Live Inspector)
  const activityCtxRef = useRef<{
    moduleKey: string;
    screenLabel: string;
    activityState: ActivityLiveState;
    userId: string | null;
  }>({
    moduleKey: 'dashboard',
    screenLabel: 'Dashboard',
    activityState: 'ACTIVE',
    userId: null,
  });

  const currentModuleLabel = useMemo(() => {
    if (runningSession) {
      return runningSession.status === 'completed'
        ? `ผลสอบ: ${runningSession.title}`
        : `กำลังสอบ: ${runningSession.title}`;
    }
    return NAV_ITEMS.find((item) => item.key === activeModule)?.label ?? activeModule;
  }, [activeModule, runningSession]);

  const currentActivityState: ActivityLiveState = useMemo(() => {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return 'PAUSED';
    }
    if (runningSession) {
      if (runningSession.status === 'completed') return 'ACTIVE';
      return runningSession.isPaused ? 'PAUSED' : 'IN_EXAM';
    }
    if (activeModule === 'game_arena') return 'IN_GAME';
    return 'ACTIVE';
  }, [activeModule, runningSession]);

  activityCtxRef.current = {
    moduleKey: runningSession ? 'exam_runner' : activeModule,
    screenLabel: currentModuleLabel,
    activityState: currentActivityState,
    userId: authUser?.id ?? null,
  };

  // Log navigation transitions and capture settled screen snapshot
  useEffect(() => {
    if (!authUser) return;
    const modKey = runningSession ? 'exam_runner' : activeModule;
    const label = currentModuleLabel;
    const state = currentActivityState;

    void logUserActivityEvent({
      category: runningSession ? 'EXAM' : activeModule === 'game_arena' ? 'GAME' : 'NAV',
      eventType: runningSession ? 'EXAM_SCREEN_VIEW' : 'PAGE_VIEW',
      moduleKey: modKey,
      screenLabel: label,
      activityState: state,
      title: `เปิดหน้า: ${label}`,
      detail: runningSession
        ? `โหมด ${runningSession.mode} · สถานะ ${runningSession.status}`
        : `สลับมายังเมนู ${label}`,
    });

    const snapTimer = window.setTimeout(() => {
      const ctx = activityCtxRef.current;
      if (!ctx.userId) return;
      void captureAndUploadScreenSnapshot({
        moduleKey: ctx.moduleKey,
        screenLabel: ctx.screenLabel,
        activityState: ctx.activityState,
        triggerReason: 'navigation',
      });
    }, 1200);

    return () => window.clearTimeout(snapTimer);
  }, [authUser?.id, activeModule, runningSession?.id, runningSession?.status]);

  // 15s active/paused heartbeat, visibility pause/resume tracking, and periodic screen snapshot (~30s)
  useEffect(() => {
    if (!authUser) return;
    const userId = authUser.id;
    let hiddenSinceMs: number | null =
      typeof document !== 'undefined' && document.visibilityState !== 'visible' ? Date.now() : null;
    let tickCount = 0;

    const getCompactGameProfile = () => {
      try {
        const gp = loadArenaProfile(userId);
        const lv = getLevelInfo(gp.xp);
        return {
          xp: gp.xp,
          level: lv.level,
          coins: gp.coins,
          petName: gp.petName,
          petAffection: gp.petAffection,
          bestTowerFloor: gp.bestTowerFloor,
          bestMatchScore: gp.bestMatchScore,
          bestBlitzScore: gp.bestBlitzScore,
          bestCombo: gp.bestCombo,
          totalBossDefeats: Object.values(gp.bossDefeats).reduce((sum, n) => sum + n, 0),
          totalCorrect: gp.totalArenaCorrect,
          totalAnswered: gp.totalArenaAnswered,
        };
      } catch {
        return null;
      }
    };

    // Immediate presence ping on login
    void sendActivityHeartbeat({
      currentModule: activityCtxRef.current.moduleKey,
      currentLabel: activityCtxRef.current.screenLabel,
      activityState: activityCtxRef.current.activityState,
      deltaActiveSec: 0,
      deltaPausedSec: 0,
      gameProfile: getCompactGameProfile(),
    });

    const onVisibilityChange = () => {
      const ctx = activityCtxRef.current;
      if (document.visibilityState !== 'visible') {
        hiddenSinceMs = Date.now();
        void logUserActivityEvent({
          category: 'PAUSE',
          eventType: 'TAB_HIDDEN_BREAK',
          moduleKey: ctx.moduleKey,
          screenLabel: ctx.screenLabel,
          activityState: 'PAUSED',
          title: `พักหน้าจอ / สลับแท็บออกจาก ${ctx.screenLabel}`,
          detail: 'ระบบเริ่มนับเวลาพักจากการสลับหน้าต่างหรือพักเบรก',
        });
      } else {
        const pausedSec = hiddenSinceMs ? Math.max(1, Math.round((Date.now() - hiddenSinceMs) / 1000)) : 0;
        hiddenSinceMs = null;
        void logUserActivityEvent({
          category: 'PAUSE',
          eventType: 'TAB_RETURNED',
          moduleKey: ctx.moduleKey,
          screenLabel: ctx.screenLabel,
          activityState: ctx.activityState === 'PAUSED' ? 'ACTIVE' : ctx.activityState,
          title: `กลับเข้าหน้าจอ ${ctx.screenLabel}`,
          detail: pausedSec > 0 ? `พักหรือสลับออกไปนาน ${pausedSec} วินาที` : 'กลับเข้าใช้งานต่อ',
          pausedSec,
        });
        window.setTimeout(() => {
          const latestCtx = activityCtxRef.current;
          void captureAndUploadScreenSnapshot({
            moduleKey: latestCtx.moduleKey,
            screenLabel: latestCtx.screenLabel,
            activityState: latestCtx.activityState,
            triggerReason: 'tab_return',
            force: true,
          });
        }, 700);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);

    const intervalId = window.setInterval(() => {
      tickCount += 1;
      const ctx = activityCtxRef.current;
      const isPausedNow =
        document.visibilityState !== 'visible' || ctx.activityState === 'PAUSED';
      const liveState: ActivityLiveState = isPausedNow ? 'PAUSED' : ctx.activityState;

      void sendActivityHeartbeat({
        currentModule: ctx.moduleKey,
        currentLabel: ctx.screenLabel,
        activityState: liveState,
        deltaActiveSec: isPausedNow ? 0 : 15,
        deltaPausedSec: isPausedNow ? 15 : 0,
        gameProfile: getCompactGameProfile(),
      });

      if (!isPausedNow && tickCount % 2 === 0) {
        void captureAndUploadScreenSnapshot({
          moduleKey: ctx.moduleKey,
          screenLabel: ctx.screenLabel,
          activityState: liveState,
          triggerReason: 'periodic',
        });
      }
    }, 15_000);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, [authUser?.id]);

  const appendLog = useCallback(
    (level: 'INFO' | 'SUCCESS' | 'WARN' | 'ERROR', module: string, action: string, message: string) => {
      setDb((prev) => ({
        ...prev,
        logs: [createLogEntry(level, module, action, message), ...prev.logs].slice(0, 300),
      }));
    },
    []
  );

  const completeAuthVerification = async (
    user: User,
    token: string,
    inspection: ScopeInspectionResult,
    actionLabel: string
  ): Promise<{ authorized: boolean; token: string | null; user: User }> => {
    setGoogleUser(user);
    setScopeInspection(inspection);

    if (!token || !inspection.allRequiredGranted) {
      clearCachedAccessToken();
      setAccessToken(null);
      setApiVerification({
        ok: false,
        scopeInspection: inspection,
        driveApiVerified: false,
        sheetsApiVerified: false,
        missingScopes: inspection.missingScopes,
        message: `สิทธิ์ไม่ครบถ้วน (ขาด: ${inspection.missingScopes.join(', ')})`,
      });
      appendLog(
        'WARN',
        'Auth',
        'INSUFFICIENT_SCOPES',
        `${actionLabel}: ยืนยันตัวตนแล้ว (${user.email}) แต่ขาดสิทธิ์ ${inspection.missingScopes.join(', ')}`
      );
      return { authorized: false, token: null, user };
    }

    const verification = await verifyWorkspaceApiAccess(token, db.cloud.spreadsheetId);
    setApiVerification(verification);
    if (!verification.ok) {
      clearCachedAccessToken();
      setAccessToken(null);
      appendLog('WARN', 'Auth', 'API_VERIFY_FAIL', `${actionLabel}: ${verification.message}`);
      return { authorized: false, token: null, user };
    }

    setAccessToken(token);
    appendLog(
      'SUCCESS',
      'Auth',
      'GOOGLE_AUTHORIZED',
      `${actionLabel}: ยืนยันตัวตนและสิทธิ์ Drive/Sheets/Apps Script API สำเร็จ (${user.email})`
    );
    return { authorized: true, token, user };
  };

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    try {
      const { user, accessToken: token, scopeInspection: insp } = await signInWithGoogleWorkspace();
      return await completeAuthVerification(user, token, insp, 'Sign-In');
    } catch (err) {
      clearCachedAccessToken();
      setAccessToken(null);
      setApiVerification(null);
      appendLog(
        'ERROR',
        'Auth',
        'GOOGLE_SIGNIN_FAIL',
        err instanceof Error ? err.message : 'ไม่สามารถเข้าสู่ระบบ Google ได้'
      );
      return { authorized: false, token: null, user: null };
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGoogleReauthorize = async () => {
    setIsSigningIn(true);
    try {
      const {
        user,
        accessToken: token,
        scopeInspection: insp,
      } = await reauthorizeGoogleWorkspace(googleUser?.email ?? null);
      return await completeAuthVerification(user, token, insp, 'Re-Authorize');
    } catch (err) {
      clearCachedAccessToken();
      setAccessToken(null);
      setApiVerification(null);
      appendLog(
        'ERROR',
        'Auth',
        'GOOGLE_REAUTH_FAIL',
        err instanceof Error ? err.message : 'ไม่สามารถขออนุญาตสิทธิ์เพิ่มเติมได้'
      );
      return { authorized: false, token: null, user: googleUser };
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleTokenInvalidated = useCallback((reason: string) => {
    clearCachedAccessToken();
    setAccessToken(null);
    setApiVerification((prev) =>
      prev
        ? { ...prev, ok: false, driveApiVerified: false, sheetsApiVerified: false, message: reason }
        : null
    );
  }, []);

  const handleGoogleSignOut = async () => {
    await signOutGoogleWorkspace();
    setGoogleUser(null);
    setAccessToken(null);
    setScopeInspection(null);
    setApiVerification(null);
    appendLog('INFO', 'Auth', 'GOOGLE_SIGNOUT', 'ออกจากระบบบัญชี Google และล้างโทเค็นในหน่วยความจำแล้ว');
  };

  const mergeSessionQuestionsIntoMemory = useCallback((questions: Question[]) => {
    setSessionQuestionsMap((prev) => {
      const next = new Map(prev);
      for (const q of questions) {
        next.set(q.id, q);
      }
      return next;
    });
  }, []);

  const launchServerExam = useCallback(
    async (
      params: {
        mode: ExamModeType;
        title: string;
        subject?: SubjectKey | 'all';
        subjects?: SubjectKey[];
        difficulty?: Difficulty | 'all';
        gradeLevel?: GradeLevel | 'all';
        examTrack?: 'all' | 'pretest' | 'general' | 'gifted';
        sourceTag?: string;
        count?: number;
        questionIds?: string[];
        timeLimitSec?: number | null;
        perQuestionTargetSec?: number | null;
        targetPassPct?: number;
        targetBlueprintLabel?: string;
      },
      shortfallResolution?: UnseenShortfallResolution
    ) => {
      setExamErrorBanner(null);
      try {
        const clientSeenIds =
          !params.questionIds || params.questionIds.length === 0
            ? Array.from(
                new Set(
                  [...db.history, ...db.activeSessions].flatMap((s) =>
                    Array.isArray(s.questionIds) ? s.questionIds : []
                  )
                )
              )
            : undefined;
        const res = await createSecureExamSession({
          ...params,
          ...(clientSeenIds && clientSeenIds.length > 0 ? { seenQuestionIds: clientSeenIds } : {}),
          ...(shortfallResolution ? { shortfallResolution } : {}),
        });
        setPendingShortfall(null);
        mergeSessionQuestionsIntoMemory(res.questions);
        setCompletedPreviewSession(null);
        setDb((prev) => ({
          ...prev,
          activeSessions: [res.session, ...prev.activeSessions.filter((s) => s.id !== res.session.id)],
          logs: [
            createLogEntry(
              'INFO',
              'SecureExamEngine',
              'START_SESSION',
              `เริ่ม ${res.session.title} (${res.session.id})`
            ),
            ...prev.logs,
          ].slice(0, 300),
        }));
        setRunningSessionId(res.session.id);
        setMobileMenuOpen(false);
      } catch (err) {
        const typedErr = err as Error & {
          status?: number;
          code?: string;
          shortfall?: UnseenShortfallProposal;
        };
        if (
          typedErr?.status === 409 &&
          typedErr?.code === 'UNSEEN_SHORTFALL_CONFIRMATION_REQUIRED' &&
          typedErr.shortfall
        ) {
          setPendingShortfall({
            params,
            proposal: typedErr.shortfall,
          });
          return;
        }
        const msg = err instanceof Error ? err.message : 'ไม่สามารถสร้างชุดข้อสอบจากเซิร์ฟเวอร์ได้';
        setExamErrorBanner(msg);
        appendLog('ERROR', 'SecureExamEngine', 'START_SESSION_FAIL', msg);
      }
    },
    [db.history, db.activeSessions, mergeSessionQuestionsIntoMemory, appendLog]
  );

  const handleResolveShortfall = useCallback(
    async (resolution: 'use_unseen_only' | 'include_review_repeats') => {
      if (!pendingShortfall || resolvingShortfall) return;
      setResolvingShortfall(true);
      try {
        await launchServerExam(pendingShortfall.params, resolution);
      } finally {
        setResolvingShortfall(false);
      }
    },
    [pendingShortfall, resolvingShortfall, launchServerExam]
  );

  const handleStartOfflinePractice = () => {
    setExamErrorBanner(null);
    mergeSessionQuestionsIntoMemory(OFFLINE_PRACTICE_POOL);
    const session = createExamSession({
      mode: 'practice',
      title: `ชุดฝึกออฟไลน์แยกคลัง (${OFFLINE_PRACTICE_POOL.length} ข้อ · ครบ 6 วิชา)`,
      subjectFilter: 'all',
      questions: OFFLINE_PRACTICE_POOL,
      timeLimitSec: null,
      perQuestionTargetSec: null,
    });
    setCompletedPreviewSession(null);
    setDb((prev) => ({
      ...prev,
      activeSessions: [session, ...prev.activeSessions],
    }));
    setRunningSessionId(session.id);
    setMobileMenuOpen(false);
  };

  const handleStartConfiguredExam = (config: {
    mode: ExamModeType;
    subject: SubjectKey | 'all';
    subjects?: SubjectKey[];
    difficulty?: Difficulty | 'all';
    gradeLevel?: GradeLevel | 'all';
    examTrack?: 'all' | 'pretest' | 'general' | 'gifted';
    sourceTag?: string;
    count: number;
    timeLimitSec: number | null;
    perQuestionTargetSec: number | null;
    title: string;
    targetPassPct?: number;
    targetBlueprintLabel?: string;
  }) => {
    void launchServerExam({
      mode: config.mode,
      title: config.title,
      subject: config.subject,
      ...(config.subjects && config.subjects.length > 0 ? { subjects: config.subjects } : {}),
      difficulty: config.difficulty ?? 'all',
      gradeLevel: config.gradeLevel ?? 'all',
      examTrack: config.examTrack ?? 'all',
      ...(config.sourceTag ? { sourceTag: config.sourceTag } : {}),
      count: config.count,
      timeLimitSec: config.timeLimitSec,
      perQuestionTargetSec: config.perQuestionTargetSec,
      ...(config.targetPassPct !== undefined ? { targetPassPct: config.targetPassPct } : {}),
      ...(config.targetBlueprintLabel ? { targetBlueprintLabel: config.targetBlueprintLabel } : {}),
    });
  };

  const handleStartQuickExam = (
    mode: 'exam' | 'practice' | 'speed',
    subject: SubjectKey | 'all',
    count: number
  ) => {
    const activeGrade = normalizeGradeLevel(db.profile.grade);
    const gradeLabel = GRADE_LEVEL_LABELS[activeGrade];
    const gradeTag = ` [${gradeLabel}]`;
    const title =
      mode === 'exam'
        ? `จำลองสอบด่วน${gradeTag} (${count} ข้อ)`
        : mode === 'practice'
          ? `ฝึกทำพร้อมเฉลย${gradeTag} (${count} ข้อ)`
          : `ฝึกความเร็ว 30 วิ/ข้อ${gradeTag} (${count} ข้อ)`;
    handleStartConfiguredExam({
      mode,
      subject,
      gradeLevel: activeGrade,
      count,
      timeLimitSec: mode === 'exam' ? count * 72 : mode === 'speed' ? count * 30 : null,
      perQuestionTargetSec: mode === 'speed' ? 30 : null,
      title,
    });
  };

  const handleStartTargetedByIds = (
    mode: ExamModeType,
    title: string,
    questionIds: string[]
  ) => {
    const validIds = questionIds.filter((id) => !id.startsWith('q-off-'));
    if (validIds.length === 0) return;
    void launchServerExam({
      mode,
      title,
      subject: 'all',
      questionIds: validIds,
      count: validIds.length,
      timeLimitSec: null,
      perQuestionTargetSec: null,
    });
  };

  const handleUpdateSession = useCallback((updated: ExamSession) => {
    setDb((prev) => ({
      ...prev,
      activeSessions: prev.activeSessions.map((s) => (s.id === updated.id ? updated : s)),
    }));
  }, []);

  const handleSaveServerAnswer = useCallback(
    async (params: {
      session: ExamSession;
      questionId: string;
      selectedIndex?: number | null;
      textAnswer?: string | null;
      structuredAnswer?: Record<string, unknown> | null;
      confidence?: 'confident' | 'unsure' | 'guess' | null;
      hintsUsedCount?: 0 | 1 | 2 | 3;
      hintEvents?: Array<{ step: 1 | 2 | 3; at: string }>;
      timeSpentSec: number;
      elapsedSec: number;
      currentIndex: number;
    }): Promise<boolean> => {
      if (!params.session.serverManaged) return true;
      try {
        const res = await saveSecureExamAnswer(params.session.id, {
          questionId: params.questionId,
          selectedIndex: params.selectedIndex,
          textAnswer: params.textAnswer,
          structuredAnswer: params.structuredAnswer,
          confidence: params.confidence,
          hintsUsedCount: params.hintsUsedCount,
          hintEvents: params.hintEvents,
          timeSpentSec: params.timeSpentSec,
          elapsedSec: params.elapsedSec,
          currentIndex: params.currentIndex,
        });
        if (res.nextQuestion) {
          mergeSessionQuestionsIntoMemory([res.nextQuestion]);
        }
        setDb((prev) => ({
          ...prev,
          activeSessions: prev.activeSessions.map((s) => {
            if (s.id !== params.session.id) return s;
            const nextQ = res.nextQuestion;
            const hasNextQ = nextQ && !s.questionIds.includes(nextQ.id);
            const nextQuestionIds = hasNextQ ? [...s.questionIds, nextQ.id] : s.questionIds;
            const nextAttempts: Record<string, typeof res.attempt> = {
              ...s.attempts,
              [params.questionId]: res.attempt,
            };
            if (hasNextQ && !nextAttempts[nextQ.id]) {
              nextAttempts[nextQ.id] = {
                questionId: nextQ.id,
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
              ...s,
              questionIds: nextQuestionIds,
              updatedAt: res.updatedAt ?? s.updatedAt,
              attempts: nextAttempts,
              revealedAnswers: res.revealed
                ? { ...(s.revealedAnswers ?? {}), [params.questionId]: res.revealed }
                : s.revealedAnswers,
              adaptiveState: res.adaptiveState ?? s.adaptiveState,
            };
          }),
        }));
        return true;
      } catch (err) {
        const typedErr = err as Error & { status?: number; code?: string };
        const msg =
          typedErr?.code === 'EXAM_DEADLINE_EXCEEDED'
            ? 'หมดเวลาการทำข้อสอบตามเวลาเซิร์ฟเวอร์แล้ว กรุณากดส่งตรวจคำตอบ'
            : typedErr?.status === 409 || typedErr?.code === 'SESSION_ALREADY_COMPLETED'
              ? 'ชุดข้อสอบนี้ถูกส่งตรวจจากแท็บหรืออุปกรณ์อื่นเรียบร้อยแล้ว ระบบจะล็อกการแก้ไขคำตอบ'
              : typedErr instanceof Error
                ? typedErr.message
                : 'ไม่สามารถบันทึกคำตอบบนเซิร์ฟเวอร์ได้';
        setExamErrorBanner(msg);
        return false;
      }
    },
    [mergeSessionQuestionsIntoMemory]
  );

  const handleSkipServerQuestion = useCallback(
    async (params: {
      session: ExamSession;
      questionId: string;
      timeSpentSec: number;
      elapsedSec: number;
    }): Promise<boolean> => {
      if (!params.session.serverManaged) return true;
      try {
        await skipSecureExamQuestion(params.session.id, {
          questionId: params.questionId,
          timeSpentSec: params.timeSpentSec,
          elapsedSec: params.elapsedSec,
        });
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'ไม่สามารถบันทึกการข้ามข้อบนเซิร์ฟเวอร์ได้';
        setExamErrorBanner(msg);
        return false;
      }
    },
    []
  );

  const handleMarkServerUnknown = useCallback(
    async (params: {
      session: ExamSession;
      questionId: string;
      timeSpentSec: number;
      elapsedSec: number;
    }): Promise<boolean> => {
      if (!params.session.serverManaged) return true;
      try {
        await markSecureExamUnknown(params.session.id, {
          questionId: params.questionId,
          timeSpentSec: params.timeSpentSec,
          elapsedSec: params.elapsedSec,
        });
        return true;
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'ไม่สามารถบันทึกสถานะ "ไม่ทราบคำตอบ" บนเซิร์ฟเวอร์ได้';
        setExamErrorBanner(msg);
        return false;
      }
    },
    []
  );

  const handleSyncServerProgress = useCallback(
    (
      session: ExamSession,
      flagUpdate?: { questionId: string; flagged: boolean },
      integrityEvent?: import('./types/exam').IntegrityEventInput
    ) => {
      if (!session.serverManaged || session.status !== 'in_progress') return;
      const questionTimes: Record<string, number> = {};
      for (const [qId, att] of Object.entries(session.attempts)) {
        if (att.timeSpentSec > 0) questionTimes[qId] = att.timeSpentSec;
      }
      const integrityCounts = session.integrity
        ? {
            tabSwitchCount: session.integrity.tabSwitchCount,
            copyAttemptCount: session.integrity.copyAttemptCount,
            fullscreenExitCount: session.integrity.fullscreenExitCount,
            pasteAttemptCount: session.integrity.pasteAttemptCount ?? 0,
            shortcutAttemptCount: session.integrity.shortcutAttemptCount ?? 0,
            splitScreenCount: session.integrity.splitScreenCount ?? 0,
            switchAfterRevealAttemptCount: session.integrity.switchAfterRevealAttemptCount ?? 0,
            awayTotalSec: session.integrity.awayTotalSec ?? 0,
            idleLocked: Boolean(session.integrity.idleLocked),
            violationLocked: Boolean(session.integrity.violationLocked),
          }
        : undefined;
      void syncSecureExamProgress(session.id, {
        elapsedSec: session.elapsedSec,
        pausedDurationSec: session.pausedDurationSec ?? 0,
        currentIndex: session.currentIndex,
        isPaused: session.isPaused,
        questionTimes,
        ...(flagUpdate
          ? { flagQuestionId: flagUpdate.questionId, flagged: flagUpdate.flagged }
          : {}),
        ...(integrityEvent ? { integrityEvent } : {}),
        ...(integrityCounts ? { integrityCounts } : {}),
      }).catch(() => {
        // silent retry on next tick
      });
    },
    []
  );

  const handleCompleteSession = useCallback(
    async (finalRaw: ExamSession) => {
      if (isSubmittingExam) return;
      setIsSubmittingExam(true);
      setExamErrorBanner(null);
      try {
        let evaluated: ExamSession;

        if (finalRaw.serverManaged) {
          // Send ONLY raw selections & timing — NEVER send client score or isCorrect!
          const finalAnswers: Record<
            string,
            {
              selectedIndex?: number | null;
              textAnswer?: string | null;
              structuredAnswer?: Record<string, unknown> | null;
              confidence?: 'confident' | 'unsure' | 'guess' | null;
              hintsUsedCount?: 0 | 1 | 2 | 3;
              isUnknown?: boolean;
              skipped?: boolean;
              flagged?: boolean;
              timeSpentSec?: number;
            }
          > = {};
          for (const qId of finalRaw.questionIds) {
            const att = finalRaw.attempts[qId];
            if (!att) continue;
            finalAnswers[qId] = {
              selectedIndex: att.selectedIndex,
              textAnswer: att.textAnswer ?? null,
              structuredAnswer: att.structuredAnswer ?? null,
              confidence: att.confidence ?? null,
              hintsUsedCount: att.hintsUsedCount ?? 0,
              isUnknown: Boolean(att.isUnknown),
              skipped: Boolean(att.skipped),
              flagged: Boolean(att.flagged),
              timeSpentSec: att.timeSpentSec,
            };
          }
          const integrityCounts = finalRaw.integrity
            ? {
                tabSwitchCount: finalRaw.integrity.tabSwitchCount,
                copyAttemptCount: finalRaw.integrity.copyAttemptCount,
                fullscreenExitCount: finalRaw.integrity.fullscreenExitCount,
                pasteAttemptCount: finalRaw.integrity.pasteAttemptCount ?? 0,
                shortcutAttemptCount: finalRaw.integrity.shortcutAttemptCount ?? 0,
                splitScreenCount: finalRaw.integrity.splitScreenCount ?? 0,
                switchAfterRevealAttemptCount: finalRaw.integrity.switchAfterRevealAttemptCount ?? 0,
                awayTotalSec: finalRaw.integrity.awayTotalSec ?? 0,
                idleLocked: Boolean(finalRaw.integrity.idleLocked),
                violationLocked: Boolean(finalRaw.integrity.violationLocked),
              }
            : undefined;
          const evidenceEvents =
            finalRaw.integrity?.evidenceLog && finalRaw.integrity.evidenceLog.length > 0
              ? finalRaw.integrity.evidenceLog.slice(-80)
              : undefined;
          try {
            const res = await submitSecureExamSession(finalRaw.id, {
              elapsedSec: finalRaw.elapsedSec,
              pausedDurationSec: finalRaw.pausedDurationSec ?? 0,
              ...(integrityCounts ? { integrityCounts } : {}),
              ...(evidenceEvents ? { evidenceEvents } : {}),
              finalAnswers,
            });
            mergeSessionQuestionsIntoMemory(res.questions);
            evaluated = res.session;
          } catch (submitErr) {
            const typedErr = submitErr as Error & { status?: number; code?: string };
            // Idempotent recovery: if already submitted (retry after dropped response or other tab),
            // fetch the authoritative server-graded result instead of leaving the session stuck.
            if (typedErr?.status === 409 || typedErr?.code === 'ALREADY_SUBMITTED') {
              const recovered = await getSecureExamResult(finalRaw.id);
              mergeSessionQuestionsIntoMemory(recovered.questions);
              evaluated = recovered.session;
            } else {
              throw submitErr;
            }
          }
        } else {
          // Isolated offline practice pool only
          evaluated = finalizeExamSession(finalRaw, questionMap);
        }

        // Compute next database state deterministically outside setDb updater so we can
        // reliably await Firestore persistence after state update.
        const prev = dbRef.current;
        const nextWrongBook = { ...prev.wrongBook };
        const completedIso = evaluated.completedAt ?? new Date().toISOString();
        for (const qId of evaluated.questionIds) {
          const att = evaluated.attempts[qId];
          if (!isAttemptCounted(att)) continue;
          const qObj = questionMap.get(qId);
          const wasIndependent =
            att.isCorrect === true &&
            (att.hintsUsedCount ?? 0) === 0 &&
            !att.isRetryAfterReveal;
          const updatedEntry = applySpacedRepetitionResult(
            nextWrongBook[qId],
            qId,
            att.selectedIndex ?? 0,
            Boolean(att.isCorrect),
            completedIso,
            {
              isUnknown: Boolean(att.isUnknown),
              inferredErrorCause: !att.isCorrect ? inferSystemErrorCause(att, qObj) : null,
              wasIndependentCorrect: wasIndependent,
            }
          );
          if (updatedEntry) {
            nextWrongBook[qId] = updatedEntry;
          }
        }

        const nextDailyPretest =
          evaluated.mode === 'daily_pretest'
            ? recordDailyPretestCompletion(prev.dailyPretest, evaluated)
            : prev.dailyPretest;

        const nextHistory = [evaluated, ...prev.history.filter((h) => h.id !== evaluated.id)];
        const nextDb: AppDatabase = {
          ...prev,
          activeSessions: prev.activeSessions.filter((s) => s.id !== evaluated.id),
          history: nextHistory,
          historyScope: prev.historyScope
            ? { ...prev.historyScope, loadedCount: nextHistory.length }
            : undefined,
          wrongBook: nextWrongBook,
          dailyPretest: nextDailyPretest,
          logs: [
            createLogEntry(
              'SUCCESS',
              'SecureExamEngine',
              'COMPLETE_SESSION',
              `ส่งข้อสอบ ${evaluated.title}: ได้ ${evaluated.score}/${evaluated.totalQuestions} (${evaluated.accuracy}%)`
            ),
            ...prev.logs,
          ].slice(0, 300),
        };

        dbRef.current = nextDb;
        setDb(nextDb);
        setCompletedPreviewSession(evaluated);
        setRunningSessionId(null);

        // Await authoritative cloud persistence so Parent Dashboard & Exam History stay strictly in sync
        await flushStudentStateToCloud(nextDb);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'ไม่สามารถส่งข้อสอบเพื่อตรวจคะแนนได้';
        setExamErrorBanner(msg);
        appendLog('ERROR', 'SecureExamEngine', 'SUBMIT_FAIL', msg);
      } finally {
        setIsSubmittingExam(false);
      }
    },
    [
      isSubmittingExam,
      mergeSessionQuestionsIntoMemory,
      questionMap,
      appendLog,
      flushStudentStateToCloud,
    ]
  );

  const handleStartDailyPretest = (count: number) => {
    const qs = buildDailyPretestQuestions(db, count);
    void launchServerExam({
      mode: 'daily_pretest',
      title: `Daily Pretest ประจำวัน (${count} ข้อ · ครบ 6 วิชา)`,
      subject: 'all',
      count,
      questionIds: qs.length === count ? qs.map((q) => q.id) : undefined,
      timeLimitSec: count * 75,
      perQuestionTargetSec: null,
    });
  };

  const handleUpdateDailyPretest = (next: DailyPretestState) => {
    setDb((prev) => ({ ...prev, dailyPretest: next }));
  };

  const handleUpdateStudyPlan = (next: StudyPlanState) => {
    setDb((prev) => ({
      ...prev,
      studyPlan: next,
      logs: [
        createLogEntry('INFO', 'StudyPlanner', 'UPDATE_PLAN', `อัปเดตแผนติว 90 วัน (วันสอบ ${next.examDate})`),
        ...prev.logs,
      ].slice(0, 300),
    }));
  };

  const handleUpdateTargetSchools = (next: TargetSchool[]) => {
    setDb((prev) => ({
      ...prev,
      targetSchools: next,
      logs: [
        createLogEntry('INFO', 'SchoolTargets', 'UPDATE_TARGETS', `อัปเดตรายชื่อโรงเรียนเป้าหมาย (${next.length} แห่ง)`),
        ...prev.logs,
      ].slice(0, 300),
    }));
  };

  const handleQueueGeneratedBatch = (batch: Question[]) => {
    if (!isAdminRole) return;
    void queueAdminQuestions(batch).catch(() => {});
    setDb((prev) => ({
      ...prev,
      expansion: {
        ...prev.expansion,
        pendingQuestions: [...batch, ...prev.expansion.pendingQuestions],
        totalGeneratedCount: prev.expansion.totalGeneratedCount + batch.length,
        lastGeneratedAt: new Date().toISOString(),
      },
      logs: [
        createLogEntry('INFO', 'ExpansionEngine', 'QUEUE_BATCH', `สร้างและส่งข้อสอบ SVG เข้าคิวตรวจ ${batch.length} ข้อ`),
        ...prev.logs,
      ].slice(0, 300),
    }));
  };

  const handleImportQuestionsToReview = (questions: Question[], resourceRecord: LearningResourceItem) => {
    if (isAdminRole) {
      void queueAdminQuestions(questions).catch(() => {});
    }
    setDb((prev) => ({
      ...prev,
      learningResources: [resourceRecord, ...prev.learningResources],
      expansion: {
        ...prev.expansion,
        pendingQuestions: isAdminRole
          ? [...questions, ...prev.expansion.pendingQuestions]
          : prev.expansion.pendingQuestions,
        totalGeneratedCount: isAdminRole
          ? prev.expansion.totalGeneratedCount + questions.length
          : prev.expansion.totalGeneratedCount,
        lastGeneratedAt: new Date().toISOString(),
      },
      logs: [
        createLogEntry(
          'SUCCESS',
          'ResourceCenter',
          'IMPORT_QUESTIONS',
          `นำเข้าสื่อการเรียน ${resourceRecord.title} (${questions.length} ข้อ)`
        ),
        ...prev.logs,
      ].slice(0, 300),
    }));
  };

  const handleApprovePendingQuestion = (questionId: string) => {
    if (!isAdminRole) return;
    void approveAdminQuestion(questionId).catch(() => {});
    setDb((prev) => {
      const target = prev.expansion.pendingQuestions.find((q) => q.id === questionId);
      if (!target) return prev;
      const approved: Question = { ...target, active: true, reviewStatus: 'approved' };
      return {
        ...prev,
        questions: [...prev.questions, approved],
        expansion: {
          ...prev.expansion,
          pendingQuestions: prev.expansion.pendingQuestions.filter((q) => q.id !== questionId),
        },
        logs: [
          createLogEntry('SUCCESS', 'ExpansionEngine', 'APPROVE_QUESTION', `อนุมัติข้อสอบ ${approved.code} เข้าคลังหลักแล้ว`),
          ...prev.logs,
        ].slice(0, 300),
      };
    });
  };

  const handleRejectPendingQuestion = (questionId: string) => {
    if (!isAdminRole) return;
    void rejectAdminQuestion(questionId).catch(() => {});
    setDb((prev) => ({
      ...prev,
      expansion: {
        ...prev.expansion,
        pendingQuestions: prev.expansion.pendingQuestions.filter((q) => q.id !== questionId),
      },
    }));
  };

  const handleApproveAllPending = () => {
    if (!isAdminRole) return;
    const toApprove = db.expansion.pendingQuestions;
    for (const q of toApprove) {
      void approveAdminQuestion(q.id).catch(() => {});
    }
    setDb((prev) => {
      if (prev.expansion.pendingQuestions.length === 0) return prev;
      const existingIds = new Set(prev.questions.map((q) => q.id));
      const approvedList = prev.expansion.pendingQuestions
        .filter((q) => !existingIds.has(q.id))
        .map((q) => ({ ...q, active: true, reviewStatus: 'approved' as const }));
      return {
        ...prev,
        questions: [...prev.questions, ...approvedList],
        expansion: {
          ...prev.expansion,
          pendingQuestions: [],
        },
        logs: [
          createLogEntry('SUCCESS', 'ExpansionEngine', 'APPROVE_ALL', `อนุมัติข้อสอบจากคิวตรวจเข้าคลังหลัก ${approvedList.length} ข้อ`),
          ...prev.logs,
        ].slice(0, 300),
      };
    });
  };

  const handleIncrementalSheetsSync = async () => {
    if (!isAdminRole || !accessToken || !db.cloud.spreadsheetId) return;
    const res = await syncIncrementalQuestionsToSheets(accessToken, db.cloud.spreadsheetId, db);
    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      cloud: { ...prev.cloud, lastSyncedAt: nowIso },
      expansion: {
        ...prev.expansion,
        syncedQuestionIds: res.syncedIds,
        lastIncrementalSyncAt: nowIso,
      },
      logs: [
        createLogEntry(
          'SUCCESS',
          'CloudSync',
          'INCREMENTAL_SYNC',
          `ซิงก์ข้อสอบเพิ่มเติมลง Google Sheets สำเร็จ (${res.appendedCount} ข้อใหม่)`
        ),
        ...prev.logs,
      ].slice(0, 300),
    }));
  };

  const handleUpdateAdminSecurity = (next: AdminSecurityState) => {
    if (!isAdminRole) return;
    setDb((prev) => ({
      ...prev,
      adminSecurity: next,
      logs: [
        createLogEntry('INFO', 'AdminSecurity', 'UPDATE_PIN', 'อัปเดตการตั้งค่าความปลอดภัย PIN ของ Admin Center'),
        ...prev.logs,
      ].slice(0, 300),
    }));
  };

  const handleResumeSession = (session: ExamSession) => {
    setExamErrorBanner(null);
    if (session.serverManaged) {
      const openRestored = (res: { session: ExamSession; questions: Question[] }) => {
        mergeSessionQuestionsIntoMemory(res.questions);
        const resumed = { ...res.session, isPaused: false, updatedAt: new Date().toISOString() };
        handleUpdateSession(resumed);
        handleSyncServerProgress(resumed);
        setCompletedPreviewSession(null);
        setRunningSessionId(resumed.id);
      };

      void getSecureExamSession(session.id)
        .then(openRestored)
        .catch(() =>
          // Fallback: if ephemeral SQLite restarted on Render, reconstruct from Firestore-saved session
          restoreSecureExamSession(session)
            .then(openRestored)
            .catch((err) => {
              setExamErrorBanner(
                err instanceof Error
                  ? err.message
                  : 'ไม่สามารถโหลดชุดข้อสอบค้างไว้จากเซิร์ฟเวอร์ได้'
              );
            })
        );
      return;
    }
    const resumed = { ...session, isPaused: false, updatedAt: new Date().toISOString() };
    handleUpdateSession(resumed);
    setCompletedPreviewSession(null);
    setRunningSessionId(resumed.id);
  };

  const handleSubmitInterruptedSession = useCallback(
    async (session: ExamSession) => {
      if (isSubmittingExam) return;
      setExamErrorBanner(null);
      if (session.serverManaged) {
        try {
          await getSecureExamSession(session.id);
        } catch {
          // Reconstruct on server first if SQLite restarted
          try {
            const restored = await restoreSecureExamSession(session);
            mergeSessionQuestionsIntoMemory(restored.questions);
          } catch (err) {
            setExamErrorBanner(
              err instanceof Error
                ? err.message
                : 'ไม่สามารถกู้คืนชุดข้อสอบค้างไว้เพื่อส่งตรวจได้'
            );
            return;
          }
        }
      }
      await handleCompleteSession(session);
    },
    [isSubmittingExam, mergeSessionQuestionsIntoMemory, handleCompleteSession]
  );

  const handleDeleteActiveSession = (sessionId: string) => {
    const target = db.activeSessions.find((s) => s.id === sessionId);
    if (target?.serverManaged) {
      void deleteSecureExamSession(sessionId).catch(() => {});
    }
    setDb((prev) => ({
      ...prev,
      activeSessions: prev.activeSessions.filter((s) => s.id !== sessionId),
    }));
  };

  const handleSaveQuestion = (question: Question, isNew: boolean) => {
    if (!isAdminRole) return;
    if (isNew) {
      void queueAdminQuestions([question])
        .then(() => approveAdminQuestion(question.id))
        .catch(() => {});
    }
    setDb((prev) => {
      const nextQuestions = isNew
        ? [...prev.questions, question]
        : prev.questions.map((q) => (q.id === question.id ? question : q));
      return {
        ...prev,
        questions: nextQuestions,
        logs: [
          createLogEntry(
            'INFO',
            'QuestionBank',
            isNew ? 'ADD_QUESTION' : 'EDIT_QUESTION',
            `${isNew ? 'เพิ่ม' : 'แก้ไข'}ข้อสอบ ${question.code}`
          ),
          ...prev.logs,
        ].slice(0, 300),
      };
    });
  };

  const handleToggleQuestionActive = (questionId: string) => {
    if (!isAdminRole) return;
    setDb((prev) => ({
      ...prev,
      questions: prev.questions.map((q) =>
        q.id === questionId ? { ...q, active: !q.active } : q
      ),
    }));
  };

  const handleToggleMastered = (questionId: string) => {
    setDb((prev) => {
      const entry = prev.wrongBook[questionId];
      if (!entry) return prev;
      return {
        ...prev,
        wrongBook: {
          ...prev.wrongBook,
          [questionId]: {
            ...entry,
            mastered: !entry.mastered,
            masteredAt: !entry.mastered ? new Date().toISOString() : null,
          },
        },
      };
    });
  };

  const handleUpdateWrongNote = (questionId: string, note: string) => {
    setDb((prev) => {
      const entry = prev.wrongBook[questionId];
      if (!entry) return prev;
      return {
        ...prev,
        wrongBook: {
          ...prev.wrongBook,
          [questionId]: { ...entry, note },
        },
      };
    });
  };

  const handleSetWrongErrorCause = (questionId: string, cause: ErrorCauseKey | null) => {
    setDb((prev) => {
      const entry = prev.wrongBook[questionId];
      if (!entry) return prev;
      return {
        ...prev,
        wrongBook: {
          ...prev.wrongBook,
          [questionId]: { ...entry, studentErrorCause: cause },
        },
      };
    });
  };

  const handleMarkSelfUnderstood = (questionId: string) => {
    setDb((prev) => {
      const entry = prev.wrongBook[questionId];
      if (!entry) return prev;
      const toggledAt = entry.selfUnderstoodAt ? null : new Date().toISOString();
      return {
        ...prev,
        wrongBook: {
          ...prev.wrongBook,
          [questionId]: {
            ...entry,
            selfUnderstoodAt: toggledAt,
          },
        },
      };
    });
  };

  const handleUpdateProfile = (profile: StudentProfile) => {
    setDb((prev) => ({
      ...prev,
      profile,
      logs: [
        createLogEntry('INFO', 'ParentDashboard', 'UPDATE_PROFILE', `อัปเดตข้อมูลนักเรียน ${profile.name}`),
        ...prev.logs,
      ].slice(0, 300),
    }));
  };

  const handleCreateLocalBackup = async () => {
    const snap = await buildBackupSnapshot(db, 'local');
    setDb((prev) => ({
      ...prev,
      backups: [snap, ...prev.backups].slice(0, 20),
      logs: [
        createLogEntry('SUCCESS', 'Backup', 'LOCAL_SNAPSHOT', `สร้าง Backup ${snap.id} (Checksum ${snap.checksum})`),
        ...prev.logs,
      ].slice(0, 300),
    }));
    return snap;
  };

  const handleAttachDriveBackupMeta = (
    backupId: string,
    driveFileId: string,
    driveFileUrl: string
  ) => {
    setDb((prev) => ({
      ...prev,
      backups: prev.backups.map((b) =>
        b.id === backupId
          ? { ...b, source: 'google_drive', driveFileId, driveFileUrl }
          : b
      ),
    }));
  };

  const handleRestoreBackup = async (snapshotId: string) => {
    if (!isAdminRole) return;
    const target = db.backups.find((b) => b.id === snapshotId);
    if (!target) return;
    const verifiedHash = await computeChecksum(target.payloadJson);
    if (verifiedHash !== target.checksum) {
      appendLog('ERROR', 'Recovery', 'CHECKSUM_MISMATCH', `Checksum ของ ${snapshotId} ไม่ตรงกัน ยกเลิกการกู้คืน`);
      return;
    }
    const safetySnap = await buildBackupSnapshot(db, 'local');
    const restored = JSON.parse(target.payloadJson);
    setDb((prev) => ({
      ...prev,
      profile: restored.profile ?? prev.profile,
      questions: restored.questions ?? prev.questions,
      activeSessions: restored.activeSessions ?? [],
      history: restored.history ?? [],
      wrongBook: restored.wrongBook ?? {},
      dailyPretest: restored.dailyPretest ?? prev.dailyPretest,
      studyPlan: restored.studyPlan ?? prev.studyPlan,
      targetSchools: restored.targetSchools ?? prev.targetSchools,
      learningResources: restored.learningResources ?? prev.learningResources,
      expansion: restored.expansion ?? prev.expansion,
      backups: [safetySnap, ...prev.backups].slice(0, 20),
      logs: [
        createLogEntry(
          'SUCCESS',
          'Recovery',
          'ROLLBACK_COMPLETE',
          `กู้คืนข้อมูลจาก ${snapshotId} สำเร็จ (สร้างจุดสำรองก่อนกู้คืน ${safetySnap.id})`
        ),
        ...prev.logs,
      ].slice(0, 300),
    }));
  };

  const handleRunWatchdog = () => {
    if (!isAdminRole) return;
    setDb((prev) => runWatchdogAndRepair(prev).nextDb);
  };

  const handleNavigate = (mod: ModuleKey) => {
    if (!authUser || !isModuleAllowedForRole(mod, authUser.role)) return;
    setRunningSessionId(null);
    setCompletedPreviewSession(null);
    setActiveModule(mod);
    setMobileMenuOpen(false);
  };

  // Daily Pretest gate (students): banner/card + locked gated modules
  // after gate time until passed. Server enforces starts regardless.
  const { status: dailyPretestStatus, refresh: refreshDailyPretest } = useDailyPretestStatus(
    Boolean(authUser && authUser.role === 'STUDENT')
  );
  const dailyPretestBlocked = Boolean(dailyPretestStatus?.blocked);
  const { plan: gradePlan, refresh: refreshGradePlan, setPlan: setGradePlan } = useGradePlan(
    Boolean(authUser && authUser.role === 'STUDENT')
  );
  const GATED_MODULES: ModuleKey[] = [
    'game_arena',
    'exam_center',
    'exam',
    'practice',
    'speed_training',
  ];

  // Loading state while verifying HttpOnly session cookie with server
  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-5 text-center shadow-xs">
          <div className="font-display text-sm font-bold text-slate-900">
            {APP_BRAND_NAME}
          </div>
          <p className="mt-1.5 text-xs text-slate-500">กำลังตรวจสอบเซสชันความปลอดภัย...</p>
        </div>
      </div>
    );
  }

  // Unauthenticated Gate -> Persistent Firebase AuthView
  if (!authUser) {
    return (
      <>
        {firestoreOfflineMsg && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-center text-xs text-amber-900">
            {firestoreOfflineMsg}
          </div>
        )}
        <AuthView
          initialPendingState={pendingAuthState}
          onAuthenticated={handleAuthenticated}
        />
      </>
    );
  }

  const allowedNavItems = NAV_ITEMS.filter((i) => isModuleAllowedForRole(i.key, authUser.role));
  const activeNavItem =
    allowedNavItems.find((n) => n.key === activeModule) ?? allowedNavItems[0] ?? NAV_ITEMS[0];
  const groups: Array<NavItem['group']> = ['หลัก', 'โหมดสอบและฝึกฝน', 'วิเคราะห์และจัดการ'];

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden w-[256px] shrink-0 flex-col border-r border-slate-200 bg-white lg:flex print:hidden">
        <div className="flex h-16 items-center border-b border-slate-200 px-5">
          <button
            type="button"
            onClick={() => handleNavigate(getDefaultModuleForRole(authUser.role))}
            className="flex flex-col items-start text-left"
          >
            <span className="font-display text-sm font-bold tracking-tight text-slate-900 whitespace-nowrap">
              SMART M.1 EXAM MASTER
            </span>
            <span className="font-mono text-[11px] font-semibold text-[#0F4C81] tabular-nums">
              {APP_VERSION_TAG}
            </span>
          </button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {groups.map((group) => {
            const items = allowedNavItems.filter((i) => i.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group}>
                <div className="px-3 text-xs font-medium text-slate-400">{group}</div>
                <div className="mt-1.5 space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = !runningSession && activeModule === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => handleNavigate(item.key)}
                        className={`flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-sky-50 font-semibold text-[#0F4C81]'
                            : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">
                          {item.key === 'question_bank'
                            ? `Question Bank (${db.questions.length})`
                            : item.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="border-t border-slate-100 p-4 text-xs text-slate-500 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="truncate font-semibold text-slate-900">{authUser.displayName}</div>
            <span className="font-mono text-[10px] font-bold text-[#0F4C81]">
              {authUser.role}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-slate-500">
            <span className="truncate">
              @{authUser.username}
              {authUser.role !== 'PARENT' ? ` · ${db.history.length} ชุด` : ''}
            </span>
            <span className="shrink-0 text-[10px] text-slate-400 tabular-nums">
              {APP_VERSION_TAG}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            ออกจากระบบ
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 flex w-[272px] max-w-[82vw] flex-col bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
              <span className="flex flex-col">
                <span className="font-display text-sm font-bold text-slate-900">
                  SMART M.1 EXAM MASTER
                </span>
                <span className="font-mono text-[11px] font-semibold text-[#0F4C81] tabular-nums">
                  {APP_VERSION_TAG}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
                aria-label="ปิดเมนู"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-4">
              {groups.map((group) => {
                const items = allowedNavItems.filter((i) => i.group === group);
                if (items.length === 0) return null;
                return (
                  <div key={group}>
                    <div className="px-3 text-xs font-medium text-slate-400">{group}</div>
                    <div className="mt-1 space-y-1">
                      {items.map((item) => {
                        const Icon = item.icon;
                        const active = !runningSession && activeModule === item.key;
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => handleNavigate(item.key)}
                            className={`flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 py-2 text-sm ${
                              active
                                ? 'bg-sky-50 font-semibold text-[#0F4C81]'
                                : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <Icon className="h-4 w-4 shrink-0" />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </nav>
            <div className="border-t border-slate-100 p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-semibold text-slate-900">{authUser.displayName}</span>
                <span className="rounded bg-sky-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0F4C81]">
                  {authUser.role}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                ออกจากระบบ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Top Bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs sm:px-6 print:hidden">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 lg:hidden"
              aria-label="เปิดเมนูนำทาง"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-baseline gap-2">
              <div className="truncate text-sm font-semibold text-slate-900">
                {runningSession ? runningSession.title : activeNavItem.label}
              </div>
              <span className="shrink-0 font-mono text-[11px] font-medium text-slate-400 tabular-nums">
                {APP_VERSION_TAG}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {!runningSession && authUser.role !== 'PARENT' && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setReminderMenuOpen((v) => !v)}
                  aria-label="การแจ้งเตือนกำหนดการสอบ"
                  className="relative inline-flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <Bell className="h-4 w-4" />
                  {reminderEvaluation.reminders.length > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 font-mono text-[10px] font-bold text-white">
                      {reminderEvaluation.reminders.length}
                    </span>
                  )}
                </button>

                {reminderMenuOpen && (
                  <div className="absolute right-0 top-12 z-40 w-[330px] max-w-[90vw] rounded-xl border border-slate-200 bg-white p-4 shadow-xl space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                      <div className="text-xs font-bold text-slate-900">
                        การแจ้งเตือนตารางสอบ (Reminders)
                      </div>
                      <button
                        type="button"
                        onClick={() => setReminderMenuOpen(false)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        aria-label="ปิดหน้าต่างแจ้งเตือน"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="space-y-2 text-xs">
                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                        <div className="font-semibold text-slate-900">
                          Daily Pretest ({db.dailyPretest.reminderTime} น.)
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-600">
                          {reminderEvaluation.dailyCompletedToday
                            ? `ทำครบแล้ววันนี้ · Streak ${db.dailyPretest.currentStreak} วัน`
                            : `ยังไม่ได้ทำวันนี้ · ชุดอุ่นเครื่อง ${db.dailyPretest.defaultCount || 6} ข้อ`}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setReminderMenuOpen(false);
                            handleNavigate('daily_pretest');
                          }}
                          className="mt-1.5 text-[11px] font-semibold text-[#0F4C81] hover:underline"
                        >
                          ไปหน้า Daily Pretest →
                        </button>
                      </div>

                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                        <div className="font-semibold text-slate-900">
                          นับถอยหลังวันสอบจริง (90-Day Planner)
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-600">
                          เหลืออีก{' '}
                          <span className="font-mono font-bold text-[#0F4C81]">
                            {reminderEvaluation.daysRemaining} วัน
                          </span>{' '}
                          (กำหนดสอบ {db.studyPlan.examDate})
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setReminderMenuOpen(false);
                            handleNavigate('study_planner');
                          }}
                          className="mt-1.5 text-[11px] font-semibold text-[#0F4C81] hover:underline"
                        >
                          เปิดปฏิทิน 90-Day Planner →
                        </button>
                      </div>
                    </div>

                    <div className="border-t border-slate-100 pt-2.5">
                      {browserNotifPerm === 'granted' ? (
                        <div className="text-[11px] font-medium text-emerald-700">
                          เปิด Push Notification บนอุปกรณ์นี้แล้ว
                        </div>
                      ) : browserNotifPerm === 'unsupported' ? (
                        <div className="text-[11px] text-slate-500">
                          เบราว์เซอร์นี้รองรับเฉพาะการแจ้งเตือนภายในแอป
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleRequestPushNotifications()}
                          className="inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63]"
                        >
                          <Bell className="h-3.5 w-3.5" />
                          เปิดรับ Push Notification บนอุปกรณ์นี้
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
            {!runningSession && authUser.role !== 'PARENT' && (
              <button
                type="button"
                onClick={() => handleStartQuickExam('exam', 'all', 25)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                เริ่มสอบทันที
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="ออกจากระบบ"
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 lg:hidden"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Active Viewport */}
        <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {!runningSession &&
            authUser.role !== 'PARENT' &&
            visibleInAppReminders.length > 0 && (
              <div className="mb-4 space-y-2">
                {visibleInAppReminders.map((rem) => (
                  <div
                    key={rem.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                      rem.severity === 'urgent'
                        ? 'border-amber-300 bg-amber-50 text-amber-950'
                        : 'border-sky-200 bg-sky-50/80 text-sky-950'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Bell
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          rem.severity === 'urgent' ? 'text-amber-600' : 'text-[#0F4C81]'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="font-bold">{rem.title}</div>
                        <div className="mt-0.5 opacity-90">{rem.body}</div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (rem.kind === 'daily_pretest') {
                            handleStartDailyPretest(db.dailyPretest.defaultCount || 6);
                          } else {
                            handleNavigate(rem.targetModule);
                          }
                        }}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-[#0F4C81] px-3 py-1 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
                      >
                        {rem.ctaLabel}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          dismissReminderToday(rem.id);
                          setDismissedRemindersVersion((v) => v + 1);
                        }}
                        className="rounded-lg p-1.5 opacity-70 hover:bg-black/5 hover:opacity-100"
                        aria-label="ซ่อนแจ้งเตือนนี้วันนี้"
                        title="ซ่อนสำหรับวันนี้"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

          {announcement && (
            <div className="mb-4 rounded-lg border border-sky-300 bg-sky-50 px-4 py-2.5 text-xs font-semibold text-sky-950">📣 {announcement}</div>
          )}
          {cloudSyncError && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
              <span>{cloudSyncError}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={retryingCloudSync}
                  onClick={() => {
                    setRetryingCloudSync(true);
                    void flushStudentStateToCloud().finally(() => setRetryingCloudSync(false));
                  }}
                  className="rounded-md bg-amber-700 px-2.5 py-1 font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                >
                  {retryingCloudSync ? 'กำลังซิงก์...' : 'ซิงก์ขึ้นคลาวด์อีกครั้ง'}
                </button>
                <button
                  type="button"
                  onClick={() => setCloudSyncError(null)}
                  className="font-semibold underline"
                >
                  ปิด
                </button>
              </div>
            </div>
          )}

          {examErrorBanner && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
              <span>{examErrorBanner}</span>
              <button
                type="button"
                onClick={() => setExamErrorBanner(null)}
                className="font-semibold underline"
              >
                ปิด
              </button>
            </div>
          )}

          {runningSession ? (
            <ExamRunner
              session={runningSession}
              questionMap={questionMap}
              isSubmitting={isSubmittingExam}
              onUpdateSession={handleUpdateSession}
              onSaveAnswer={handleSaveServerAnswer}
              onSkipQuestion={handleSkipServerQuestion}
              onMarkUnknown={handleMarkServerUnknown}
              onSyncProgress={handleSyncServerProgress}
              onCompleteSession={handleCompleteSession}
              onExitToHub={() => {
                setRunningSessionId(null);
                setCompletedPreviewSession(null);
                setActiveModule('exam_center');
              }}
            />
          ) : (
            <>
              {authUser.role === 'STUDENT' && (
                <GradeSelectModal
                  plan={gradePlan}
                  onDone={(p) => {
                    setGradePlan(p);
                    refreshDailyPretest();
                  }}
                />
              )}
              {authUser.role === 'STUDENT' && activeModule === 'dashboard' && (
                <GradeCountdownCard plan={gradePlan} />
              )}
              {authUser.role === 'STUDENT' && activeModule !== 'daily_pretest' && (
                <DailyPretestBanner
                  status={dailyPretestStatus}
                  onGoPretest={() => handleNavigate('daily_pretest')}
                />
              )}

              {dailyPretestBlocked &&
                dailyPretestStatus &&
                GATED_MODULES.includes(activeModule) && (
                  <DailyPretestLockedScreen
                    status={dailyPretestStatus}
                    onGoPretest={() => handleNavigate('daily_pretest')}
                    onUnlocked={refreshDailyPretest}
                  />
                )}

              {activeModule === 'dashboard' && isModuleAllowedForRole('dashboard', authUser.role) && (
                <DashboardView
                  db={db}
                  userId={authUser.id}
                  isAdminRole={isAdminRole}
                  onNavigate={handleNavigate}
                  onStartQuickExam={handleStartQuickExam}
                  onStartFilteredExam={(config) => handleStartConfiguredExam(config)}
                  onStartTargetedDrill={(title, ids) =>
                    handleStartTargetedByIds('weak_point', title, ids)
                  }
                  onResumeSession={handleResumeSession}
                  onSubmitInterruptedSession={(sess) => void handleSubmitInterruptedSession(sess)}
                  onUpdateProfile={handleUpdateProfile}
                />
              )}

              {activeModule === 'game_arena' && !dailyPretestBlocked && isModuleAllowedForRole('game_arena', authUser.role) && (
                <GameArenaView
                  userId={authUser.id}
                  studentName={db.profile.name}
                  currentGrade={normalizeGradeLevel(db.profile.grade)}
                />
              )}

              {activeModule === 'daily_pretest' && isModuleAllowedForRole('daily_pretest', authUser.role) && (
                <div className="space-y-6">
                  <DailyPretestRunner onStatusChange={refreshDailyPretest} />
                  {/* Passed today: hide the legacy Daily set so it does not
                      invite a redo or show a stale/conflicting set size */}
                  {!dailyPretestStatus?.passed && (
                    <DailyPretestView
                      db={db}
                      onUpdateDailyPretest={handleUpdateDailyPretest}
                      onStartDailyPretest={handleStartDailyPretest}
                    />
                  )}
                </div>
              )}

              {activeModule === 'study_planner' && isModuleAllowedForRole('study_planner', authUser.role) && (
                <StudyPlanner90View
                  db={db}
                  onUpdateStudyPlan={handleUpdateStudyPlan}
                  onStartDailyPretest={handleStartDailyPretest}
                  onStartTargetedIds={(mode, title, ids) =>
                    handleStartTargetedByIds(mode, title, ids)
                  }
                />
              )}

              {(activeModule === 'exam_center' ||
                activeModule === 'exam' ||
                activeModule === 'practice' ||
                activeModule === 'speed_training') &&
                !dailyPretestBlocked &&
                isModuleAllowedForRole(activeModule, authUser.role) && (
                  <ExamCenterView
                    key={activeModule}
                    db={db}
                    defaultMode={
                      activeModule === 'practice'
                        ? 'practice'
                        : activeModule === 'speed_training'
                          ? 'speed'
                          : 'exam'
                    }
                    onStartConfiguredExam={handleStartConfiguredExam}
                    onStartOfflinePractice={handleStartOfflinePractice}
                    onStartRemedialExam={(title, ids) =>
                      handleStartTargetedByIds('weak_point', title, ids)
                    }
                    onResumeSession={handleResumeSession}
                    onDeleteActiveSession={handleDeleteActiveSession}
                  />
                )}

              {activeModule === 'question_bank' && isModuleAllowedForRole('question_bank', authUser.role) && (
                <QuestionBankView
                  db={db}
                  canManageQuestions={isAdminRole}
                  canSyncCloud={Boolean(
                    isAdminRole && accessToken && apiVerification?.ok && db.cloud.spreadsheetId
                  )}
                  onSaveQuestion={handleSaveQuestion}
                  onToggleActive={handleToggleQuestionActive}
                  onQueueGeneratedBatch={handleQueueGeneratedBatch}
                  onApprovePending={handleApprovePendingQuestion}
                  onRejectPending={handleRejectPendingQuestion}
                  onApproveAllPending={handleApproveAllPending}
                  onIncrementalSheetsSync={handleIncrementalSheetsSync}
                />
              )}

              {activeModule === 'weak_point' && isModuleAllowedForRole('weak_point', authUser.role) && (
                <WeakPointView
                  db={db}
                  onStartTargetedDrill={(title, ids) =>
                    handleStartTargetedByIds('weak_point', title, ids)
                  }
                />
              )}

              {activeModule === 'wrong_book' && isModuleAllowedForRole('wrong_book', authUser.role) && (
                <WrongBookView
                  db={db}
                  questionMap={questionMap}
                  onToggleMastered={handleToggleMastered}
                  onMarkSelfUnderstood={handleMarkSelfUnderstood}
                  onSetErrorCause={handleSetWrongErrorCause}
                  onUpdateNote={handleUpdateWrongNote}
                  onStartWrongRetest={(ids) =>
                    handleStartTargetedByIds('wrong_book', `สอบซ่อมสมุดข้อที่ผิด (${ids.length} ข้อ)`, ids)
                  }
                />
              )}

              {activeModule === 'history' && isModuleAllowedForRole('history', authUser.role) && (
                <ExamHistoryView
                  db={db}
                  questionMap={questionMap}
                  onResumeSession={handleResumeSession}
                  onSubmitInterruptedSession={(sess) => void handleSubmitInterruptedSession(sess)}
                  onDeleteActiveSession={handleDeleteActiveSession}
                />
              )}

              {activeModule === 'smart_learning' && isModuleAllowedForRole('smart_learning', authUser.role) && (
                <SmartLearningView
                  db={db}
                  onStartSmartSession={(title, ids) =>
                    handleStartTargetedByIds('adaptive', title, ids)
                  }
                />
              )}

              {activeModule === 'school_targets' && (
                <SchoolTargetsView
                  db={db}
                  onUpdateTargetSchools={handleUpdateTargetSchools}
                />
              )}

              {activeModule === 'resources' && (
                <LearningResourcesView
                  db={db}
                  onImportQuestionsToReview={handleImportQuestionsToReview}
                />
              )}

              {activeModule === 'parent' && isModuleAllowedForRole('parent', authUser.role) && (
                <ParentDashboardView
                  db={db}
                  authUser={authUser}
                  onUpdateProfile={handleUpdateProfile}
                />
              )}

              {activeModule === 'admin' && isModuleAllowedForRole('admin', authUser.role) && (
                <AdminCenterView
                  db={db}
                  authUser={authUser}
                  googleUser={googleUser}
                  accessToken={accessToken}
                  scopeInspection={scopeInspection}
                  apiVerification={apiVerification}
                  isSigningIn={isSigningIn}
                  onGoogleSignIn={handleGoogleSignIn}
                  onGoogleReauthorize={handleGoogleReauthorize}
                  onTokenInvalidated={handleTokenInvalidated}
                  onGoogleSignOut={handleGoogleSignOut}
                  onUpdateCloudState={(nextCloud, logMsg) =>
                    setDb((prev) => ({
                      ...prev,
                      cloud: nextCloud,
                      logs: [
                        createLogEntry('SUCCESS', 'CloudProvision', 'SYNC_COMPLETE', logMsg),
                        ...prev.logs,
                      ].slice(0, 300),
                    }))
                  }
                  onCreateLocalBackup={handleCreateLocalBackup}
                  onAttachDriveBackupMeta={handleAttachDriveBackupMeta}
                  onRestoreBackup={handleRestoreBackup}
                  onRunWatchdog={handleRunWatchdog}
                  onUpdateAdminSecurity={handleUpdateAdminSecurity}
                  onQuestionsImported={() => void handleRefreshQuestionMetadata()}
                  onAddLog={appendLog}
                />
              )}

              {activeModule === 'account' && (
                <AccountSecurityView
                  user={authUser}
                  legacyLocalRecordSummary={legacyData?.summary ?? null}
                  legacyPayload={legacyData?.payload ?? null}
                  onUserUpdated={(next) => setAuthUser(next)}
                  onLoggedOut={() => void handleLogout()}
                  onLegacyClaimed={() => {
                    setLegacyData(null);
                    if (authUser) {
                      void hydrateUserWorkspace(authUser);
                    }
                  }}
                />
              )}
            </>
          )}
        </main>
      </div>

      <UnseenShortfallDialog
        open={Boolean(pendingShortfall)}
        proposal={pendingShortfall?.proposal ?? null}
        examTitle={pendingShortfall?.params.title ?? ''}
        isLoading={resolvingShortfall}
        onChooseUnseenOnly={() => void handleResolveShortfall('use_unseen_only')}
        onChooseIncludeRepeats={() => void handleResolveShortfall('include_review_repeats')}
        onCancel={() => setPendingShortfall(null)}
      />
    </div>
  );
}
