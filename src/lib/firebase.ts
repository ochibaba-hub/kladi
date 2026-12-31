import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut as fbSignOut } from 'firebase/auth';
import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  getDocs,
  collection,
  serverTimestamp,
  deleteDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { SavedAvatarRecord, SavedOutfitRecord } from '../shared/types';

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
    userId?: string;
    email?: string | null;
    emailVerified?: boolean;
  };
}

const app = getApps().length ? getApps()[0]! : initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(app);
// Explicitly pass the named Firestore database ID from firebase-applet-config.json
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): FirestoreErrorInfo {
  const user = firebaseAuth.currentUser;
  return {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: user?.uid,
      email: user?.email,
      emailVerified: user?.emailVerified,
    },
  };
}

export async function signInWithGoogleFirebase() {
  const credential = await signInWithPopup(firebaseAuth, googleProvider);
  const user = credential.user;
  const idToken = await user.getIdToken(true);

  // Run Firestore profile sync strictly non-blocking so popup completion never hangs sign-in
  void (async () => {
    try {
      const userRef = doc(db, 'users', user.uid);
      const snap = await getDoc(userRef);
      const displayName = (user.displayName || 'KLADI Member').slice(0, 80);
      if (!snap.exists() && user.emailVerified) {
        await setDoc(userRef, {
          uid: user.uid,
          displayName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      console.warn(
        'Firestore profile sync skipped after Google sign-in:',
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`)
      );
    }
  })();

  return { user, idToken };
}

export async function signOutFirebase() {
  try {
    await fbSignOut(firebaseAuth);
  } catch {
    // Ignore Firebase sign-out errors
  }
}

export async function syncAvatarToFirestore(avatar: SavedAvatarRecord): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user || !user.emailVerified) return;
  const ref = doc(db, 'users', user.uid, 'avatars', avatar.id);
  await setDoc(ref, {
    id: avatar.id,
    ownerId: user.uid,
    name: avatar.name.slice(0, 48),
    source: avatar.source,
    identityNotes: avatar.identityNotes.slice(0, 500),
    activeOutfitId: avatar.activeOutfitId ?? null,
    identity: avatar.identity,
    lastOutfit: avatar.lastOutfit,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function syncOutfitToFirestore(outfit: SavedOutfitRecord): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user || !user.emailVerified) return;
  const ref = doc(db, 'users', user.uid, 'outfits', outfit.id);
  await setDoc(ref, {
    id: outfit.id,
    ownerId: user.uid,
    name: outfit.name.slice(0, 48),
    outfit: outfit.outfit,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function fetchCloudAvatars(): Promise<SavedAvatarRecord[]> {
  const user = firebaseAuth.currentUser;
  if (!user) return [];
  const snap = await getDocs(collection(db, 'users', user.uid, 'avatars'));
  return snap.docs.map((d) => d.data() as SavedAvatarRecord);
}

export async function deleteCloudAvatar(id: string): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user) return;
  await deleteDoc(doc(db, 'users', user.uid, 'avatars', id));
}
