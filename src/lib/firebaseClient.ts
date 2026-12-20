import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { recordFirestoreQuotaError, recordFirestoreRead } from './firestoreUsage';

export const DEPLOYMENT_OWNER_EMAIL = 'nickyfc69@gmail.com';
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const firebaseClientConfig = Object.freeze({ ...firebaseConfig });

// Reuse existing initialized Firebase app across all modules (Admin Workspace OAuth & User Auth)
export const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(firebaseApp);

// CRITICAL: Explicitly pass the provisioned named Firestore database ID
export const firestoreDb = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errMessage = error instanceof Error ? error.message : String(error);
  if (
    errMessage.toLowerCase().includes('quota') ||
    errMessage.toLowerCase().includes('resource-exhausted')
  ) {
    recordFirestoreQuotaError(errMessage);
  }

  const errInfo: FirestoreErrorInfo = {
    error: errMessage,
    authInfo: {
      userId: firebaseAuth.currentUser?.uid,
      email: firebaseAuth.currentUser?.email,
      emailVerified: firebaseAuth.currentUser?.emailVerified,
      isAnonymous: firebaseAuth.currentUser?.isAnonymous,
      tenantId: firebaseAuth.currentUser?.tenantId,
      providerInfo:
        firebaseAuth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };

  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface FirestoreConnectivityStatus {
  ok: boolean;
  offline: boolean;
  databaseId: string;
  projectId: string;
  message: string;
}

/**
 * Verifies live connectivity against the provisioned Firestore database.
 */
export async function testFirestoreConnection(): Promise<FirestoreConnectivityStatus> {
  try {
    await getDocFromServer(doc(firestoreDb, 'test', 'connection'));
    recordFirestoreRead(1);
    return {
      ok: true,
      offline: false,
      databaseId: FIRESTORE_DATABASE_ID,
      projectId: FIREBASE_PROJECT_ID,
      message: 'เชื่อมต่อ Cloud Firestore สำเร็จ',
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (Firestore client offline).');
      return {
        ok: false,
        offline: true,
        databaseId: FIRESTORE_DATABASE_ID,
        projectId: FIREBASE_PROJECT_ID,
        message: 'ไม่สามารถเชื่อมต่อ Cloud Firestore ได้ (client offline) กรุณาตรวจสอบเครือข่ายและการตั้งค่า Firebase',
      };
    }
    // Permission denied on /test/connection before sign-in still confirms Firestore endpoint is reachable
    if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('missing or insufficient')) {
      return {
        ok: true,
        offline: false,
        databaseId: FIRESTORE_DATABASE_ID,
        projectId: FIREBASE_PROJECT_ID,
        message: 'เชื่อมต่อ Cloud Firestore สำเร็จ (รอการยืนยันตัวตน)',
      };
    }
    return {
      ok: false,
      offline: false,
      databaseId: FIRESTORE_DATABASE_ID,
      projectId: FIREBASE_PROJECT_ID,
      message: msg,
    };
  }
}
