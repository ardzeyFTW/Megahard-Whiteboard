import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import { getFirebaseAuth } from './config';

export interface AuthUserSummary {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
}

function summarize(user: User | null): AuthUserSummary | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email ?? '',
    displayName: user.displayName?.trim() || user.email?.split('@')[0] || 'Account',
    photoURL: user.photoURL ?? null,
  };
}

export function friendlyAuthError(err: unknown): string {
  const code = typeof err === 'object' && err && 'code' in err ? String((err as { code: unknown }).code) : '';
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Sign-in popup was closed before finishing.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in popup. Allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet authorized for Google Sign-In. Add it in Firebase Console → Authentication → Settings → Authorized domains.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/user-disabled':
      return 'This account has been disabled.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'Network error. Check your internet connection and try again.';
    default:
      return err instanceof Error && err.message ? err.message : 'Authentication failed. Please try again.';
  }
}

export function getCurrentUser(): AuthUserSummary | null {
  const auth = getFirebaseAuth();
  return summarize(auth?.currentUser ?? null);
}

export function onAuthChange(cb: (user: AuthUserSummary | null) => void): () => void {
  const auth = getFirebaseAuth();
  if (!auth) {
    cb(null);
    return () => undefined;
  }
  const unsub: Unsubscribe = onAuthStateChanged(auth, (user) => cb(summarize(user)));
  return unsub;
}

export async function signInWithGoogle(): Promise<AuthUserSummary> {
  const auth = getFirebaseAuth();
  if (!auth) throw new Error('Cloud sign-in is not configured in this build.');
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return summarize(cred.user)!;
}

export async function signInWithEmail(email: string, password: string): Promise<AuthUserSummary> {
  const auth = getFirebaseAuth();
  if (!auth) throw new Error('Cloud sign-in is not configured in this build.');
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return summarize(cred.user)!;
}

export async function signUpWithEmail(email: string, password: string, displayName?: string): Promise<AuthUserSummary> {
  const auth = getFirebaseAuth();
  if (!auth) throw new Error('Cloud sign-in is not configured in this build.');
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const trimmedName = displayName?.trim();
  if (trimmedName) {
    await updateProfile(cred.user, { displayName: trimmedName.slice(0, 80) });
  }
  return summarize(cred.user)!;
}

export async function sendPasswordReset(email: string): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth) throw new Error('Cloud sign-in is not configured in this build.');
  await sendPasswordResetEmail(auth, email.trim());
}

export async function signOutUser(): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth) return;
  await signOut(auth);
}
