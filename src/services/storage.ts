import type {
  BikeConfig,
  EnduranceSessionSummary,
  RiderProfile,
  SavedFitSession,
} from '../engine/types';

const DB_NAME = 'velofit_studio_db';
const DB_VERSION = 1;

const STORES = {
  STATE: 'app_state',
  FIT_SESSIONS: 'fit_sessions',
  VIDEO_BLOBS: 'video_blobs',
  ENDURANCE_SESSIONS: 'endurance_sessions',
} as const;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.STATE)) {
        db.createObjectStore(STORES.STATE);
      }
      if (!db.objectStoreNames.contains(STORES.FIT_SESSIONS)) {
        db.createObjectStore(STORES.FIT_SESSIONS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.VIDEO_BLOBS)) {
        db.createObjectStore(STORES.VIDEO_BLOBS);
      }
      if (!db.objectStoreNames.contains(STORES.ENDURANCE_SESSIONS)) {
        db.createObjectStore(STORES.ENDURANCE_SESSIONS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txPromise<T>(
  storeName: string,
  mode: IDBTransactionMode,
  op: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = op(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      })
  );
}

export async function saveRiderProfile(profile: RiderProfile): Promise<void> {
  await txPromise(STORES.STATE, 'readwrite', (s) => s.put(profile, 'rider_profile'));
}

export async function loadRiderProfile(): Promise<RiderProfile | null> {
  try {
    const res = await txPromise<RiderProfile | undefined>(STORES.STATE, 'readonly', (s) =>
      s.get('rider_profile')
    );
    return res ?? null;
  } catch {
    return null;
  }
}

export async function saveBikeGarage(bikes: BikeConfig[]): Promise<void> {
  await txPromise(STORES.STATE, 'readwrite', (s) => s.put(bikes, 'bike_garage'));
}

export async function loadBikeGarage(): Promise<BikeConfig[] | null> {
  try {
    const res = await txPromise<BikeConfig[] | undefined>(STORES.STATE, 'readonly', (s) =>
      s.get('bike_garage')
    );
    return res ?? null;
  } catch {
    return null;
  }
}

export async function saveFitSession(
  session: SavedFitSession,
  videoBlob?: Blob | null
): Promise<void> {
  await txPromise(STORES.FIT_SESSIONS, 'readwrite', (s) => s.put(session));
  if (videoBlob) {
    await txPromise(STORES.VIDEO_BLOBS, 'readwrite', (s) => s.put(videoBlob, session.id));
  }
}

export async function listFitSessions(): Promise<SavedFitSession[]> {
  try {
    const all = await txPromise<SavedFitSession[]>(STORES.FIT_SESSIONS, 'readonly', (s) =>
      s.getAll()
    );
    return (all || []).sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
  } catch {
    return [];
  }
}

export async function getSessionVideoBlob(sessionId: string): Promise<Blob | null> {
  try {
    const blob = await txPromise<Blob | undefined>(STORES.VIDEO_BLOBS, 'readonly', (s) =>
      s.get(sessionId)
    );
    return blob ?? null;
  } catch {
    return null;
  }
}

export async function deleteFitSession(sessionId: string): Promise<void> {
  await txPromise(STORES.FIT_SESSIONS, 'readwrite', (s) => s.delete(sessionId));
  await txPromise(STORES.VIDEO_BLOBS, 'readwrite', (s) => s.delete(sessionId));
}

export async function saveEnduranceSession(session: EnduranceSessionSummary): Promise<void> {
  await txPromise(STORES.ENDURANCE_SESSIONS, 'readwrite', (s) => s.put(session));
}

export async function listEnduranceSessions(): Promise<EnduranceSessionSummary[]> {
  try {
    const all = await txPromise<EnduranceSessionSummary[]>(
      STORES.ENDURANCE_SESSIONS,
      'readonly',
      (s) => s.getAll()
    );
    return (all || []).sort((a, b) => b.startedAtIso.localeCompare(a.startedAtIso));
  } catch {
    return [];
  }
}

export async function deleteEnduranceSession(sessionId: string): Promise<void> {
  await txPromise(STORES.ENDURANCE_SESSIONS, 'readwrite', (s) => s.delete(sessionId));
}

/**
 * Download a Blob or JSON file directly to Samsung S21 / local device storage.
 */
export function downloadBlobLocally(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
