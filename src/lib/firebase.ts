import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();

// In-memory bearer token for campus email/password sessions (never persisted in localStorage)
let inMemoryCampusToken: string | null = null;

export function setCampusSessionToken(token: string | null) {
  inMemoryCampusToken = token;
}

export function getCampusSessionToken(): string | null {
  return inMemoryCampusToken;
}

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);

export async function logOutAll() {
  inMemoryCampusToken = null;
  if (auth.currentUser) {
    await signOut(auth);
  }
}

export async function getActiveAuthToken(): Promise<string | null> {
  if (inMemoryCampusToken) return inMemoryCampusToken;
  await auth.authStateReady();
  if (auth.currentUser) {
    return auth.currentUser.getIdToken();
  }
  return null;
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await getActiveAuthToken();
  const headers = new Headers(init.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
