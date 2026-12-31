import type { AvatarIdentity, AvatarPoseId, OutfitConfig } from '../shared/types';

const DB_NAME = 'kladi_avatar_studio_db';
const DB_VERSION = 1;
const STORE_NAME = 'glb_models';
const STATE_KEY_PREFIX = 'kladi_avatar_studio_state_v1_';

export interface PersistedGlbRecord {
  key: string;
  fileName: string;
  buffer: ArrayBuffer;
  sourceUrl?: string;
  byteLength: number;
  updatedAt: string;
}

export interface PersistedStudioState {
  avatarName: string;
  identity: AvatarIdentity;
  outfit: OutfitConfig;
  pose: AvatarPoseId;
  garmentsApplied?: boolean;
  updatedAt: string;
}

function scopeKey(userId?: string | null): string {
  const clean = (userId || '').trim();
  return clean ? `user_${clean}` : 'guest';
}

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openAvatarDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbAvailable()) {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open avatar storage database.'));
  });
}

export async function savePersistedGlb(params: {
  userId?: string | null;
  fileName: string;
  buffer: ArrayBuffer;
  sourceUrl?: string;
}): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const key = scopeKey(params.userId);
  // Clone buffer so Three.js / GLTFLoader transfers never detach our stored copy
  const safeBuffer = params.buffer.slice(0);
  const record: PersistedGlbRecord = {
    key,
    fileName: params.fileName || 'custom-avatar.glb',
    buffer: safeBuffer,
    sourceUrl: params.sourceUrl,
    byteLength: safeBuffer.byteLength,
    updatedAt: new Date().toISOString(),
  };

  const db = await openAvatarDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to persist GLB avatar.'));
    });
  } finally {
    db.close();
  }
}

export async function loadPersistedGlb(userId?: string | null): Promise<PersistedGlbRecord | null> {
  if (!isIndexedDbAvailable()) return null;
  const db = await openAvatarDb();
  try {
    const primaryKey = scopeKey(userId);
    const readByKey = (k: string) =>
      new Promise<PersistedGlbRecord | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(k);
        req.onsuccess = () => resolve((req.result as PersistedGlbRecord | undefined) || null);
        req.onerror = () => reject(req.error || new Error('Failed to read saved GLB avatar.'));
      });

    const found = await readByKey(primaryKey);
    if (found && found.buffer instanceof ArrayBuffer && found.buffer.byteLength > 0) {
      return found;
    }

    // If user signed in after uploading as guest, offer seamless continuity from guest slot
    if (primaryKey !== 'guest') {
      const guestFound = await readByKey('guest');
      if (guestFound && guestFound.buffer instanceof ArrayBuffer && guestFound.buffer.byteLength > 0) {
        return guestFound;
      }
    }
    return null;
  } finally {
    db.close();
  }
}

export async function clearPersistedGlb(userId?: string | null): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openAvatarDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(scopeKey(userId));
      // Also clear guest slot when signed-in user explicitly deletes their active avatar
      if (scopeKey(userId) !== 'guest') {
        store.delete('guest');
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to remove saved GLB avatar.'));
    });
  } finally {
    db.close();
  }
}

export function savePersistedStudioState(
  state: Omit<PersistedStudioState, 'updatedAt'>,
  userId?: string | null
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const payload: PersistedStudioState = {
      ...state,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(STATE_KEY_PREFIX + scopeKey(userId), JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function loadPersistedStudioState(userId?: string | null): PersistedStudioState | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw =
      window.localStorage.getItem(STATE_KEY_PREFIX + scopeKey(userId)) ||
      (scopeKey(userId) !== 'guest'
        ? window.localStorage.getItem(STATE_KEY_PREFIX + 'guest')
        : null);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedStudioState>;
    if (!parsed || typeof parsed !== 'object' || !parsed.identity || !parsed.outfit) return null;
    return {
      avatarName: typeof parsed.avatarName === 'string' && parsed.avatarName.trim() ? parsed.avatarName : 'My 3D Avatar',
      identity: parsed.identity,
      outfit: parsed.outfit,
      pose: parsed.pose || 'natural',
      garmentsApplied: Boolean(parsed.garmentsApplied),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}
