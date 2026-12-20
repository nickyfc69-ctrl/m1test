import {
  AccountStatus,
  AdminParentLinkRecord,
  AdminSecurityDashboardData,
  AdminStudentInsight,
  AuditLogItem,
  AuthSessionSummary,
  AuthUser,
  BootstrapStatus,
  LinkedChildSummary,
  ServerStudentState,
  StudentParentLinkInfo,
  UserRole,
} from '../types/auth';
import { Question } from '../types/exam';
import {
  adminCreateUserWithPasswordFirestore,
  adminGetAuditLogsFirestore,
  adminGetSecuritySummaryFirestore,
  adminGetStudentInsightFirestore,
  adminListParentLinksFirestore,
  adminListUsersFirestore,
  adminSendUserPasswordResetFirestore,
  adminSetParentLinkStatusFirestore,
  adminSetUserRoleFirestore,
  adminSetUserStatusFirestore,
  adminUpdateUserDisplayNameFirestore,
  approveAdminQuestionFirestore,
  claimLegacyRecordsFirestore,
  claimOwnerSuperAdminBootstrapFirestore,
  createStudentInviteCodeFirestore,
  deleteMyAccountFirestore,
  superAdminDeleteUserAccountFirestore,
  exportMyAccountDataFirestore,
  generateStrongPassword,
  getBootstrapStatusFirestore,
  getCachedAuthUser,
  getMyPasswordProviderStatus,
  getParentChildrenFirestore,
  getSharedQuestionsFirestore,
  getStudentLinksFirestore,
  linkParentWithCodeFirestore,
  listCurrentFirebaseSessionSummary,
  loadStudentStateFirestore,
  loginEmailPasswordPersistent,
  logoutPersistent,
  queueAdminQuestionsFirestore,
  registerEmailPasswordPersistent,
  rejectAdminQuestionFirestore,
  reloadEmailVerificationStatusPersistent,
  resendVerificationEmailPersistent,
  revokeParentStudentLinkFirestore,
  runIdempotentSqliteToFirestoreMigration,
  saveStudentStateFirestore,
  sendPasswordResetPersistent,
  setOrChangeMyPasswordFirestore,
  signInGooglePersistent,
  subscribePersistentAuth,
  updateParentChildGoalsFirestore,
  MigrationRunResult,
  PersistentAuthResult,
} from './firestoreAuthStore';

export type { MigrationRunResult, PersistentAuthResult };

export class ApiError extends Error {
  status: number;
  retryAfterSec?: number;
  constructor(message: string, status = 400, retryAfterSec?: number) {
    super(message);
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

/* ==================== PERSISTENT FIREBASE AUTH & BOOTSTRAP ==================== */
export const subscribeAuthSession = subscribePersistentAuth;
export const getBootstrapStatus = (): Promise<BootstrapStatus> => getBootstrapStatusFirestore();
export const claimOwnerSuperAdminBootstrap = (): Promise<AuthUser> =>
  claimOwnerSuperAdminBootstrapFirestore();

export const signInWithGooglePersistent = signInGooglePersistent;
export const registerWithEmailPassword = registerEmailPasswordPersistent;
export const loginWithEmailPassword = loginEmailPasswordPersistent;
export const resendVerificationEmail = resendVerificationEmailPersistent;
export const reloadEmailVerificationStatus = reloadEmailVerificationStatusPersistent;
export const sendFirebasePasswordReset = sendPasswordResetPersistent;
export const getMyPasswordStatus = getMyPasswordProviderStatus;
export const setOrChangeMyPassword = setOrChangeMyPasswordFirestore;
export const generateSecurePassword = generateStrongPassword;

export const getCurrentSession = async (): Promise<{
  user: AuthUser;
  session: AuthSessionSummary | null;
}> => {
  const cached = getCachedAuthUser();
  if (!cached) throw new ApiError('Authentication required', 401);
  const sessions = listCurrentFirebaseSessionSummary();
  return { user: cached, session: sessions[0] ?? null };
};

export const logoutSession = async (): Promise<void> => {
  await logoutPersistent();
};

export const revokeAllSessions = async (): Promise<void> => {
  await logoutPersistent();
};

export const listMySessions = async (): Promise<{ sessions: AuthSessionSummary[] }> => ({
  sessions: listCurrentFirebaseSessionSummary(),
});

export const requestEmailVerification = async (): Promise<{
  alreadyVerified?: boolean;
  emailVerificationToken?: string;
  expiresAt?: string;
  deliveryMode?: string;
}> => {
  await resendVerificationEmailPersistent();
  return { deliveryMode: 'firebase_email_link' };
};

export const verifyEmailToken = async (_token: string): Promise<{ ok: boolean }> => {
  const res = await reloadEmailVerificationStatusPersistent();
  if (!res.user) {
    throw new ApiError('กรุณากดลิงก์ยืนยันในกล่องจดหมายอีเมลของคุณก่อน แล้วลองกดตรวจสอบอีกครั้ง', 400);
  }
  return { ok: true };
};

/* ==================== STUDENT STATE & LEGACY CLAIM ==================== */
export const loadStudentState = (): Promise<ServerStudentState> => loadStudentStateFirestore();

export const saveStudentState = (payload: {
  profile: unknown;
  activeSessions: unknown[];
  history: unknown[];
  wrongBook: Record<string, unknown>;
  dailyPretest: unknown;
  studyPlan: unknown;
  targetSchools: unknown[];
}): Promise<{ ok: boolean; ownerUserId: string; updatedAt: string }> =>
  saveStudentStateFirestore(payload);

export const claimLegacyRecords = (payload: {
  ownershipConfirmed: true;
  history: unknown[];
  wrongBook: Record<string, unknown>;
}) => claimLegacyRecordsFirestore(payload);

/* ==================== PARENT-STUDENT LINKING ==================== */
export const createStudentInviteCode = () => createStudentInviteCodeFirestore();
export const getStudentLinks = (): Promise<{ links: StudentParentLinkInfo[] }> =>
  getStudentLinksFirestore();
export const linkParentWithCode = (code: string) => linkParentWithCodeFirestore(code);
export const getParentChildren = (): Promise<{ children: LinkedChildSummary[] }> =>
  getParentChildrenFirestore();
export const updateParentChildGoals = (
  studentId: string,
  payload: { targetSchool?: string; dailyGoalQuestions?: number; examDate?: string }
) => updateParentChildGoalsFirestore(studentId, payload);
export const revokeParentStudentLink = (linkId: string) =>
  revokeParentStudentLinkFirestore(linkId);

/* ==================== SHARED QUESTIONS & ADMIN ==================== */
export const getSharedQuestions = (): Promise<{ approved: Question[]; pending: Question[] }> =>
  getSharedQuestionsFirestore();
export const queueAdminQuestions = (questions: Question[]) =>
  queueAdminQuestionsFirestore(questions);
export const approveAdminQuestion = (questionId: string) =>
  approveAdminQuestionFirestore(questionId);
export const rejectAdminQuestion = (questionId: string) =>
  rejectAdminQuestionFirestore(questionId);

export const adminListUsers = (): Promise<{ users: AuthUser[] }> => adminListUsersFirestore();
export const adminSetUserStatus = (userId: string, status: AccountStatus) =>
  adminSetUserStatusFirestore(userId, status);
export const adminSetUserRole = (userId: string, role: UserRole) =>
  adminSetUserRoleFirestore(userId, role);
export const adminUpdateUserDisplayName = (userId: string, displayName: string) =>
  adminUpdateUserDisplayNameFirestore(userId, displayName);
export const adminSendUserPasswordReset = (userId: string) =>
  adminSendUserPasswordResetFirestore(userId);
export const adminCreateUserWithPassword = (payload: {
  username: string;
  email: string;
  displayName: string;
  password: string;
  role: 'STUDENT' | 'PARENT' | 'ADMIN';
}) => adminCreateUserWithPasswordFirestore(payload);
export const adminGetStudentInsight = (studentId: string): Promise<AdminStudentInsight> =>
  adminGetStudentInsightFirestore(studentId);
export const adminListParentLinks = (): Promise<{ links: AdminParentLinkRecord[] }> =>
  adminListParentLinksFirestore();
export const adminSetParentLinkStatus = (linkId: string, status: 'ACTIVE' | 'REVOKED') =>
  adminSetParentLinkStatusFirestore(linkId, status);
export const superAdminDeleteUserAccount = (userId: string) =>
  superAdminDeleteUserAccountFirestore(userId);
export const adminGetAuditLogs = (): Promise<{ logs: AuditLogItem[] }> =>
  adminGetAuditLogsFirestore();
export const adminGetSecuritySummary = (): Promise<AdminSecurityDashboardData> =>
  adminGetSecuritySummaryFirestore();

/* ==================== DATA PROTECTION (PDPA EXPORT & DELETION) ==================== */
export const exportMyAccountData = (): Promise<Record<string, unknown>> =>
  exportMyAccountDataFirestore();
export const deleteMyAccount = (payload: { password?: string; confirmPhrase?: string }) =>
  deleteMyAccountFirestore(payload);

/* ==================== IDEMPOTENT SQLITE → FIRESTORE MIGRATION ==================== */
export const runSqliteToFirestoreMigration = (): Promise<MigrationRunResult> =>
  runIdempotentSqliteToFirestoreMigration();
