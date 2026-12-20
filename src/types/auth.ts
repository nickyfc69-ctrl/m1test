import {
  DailyPretestState,
  ExamSession,
  StudentProfile,
  StudyPlanState,
  TargetSchool,
  WrongAnswerEntry,
} from './exam';

export type UserRole = 'STUDENT' | 'PARENT' | 'ADMIN' | 'SUPER_ADMIN';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'PENDING_APPROVAL';

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: AccountStatus;
  authProvider: string;
  emailVerified: boolean;
  parentalConsentAccepted: boolean;
  parentalConsentAt: string | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  gradeLevel?: 'P4' | 'P5' | 'P6' | null;
}

export interface AuthSessionSummary {
  id: string;
  current?: boolean;
  rememberMe: boolean;
  expiresAt: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: string;
  lastSeenAt: string;
}

export interface BootstrapStatus {
  hasSuperAdmin: boolean;
  requiresBootstrapSecret: boolean;
  totalUsers: number;
}

export interface HistoryScopeInfo {
  loadedCount: number;
  hasMore: boolean;
  maxLoadedCap: number;
}

export interface ServerStudentState {
  ownerUserId: string;
  profile: StudentProfile;
  activeSessions: ExamSession[];
  history: ExamSession[];
  historyScope?: HistoryScopeInfo;
  wrongBook: Record<string, WrongAnswerEntry>;
  dailyPretest: Partial<DailyPretestState>;
  studyPlan: Partial<StudyPlanState>;
  targetSchools: TargetSchool[];
  legacyClaimedAt: string | null;
  updatedAt: string;
}

export interface LinkedChildSummary {
  linkId: string;
  linkedAt: string;
  studentId: string;
  username: string;
  displayName: string;
  lastLoginAt: string | null;
  profile: StudentProfile;
  history: ExamSession[];
  historyScope?: HistoryScopeInfo;
  activeSessions?: ExamSession[];
  dailyPretest: Partial<DailyPretestState>;
  studyPlan: Partial<StudyPlanState>;
  wrongBook: Record<string, WrongAnswerEntry>;
}

export interface StudentParentLinkInfo {
  id: string;
  parentId: string;
  parentName: string;
  parentEmail: string;
  linkedAt: string;
}

export interface AuditLogItem {
  id: string;
  timestamp: string;
  actor_user_id: string | null;
  actor_role: string | null;
  event_type: string;
  target_id: string | null;
  status: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
  ip_address: string | null;
  detail: string;
}

export interface CloudUserMetadataPayload {
  usersDirectory: Array<{
    userId: string;
    username: string;
    displayName: string;
    role: UserRole;
    status: AccountStatus;
    authProvider: string;
    emailVerified: boolean;
    createdAt: string;
    lastLoginAt: string | null;
  }>;
  linksDirectory: Array<{
    id: string;
    parent_id: string;
    student_id: string;
    status: string;
    linked_at: string;
    revoked_at: string | null;
  }>;
  studentRecordsIndex: Array<{
    owner_user_id: string;
    legacy_claimed_at: string | null;
    updated_at: string;
  }>;
  recentAuditForCloud: Array<{
    id: string;
    timestamp: string;
    actor_user_id: string | null;
    actor_role: string | null;
    event_type: string;
    status: string;
    detail: string;
  }>;
}

export interface AdminSecurityDashboardData {
  summary: {
    totalUsers: number;
    suspendedUsers: number;
    activeSessions: number;
    activeLinks: number;
    blockedEvents24h: number;
    roleCounts: Array<{ role: UserRole; count: number }>;
  };
  cloudSyncMetadata: CloudUserMetadataPayload;
}

export interface AdminParentLinkRecord {
  linkId: string;
  parentUid: string;
  parentName: string;
  parentEmail: string;
  studentUid: string;
  studentName: string;
  studentUsername: string;
  status: 'ACTIVE' | 'REVOKED';
  linkedAt: string;
  updatedAt: string;
}

export interface AdminStudentInsight {
  user: AuthUser;
  profile: StudentProfile;
  history: ExamSession[];
  activeSessionsCount: number;
  wrongBookCount: number;
  unmasteredWrongCount: number;
  dailyStreak: number;
  avgAccuracy: number;
  totalExams: number;
  weakSubjects: Array<{
    subject: string;
    accuracy: number;
    answered: number;
  }>;
  linkedParents: AdminParentLinkRecord[];
}
