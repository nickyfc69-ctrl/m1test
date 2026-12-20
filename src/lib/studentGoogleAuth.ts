import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { firebaseAuth } from './firebaseClient';

/**
 * Separated User Google Sign-In helper (Students & Parents).
 * STRICTLY requests basic identity only (NO Google Drive or Google Sheets scopes!).
 * Admin Cloud Provisioning OAuth remains completely isolated in src/lib/googleAuth.ts.
 */
export async function signInBasicGoogleForIdToken(): Promise<{
  idToken: string;
  email: string;
  displayName: string;
}> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(firebaseAuth, provider);
  const idToken = await result.user.getIdToken(true);
  if (!idToken) {
    throw new Error('ไม่สามารถรับ ID Token จาก Google ได้');
  }
  return {
    idToken,
    email: result.user.email || '',
    displayName: result.user.displayName || result.user.email || 'Google User',
  };
}
