import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getAuth, signInAnonymously, type Auth } from 'firebase/auth';
import {
  getFirestore,
  collection,
  addDoc,
  query,
  orderBy,
  limit,
  getDocs,
  serverTimestamp,
  type Firestore,
} from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyBY3iplCoVxy7EuRLxqO2VCISAYtSGP6ck',
  authDomain: 'polygon-protocol.firebaseapp.com',
  projectId: 'polygon-protocol',
  storageBucket: 'polygon-protocol.firebasestorage.app',
  messagingSenderId: '907428702182',
  appId: '1:907428702182:web:63f2419705ba3e6ce39827',
  measurementId: 'G-B32YFSRKB5',
};

const CALLSIGN_STORAGE_KEY = 'polygon_protocol_callsign';

export interface LeaderboardEntry {
  id: string;
  name: string;
  score: number;
  wave: number;
  shape: string;
}

export type LeaderboardStatus = 'idle' | 'loading' | 'ready' | 'offline';

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;
let initPromise: Promise<boolean> | null = null;
let isOffline = false;

export function getSavedCallsign(): string {
  try {
    const raw = window.localStorage.getItem(CALLSIGN_STORAGE_KEY);
    return raw ? raw.toUpperCase().slice(0, 12) : '';
  } catch {
    return '';
  }
}

export function saveCallsign(value: string): void {
  try {
    const cleaned = value.trim().toUpperCase().slice(0, 12);
    window.localStorage.setItem(CALLSIGN_STORAGE_KEY, cleaned);
  } catch {
    // ignore storage errors
  }
}

export function isLeaderboardOffline(): boolean {
  return isOffline;
}

export function initLeaderboard(): Promise<boolean> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      appInstance = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
      authInstance = getAuth(appInstance);
      dbInstance = getFirestore(appInstance);
      await signInAnonymously(authInstance);
      isOffline = false;
      return true;
    } catch {
      isOffline = true;
      return false;
    }
  })();

  return initPromise;
}

export async function fetchTopScores(): Promise<{ ok: boolean; entries: LeaderboardEntry[] }> {
  const ready = await initLeaderboard();
  if (!ready || !dbInstance) {
    isOffline = true;
    return { ok: false, entries: [] };
  }

  try {
    const q = query(collection(dbInstance, 'leaderboard'), orderBy('score', 'desc'), limit(10));
    const snap = await getDocs(q);
    const entries: LeaderboardEntry[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      entries.push({
        id: docSnap.id,
        name: typeof data.name === 'string' && data.name.trim() ? data.name.trim().slice(0, 12) : 'ANON',
        score: typeof data.score === 'number' ? Math.floor(data.score) : 0,
        wave: typeof data.wave === 'number' ? Math.max(1, Math.floor(data.wave)) : 1,
        shape: typeof data.shape === 'string' && data.shape.trim() ? data.shape.trim().toUpperCase() : 'TRIANGLE',
      });
    });
    isOffline = false;
    return { ok: true, entries };
  } catch {
    isOffline = true;
    return { ok: false, entries: [] };
  }
}

export async function submitScore(
  rawName: string,
  score: number,
  wave: number,
  shape: string,
): Promise<boolean> {
  const ready = await initLeaderboard();
  if (!ready || !dbInstance) {
    isOffline = true;
    return false;
  }

  const sanitizedName = rawName.trim().toUpperCase().replace(/[^A-Z0-9 _-]/g, '').slice(0, 12) || 'ANON';
  saveCallsign(sanitizedName);

  try {
    await addDoc(collection(dbInstance, 'leaderboard'), {
      name: sanitizedName,
      score: Math.max(0, Math.floor(score)),
      wave: Math.max(1, Math.floor(wave)),
      shape: shape.trim().toUpperCase() || 'TRIANGLE',
      createdAt: serverTimestamp(),
    });
    isOffline = false;
    return true;
  } catch {
    isOffline = true;
    return false;
  }
}
