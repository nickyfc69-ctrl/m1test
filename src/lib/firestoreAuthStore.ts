import { deleteApp, initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  User as FirebaseUser,
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
  inMemoryPersistence,
  linkWithCredential,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  EmailAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
} from 'firebase/auth';
import {
  DocumentData,
  FieldValue,
  QueryDocumentSnapshot,
  Timestamp,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  addDaysToYmd,
  getBangkokDateKey,
  normalizeCalendarDateYmd,
} from './dateUtils';
import {
  HistoryScopeMetadata,
  clearExamHistorySyncQueues,
  fetchPaginatedExamHistory,
  runSerializedForUser,
  syncExamHistoryItemsIdempotent,
} from './examHistorySync';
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
import { ExamSession, Question, StudentProfile, WrongAnswerEntry } from '../types/exam';
import {
  DEPLOYMENT_OWNER_EMAIL,
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  OperationType,
  firebaseAuth,
  firebaseClientConfig,
  firestoreDb,
  handleFirestoreError,
} from './firebaseClient';
import {
  recordFirestoreDelete,
  recordFirestoreRead,
  recordFirestoreWrite,
} from './firestoreUsage';
import {
  buildStudentStateCore,
  legacyExtraKeys,
  stripEconomyProfile,
} from './studentStatePayload';

const PENDING_SIGNUP_META_KEY = 'smart_m1_pending_signup_meta_v302';

interface PendingSignupMeta {
  username: string;
  displayName: string;
  role: 'STUDENT' | 'PARENT';
  parentalConsentAccepted: boolean;
  gradeLevel?: 'P4' | 'P5' | 'P6';
}

const GRADE_LABEL: Record<string, string> = { P4: 'ป.4', P5: 'ป.5', P6: 'ป.6' };

export interface PersistentAuthResult {
  user: AuthUser | null;
  requiresEmailVerification?: boolean;
  requiresAdminApproval?: boolean;
  needsOwnerBootstrap?: boolean;
  firebaseEmail?: string | null;
  message?: string;
}

export interface SqliteMigrationSnapshot {
  source: string;
  exportedAt: string;
  checksum: string;
  counts: {
    users: number;
    studentStates: number;
    parentLinks: number;
    auditLogs: number;
  };
  users: Array<{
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
    requiresPasswordReset: boolean;
  }>;
  studentStates: Array<{
    ownerUserId: string;
    profile: Record<string, unknown>;
    activeSessions: unknown[];
    history: ExamSession[];
    wrongBook: Record<string, unknown>;
    dailyPretest: Record<string, unknown>;
    studyPlan: Record<string, unknown>;
    targetSchools: unknown[];
    legacyClaimedAt: string | null;
  }>;
  parentLinks: Array<{
    id: string;
    parentId: string;
    studentId: string;
    status: string;
    linkedAt: string;
  }>;
}

export interface MigrationRunResult {
  ok: boolean;
  backupDocId: string;
  sourceChecksum: string;
  migratedUsers: number;
  skippedExistingUsers: number;
  migratedStates: number;
  migratedExamHistory: number;
  passwordResetRequiredUsers: string[];
  message: string;
}

// In-memory cache to minimize Firestore reads across navigation
let cachedCurrentUser: AuthUser | null = null;
let cachedSharedQuestions: {
  fetchedAt: number;
  forAdmin: boolean;
  approved: Question[];
  pending: Question[];
} | null = null;
const syncedExamHistoryIdsByUser = new Map<string, Set<string>>();
const inFlightExamHistoryIdsByUser = new Map<string, Set<string>>();
const lastStudentStateHashByUser = new Map<string, string>();

// Client-side rate limit guard (complements Firebase Auth built-in abuse protection)
const loginAttemptTimestamps: number[] = [];

function checkClientLoginRateLimit(): void {
  const now = Date.now();
  while (loginAttemptTimestamps.length > 0 && now - loginAttemptTimestamps[0] > 10 * 60 * 1000) {
    loginAttemptTimestamps.shift();
  }
  if (loginAttemptTimestamps.length >= 10) {
    throw new Error('พยายามเข้าสู่ระบบผิดพลาดบ่อยเกินกำหนด กรุณารอสักครู่แล้วลองใหม่อีกครั้ง');
  }
}

function recordFailedLoginAttempt(): void {
  loginAttemptTimestamps.push(Date.now());
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function stripUndefined<T>(value: T): T {
  if (value === undefined) return null as unknown as T;
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Timestamp || value instanceof FieldValue || value instanceof Date) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (!isPlainObject(value)) {
    return value;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (v !== undefined) {
      out[k] = stripUndefined(v);
    }
  }
  return out as T;
}

function toIsoString(val: unknown, fallback = new Date().toISOString()): string {
  if (!val) return fallback;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return fallback;
}

function sanitizeUsername(raw: string, fallbackUid: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '')
    .slice(0, 32);
  if (cleaned.length >= 3) return cleaned;
  return `user_${fallbackUid.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10)}`;
}

function sanitizeDocId(raw: string, prefix = 'id'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length > 0 ? cleaned : `${prefix}_${Date.now()}`;
}

async function sha256HexBrowser(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomInviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 8; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
    if (i === 3) out += '-';
  }
  return out;
}

function mapFirebaseError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password') || raw.includes('auth/user-not-found')) {
    return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'อีเมลนี้ถูกสมัครใช้งานแล้ว กรุณาเข้าสู่ระบบหรือใช้ฟังก์ชันรีเซ็ตรหัสผ่าน';
  }
  if (raw.includes('auth/weak-password')) {
    return 'รหัสผ่านสั้นเกินไป กรุณาตั้งอย่างน้อย 6 ตัวอักษร';
  }
  if (raw.includes('auth/too-many-requests')) {
    return 'มีการส่งคำขอถี่เกินกำหนด กรุณารอสักครู่แล้วลองใหม่อีกครั้ง';
  }
  if (raw.includes('auth/popup-closed-by-user') || raw.includes('auth/cancelled-popup-request')) {
    return 'ยกเลิกหน้าต่างเข้าสู่ระบบ Google แล้ว';
  }
  if (raw.includes('auth/operation-not-allowed')) {
    return 'ผู้ดูแลระบบยังไม่ได้เปิดใช้งาน Email/Password Sign-In ใน Firebase Console (Authentication → Sign-in method) — สามารถใช้ปุ่ม Sign in with Google ได้ทันที';
  }
  if (raw.includes('auth/network-request-failed')) {
    return 'ไม่สามารถเชื่อมต่อเครือข่าย Firebase ได้ กรุณาตรวจสอบอินเทอร์เน็ต';
  }
  if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
    return 'ไม่มีสิทธิ์เข้าถึงข้อมูลส่วนนี้ (Firestore Security Rules ตรวจสอบสิทธิ์แล้วปฏิเสธคำขอ)';
  }
  return raw;
}

function mapDocToAuthUser(id: string, data: Record<string, unknown>): AuthUser {
  return {
    id,
    username: String(data.username || sanitizeUsername(String(data.email || ''), id)),
    email: String(data.email || ''),
    displayName: String(data.displayName || data.username || 'ผู้ใช้'),
    role: (data.role as UserRole) || 'STUDENT',
    status: (data.status as AccountStatus) || 'ACTIVE',
    authProvider: String(data.authProvider || 'google'),
    emailVerified: Boolean(data.emailVerified),
    parentalConsentAccepted: Boolean(data.parentalConsentAccepted),
    parentalConsentAt:
      typeof data.parentalConsentAt === 'string' ? data.parentalConsentAt : null,
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
    lastLoginAt: data.lastLoginAt ? toIsoString(data.lastLoginAt) : null,
    gradeLevel: data.gradeLevel === 'P4' || data.gradeLevel === 'P5' || data.gradeLevel === 'P6' ? data.gradeLevel : null,
  };
}

function buildDefaultStudentStateDoc(uid: string, displayName: string, gradeLevel?: string) {
  const todayBkk = getBangkokDateKey();
  return {
    ownerUid: uid,
    profile: {
      name: displayName.slice(0, 80) || 'นักเรียน ป.6',
      grade: GRADE_LABEL[gradeLevel ?? ''] ?? 'ป.6',
      targetSchool: 'โรงเรียนเตรียมอุดมศึกษาพัฒนาการ / ห้องเรียนพิเศษ Gifted',
      dailyGoalQuestions: 15,
    },
    activeSessions: [],
    wrongBook: {},
    dailyPretest: {
      defaultCount: 6,
      reminderEnabled: true,
      reminderTime: '18:00',
      currentStreak: 0,
      longestStreak: 0,
      lastCompletedDate: null,
      records: [],
    },
    studyPlan: {
      startDate: todayBkk,
      examDate: addDaysToYmd(todayBkk, 90),
      baseDailyQuestions: 20,
      autoAdjustWorkload: true,
      completedMilestones: [],
    },
    targetSchools: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

async function writeAuditLogSafe(params: {
  actorUid: string;
  actorRole: string;
  eventType: string;
  targetId?: string;
  status: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
  detail: string;
}): Promise<void> {
  try {
    const logId = sanitizeDocId(`log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    const payload: Record<string, unknown> = {
      id: logId,
      actorUid: params.actorUid,
      actorRole: params.actorRole.slice(0, 32),
      eventType: params.eventType.slice(0, 64),
      status: params.status,
      detail: params.detail.slice(0, 500),
      createdAt: serverTimestamp(),
    };
    if (params.targetId) {
      payload.targetId = params.targetId.slice(0, 128);
    }
    await setDoc(doc(firestoreDb, 'audit_logs', logId), payload);
    recordFirestoreWrite(1);
  } catch {
    // Audit write is best-effort so auth UX never deadlocks if offline
  }
}

function savePendingSignupMeta(meta: PendingSignupMeta): void {
  try {
    sessionStorage.setItem(PENDING_SIGNUP_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore
  }
}

function readPendingSignupMeta(): PendingSignupMeta | null {
  try {
    const raw = sessionStorage.getItem(PENDING_SIGNUP_META_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PendingSignupMeta;
  } catch {
    return null;
  }
}

function clearPendingSignupMeta(): void {
  try {
    sessionStorage.removeItem(PENDING_SIGNUP_META_KEY);
  } catch {
    // ignore
  }
}

export function isDeploymentOwnerUser(fbUser: FirebaseUser | null): boolean {
  if (!fbUser) return false;
  return (
    fbUser.emailVerified === true &&
    (fbUser.email || '').trim().toLowerCase() === DEPLOYMENT_OWNER_EMAIL.toLowerCase()
  );
}

export function getCachedAuthUser(): AuthUser | null {
  return cachedCurrentUser;
}

export function clearFirestoreClientCaches(): void {
  cachedCurrentUser = null;
  cachedSharedQuestions = null;
  syncedExamHistoryIdsByUser.clear();
  inFlightExamHistoryIdsByUser.clear();
  lastStudentStateHashByUser.clear();
  clearExamHistorySyncQueues();
}

/* ==================== BOOTSTRAP STATUS ==================== */

export async function getBootstrapStatusFirestore(): Promise<BootstrapStatus> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) {
    // Before sign-in, never expose system configuration to unauthenticated requests
    return {
      hasSuperAdmin: true,
      requiresBootstrapSecret: false,
      totalUsers: 0,
    };
  }
  try {
    const snap = await getDoc(doc(firestoreDb, 'system_config', 'bootstrap'));
    recordFirestoreRead(1);
    return {
      hasSuperAdmin: snap.exists() && Boolean(snap.data()?.initialized),
      requiresBootstrapSecret: false,
      totalUsers: 0,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'system_config/bootstrap');
  }
}

/* ==================== USER PROFILE RESOLUTION & BOOTSTRAP ==================== */

/**
 * Resolves the signed-in Firebase Auth user against Cloud Firestore `/users/{uid}` and `/admins/{uid}`.
 * - Enforces email verification before creating Firestore documents.
 * - Enforces SUSPENDED status check (immediately signs out suspended users).
 * - Checks if verified deployment owner can claim one-time SUPER_ADMIN bootstrap.
 */
export async function resolveFirebaseUserProfile(
  fbUser: FirebaseUser,
  signupDefaults?: {
    username?: string;
    displayName?: string;
    role?: 'STUDENT' | 'PARENT';
    parentalConsentAccepted?: boolean;
    authProvider?: 'google' | 'password';
    autoClaimOwnerBootstrap?: boolean;
    gradeLevel?: 'P4' | 'P5' | 'P6';
  }
): Promise<PersistentAuthResult> {
  const uid = fbUser.uid;
  const userRef = doc(firestoreDb, 'users', uid);
  let userSnap;
  try {
    userSnap = await getDoc(userRef);
    recordFirestoreRead(1);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }

  if (userSnap.exists()) {
    const data = userSnap.data() as Record<string, unknown>;
    const mapped = mapDocToAuthUser(uid, data);

    if (mapped.status === 'SUSPENDED') {
      await signOut(firebaseAuth);
      clearFirestoreClientCaches();
      throw new Error('บัญชีนี้ถูกระงับการใช้งานโดยผู้ดูแลระบบ กรุณาติดต่อผู้ดูแลระบบ');
    }

    // Handle PENDING_APPROVAL accounts:
    // - If user verified their email -> auto-activate immediately (Tier 3A rule)
    // - Otherwise wait for either email verification OR Admin approval in Admin Center
    if (mapped.status === 'PENDING_APPROVAL') {
      if (fbUser.emailVerified) {
        try {
          await updateDoc(userRef, {
            status: 'ACTIVE',
            displayName: (fbUser.displayName || mapped.displayName).slice(0, 80),
            emailVerified: true,
            lastLoginAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          recordFirestoreWrite(1);
          mapped.status = 'ACTIVE';
          mapped.emailVerified = true;
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
        }
      } else {
        cachedCurrentUser = null;
        return {
          user: null,
          requiresEmailVerification: true,
          requiresAdminApproval: true,
          firebaseEmail: fbUser.email,
          message:
            'บัญชีนี้อยู่ในสถานะรออนุมัติ — สามารถกดลิงก์ยืนยันในอีเมลเพื่อเข้าใช้งานทันที หรือแจ้งผู้ดูแลระบบ (ADMIN) กดอนุมัติในหน้า Admin Center',
        };
      }
    }

    // Check if trusted /admins/{uid} exists and is authoritative
    try {
      const adminSnap = await getDoc(doc(firestoreDb, 'admins', uid));
      recordFirestoreRead(1);
      if (adminSnap.exists()) {
        const adminData = adminSnap.data() as Record<string, unknown>;
        if (adminData.status === 'SUSPENDED') {
          await signOut(firebaseAuth);
          clearFirestoreClientCaches();
          throw new Error('สิทธิ์ผู้ดูแลระบบของบัญชีนี้ถูกระงับชั่วคราว');
        }
        if (adminData.role === 'SUPER_ADMIN' || adminData.role === 'ADMIN') {
          if (!fbUser.emailVerified) {
            cachedCurrentUser = null;
            return {
              user: null,
              requiresEmailVerification: true,
              firebaseEmail: fbUser.email,
              message: 'บัญชีผู้ดูแลระบบ (ADMIN/SUPER_ADMIN) ต้องยืนยันอีเมลก่อนเข้าใช้งาน',
            };
          }
          mapped.role = adminData.role;
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('ถูกระงับ')) throw err;
    }

    if ((mapped.role === 'ADMIN' || mapped.role === 'SUPER_ADMIN') && !fbUser.emailVerified) {
      cachedCurrentUser = null;
      return {
        user: null,
        requiresEmailVerification: true,
        firebaseEmail: fbUser.email,
        message: 'บัญชีผู้ดูแลระบบ (ADMIN/SUPER_ADMIN) ต้องยืนยันอีเมลก่อนเข้าใช้งาน',
      };
    }

    // Update lastLoginAt (single lightweight write)
    try {
      await updateDoc(userRef, {
        displayName: (fbUser.displayName || mapped.displayName).slice(0, 80),
        emailVerified: Boolean(fbUser.emailVerified),
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      recordFirestoreWrite(1);
    } catch {
      // ignore non-critical timestamp update error
    }

    cachedCurrentUser = {
      ...mapped,
      emailVerified: Boolean(fbUser.emailVerified),
      lastLoginAt: new Date().toISOString(),
    };
    clearPendingSignupMeta();
    return { user: cachedCurrentUser };
  }

  // Account does not yet exist in /users/{uid}.
  // Check if verified Deployment Owner and bootstrap is NOT yet locked!
  if (isDeploymentOwnerUser(fbUser)) {
    const bootSnap = await getDoc(doc(firestoreDb, 'system_config', 'bootstrap'));
    recordFirestoreRead(1);
    if (!bootSnap.exists()) {
      if (signupDefaults?.autoClaimOwnerBootstrap) {
        const superUser = await claimOwnerSuperAdminBootstrapFirestore(fbUser);
        return { user: superUser };
      }
      return {
        user: null,
        needsOwnerBootstrap: true,
        firebaseEmail: fbUser.email,
        message: 'ตรวจพบเจ้าของระบบที่ยืนยันตัวตนแล้ว (nickyfc69@gmail.com) พร้อมตั้งค่า SUPER_ADMIN คนแรกอย่างปลอดภัย',
      };
    }
  }

  // Standard new STUDENT or PARENT provisioning (NEVER ADMIN/SUPER_ADMIN!)
  const pending = readPendingSignupMeta();
  const safeRole: 'STUDENT' | 'PARENT' =
    signupDefaults?.role === 'PARENT' || pending?.role === 'PARENT' ? 'PARENT' : 'STUDENT';
  const email = (fbUser.email || `${uid}@users.local`).trim().toLowerCase();
  const displayName = (
    signupDefaults?.displayName ||
    pending?.displayName ||
    fbUser.displayName ||
    email.split('@')[0] ||
    'นักเรียน'
  ).slice(0, 80);
  const username = sanitizeUsername(
    signupDefaults?.username || pending?.username || email.split('@')[0] || uid,
    uid
  );
  const gradeLevel =
    safeRole === 'STUDENT' ? signupDefaults?.gradeLevel ?? pending?.gradeLevel : undefined;
  const providerId = fbUser.providerData.some((p) => p.providerId === 'google.com')
    ? 'google'
    : signupDefaults?.authProvider || 'password';
  const nowIso = new Date().toISOString();

  // Unverified email/password signup -> create PENDING_APPROVAL profile so Admin can approve directly!
  if (!fbUser.emailVerified) {
    const pendingUserDoc = {
      uid,
      username,
      email,
      displayName,
      role: safeRole,
      status: 'PENDING_APPROVAL',
      authProvider: providerId,
      emailVerified: false,
      parentalConsentAccepted: true,
      parentalConsentAt: nowIso,
      ...(gradeLevel ? { gradeLevel } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
    };
    try {
      await setDoc(userRef, pendingUserDoc);
      recordFirestoreWrite(1);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
    }
    clearPendingSignupMeta();
    cachedCurrentUser = null;
    return {
      user: null,
      requiresEmailVerification: true,
      requiresAdminApproval: true,
      firebaseEmail: fbUser.email,
      message:
        'สร้างบัญชีสำเร็จแล้ว (สถานะ: รออนุมัติ) — สามารถคลิกลิงก์ยืนยันในอีเมล หรือแจ้งผู้ดูแลระบบ (ADMIN) กดอนุมัติในหน้า Admin Center ได้ทันที',
    };
  }

  // Verified signup (Google Sign-In or verified email) -> ACTIVE immediately
  const batch = writeBatch(firestoreDb);
  const newUserDoc = {
    uid,
    username,
    email,
    displayName,
    role: safeRole,
    status: 'ACTIVE',
    authProvider: providerId,
    emailVerified: true,
    parentalConsentAccepted: true,
    parentalConsentAt: nowIso,
    ...(gradeLevel ? { gradeLevel } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastLoginAt: serverTimestamp(),
  };
  batch.set(userRef, newUserDoc);
  batch.set(
    doc(firestoreDb, 'student_states', uid),
    buildDefaultStudentStateDoc(uid, displayName, gradeLevel)
  );

  try {
    await batch.commit();
    recordFirestoreWrite(2, true);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }

  clearPendingSignupMeta();
  await writeAuditLogSafe({
    actorUid: uid,
    actorRole: safeRole,
    eventType: 'USER_REGISTERED',
    targetId: uid,
    status: 'SUCCESS',
    detail: `New ${safeRole} account provisioned via ${providerId} (${username})`,
  });

  const created: AuthUser = {
    id: uid,
    username,
    email,
    displayName,
    role: safeRole,
    status: 'ACTIVE',
    authProvider: providerId,
    emailVerified: true,
    parentalConsentAccepted: true,
    parentalConsentAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastLoginAt: nowIso,
  };
  cachedCurrentUser = created;
  return { user: created };
}

/**
 * Atomic, one-time, verified Deployment Owner SUPER_ADMIN provisioning.
 * Enforced server-side by deployed firestore.rules:
 *  - Requires request.auth.token.email == 'nickyfc69@gmail.com' && email_verified == true
 *  - Requires !exists(/system_config/bootstrap)
 *  - Atomically locks /system_config/bootstrap, creates /admins/{uid}, /users/{uid}, /student_states/{uid}
 *  - Permanently disables initial provisioning after completion
 */
export async function claimOwnerSuperAdminBootstrapFirestore(
  fbUserParam?: FirebaseUser | null
): Promise<AuthUser> {
  const fbUser = fbUserParam ?? firebaseAuth.currentUser;
  if (!fbUser) {
    throw new Error('กรุณาเข้าสู่ระบบด้วยบัญชี Google ของเจ้าของระบบก่อน');
  }
  if (!isDeploymentOwnerUser(fbUser)) {
    throw new Error(
      `อนุญาตเฉพาะบัญชีเจ้าของระบบที่ยืนยันอีเมลแล้วเท่านั้น (${DEPLOYMENT_OWNER_EMAIL})`
    );
  }

  const uid = fbUser.uid;
  const email = (fbUser.email || DEPLOYMENT_OWNER_EMAIL).trim().toLowerCase();
  const displayName = (fbUser.displayName || 'Super Admin').slice(0, 80);
  const username = sanitizeUsername(email.split('@')[0] || 'superadmin', uid);
  const nowIso = new Date().toISOString();

  const batch = writeBatch(firestoreDb);
  batch.set(doc(firestoreDb, 'system_config', 'bootstrap'), {
    initialized: true,
    superAdminUid: uid,
    lockedAt: serverTimestamp(),
  });
  batch.set(doc(firestoreDb, 'admins', uid), {
    uid,
    role: 'SUPER_ADMIN',
    status: 'ACTIVE',
    grantedBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(firestoreDb, 'users', uid), {
    uid,
    username,
    email,
    displayName,
    role: 'SUPER_ADMIN',
    status: 'ACTIVE',
    authProvider: 'google',
    emailVerified: true,
    parentalConsentAccepted: true,
    parentalConsentAt: nowIso,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastLoginAt: serverTimestamp(),
  });
  batch.set(doc(firestoreDb, 'student_states', uid), buildDefaultStudentStateDoc(uid, displayName));

  try {
    await batch.commit();
    recordFirestoreWrite(4, true);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'system_config/bootstrap');
  }

  await writeAuditLogSafe({
    actorUid: uid,
    actorRole: 'SUPER_ADMIN',
    eventType: 'SUPER_ADMIN_BOOTSTRAPPED',
    targetId: uid,
    status: 'SUCCESS',
    detail: `First SUPER_ADMIN provisioned via verified Google Owner (${email}) — bootstrap permanently locked`,
  });

  const user: AuthUser = {
    id: uid,
    username,
    email,
    displayName,
    role: 'SUPER_ADMIN',
    status: 'ACTIVE',
    authProvider: 'google',
    emailVerified: true,
    parentalConsentAccepted: true,
    parentalConsentAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastLoginAt: nowIso,
  };
  cachedCurrentUser = user;
  return user;
}

/* ==================== AUTH ACTIONS (GOOGLE & EMAIL/PASSWORD) ==================== */

export function subscribePersistentAuth(
  onReady: (result: PersistentAuthResult) => void
): () => void {
  return onAuthStateChanged(firebaseAuth, async (fbUser) => {
    if (!fbUser) {
      clearFirestoreClientCaches();
      onReady({ user: null });
      return;
    }
    try {
      const resolved = await resolveFirebaseUserProfile(fbUser);
      onReady(resolved);
    } catch (err) {
      clearFirestoreClientCaches();
      onReady({
        user: null,
        message: mapFirebaseError(err),
      });
    }
  });
}

/**
 * Basic identity Google Sign-In for Students, Parents, and Owner Admin.
 * STRICTLY requests basic identity only (ZERO Drive or Sheets scopes!).
 */
export async function signInGooglePersistent(options: {
  role?: 'STUDENT' | 'PARENT';
  rememberMe?: boolean;
  parentalConsentAccepted?: boolean;
  autoClaimOwnerBootstrap?: boolean;
  gradeLevel?: 'P4' | 'P5' | 'P6';
}): Promise<PersistentAuthResult> {
  if (options.role === 'STUDENT' && options.gradeLevel) {
    savePendingSignupMeta({
      username: '',
      displayName: '',
      role: 'STUDENT',
      parentalConsentAccepted: true,
      gradeLevel: options.gradeLevel,
    });
  }
  try {
    await setPersistence(
      firebaseAuth,
      options.rememberMe === false ? browserSessionPersistence : browserLocalPersistence
    );
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(firebaseAuth, provider);
    return await resolveFirebaseUserProfile(cred.user, {
      role: options.role ?? 'STUDENT',
      parentalConsentAccepted: options.parentalConsentAccepted ?? true,
      authProvider: 'google',
      autoClaimOwnerBootstrap: options.autoClaimOwnerBootstrap,
      gradeLevel: options.gradeLevel,
    });
  } catch (err) {
    throw new Error(mapFirebaseError(err));
  }
}

export async function registerEmailPasswordPersistent(payload: {
  username: string;
  email: string;
  displayName: string;
  password: string;
  role: 'STUDENT' | 'PARENT';
  parentalConsentAccepted: boolean;
  gradeLevel?: 'P4' | 'P5' | 'P6';
}): Promise<PersistentAuthResult> {
  if (payload.role === 'STUDENT' && !payload.gradeLevel) {
    throw new Error('กรุณาเลือกระดับชั้น ป.4 ป.5 หรือ ป.6 ก่อนสมัครบัญชีนักเรียน');
  }
  if (payload.role === 'STUDENT' && !payload.parentalConsentAccepted) {
    throw new Error('กรุณายืนยันความยินยอมจากผู้ปกครอง (Parental Consent) ก่อนสมัครบัญชีนักเรียน');
  }
  if (payload.password.trim().length === 0 || payload.password.length < 6) {
    throw new Error('รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร');
  }
  if (payload.password.length > 128) {
    throw new Error('รหัสผ่านต้องไม่เกิน 128 ตัวอักษร');
  }

  savePendingSignupMeta({
    username: payload.username,
    displayName: payload.displayName || payload.username,
    role: payload.role,
    parentalConsentAccepted: true,
    gradeLevel: payload.gradeLevel,
  });

  try {
    await setPersistence(firebaseAuth, browserLocalPersistence);
    const cred = await createUserWithEmailAndPassword(
      firebaseAuth,
      payload.email.trim().toLowerCase(),
      payload.password
    );
    if (payload.displayName.trim()) {
      await updateProfile(cred.user, { displayName: payload.displayName.trim().slice(0, 80) });
    }
    try {
      await sendEmailVerification(cred.user);
    } catch {
      // Non-fatal: user can still be approved directly by ADMIN in Admin Center
    }
    // Immediately provision PENDING_APPROVAL profile in Firestore so Admin sees & can approve right away
    return await resolveFirebaseUserProfile(cred.user, {
      username: payload.username,
      displayName: payload.displayName || payload.username,
      role: payload.role,
      parentalConsentAccepted: true,
      authProvider: 'password',
      gradeLevel: payload.gradeLevel,
    });
  } catch (err) {
    clearPendingSignupMeta();
    throw new Error(mapFirebaseError(err));
  }
}

export async function loginEmailPasswordPersistent(payload: {
  identifier: string;
  password: string;
  rememberMe: boolean;
}): Promise<PersistentAuthResult> {
  checkClientLoginRateLimit();
  const email = payload.identifier.trim().toLowerCase();
  if (!email.includes('@')) {
    throw new Error('กรุณากรอกอีเมลที่ใช้สมัครสมาชิก (เช่น student@example.com) หรือใช้ปุ่ม Sign in with Google');
  }
  try {
    await setPersistence(
      firebaseAuth,
      payload.rememberMe ? browserLocalPersistence : browserSessionPersistence
    );
    const cred = await signInWithEmailAndPassword(firebaseAuth, email, payload.password);
    return await resolveFirebaseUserProfile(cred.user, { authProvider: 'password' });
  } catch (err) {
    recordFailedLoginAttempt();
    throw new Error(mapFirebaseError(err));
  }
}

export async function resendVerificationEmailPersistent(): Promise<void> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) throw new Error('ไม่พบบัญชีที่กำลังเข้าสู่ระบบ');
  if (fbUser.emailVerified) return;
  try {
    await sendEmailVerification(fbUser);
  } catch (err) {
    throw new Error(mapFirebaseError(err));
  }
}

export async function reloadEmailVerificationStatusPersistent(): Promise<PersistentAuthResult> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) return { user: null };
  await fbUser.reload();
  await fbUser.getIdToken(true);
  return await resolveFirebaseUserProfile(fbUser);
}

export async function sendPasswordResetPersistent(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  if (!normalized.includes('@')) {
    throw new Error('กรุณากรอกอีเมลที่ลงทะเบียนไว้เพื่อรับลิงก์ตั้งรหัสผ่านใหม่');
  }
  try {
    await sendPasswordResetEmail(firebaseAuth, normalized);
    return `ส่งลิงก์สำหรับตั้งรหัสผ่านใหม่ไปยัง ${normalized} เรียบร้อยแล้ว กรุณาตรวจสอบกล่องจดหมาย (และโฟลเดอร์ Spam)`;
  } catch (err) {
    throw new Error(mapFirebaseError(err));
  }
}

export async function logoutPersistent(): Promise<void> {
  const uid = firebaseAuth.currentUser?.uid;
  const role = cachedCurrentUser?.role;
  if (uid && role) {
    await writeAuditLogSafe({
      actorUid: uid,
      actorRole: role,
      eventType: 'USER_LOGOUT',
      targetId: uid,
      status: 'SUCCESS',
      detail: 'User signed out cleanly',
    });
  }
  clearFirestoreClientCaches();
  await signOut(firebaseAuth);
}

export function listCurrentFirebaseSessionSummary(): AuthSessionSummary[] {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) return [];
  const lastSignIn = fbUser.metadata.lastSignInTime
    ? new Date(fbUser.metadata.lastSignInTime).toISOString()
    : new Date().toISOString();
  const created = fbUser.metadata.creationTime
    ? new Date(fbUser.metadata.creationTime).toISOString()
    : lastSignIn;
  return [
    {
      id: `fb_${fbUser.uid.slice(0, 16)}`,
      current: true,
      rememberMe: true,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      ipAddress: 'Firebase Managed Auth',
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 80) : null,
      createdAt: created,
      lastSeenAt: lastSignIn,
    },
  ];
}

/* ==================== STUDENT STATE & SUBCOLLECTION EXAM HISTORY ==================== */

export async function loadStudentStateFirestore(): Promise<ServerStudentState> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) throw new Error('Authentication required');
  const uid = fbUser.uid;
  const statePath = `student_states/${uid}`;

  let stateSnap;
  try {
    stateSnap = await getDoc(doc(firestoreDb, 'student_states', uid));
    recordFirestoreRead(1);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, statePath);
  }

  let data: Record<string, unknown>;
  if (!stateSnap.exists()) {
    const initial = buildDefaultStudentStateDoc(uid, fbUser.displayName || 'นักเรียน');
    try {
      await setDoc(doc(firestoreDb, 'student_states', uid), initial);
      recordFirestoreWrite(1);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, statePath);
    }
    data = initial as unknown as Record<string, unknown>;
  } else {
    data = stateSnap.data() as Record<string, unknown>;
  }

  // Cursor-paginated subcollection read (100/page, up to 10 pages = 1,000 sets; zero composite index)
  // with exact 1-doc probe when hitting the cap so UI/PDF can disclose scope honestly.
  const historyPath = `student_states/${uid}/exam_history`;
  let history: ExamSession[] = [];
  let historyScope: HistoryScopeMetadata = { loadedCount: 0, hasMore: false, maxLoadedCap: 1000 };
  try {
    const paged = await fetchPaginatedExamHistory<QueryDocumentSnapshot<DocumentData>>({
      pageSize: 100,
      maxPages: 10,
      adapter: {
        fetchPage: async ({ cursor, pageSize }) => {
          const hQuery = cursor
            ? query(
                collection(firestoreDb, 'student_states', uid, 'exam_history'),
                where('ownerUid', '==', uid),
                startAfter(cursor),
                limit(pageSize)
              )
            : query(
                collection(firestoreDb, 'student_states', uid, 'exam_history'),
                where('ownerUid', '==', uid),
                limit(pageSize)
              );
          const hSnap = await getDocs(hQuery);
          recordFirestoreRead(Math.max(1, hSnap.size));
          const items = hSnap.docs.map((d) => {
            const raw = d.data() as Record<string, unknown>;
            const sess = (raw.sessionData || raw) as ExamSession;
            return {
              docId: d.id,
              session: {
                ...sess,
                status: 'completed' as const,
                completedAt:
                  sess.completedAt ?? (typeof raw.completedAt === 'string' ? raw.completedAt : null),
              },
            };
          });
          return {
            items,
            lastCursor: hSnap.docs.length > 0 ? hSnap.docs[hSnap.docs.length - 1] : null,
            rawCount: hSnap.size,
          };
        },
      },
    });
    history = paged.history;
    historyScope = paged.scope;
    syncedExamHistoryIdsByUser.set(uid, paged.syncedDocIds);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, historyPath);
  }

  const stateResult: ServerStudentState = {
    ownerUserId: uid,
    profile: (stripEconomyProfile(data.profile) as unknown as ServerStudentState['profile']) ?? {
      name: fbUser.displayName || 'นักเรียน',
      grade: 'ป.6',
      targetSchool: 'โรงเรียนเป้าหมาย ม.1',
      dailyGoalQuestions: 15,
    },
    activeSessions: Array.isArray(data.activeSessions)
      ? (data.activeSessions as ExamSession[])
      : [],
    history,
    historyScope,
    wrongBook: (data.wrongBook as ServerStudentState['wrongBook']) ?? {},
    dailyPretest: (data.dailyPretest as ServerStudentState['dailyPretest']) ?? {},
    studyPlan: (data.studyPlan as ServerStudentState['studyPlan']) ?? {},
    targetSchools: Array.isArray(data.targetSchools)
      ? (data.targetSchools as ServerStudentState['targetSchools'])
      : [],
    legacyClaimedAt: typeof data.legacyClaimedAt === 'string' ? data.legacyClaimedAt : null,
    updatedAt: toIsoString(data.updatedAt),
  };

  // Record initial hash so initial hydration doesn't trigger a redundant Firestore write
  lastStudentStateHashByUser.set(
    uid,
    JSON.stringify({
      profile: stateResult.profile,
      activeSessions: stateResult.activeSessions,
      wrongBook: stateResult.wrongBook,
      dailyPretest: stateResult.dailyPretest,
      studyPlan: stateResult.studyPlan,
      targetSchools: stateResult.targetSchools,
    })
  );

  return stateResult;
}

export async function saveStudentStateFirestore(payload: {
  profile: unknown;
  activeSessions: unknown[];
  history: unknown[];
  wrongBook: Record<string, unknown>;
  dailyPretest: unknown;
  studyPlan: unknown;
  targetSchools: unknown[];
}): Promise<{ ok: boolean; ownerUserId: string; updatedAt: string }> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) {
    throw new Error('Authentication required');
  }
  const currentRole = cachedCurrentUser?.role;
  const isPrivilegedRole = currentRole === 'ADMIN' || currentRole === 'SUPER_ADMIN';
  if (isPrivilegedRole && !fbUser.emailVerified) {
    throw new Error('Admin email verification required');
  }
  const uid = fbUser.uid;
  return runSerializedForUser(uid, async () => {
    const coreState = stripUndefined(buildStudentStateCore(payload));

    const nextHash = JSON.stringify(coreState);
    const stateChanged = lastStudentStateHashByUser.get(uid) !== nextHash;

    const syncedSet = syncedExamHistoryIdsByUser.get(uid) ?? new Set<string>();
    const unsyncedItems = (Array.isArray(payload.history) ? (payload.history as ExamSession[]) : [])
      .filter((s) => {
        if (!s || typeof s.id !== 'string') return false;
        const safeId = sanitizeDocId(s.id, 'sess');
        return !syncedSet.has(safeId);
      })
      .slice(0, 100)
      .map((sess) => ({
        docId: sanitizeDocId(sess.id, 'sess'),
        session: sess,
      }));

    if (!stateChanged && unsyncedItems.length === 0) {
      return { ok: true, ownerUserId: uid, updatedAt: new Date().toISOString() };
    }

    if (stateChanged) {
      const statePath = `student_states/${uid}`;
      try {
        await updateDoc(doc(firestoreDb, 'student_states', uid), {
          ...coreState,
          updatedAt: serverTimestamp(),
        });
        recordFirestoreWrite(1);
        lastStudentStateHashByUser.set(uid, nextHash);
      } catch (err) {
        // Self-heal legacy docs: extra top-level keys / economy profile keys
        // make the merged incoming doc fail rules validation forever.
        // Remove extra keys in the same update that writes the clean core.
        try {
          const snap = await getDoc(doc(firestoreDb, 'student_states', uid));
          if (!snap.exists()) throw err;
          const extra = legacyExtraKeys(snap.data() as Record<string, unknown>);
          if (extra.length === 0) throw err;
          const repair: Record<string, unknown> = { ...coreState, updatedAt: serverTimestamp() };
          for (const k of extra) repair[k] = deleteField();
          await updateDoc(doc(firestoreDb, 'student_states', uid), repair);
          recordFirestoreWrite(1);
          lastStudentStateHashByUser.set(uid, nextHash);
        } catch {
          handleFirestoreError(err, OperationType.UPDATE, statePath);
        }
      }
    }

    if (unsyncedItems.length > 0) {
      // P1-DATA: exam_history enforces `allow update: if false` in firestore.rules.
      // Sync each unsynced session individually with race-safe recovery: if two tabs/requests
      // both read `exists === false` concurrently, the second receives permission-denied on setDoc,
      // re-verifies `getDoc().exists() === true`, marks it synced without failing or duplicating,
      // and continues syncing any sibling sessions cleanly.
      try {
        await syncExamHistoryItemsIdempotent({
          items: unsyncedItems,
          syncedSet,
          adapter: {
            exists: async (docId) => {
              const ref = doc(firestoreDb, 'student_states', uid, 'exam_history', docId);
              const snap = await getDoc(ref);
              recordFirestoreRead(1);
              return snap.exists();
            },
            create: async (docId, sess) => {
              const ref = doc(firestoreDb, 'student_states', uid, 'exam_history', docId);
              const { revealedAnswers: _omitRevealed, ...sessionWithoutAnswers } = sess;
              const cleanSessionData = stripUndefined(sessionWithoutAnswers);
              await setDoc(ref, {
                id: docId,
                ownerUid: uid,
                mode: String(sess.mode || 'practice').slice(0, 32),
                title: String(sess.title || 'ชุดข้อสอบ').slice(0, 200),
                subjectFilter: String(sess.subjectFilter || 'all').slice(0, 32),
                score: Math.max(0, Number.isFinite(Number(sess.score)) ? Number(sess.score) : 0),
                totalQuestions: Math.max(
                  0,
                  Number.isFinite(Number(sess.totalQuestions)) ? Number(sess.totalQuestions) : 0
                ),
                accuracy: Math.max(
                  0,
                  Math.min(100, Number.isFinite(Number(sess.accuracy)) ? Number(sess.accuracy) : 0)
                ),
                elapsedSec: Math.max(
                  0,
                  Number.isFinite(Number(sess.elapsedSec)) ? Number(sess.elapsedSec) : 0
                ),
                completedAt: String(sess.completedAt || new Date().toISOString()).slice(0, 64),
                sessionData: cleanSessionData,
                createdAt: serverTimestamp(),
              });
              recordFirestoreWrite(1);
            },
          },
        });
        syncedExamHistoryIdsByUser.set(uid, syncedSet);
      } catch (err) {
        syncedExamHistoryIdsByUser.set(uid, syncedSet);
        handleFirestoreError(err, OperationType.CREATE, `student_states/${uid}/exam_history`);
      }
    }

    return { ok: true, ownerUserId: uid, updatedAt: new Date().toISOString() };
  });
}

export async function claimLegacyRecordsFirestore(payload: {
  ownershipConfirmed: true;
  history: unknown[];
  wrongBook: Record<string, unknown>;
}): Promise<{
  ok: boolean;
  backupId: string;
  mergedHistoryCount: number;
  mergedWrongCount: number;
}> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser || !payload.ownershipConfirmed) {
    throw new Error('กรุณายืนยันความเป็นเจ้าของข้อมูลก่อนโอนย้าย');
  }
  const current = await loadStudentStateFirestore();
  const mergedWrong = { ...payload.wrongBook, ...current.wrongBook };
  const existingIds = new Set(current.history.map((h) => h.id));
  const extraHistory = (payload.history as ExamSession[]).filter(
    (h) => h && typeof h.id === 'string' && !existingIds.has(h.id)
  );
  const nowIso = new Date().toISOString();
  const backupId = `legacy_${Date.now()}`;

  await updateDoc(doc(firestoreDb, 'student_states', fbUser.uid), {
    wrongBook: stripUndefined(mergedWrong),
    legacyClaimedAt: nowIso,
    updatedAt: serverTimestamp(),
  });
  recordFirestoreWrite(1);

  if (extraHistory.length > 0) {
    await saveStudentStateFirestore({
      profile: current.profile,
      activeSessions: current.activeSessions,
      history: [...extraHistory, ...current.history],
      wrongBook: mergedWrong,
      dailyPretest: current.dailyPretest,
      studyPlan: current.studyPlan,
      targetSchools: current.targetSchools,
    });
  }

  await writeAuditLogSafe({
    actorUid: fbUser.uid,
    actorRole: cachedCurrentUser?.role || 'STUDENT',
    eventType: 'LEGACY_RECORDS_CLAIMED',
    targetId: backupId,
    status: 'SUCCESS',
    detail: `Claimed ${extraHistory.length} legacy exam sessions and ${Object.keys(mergedWrong).length} wrongBook entries`,
  });

  return {
    ok: true,
    backupId,
    mergedHistoryCount: current.history.length + extraHistory.length,
    mergedWrongCount: Object.keys(mergedWrong).length,
  };
}

/* ==================== PARENT-STUDENT LINKING ==================== */

export async function createStudentInviteCodeFirestore(): Promise<{
  inviteId: string;
  code: string;
  expiresAt: string;
  ttlMinutes: number;
}> {
  const fbUser = firebaseAuth.currentUser;
  const user = cachedCurrentUser;
  if (!fbUser || !user) throw new Error('กรุณาเข้าสู่ระบบก่อน');

  const code = randomInviteCode();
  const normalized = code.replace(/[^A-Z0-9]/g, '').toUpperCase();
  const codeHash = await sha256HexBrowser(normalized);
  const ttlMinutes = 15;
  const expiresMs = Date.now() + ttlMinutes * 60 * 1000;

  try {
    await setDoc(doc(firestoreDb, 'parent_invites', codeHash), {
      codeHash,
      studentUid: fbUser.uid,
      studentName: user.displayName.slice(0, 80),
      studentUsername: user.username.slice(0, 40),
      status: 'OPEN',
      expiresAt: Timestamp.fromMillis(expiresMs),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    recordFirestoreWrite(1);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `parent_invites/${codeHash}`);
  }

  return {
    inviteId: codeHash.slice(0, 16),
    code,
    expiresAt: new Date(expiresMs).toISOString(),
    ttlMinutes,
  };
}

export async function getStudentLinksFirestore(): Promise<{ links: StudentParentLinkInfo[] }> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) throw new Error('Authentication required');

  try {
    const q = query(
      collection(firestoreDb, 'parent_links'),
      where('studentUid', '==', fbUser.uid),
      limit(20)
    );
    const snap = await getDocs(q);
    recordFirestoreRead(Math.max(1, snap.size));
    const links: StudentParentLinkInfo[] = snap.docs
      .map((d) => d.data() as Record<string, unknown>)
      .filter((d) => d.status === 'ACTIVE')
      .map((d) => ({
        id: String(d.linkId),
        parentId: String(d.parentUid),
        parentName: String(d.parentName),
        parentEmail: String(d.parentEmail),
        linkedAt: toIsoString(d.linkedAt),
      }));
    return { links };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'parent_links');
  }
}

export async function linkParentWithCodeFirestore(code: string): Promise<{
  ok: boolean;
  linkId: string;
  alreadyLinked?: boolean;
  student?: { id: string; displayName: string; username: string };
}> {
  const fbUser = firebaseAuth.currentUser;
  const parentUser = cachedCurrentUser;
  if (!fbUser || !parentUser) throw new Error('กรุณาเข้าสู่ระบบบัญชีผู้ปกครองก่อน');

  const normalized = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (normalized.length !== 8) {
    throw new Error('รูปแบบรหัสเชิญไม่ถูกต้อง (ต้องเป็น 8 ตัวอักษร เช่น ABCD-1234)');
  }

  const codeHash = await sha256HexBrowser(normalized);
  const inviteRef = doc(firestoreDb, 'parent_invites', codeHash);
  let inviteSnap;
  try {
    inviteSnap = await getDoc(inviteRef);
    recordFirestoreRead(1);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `parent_invites/${codeHash}`);
  }

  if (!inviteSnap.exists()) {
    throw new Error('ไม่พบรหัสเชิญนี้ กรุณาตรวจสอบรหัสจากบัญชีนักเรียนอีกครั้ง');
  }

  const invite = inviteSnap.data() as Record<string, unknown>;
  if (invite.status !== 'OPEN') {
    throw new Error('รหัสเชิญนี้ถูกใช้งานไปแล้ว (ใช้ได้เพียงครั้งเดียว)');
  }
  const expiresMs =
    invite.expiresAt instanceof Timestamp ? invite.expiresAt.toMillis() : 0;
  if (expiresMs <= Date.now()) {
    throw new Error('รหัสเชิญนี้หมดอายุแล้ว กรุณาให้นักเรียนสร้างรหัสเชิญใหม่');
  }

  const studentUid = String(invite.studentUid);
  if (studentUid === fbUser.uid) {
    throw new Error('ไม่สามารถเชื่อมโยงบัญชีของตนเองได้');
  }

  const linkId = `${fbUser.uid}_${studentUid}`;
  const linkRef = doc(firestoreDb, 'parent_links', linkId);
  const existingLinkSnap = await getDoc(linkRef);
  recordFirestoreRead(1);

  if (existingLinkSnap.exists() && existingLinkSnap.data()?.status === 'ACTIVE') {
    return {
      ok: true,
      linkId,
      alreadyLinked: true,
      student: {
        id: studentUid,
        displayName: String(invite.studentName),
        username: String(invite.studentUsername),
      },
    };
  }

  const batch = writeBatch(firestoreDb);
  if (existingLinkSnap.exists()) {
    // Re-activate previously REVOKED link with fresh OPEN invite
    batch.update(linkRef, {
      status: 'ACTIVE',
      inviteCodeHash: codeHash,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(linkRef, {
      linkId,
      parentUid: fbUser.uid,
      parentName: parentUser.displayName.slice(0, 80),
      parentEmail: parentUser.email.slice(0, 160),
      studentUid,
      studentName: String(invite.studentName).slice(0, 80),
      studentUsername: String(invite.studentUsername).slice(0, 40),
      inviteCodeHash: codeHash,
      status: 'ACTIVE',
      linkedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  batch.update(inviteRef, {
    status: 'USED',
    usedByParentUid: fbUser.uid,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    recordFirestoreWrite(2, true);
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    if (errMsg.includes('permission-denied') || errMsg.includes('Missing or insufficient permissions')) {
      try {
        const latestInviteSnap = await getDoc(inviteRef);
        recordFirestoreRead(1);
        if (latestInviteSnap.exists()) {
          const latestData = latestInviteSnap.data() as Record<string, unknown>;
          if (latestData.status !== 'OPEN') {
            throw new Error('รหัสเชิญนี้ถูกใช้งานไปแล้ว (ใช้ได้เพียงครั้งเดียว)');
          }
          const latestExp =
            latestData.expiresAt instanceof Timestamp ? latestData.expiresAt.toMillis() : 0;
          if (latestExp <= Date.now()) {
            throw new Error('รหัสเชิญนี้หมดอายุแล้ว กรุณาให้นักเรียนสร้างรหัสเชิญใหม่');
          }
        }
      } catch (recheckErr) {
        if (recheckErr instanceof Error && recheckErr.message.includes('รหัสเชิญ')) {
          throw recheckErr;
        }
      }
    }
    handleFirestoreError(err, OperationType.WRITE, `parent_links/${linkId}`);
  }

  await writeAuditLogSafe({
    actorUid: fbUser.uid,
    actorRole: parentUser.role,
    eventType: 'PARENT_STUDENT_LINKED',
    targetId: linkId,
    status: 'SUCCESS',
    detail: `Parent linked to student ${String(invite.studentUsername)} via single-use invite`,
  });

  return {
    ok: true,
    linkId,
    student: {
      id: studentUid,
      displayName: String(invite.studentName),
      username: String(invite.studentUsername),
    },
  };
}

export async function getParentChildrenFirestore(): Promise<{ children: LinkedChildSummary[] }> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) throw new Error('Authentication required');

  let linkDocs: Array<Record<string, unknown>> = [];
  try {
    const q = query(
      collection(firestoreDb, 'parent_links'),
      where('parentUid', '==', fbUser.uid),
      limit(20)
    );
    const snap = await getDocs(q);
    recordFirestoreRead(Math.max(1, snap.size));
    linkDocs = snap.docs
      .map((d) => d.data() as Record<string, unknown>)
      .filter((d) => d.status === 'ACTIVE');
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'parent_links');
  }

  const children: LinkedChildSummary[] = [];
  const loadErrors: string[] = [];
  for (const link of linkDocs) {
    const studentUid = String(link.studentUid);
    try {
      const [stateSnap, pagedHistory] = await Promise.all([
        getDoc(doc(firestoreDb, 'student_states', studentUid)),
        fetchPaginatedExamHistory<QueryDocumentSnapshot<DocumentData>>({
          pageSize: 100,
          maxPages: 10,
          adapter: {
            fetchPage: async ({ cursor, pageSize }) => {
              const hQuery = cursor
                ? query(
                    collection(firestoreDb, 'student_states', studentUid, 'exam_history'),
                    where('ownerUid', '==', studentUid),
                    startAfter(cursor),
                    limit(pageSize)
                  )
                : query(
                    collection(firestoreDb, 'student_states', studentUid, 'exam_history'),
                    where('ownerUid', '==', studentUid),
                    limit(pageSize)
                  );
              const hSnap = await getDocs(hQuery);
              recordFirestoreRead(Math.max(1, hSnap.size));
              const items = hSnap.docs.map((d) => {
                const raw = d.data() as Record<string, unknown>;
                const sess = (raw.sessionData || raw) as ExamSession;
                return {
                  docId: d.id,
                  session: {
                    ...sess,
                    status: 'completed' as const,
                    completedAt:
                      sess.completedAt ??
                      (typeof raw.completedAt === 'string' ? raw.completedAt : null),
                  },
                };
              });
              return {
                items,
                lastCursor: hSnap.docs.length > 0 ? hSnap.docs[hSnap.docs.length - 1] : null,
                rawCount: hSnap.size,
              };
            },
          },
        }),
      ]);
      recordFirestoreRead(1);
      const stateData = (stateSnap.data() ?? {}) as Record<string, unknown>;
      const history = pagedHistory.history;

      const rawPlan = (stateData.studyPlan as Record<string, unknown>) ?? {};
      const normalizedStudyPlan = {
        ...rawPlan,
        ...(typeof rawPlan.examDate === 'string'
          ? { examDate: normalizeCalendarDateYmd(rawPlan.examDate) }
          : {}),
        ...(typeof rawPlan.startDate === 'string'
          ? { startDate: normalizeCalendarDateYmd(rawPlan.startDate) }
          : typeof rawPlan.startedAt === 'string'
            ? { startDate: normalizeCalendarDateYmd(rawPlan.startedAt) }
            : {}),
      } as LinkedChildSummary['studyPlan'];

      children.push({
        linkId: String(link.linkId),
        linkedAt: toIsoString(link.linkedAt),
        studentId: studentUid,
        username: String(link.studentUsername || 'student'),
        displayName: String(link.studentName || 'นักเรียน'),
        lastLoginAt: toIsoString(stateData.updatedAt),
        profile: (stripEconomyProfile(stateData.profile) as unknown as LinkedChildSummary['profile']) ?? {
          name: String(link.studentName || 'นักเรียน'),
          grade: 'ป.6',
          targetSchool: 'โรงเรียนเป้าหมาย ม.1',
          dailyGoalQuestions: 15,
        },
        history,
        historyScope: pagedHistory.scope,
        activeSessions: Array.isArray(stateData.activeSessions)
          ? (stateData.activeSessions as ExamSession[])
          : [],
        dailyPretest: (stateData.dailyPretest as LinkedChildSummary['dailyPretest']) ?? {},
        studyPlan: normalizedStudyPlan,
        wrongBook: (stateData.wrongBook as LinkedChildSummary['wrongBook']) ?? {},
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) {
        // Link was revoked mid-flight or permission denied -> skip cleanly
        continue;
      }
      loadErrors.push(`${String(link.studentName || studentUid)}: ${msg}`);
    }
  }

  if (children.length === 0 && loadErrors.length > 0) {
    throw new Error(`ไม่สามารถโหลดข้อมูลบุตรหลานจากคลาวด์ได้ (${loadErrors[0]})`);
  }

  return { children };
}

export async function updateParentChildGoalsFirestore(
  studentUid: string,
  payload: { targetSchool?: string; dailyGoalQuestions?: number; examDate?: string }
): Promise<{ ok: boolean }> {
  const ref = doc(firestoreDb, 'student_states', studentUid);
  let snap;
  try {
    snap = await getDoc(ref);
    recordFirestoreRead(1);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `student_states/${studentUid}`);
  }
  if (!snap.exists()) throw new Error('ไม่พบข้อมูลนักเรียน');

  const data = snap.data() as Record<string, unknown>;
  const currentProfile = (data.profile as Record<string, unknown>) ?? {};
  const currentStudyPlan = (data.studyPlan as Record<string, unknown>) ?? {};

  const effectiveFrom = getBangkokDateKey();
  const nowIso = new Date().toISOString();
  let goalUpdates: Record<string, unknown> = {};
  if (payload.dailyGoalQuestions !== undefined) {
    const previousDaily = Number(currentProfile.dailyGoalQuestions) || 20;
    const nextDaily = Math.max(6, Math.min(100, Math.round(Number(payload.dailyGoalQuestions) || 15)));
    const prevHistory = Array.isArray(currentProfile.goalHistory)
      ? (currentProfile.goalHistory as Array<Record<string, unknown>>)
      : [];
    goalUpdates = {
      dailyGoalQuestions: nextDaily,
      ...(nextDaily !== previousDaily || !currentProfile.dailyGoalEffectiveFrom
        ? {
            dailyGoalEffectiveFrom: effectiveFrom,
            goalHistory: [
              ...prevHistory.slice(-19),
              {
                type: 'daily',
                previousTarget: previousDaily,
                nextTarget: nextDaily,
                effectiveFrom,
                updatedAt: nowIso,
                updatedBy: 'parent',
              },
            ],
          }
        : {}),
    };
  }

  const nextProfile = {
    ...currentProfile,
    ...(payload.targetSchool !== undefined ? { targetSchool: payload.targetSchool } : {}),
    ...goalUpdates,
  };
  const nextStudyPlan = {
    ...currentStudyPlan,
    ...(payload.examDate !== undefined
      ? { examDate: normalizeCalendarDateYmd(payload.examDate) }
      : {}),
  };

  // Enforced by firestore.rules: linked parent may ONLY update ['profile', 'studyPlan', 'updatedAt']
  try {
    await updateDoc(ref, {
      profile: stripUndefined(stripEconomyProfile(nextProfile)),
      studyPlan: stripUndefined(nextStudyPlan),
      updatedAt: serverTimestamp(),
    });
    recordFirestoreWrite(1);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `student_states/${studentUid}`);
  }

  return { ok: true };
}

export async function revokeParentStudentLinkFirestore(linkId: string): Promise<{ ok: boolean }> {
  try {
    await updateDoc(doc(firestoreDb, 'parent_links', linkId), {
      status: 'REVOKED',
      updatedAt: serverTimestamp(),
    });
    recordFirestoreWrite(1);
    return { ok: true };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `parent_links/${linkId}`);
  }
}

/* ==================== SHARED QUESTIONS (CACHED & ADMIN-CONTROLLED) ==================== */

export async function getSharedQuestionsFirestore(
  forceRefresh = false
): Promise<{ approved: Question[]; pending: Question[] }> {
  const isAdmin =
    cachedCurrentUser?.role === 'ADMIN' || cachedCurrentUser?.role === 'SUPER_ADMIN';
  if (
    !forceRefresh &&
    cachedSharedQuestions &&
    cachedSharedQuestions.forAdmin === isAdmin &&
    Date.now() - cachedSharedQuestions.fetchedAt < 5 * 60 * 1000
  ) {
    return {
      approved: cachedSharedQuestions.approved,
      pending: cachedSharedQuestions.pending,
    };
  }

  try {
    const q = isAdmin
      ? query(collection(firestoreDb, 'shared_questions'), limit(300))
      : query(
          collection(firestoreDb, 'shared_questions'),
          where('reviewStatus', '==', 'approved'),
          limit(200)
        );
    const snap = await getDocs(q);
    recordFirestoreRead(Math.max(1, snap.size));

    const approved: Question[] = [];
    const pending: Question[] = [];
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      const qObj = data.questionData as Question | undefined;
      if (!qObj) continue;
      if (data.reviewStatus === 'approved') approved.push(qObj);
      else if (data.reviewStatus === 'pending_review') pending.push(qObj);
    }

    cachedSharedQuestions = {
      fetchedAt: Date.now(),
      forAdmin: isAdmin,
      approved,
      pending,
    };
    return { approved, pending };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'shared_questions');
  }
}

export async function queueAdminQuestionsFirestore(
  questions: Question[]
): Promise<{ ok: boolean; queued: number }> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) throw new Error('Authentication required');
  const sliced = questions.slice(0, 100);
  if (sliced.length === 0) return { ok: true, queued: 0 };

  const batch = writeBatch(firestoreDb);
  for (const q of sliced) {
    const safeId = sanitizeDocId(q.id, 'q');
    batch.set(doc(firestoreDb, 'shared_questions', safeId), {
      id: safeId,
      code: String(q.code || safeId).slice(0, 64),
      reviewStatus: 'pending_review',
      subject: String(q.subject || 'math').slice(0, 32),
      difficulty: String(q.difficulty || 'NORMAL').slice(0, 32),
      questionData: stripUndefined({ ...q, id: safeId, reviewStatus: 'pending_review' }),
      createdByUid: fbUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
    recordFirestoreWrite(sliced.length, true);
    cachedSharedQuestions = null;
    return { ok: true, queued: sliced.length };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'shared_questions');
  }
}

export async function approveAdminQuestionFirestore(
  questionId: string
): Promise<{ ok: boolean; question: Question }> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) throw new Error('Authentication required');
  const safeId = sanitizeDocId(questionId, 'q');
  const ref = doc(firestoreDb, 'shared_questions', safeId);
  const snap = await getDoc(ref);
  recordFirestoreRead(1);
  if (!snap.exists()) throw new Error('ไม่พบข้อสอบในคิวตรวจ');
  const existingQ = snap.data().questionData as Question;
  const approvedQ: Question = { ...existingQ, active: true, reviewStatus: 'approved' };

  try {
    await updateDoc(ref, {
      reviewStatus: 'approved',
      approvedByUid: fbUser.uid,
      questionData: stripUndefined(approvedQ),
      updatedAt: serverTimestamp(),
    });
    recordFirestoreWrite(1);
    cachedSharedQuestions = null;
    return { ok: true, question: approvedQ };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `shared_questions/${safeId}`);
  }
}

export async function rejectAdminQuestionFirestore(
  questionId: string
): Promise<{ ok: boolean }> {
  const safeId = sanitizeDocId(questionId, 'q');
  try {
    await deleteDoc(doc(firestoreDb, 'shared_questions', safeId));
    recordFirestoreDelete(1);
    cachedSharedQuestions = null;
    return { ok: true };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `shared_questions/${safeId}`);
  }
}

/* ==================== ADMIN RBAC MANAGEMENT ==================== */

export async function adminListUsersFirestore(): Promise<{ users: AuthUser[] }> {
  try {
    const snap = await getDocs(query(collection(firestoreDb, 'users'), limit(200)));
    recordFirestoreRead(Math.max(1, snap.size));
    const users = snap.docs
      .map((d) => mapDocToAuthUser(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { users };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function adminSetUserStatusFirestore(
  targetUid: string,
  status: AccountStatus
): Promise<{ ok: boolean; user: AuthUser }> {
  const fbUser = firebaseAuth.currentUser;
  const actor = cachedCurrentUser;
  if (!fbUser || !actor) throw new Error('Authentication required');

  const userRef = doc(firestoreDb, 'users', targetUid);
  const userSnap = await getDoc(userRef);
  recordFirestoreRead(1);
  if (!userSnap.exists()) throw new Error('ไม่พบบัญชีผู้ใช้');

  const targetUser = mapDocToAuthUser(targetUid, userSnap.data() as Record<string, unknown>);
  const batch = writeBatch(firestoreDb);
  batch.update(userRef, {
    status,
    updatedAt: serverTimestamp(),
  });

  if (
    actor.role === 'SUPER_ADMIN' &&
    (targetUser.role === 'ADMIN' || targetUser.role === 'SUPER_ADMIN') &&
    (status === 'ACTIVE' || status === 'SUSPENDED')
  ) {
    batch.update(doc(firestoreDb, 'admins', targetUid), {
      status,
      grantedBy: fbUser.uid,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    recordFirestoreWrite(2, true);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
  }

  await writeAuditLogSafe({
    actorUid: fbUser.uid,
    actorRole: actor.role,
    eventType:
      status === 'SUSPENDED'
        ? 'ADMIN_SUSPEND_USER'
        : targetUser.status === 'PENDING_APPROVAL' && status === 'ACTIVE'
          ? 'ADMIN_APPROVE_USER'
          : 'ADMIN_ACTIVATE_USER',
    targetId: targetUid,
    status: 'SUCCESS',
    detail: `Changed status of ${targetUser.username} from ${targetUser.status} to ${status}`,
  });

  return { ok: true, user: { ...targetUser, status, updatedAt: new Date().toISOString() } };
}

export async function adminSetUserRoleFirestore(
  targetUid: string,
  role: UserRole
): Promise<{ ok: boolean; user: AuthUser }> {
  const fbUser = firebaseAuth.currentUser;
  const actor = cachedCurrentUser;
  if (!fbUser || !actor || actor.role !== 'SUPER_ADMIN') {
    throw new Error('เฉพาะ SUPER_ADMIN เท่านั้นที่สามารถเปลี่ยนแปลงบทบาทผู้ใช้ได้');
  }
  if (targetUid === fbUser.uid) {
    throw new Error('ไม่สามารถเปลี่ยนบทบาทบัญชีตนเองได้');
  }

  const userRef = doc(firestoreDb, 'users', targetUid);
  const adminRef = doc(firestoreDb, 'admins', targetUid);
  const [userSnap, adminSnap] = await Promise.all([getDoc(userRef), getDoc(adminRef)]);
  recordFirestoreRead(2);
  if (!userSnap.exists()) throw new Error('ไม่พบบัญชีผู้ใช้');

  const targetUser = mapDocToAuthUser(targetUid, userSnap.data() as Record<string, unknown>);
  const batch = writeBatch(firestoreDb);
  batch.update(userRef, {
    role,
    updatedAt: serverTimestamp(),
  });

  if (role === 'ADMIN' || role === 'SUPER_ADMIN') {
    if (adminSnap.exists()) {
      batch.update(adminRef, {
        role,
        status: targetUser.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
        grantedBy: fbUser.uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(adminRef, {
        uid: targetUid,
        role,
        status: targetUser.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
        grantedBy: fbUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } else if (adminSnap.exists()) {
    batch.delete(adminRef);
  }

  try {
    await batch.commit();
    recordFirestoreWrite(2, true);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `admins/${targetUid}`);
  }

  await writeAuditLogSafe({
    actorUid: fbUser.uid,
    actorRole: actor.role,
    eventType: 'SUPER_ADMIN_CHANGE_ROLE',
    targetId: targetUid,
    status: 'SUCCESS',
    detail: `Changed role of ${targetUser.username} from ${targetUser.role} to ${role}`,
  });

  return { ok: true, user: { ...targetUser, role, updatedAt: new Date().toISOString() } };
}

export async function adminGetAuditLogsFirestore(): Promise<{ logs: AuditLogItem[] }> {
  try {
    const q = query(
      collection(firestoreDb, 'audit_logs'),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    recordFirestoreRead(Math.max(1, snap.size));
    const logs: AuditLogItem[] = snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: String(data.id || d.id),
        timestamp: toIsoString(data.createdAt),
        actor_user_id: typeof data.actorUid === 'string' ? data.actorUid : null,
        actor_role: typeof data.actorRole === 'string' ? data.actorRole : null,
        event_type: String(data.eventType || 'EVENT'),
        target_id: typeof data.targetId === 'string' ? data.targetId : null,
        status: (data.status as AuditLogItem['status']) || 'SUCCESS',
        ip_address: 'Firestore Rules Enforced',
        detail: String(data.detail || ''),
      };
    });
    return { logs };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'audit_logs');
  }
}

export async function adminGetSecuritySummaryFirestore(): Promise<AdminSecurityDashboardData> {
  const [usersRes, logsRes, linksSnap, statesSnap] = await Promise.all([
    adminListUsersFirestore(),
    adminGetAuditLogsFirestore(),
    getDocs(query(collection(firestoreDb, 'parent_links'), limit(200))),
    getDocs(query(collection(firestoreDb, 'student_states'), limit(200))),
  ]);
  recordFirestoreRead(Math.max(1, linksSnap.size) + Math.max(1, statesSnap.size));

  const roleMap = new Map<UserRole, number>();
  let suspendedUsers = 0;
  for (const u of usersRes.users) {
    roleMap.set(u.role, (roleMap.get(u.role) ?? 0) + 1);
    if (u.status === 'SUSPENDED') suspendedUsers += 1;
  }

  const activeLinks = linksSnap.docs.filter((d) => d.data().status === 'ACTIVE').length;
  const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;
  const blockedEvents24h = logsRes.logs.filter(
    (l) => l.status === 'BLOCKED' && new Date(l.timestamp).getTime() >= cutoff24h
  ).length;

  return {
    summary: {
      totalUsers: usersRes.users.length,
      suspendedUsers,
      activeSessions: usersRes.users.filter((u) => u.status === 'ACTIVE').length,
      activeLinks,
      blockedEvents24h,
      roleCounts: (['SUPER_ADMIN', 'ADMIN', 'PARENT', 'STUDENT'] as UserRole[]).map((role) => ({
        role,
        count: roleMap.get(role) ?? 0,
      })),
    },
    cloudSyncMetadata: {
      usersDirectory: usersRes.users.map((u) => ({
        userId: u.id,
        username: u.username,
        displayName: u.displayName,
        role: u.role,
        status: u.status,
        authProvider: u.authProvider,
        emailVerified: u.emailVerified,
        createdAt: u.createdAt,
        lastLoginAt: u.lastLoginAt,
      })),
      linksDirectory: linksSnap.docs.map((d) => {
        const x = d.data() as Record<string, unknown>;
        return {
          id: String(x.linkId || d.id),
          parent_id: String(x.parentUid || ''),
          student_id: String(x.studentUid || ''),
          status: String(x.status || 'ACTIVE'),
          linked_at: toIsoString(x.linkedAt),
          revoked_at: x.status === 'REVOKED' ? toIsoString(x.updatedAt) : null,
        };
      }),
      studentRecordsIndex: statesSnap.docs.map((d) => {
        const x = d.data() as Record<string, unknown>;
        return {
          owner_user_id: String(x.ownerUid || d.id),
          legacy_claimed_at: typeof x.legacyClaimedAt === 'string' ? x.legacyClaimedAt : null,
          updated_at: toIsoString(x.updatedAt),
        };
      }),
      recentAuditForCloud: logsRes.logs.slice(0, 100).map((l) => ({
        id: l.id,
        timestamp: l.timestamp,
        actor_user_id: l.actor_user_id,
        actor_role: l.actor_role,
        event_type: l.event_type,
        status: l.status,
        detail: l.detail,
      })),
    },
  };
}

export async function adminUpdateUserDisplayNameFirestore(
  targetUid: string,
  displayName: string
): Promise<{ ok: boolean; user: AuthUser }> {
  const fbUser = firebaseAuth.currentUser;
  const actor = cachedCurrentUser;
  if (!fbUser || !actor || (actor.role !== 'ADMIN' && actor.role !== 'SUPER_ADMIN')) {
    throw new Error('เฉพาะผู้ดูแลระบบ (ADMIN/SUPER_ADMIN) เท่านั้นที่แก้ไขชื่อบัญชีได้');
  }
  const cleanName = displayName.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (cleanName.length < 1 || cleanName.length > 80) {
    throw new Error('ชื่อแสดงผลต้องมีความยาว 1–80 ตัวอักษร');
  }

  const safeUid = sanitizeDocId(targetUid, 'usr');
  const userRef = doc(firestoreDb, 'users', safeUid);
  const userSnap = await getDoc(userRef);
  recordFirestoreRead(1);
  if (!userSnap.exists()) throw new Error('ไม่พบบัญชีผู้ใช้');

  const targetUser = mapDocToAuthUser(safeUid, userSnap.data() as Record<string, unknown>);
  if (
    actor.role === 'ADMIN' &&
    safeUid !== fbUser.uid &&
    (targetUser.role === 'ADMIN' || targetUser.role === 'SUPER_ADMIN')
  ) {
    throw new Error('ADMIN สามารถแก้ไขชื่อได้เฉพาะบัญชี STUDENT และ PARENT เท่านั้น');
  }

  try {
    await updateDoc(userRef, {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
    recordFirestoreWrite(1);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${safeUid}`);
  }

  await writeAuditLogSafe({
    actorUid: fbUser.uid,
    actorRole: actor.role,
    eventType: 'ADMIN_UPDATE_DISPLAY_NAME',
    targetId: safeUid,
    status: 'SUCCESS',
    detail: `Updated displayName of ${targetUser.username} to "${cleanName}"`,
  });

  return {
    ok: true,
    user: { ...targetUser, displayName: cleanName, updatedAt: new Date().toISOString() },
  };
}

export async function adminSendUserPasswordResetFirestore(
  targetUid: string
): Promise<{ ok: boolean; message: string }> {
  const fbUser = firebaseAuth.currentUser;
  const actor = cachedCurrentUser;
  if (!fbUser || !actor || (actor.role !== 'ADMIN' && actor.role !== 'SUPER_ADMIN')) {
    throw new Error('เฉพาะผู้ดูแลระบบ (ADMIN/SUPER_ADMIN) เท่านั้นที่ส่งคำขอรีเซ็ตรหัสผ่านได้');
  }

  const safeUid = sanitizeDocId(targetUid, 'usr');
  const userSnap = await getDoc(doc(firestoreDb, 'users', safeUid));
  recordFirestoreRead(1);
  if (!userSnap.exists()) throw new Error('ไม่พบบัญชีผู้ใช้');

  const targetUser = mapDocToAuthUser(safeUid, userSnap.data() as Record<string, unknown>);
  if (
    actor.role === 'ADMIN' &&
    safeUid !== fbUser.uid &&
    (targetUser.role === 'ADMIN' || targetUser.role === 'SUPER_ADMIN')
  ) {
    throw new Error('ADMIN สามารถส่งรีเซ็ตรหัสผ่านให้ได้เฉพาะบัญชี STUDENT และ PARENT เท่านั้น');
  }

  try {
    await sendPasswordResetEmail(firebaseAuth, targetUser.email.trim().toLowerCase());
  } catch (err) {
    throw new Error(mapFirebaseError(err));
  }

  await writeAuditLogSafe({
    actorUid: fbUser.uid,
    actorRole: actor.role,
    eventType: 'ADMIN_SEND_PASSWORD_RESET',
    targetId: safeUid,
    status: 'SUCCESS',
    detail: `Sent Firebase password reset link to ${targetUser.email}`,
  });

  return {
    ok: true,
    message: `ส่งลิงก์ตั้งรหัสผ่านใหม่ไปยัง ${targetUser.email} เรียบร้อยแล้ว`,
  };
}

export function generateStrongPassword(length = 12): string {
  const safeLen = Math.max(8, Math.min(32, Math.round(length)));
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;
  const pick = (pool: string): string => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return pool[arr[0] % pool.length];
  };
  const chars: string[] = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < safeLen) {
    chars.push(pick(all));
  }
  // Fisher-Yates shuffle with CSPRNG
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const j = arr[0] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export function getMyPasswordProviderStatus(): {
  hasPasswordProvider: boolean;
  hasGoogleProvider: boolean;
  email: string | null;
} {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) {
    return { hasPasswordProvider: false, hasGoogleProvider: false, email: null };
  }
  const providers = fbUser.providerData.map((p) => p.providerId);
  return {
    hasPasswordProvider: providers.includes('password'),
    hasGoogleProvider: providers.includes('google.com'),
    email: fbUser.email ?? null,
  };
}

/**
 * Allows the signed-in Admin or User to create/link an Email+Password login (if Google-only)
 * OR update their existing password cleanly via Firebase Auth + immutable audit log.
 */
export async function setOrChangeMyPasswordFirestore(payload: {
  currentPassword?: string;
  newPassword: string;
}): Promise<{ ok: boolean; mode: 'created' | 'updated'; message: string }> {
  const fbUser = firebaseAuth.currentUser;
  const actor = cachedCurrentUser;
  if (!fbUser || !actor || !fbUser.email) {
    throw new Error('กรุณาเข้าสู่ระบบด้วยบัญชีที่มีอีเมลก่อนตั้งหรือแก้ไขรหัสผ่าน');
  }

  const newPassword = payload.newPassword;
  if (typeof newPassword !== 'string' || newPassword.trim().length === 0 || newPassword.length < 6) {
    throw new Error('รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 6 ตัวอักษร');
  }
  if (newPassword.length > 128) {
    throw new Error('รหัสผ่านใหม่ต้องไม่เกิน 128 ตัวอักษร');
  }

  const { hasPasswordProvider, hasGoogleProvider } = getMyPasswordProviderStatus();

  try {
    if (!hasPasswordProvider) {
      // Account signed in via Google only -> link a new email/password credential
      const cred = EmailAuthProvider.credential(fbUser.email, newPassword);
      try {
        await linkWithCredential(fbUser, cred);
      } catch (linkErr: unknown) {
        const code = (linkErr as { code?: string })?.code ?? '';
        if (code === 'auth/requires-recent-login' && hasGoogleProvider) {
          await reauthenticateWithPopup(fbUser, new GoogleAuthProvider());
          await linkWithCredential(fbUser, cred);
        } else {
          throw linkErr;
        }
      }
      await writeAuditLogSafe({
        actorUid: fbUser.uid,
        actorRole: actor.role,
        eventType: 'USER_PASSWORD_CREATED',
        targetId: fbUser.uid,
        status: 'SUCCESS',
        detail: `Linked email/password login credential for ${actor.email}`,
      });
      return {
        ok: true,
        mode: 'created',
        message: 'กำหนดและสร้างรหัสผ่านสำหรับบัญชีของคุณเรียบร้อยแล้ว (สามารถใช้เข้าสู่ระบบด้วยอีเมล+รหัสผ่านได้ทันที)',
      };
    }

    // Account already has email/password -> reauthenticate then update password
    if (payload.currentPassword && payload.currentPassword.length > 0) {
      const currentCred = EmailAuthProvider.credential(fbUser.email, payload.currentPassword);
      await reauthenticateWithCredential(fbUser, currentCred);
    } else if (hasGoogleProvider) {
      await reauthenticateWithPopup(fbUser, new GoogleAuthProvider());
    } else {
      throw new Error('กรุณากรอกรหัสผ่านเดิมเพื่อยืนยันตัวตนก่อนเปลี่ยนรหัสผ่าน');
    }

    await updatePassword(fbUser, newPassword);

    await writeAuditLogSafe({
      actorUid: fbUser.uid,
      actorRole: actor.role,
      eventType: 'USER_PASSWORD_UPDATED',
      targetId: fbUser.uid,
      status: 'SUCCESS',
      detail: `Updated account password for ${actor.email}`,
    });

    return {
      ok: true,
      mode: 'updated',
      message: 'แก้ไขรหัสผ่านบัญชีของคุณเรียบร้อยแล้ว',
    };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
      throw new Error('รหัสผ่านเดิมไม่ถูกต้อง กรุณาตรวจสอบแล้วลองใหม่อีกครั้ง');
    }
    if (code === 'auth/weak-password') {
      throw new Error('รหัสผ่านใหม่ยังไม่ปลอดภัยพอ กรุณาตั้งอย่างน้อย 6 ตัวอักษรขึ้นไป');
    }
    if (code === 'auth/requires-recent-login') {
      throw new Error('กรุณากรอกรหัสผ่านเดิม หรือออกจากระบบแล้วเข้าสู่ระบบใหม่ก่อนเปลี่ยนรหัสผ่าน');
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error('ยังไม่ได้เปิดใช้งาน Email/Password Sign-in ใน Firebase Console ของโปรเจกต์นี้');
    }
    throw new Error(err instanceof Error ? mapFirebaseError(err) : 'ไม่สามารถบันทึกรหัสผ่านได้');
  }
}

/**
 * Admin / SUPER_ADMIN creates a new user account with a chosen password via an isolated
 * secondary Firebase App (in-memory persistence) so the Admin stays signed in.
 * Strictly respects existing Firestore Security Rules without weakening any rule.
 */
export async function adminCreateUserWithPasswordFirestore(payload: {
  username: string;
  email: string;
  displayName: string;
  password: string;
  role: 'STUDENT' | 'PARENT' | 'ADMIN';
}): Promise<{ ok: true; user: AuthUser; message: string }> {
  const fbUser = firebaseAuth.currentUser;
  const actor = cachedCurrentUser;
  if (!fbUser || !actor || (actor.role !== 'ADMIN' && actor.role !== 'SUPER_ADMIN')) {
    throw new Error('เฉพาะผู้ดูแลระบบ (ADMIN/SUPER_ADMIN) เท่านั้นที่สร้างบัญชีผู้ใช้พร้อมรหัสผ่านได้');
  }
  if (payload.role === 'ADMIN' && actor.role !== 'SUPER_ADMIN') {
    throw new Error('เฉพาะ SUPER_ADMIN เท่านั้นที่สร้างบัญชี ADMIN ได้');
  }

  const normalizedEmail = payload.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizedEmail) || normalizedEmail.length > 160) {
    throw new Error('รูปแบบอีเมลไม่ถูกต้อง');
  }
  const cleanDisplayName = payload.displayName.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 80);
  if (cleanDisplayName.length < 1) {
    throw new Error('กรุณาระบุชื่อแสดงผลของผู้ใช้');
  }
  const password = payload.password;
  if (typeof password !== 'string' || password.trim().length === 0 || password.length < 6) {
    throw new Error('รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร');
  }
  if (password.length > 128) {
    throw new Error('รหัสผ่านต้องไม่เกิน 128 ตัวอักษร');
  }

  const randBytes = new Uint8Array(6);
  crypto.getRandomValues(randBytes);
  const randSuffix = Array.from(randBytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const secondaryApp = initializeApp(firebaseClientConfig, `admin-user-create-${Date.now()}-${randSuffix}`);
  const secondaryAuth = getAuth(secondaryApp);
  const secondaryDb = getFirestore(secondaryApp, FIRESTORE_DATABASE_ID);

  try {
    await setPersistence(secondaryAuth, inMemoryPersistence);
    const cred = await createUserWithEmailAndPassword(secondaryAuth, normalizedEmail, password);
    const newUid = cred.user.uid;
    const cleanUsername = sanitizeUsername(payload.username || normalizedEmail.split('@')[0], newUid);

    try {
      await updateProfile(cred.user, { displayName: cleanDisplayName });
    } catch {
      // Non-fatal
    }

    const nowIso = new Date().toISOString();
    const baseUserDoc = {
      uid: newUid,
      username: cleanUsername,
      email: normalizedEmail,
      displayName: cleanDisplayName,
      role: payload.role,
      status: actor.role === 'SUPER_ADMIN' ? 'ACTIVE' : 'PENDING_APPROVAL',
      authProvider: 'password' as const,
      emailVerified: false,
      parentalConsentAccepted: true,
      parentalConsentAt: nowIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
    };

    if (actor.role === 'SUPER_ADMIN') {
      // SUPER_ADMIN provisions /users, /admins (if ADMIN), and /student_states (if STUDENT) atomically
      const batch = writeBatch(firestoreDb);
      batch.set(doc(firestoreDb, 'users', newUid), baseUserDoc);
      if (payload.role === 'ADMIN') {
        batch.set(doc(firestoreDb, 'admins', newUid), {
          uid: newUid,
          role: 'ADMIN',
          status: 'ACTIVE',
          grantedBy: fbUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      if (payload.role === 'STUDENT') {
        batch.set(
          doc(firestoreDb, 'student_states', newUid),
          buildDefaultStudentStateDoc(newUid, cleanDisplayName)
        );
      }
      await batch.commit();
      recordFirestoreWrite(payload.role === 'PARENT' ? 1 : 2);
    } else {
      // ADMIN creates /users/{newUid} via the newly created user's session (PENDING_APPROVAL),
      // then immediately approves it to ACTIVE using the primary ADMIN session per firestore.rules
      await setDoc(doc(secondaryDb, 'users', newUid), baseUserDoc);
      recordFirestoreWrite(1);

      const batch = writeBatch(firestoreDb);
      batch.update(doc(firestoreDb, 'users', newUid), {
        status: 'ACTIVE',
        updatedAt: serverTimestamp(),
      });
      if (payload.role === 'STUDENT') {
        batch.set(
          doc(firestoreDb, 'student_states', newUid),
          buildDefaultStudentStateDoc(newUid, cleanDisplayName)
        );
      }
      await batch.commit();
      recordFirestoreWrite(payload.role === 'STUDENT' ? 2 : 1);
    }

    await writeAuditLogSafe({
      actorUid: fbUser.uid,
      actorRole: actor.role,
      eventType: 'ADMIN_CREATE_USER_WITH_PASSWORD',
      targetId: newUid,
      status: 'SUCCESS',
      detail: `${actor.role} created ${payload.role} account @${cleanUsername} (${normalizedEmail})`,
    });

    const createdUser: AuthUser = {
      id: newUid,
      username: cleanUsername,
      email: normalizedEmail,
      displayName: cleanDisplayName,
      role: payload.role,
      status: 'ACTIVE',
      authProvider: 'password',
      emailVerified: false,
      parentalConsentAccepted: true,
      parentalConsentAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastLoginAt: nowIso,
    };

    return {
      ok: true,
      user: createdUser,
      message: `สร้างบัญชี ${cleanDisplayName} (${normalizedEmail}) พร้อมกำหนดรหัสผ่านเรียบร้อยแล้ว`,
    };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'auth/email-already-in-use') {
      throw new Error('อีเมลนี้มีบัญชีอยู่ในระบบแล้ว หากต้องการตั้งรหัสผ่านใหม่ให้กดปุ่ม "รีเซ็ตรหัส" เพื่อส่งลิงก์ทางอีเมล');
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error('ยังไม่ได้เปิดใช้งาน Email/Password Sign-in ใน Firebase Console ของโปรเจกต์นี้');
    }
    throw new Error(err instanceof Error ? mapFirebaseError(err) : 'ไม่สามารถสร้างบัญชีผู้ใช้ได้');
  } finally {
    try {
      await signOut(secondaryAuth);
    } catch {
      // ignore cleanup error
    }
    try {
      await deleteApp(secondaryApp);
    } catch {
      // ignore cleanup error
    }
  }
}

export async function adminListParentLinksFirestore(): Promise<{ links: AdminParentLinkRecord[] }> {
  const actor = cachedCurrentUser;
  if (!actor || (actor.role !== 'ADMIN' && actor.role !== 'SUPER_ADMIN')) {
    throw new Error('เฉพาะผู้ดูแลระบบเท่านั้นที่ดูรายการเชื่อมผู้ปกครองทั้งหมดได้');
  }

  try {
    const snap = await getDocs(query(collection(firestoreDb, 'parent_links'), limit(200)));
    recordFirestoreRead(Math.max(1, snap.size));
    const links: AdminParentLinkRecord[] = snap.docs
      .map((d) => {
        const x = d.data() as Record<string, unknown>;
        return {
          linkId: String(x.linkId || d.id),
          parentUid: String(x.parentUid || ''),
          parentName: String(x.parentName || 'ผู้ปกครอง'),
          parentEmail: String(x.parentEmail || ''),
          studentUid: String(x.studentUid || ''),
          studentName: String(x.studentName || 'นักเรียน'),
          studentUsername: String(x.studentUsername || ''),
          status: x.status === 'REVOKED' ? 'REVOKED' : 'ACTIVE',
          linkedAt: toIsoString(x.linkedAt),
          updatedAt: toIsoString(x.updatedAt),
        } as AdminParentLinkRecord;
      })
      .sort((a, b) => b.linkedAt.localeCompare(a.linkedAt));
    return { links };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'parent_links');
  }
}

export async function adminSetParentLinkStatusFirestore(
  linkId: string,
  status: 'ACTIVE' | 'REVOKED'
): Promise<{ ok: boolean }> {
  const fbUser = firebaseAuth.currentUser;
  const actor = cachedCurrentUser;
  if (!fbUser || !actor || (actor.role !== 'ADMIN' && actor.role !== 'SUPER_ADMIN')) {
    throw new Error('เฉพาะผู้ดูแลระบบเท่านั้นที่จัดการการเชื่อมผู้ปกครองได้');
  }

  const safeLinkId = sanitizeDocId(linkId, 'lnk');
  try {
    await updateDoc(doc(firestoreDb, 'parent_links', safeLinkId), {
      status,
      updatedAt: serverTimestamp(),
    });
    recordFirestoreWrite(1);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `parent_links/${safeLinkId}`);
  }

  await writeAuditLogSafe({
    actorUid: fbUser.uid,
    actorRole: actor.role,
    eventType: 'ADMIN_UPDATE_PARENT_LINK',
    targetId: safeLinkId,
    status: 'SUCCESS',
    detail: `Updated parent-student link ${safeLinkId} status to ${status}`,
  });

  return { ok: true };
}

export async function adminGetStudentInsightFirestore(
  studentUid: string
): Promise<AdminStudentInsight> {
  const actor = cachedCurrentUser;
  if (!actor || (actor.role !== 'ADMIN' && actor.role !== 'SUPER_ADMIN')) {
    throw new Error('เฉพาะผู้ดูแลระบบเท่านั้นที่ดูรายงานผลสอบนักเรียนได้');
  }

  const safeUid = sanitizeDocId(studentUid, 'usr');
  const [userSnap, stateSnap, linksSnap] = await Promise.all([
    getDoc(doc(firestoreDb, 'users', safeUid)),
    getDoc(doc(firestoreDb, 'student_states', safeUid)),
    getDocs(
      query(
        collection(firestoreDb, 'parent_links'),
        where('studentUid', '==', safeUid),
        limit(20)
      )
    ),
  ]);
  recordFirestoreRead(2 + Math.max(1, linksSnap.size));
  if (!userSnap.exists()) throw new Error('ไม่พบข้อมูลบัญชีผู้ใช้นี้');

  const user = mapDocToAuthUser(safeUid, userSnap.data() as Record<string, unknown>);
  let history: ExamSession[] = [];
  let profile: StudentProfile = {
    name: user.displayName,
    grade: 'ป.6',
    targetSchool: 'โรงเรียนเป้าหมาย ม.1',
    dailyGoalQuestions: 20,
    parentPin: '',
  };
  let activeSessionsCount = 0;
  let wrongBook: Record<string, WrongAnswerEntry> = {};
  let dailyStreak = 0;

  if (stateSnap.exists()) {
    const st = stateSnap.data() as Record<string, unknown>;
    if (st.profile && typeof st.profile === 'object') {
      profile = { ...profile, ...(st.profile as Partial<StudentProfile>) };
    }
    if (Array.isArray(st.activeSessions)) {
      activeSessionsCount = st.activeSessions.length;
    }
    if (st.wrongBook && typeof st.wrongBook === 'object') {
      wrongBook = st.wrongBook as Record<string, WrongAnswerEntry>;
    }
    if (st.dailyPretest && typeof st.dailyPretest === 'object') {
      const dp = st.dailyPretest as Record<string, unknown>;
      dailyStreak = Number(dp.currentStreak) || 0;
    }

    try {
      const histSnap = await getDocs(
        query(
          collection(firestoreDb, 'student_states', safeUid, 'exam_history'),
          where('ownerUid', '==', safeUid),
          limit(50)
        )
      );
      recordFirestoreRead(Math.max(1, histSnap.size));
      history = histSnap.docs
        .map((d) => {
          const item = d.data() as Record<string, unknown>;
          if (item.sessionData && typeof item.sessionData === 'object') {
            return item.sessionData as ExamSession;
          }
          return {
            id: String(item.id || d.id),
            mode: String(item.mode || 'practice') as ExamSession['mode'],
            title: String(item.title || 'ชุดข้อสอบ'),
            subjectFilter: String(item.subjectFilter || 'all') as ExamSession['subjectFilter'],
            questionIds: [],
            attempts: {},
            currentIndex: 0,
            elapsedSec: Number(item.elapsedSec) || 0,
            timeLimitSec: null,
            perQuestionTargetSec: null,
            isPaused: false,
            status: 'completed' as const,
            startedAt: String(item.completedAt || ''),
            updatedAt: String(item.completedAt || ''),
            completedAt: String(item.completedAt || ''),
            score: Number(item.score) || 0,
            totalQuestions: Number(item.totalQuestions) || 0,
            accuracy: Number(item.accuracy) || 0,
            avgTimePerQuestionSec: 0,
          };
        })
        .sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `student_states/${safeUid}/exam_history`);
    }
  }

  const wrongEntries = Object.values(wrongBook);
  const unmasteredWrongCount = wrongEntries.filter((w) => !w.mastered).length;
  const totalExams = history.length;
  const avgAccuracy =
    totalExams > 0
      ? Math.round(history.reduce((sum, h) => sum + (Number(h.accuracy) || 0), 0) / totalExams)
      : 0;

  // Group accuracy by subjectFilter for single-subject sessions
  const subjectStats = new Map<string, { scoreSum: number; totalSum: number }>();
  for (const h of history) {
    if (!h.subjectFilter || h.subjectFilter === 'all') continue;
    const prev = subjectStats.get(h.subjectFilter) ?? { scoreSum: 0, totalSum: 0 };
    prev.scoreSum += Number(h.score) || 0;
    prev.totalSum += Number(h.totalQuestions) || 0;
    subjectStats.set(h.subjectFilter, prev);
  }
  const weakSubjects = Array.from(subjectStats.entries())
    .filter(([, v]) => v.totalSum > 0)
    .map(([subject, v]) => ({
      subject,
      accuracy: Math.round((v.scoreSum / v.totalSum) * 100),
      answered: v.totalSum,
    }))
    .sort((a, b) => a.accuracy - b.accuracy);

  const linkedParents: AdminParentLinkRecord[] = linksSnap.docs.map((d) => {
    const x = d.data() as Record<string, unknown>;
    return {
      linkId: String(x.linkId || d.id),
      parentUid: String(x.parentUid || ''),
      parentName: String(x.parentName || 'ผู้ปกครอง'),
      parentEmail: String(x.parentEmail || ''),
      studentUid: String(x.studentUid || safeUid),
      studentName: String(x.studentName || user.displayName),
      studentUsername: String(x.studentUsername || user.username),
      status: x.status === 'REVOKED' ? 'REVOKED' : 'ACTIVE',
      linkedAt: toIsoString(x.linkedAt),
      updatedAt: toIsoString(x.updatedAt),
    };
  });

  return {
    user,
    profile,
    history,
    activeSessionsCount,
    wrongBookCount: wrongEntries.length,
    unmasteredWrongCount,
    dailyStreak,
    avgAccuracy,
    totalExams,
    weakSubjects,
    linkedParents,
  };
}

export async function superAdminDeleteUserAccountFirestore(
  targetUid: string
): Promise<{ ok: boolean }> {
  const fbUser = firebaseAuth.currentUser;
  const actor = cachedCurrentUser;
  if (!fbUser || !actor || actor.role !== 'SUPER_ADMIN') {
    throw new Error('เฉพาะ SUPER_ADMIN เท่านั้นที่สามารถลบบัญชีผู้ใช้ถาวรได้');
  }

  const safeUid = sanitizeDocId(targetUid, 'usr');
  if (safeUid === fbUser.uid) {
    throw new Error('ไม่สามารถลบบัญชี SUPER_ADMIN ของตนเองจากหน้านี้ได้');
  }

  const [userSnap, adminSnap, stateSnap] = await Promise.all([
    getDoc(doc(firestoreDb, 'users', safeUid)),
    getDoc(doc(firestoreDb, 'admins', safeUid)),
    getDoc(doc(firestoreDb, 'student_states', safeUid)),
  ]);
  recordFirestoreRead(3);
  if (!userSnap.exists()) throw new Error('ไม่พบบัญชีผู้ใช้');

  const targetUser = mapDocToAuthUser(safeUid, userSnap.data() as Record<string, unknown>);
  if (targetUser.role === 'SUPER_ADMIN') {
    const adminsSnap = await getDocs(query(collection(firestoreDb, 'admins'), limit(50)));
    recordFirestoreRead(Math.max(1, adminsSnap.size));
    const activeSupers = adminsSnap.docs.filter((d) => {
      const x = d.data() as Record<string, unknown>;
      return x.role === 'SUPER_ADMIN' && x.status === 'ACTIVE';
    });
    if (activeSupers.length <= 1) {
      throw new Error('ไม่สามารถลบ SUPER_ADMIN คนสุดท้ายของระบบได้');
    }
  }

  const [linksAsStudent, linksAsParent] = await Promise.all([
    getDocs(query(collection(firestoreDb, 'parent_links'), where('studentUid', '==', safeUid), limit(50))),
    getDocs(query(collection(firestoreDb, 'parent_links'), where('parentUid', '==', safeUid), limit(50))),
  ]);
  recordFirestoreRead(Math.max(1, linksAsStudent.size) + Math.max(1, linksAsParent.size));

  const batch = writeBatch(firestoreDb);
  let deleteCount = 0;

  if (stateSnap.exists()) {
    const histSnap = await getDocs(
      query(
        collection(firestoreDb, 'student_states', safeUid, 'exam_history'),
        where('ownerUid', '==', safeUid),
        limit(100)
      )
    );
    recordFirestoreRead(Math.max(1, histSnap.size));
    for (const hDoc of histSnap.docs) {
      batch.delete(hDoc.ref);
      deleteCount += 1;
    }
    batch.delete(doc(firestoreDb, 'student_states', safeUid));
    deleteCount += 1;
  }

  const seenLinkIds = new Set<string>();
  for (const lDoc of [...linksAsStudent.docs, ...linksAsParent.docs]) {
    if (seenLinkIds.has(lDoc.id)) continue;
    seenLinkIds.add(lDoc.id);
    batch.delete(lDoc.ref);
    deleteCount += 1;
  }

  if (adminSnap.exists()) {
    batch.delete(doc(firestoreDb, 'admins', safeUid));
    deleteCount += 1;
  }

  batch.delete(doc(firestoreDb, 'users', safeUid));
  deleteCount += 1;

  try {
    await batch.commit();
    recordFirestoreDelete(deleteCount);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${safeUid}`);
  }

  await writeAuditLogSafe({
    actorUid: fbUser.uid,
    actorRole: 'SUPER_ADMIN',
    eventType: 'SUPER_ADMIN_DELETE_USER',
    targetId: safeUid,
    status: 'SUCCESS',
    detail: `Permanently deleted Firestore profile and records for ${targetUser.username} (${targetUser.role})`,
  });

  return { ok: true };
}

/* ==================== PDPA DATA EXPORT & ACCOUNT DELETION ==================== */

export async function exportMyAccountDataFirestore(): Promise<Record<string, unknown>> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) throw new Error('Authentication required');

  const [userSnap, state] = await Promise.all([
    getDoc(doc(firestoreDb, 'users', fbUser.uid)),
    loadStudentStateFirestore().catch(() => null),
  ]);
  recordFirestoreRead(1);

  return {
    exportedAt: new Date().toISOString(),
    database: {
      projectId: FIREBASE_PROJECT_ID,
      firestoreDatabaseId: FIRESTORE_DATABASE_ID,
    },
    account: userSnap.exists() ? mapDocToAuthUser(fbUser.uid, userSnap.data() as Record<string, unknown>) : cachedCurrentUser,
    studentState: state,
  };
}

export async function deleteMyAccountFirestore(payload: {
  password?: string;
  confirmPhrase?: string;
}): Promise<{ ok: boolean }> {
  const fbUser = firebaseAuth.currentUser;
  const user = cachedCurrentUser;
  if (!fbUser || !user) throw new Error('Authentication required');

  if (user.authProvider === 'google') {
    if (payload.confirmPhrase?.trim() !== 'DELETE_MY_ACCOUNT') {
      throw new Error('กรุณาพิมพ์ DELETE_MY_ACCOUNT ให้ถูกต้องเพื่อยืนยันการลบบัญชี');
    }
  } else if (payload.password && fbUser.email) {
    try {
      const cred = EmailAuthProvider.credential(fbUser.email, payload.password);
      await reauthenticateWithCredential(fbUser, cred);
    } catch (err) {
      throw new Error(mapFirebaseError(err));
    }
  }

  // Delete student_states subcollection exam_history + student_states + users docs
  const histSnap = await getDocs(
    query(
      collection(firestoreDb, 'student_states', fbUser.uid, 'exam_history'),
      where('ownerUid', '==', fbUser.uid),
      limit(100)
    )
  );
  recordFirestoreRead(Math.max(1, histSnap.size));

  const batch = writeBatch(firestoreDb);
  for (const d of histSnap.docs) {
    batch.delete(d.ref);
  }
  batch.delete(doc(firestoreDb, 'student_states', fbUser.uid));
  batch.delete(doc(firestoreDb, 'users', fbUser.uid));

  try {
    await batch.commit();
    recordFirestoreDelete(histSnap.size + 2);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${fbUser.uid}`);
  }

  try {
    await deleteUser(fbUser);
  } catch {
    // If Firebase requires recent login for auth user deletion, sign out after Firestore data deletion
    await signOut(firebaseAuth);
  }
  clearFirestoreClientCaches();
  return { ok: true };
}

/* ==================== IDEMPOTENT SQLITE → FIRESTORE MIGRATION ==================== */

export async function fetchSqliteMigrationExportFromServer(): Promise<SqliteMigrationSnapshot> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) throw new Error('กรุณาเข้าสู่ระบบผู้ดูแลระบบก่อน');
  const idToken = await fbUser.getIdToken(true);
  const res = await fetch('/api/admin/sqlite-migration-export', {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `Export failed (HTTP ${res.status})`);
  }
  return data as SqliteMigrationSnapshot;
}

export async function runIdempotentSqliteToFirestoreMigration(): Promise<MigrationRunResult> {
  const fbUser = firebaseAuth.currentUser;
  const actor = cachedCurrentUser;
  if (!fbUser || !actor || actor.role !== 'SUPER_ADMIN') {
    throw new Error('เฉพาะ SUPER_ADMIN เท่านั้นที่สามารถสั่งย้ายข้อมูลจาก SQLite ไปยัง Cloud Firestore ได้');
  }

  const snapshot = await fetchSqliteMigrationExportFromServer();
  const backupDocId = sanitizeDocId(`mig_${Date.now()}_${snapshot.checksum.slice(0, 8)}`);

  // Step 1: Write immutable pre-migration backup manifest to Firestore
  try {
    await setDoc(doc(firestoreDb, 'migration_backups', backupDocId), {
      id: backupDocId,
      source: snapshot.source.slice(0, 64),
      createdByUid: fbUser.uid,
      checksum: snapshot.checksum.slice(0, 128),
      summary: stripUndefined(snapshot.counts),
      createdAt: serverTimestamp(),
    });
    recordFirestoreWrite(1);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `migration_backups/${backupDocId}`);
  }

  let migratedUsers = 0;
  let skippedExistingUsers = 0;
  let migratedStates = 0;
  let migratedExamHistory = 0;
  const passwordResetRequiredUsers: string[] = [];

  // Step 2: Idempotently migrate users preserving immutable IDs (skip if already exists)
  for (const u of snapshot.users) {
    const safeUid = sanitizeDocId(u.id, 'usr');
    const uRef = doc(firestoreDb, 'users', safeUid);
    const existing = await getDoc(uRef);
    recordFirestoreRead(1);
    if (existing.exists()) {
      skippedExistingUsers += 1;
      continue;
    }

    const batch = writeBatch(firestoreDb);
    batch.set(uRef, {
      uid: safeUid,
      username: sanitizeUsername(u.username, safeUid),
      email: u.email.trim().toLowerCase(),
      displayName: u.displayName.slice(0, 80),
      role: u.role,
      status: u.status,
      authProvider: u.authProvider === 'google' ? 'google' : 'password',
      emailVerified: Boolean(u.emailVerified),
      parentalConsentAccepted: Boolean(u.parentalConsentAccepted),
      ...(u.parentalConsentAt ? { parentalConsentAt: u.parentalConsentAt.slice(0, 64) } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
    });
    if (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN') {
      batch.set(doc(firestoreDb, 'admins', safeUid), {
        uid: safeUid,
        role: u.role,
        status: u.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
        grantedBy: fbUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    recordFirestoreWrite(u.role === 'ADMIN' || u.role === 'SUPER_ADMIN' ? 2 : 1, true);
    migratedUsers += 1;
    if (u.requiresPasswordReset) {
      passwordResetRequiredUsers.push(u.email);
    }
  }

  // Step 3: Idempotently migrate student states & exam history subcollection
  for (const st of snapshot.studentStates) {
    const safeUid = sanitizeDocId(st.ownerUserId, 'usr');
    const stRef = doc(firestoreDb, 'student_states', safeUid);
    const existingSt = await getDoc(stRef);
    recordFirestoreRead(1);
    if (!existingSt.exists()) {
      await setDoc(stRef, {
        ...stripUndefined({
          ownerUid: safeUid,
          profile: stripEconomyProfile(st.profile),
          activeSessions: (Array.isArray(st.activeSessions) ? st.activeSessions.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) : []).slice(0, 20),
          wrongBook: st.wrongBook || {},
          dailyPretest: st.dailyPretest || {},
          studyPlan: st.studyPlan || {},
          targetSchools: (Array.isArray(st.targetSchools) ? st.targetSchools.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) : []).slice(0, 30),
          ...(st.legacyClaimedAt ? { legacyClaimedAt: st.legacyClaimedAt.slice(0, 64) } : {}),
        }),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      recordFirestoreWrite(1);
      migratedStates += 1;
    }

    if (Array.isArray(st.history) && st.history.length > 0) {
      for (const sess of st.history) {
        const safeSessId = sanitizeDocId(sess.id, 'sess');
        const hRef = doc(firestoreDb, 'student_states', safeUid, 'exam_history', safeSessId);
        const hExist = await getDoc(hRef);
        recordFirestoreRead(1);
        if (hExist.exists()) continue;
        await setDoc(hRef, {
          id: safeSessId,
          ownerUid: safeUid,
          mode: String(sess.mode || 'practice').slice(0, 32),
          title: String(sess.title || 'ชุดข้อสอบ').slice(0, 200),
          subjectFilter: String(sess.subjectFilter || 'all').slice(0, 32),
          score: Math.max(0, Number(sess.score) || 0),
          totalQuestions: Math.max(0, Number(sess.totalQuestions) || 0),
          accuracy: Math.max(0, Math.min(100, Number(sess.accuracy) || 0)),
          elapsedSec: Math.max(0, Number(sess.elapsedSec) || 0),
          completedAt: String(sess.completedAt || new Date().toISOString()).slice(0, 64),
          sessionData: stripUndefined(sess),
          createdAt: serverTimestamp(),
        });
        recordFirestoreWrite(1);
        migratedExamHistory += 1;
      }
    }
  }

  await writeAuditLogSafe({
    actorUid: fbUser.uid,
    actorRole: 'SUPER_ADMIN',
    eventType: 'SQLITE_FIRESTORE_MIGRATION',
    targetId: backupDocId,
    status: 'SUCCESS',
    detail: `Idempotent migration complete: users=${migratedUsers} (skipped=${skippedExistingUsers}), states=${migratedStates}, history=${migratedExamHistory}, checksum=${snapshot.checksum.slice(0, 16)}`,
  });

  return {
    ok: true,
    backupDocId,
    sourceChecksum: snapshot.checksum,
    migratedUsers,
    skippedExistingUsers,
    migratedStates,
    migratedExamHistory,
    passwordResetRequiredUsers,
    message:
      snapshot.counts.users === 0 && snapshot.counts.studentStates === 0
        ? `ตรวจสอบฐานข้อมูล SQLite เดิมแล้ว (0 บัญชีผู้ใช้, 0 ประวัติการสอบ) — บันทึกจุดตรวจสอบ Migration Manifest (${backupDocId}) ลง Cloud Firestore สำเร็จ โดยเก็บไฟล์สำรอง SQLite เดิมไว้ครบถ้วน`
        : `ย้ายข้อมูลเข้าสู่ Cloud Firestore สำเร็จ (ผู้ใช้ใหม่ ${migratedUsers}, ข้ามที่มีอยู่แล้ว ${skippedExistingUsers}, โปรไฟล์นักเรียน ${migratedStates}, ประวัติสอบ ${migratedExamHistory})`,
  };
}
