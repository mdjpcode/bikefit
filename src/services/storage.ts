import { isDemoBike, isDemoRide, isDemoRider } from '../demo/legacy';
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

// Wait for commit (a successful request can still be rolled back), and keep a
// report and its video in the same transaction, including on quota failures.
async function transaction<T>(
  stores: string | string[],
  mode: IDBTransactionMode,
  op: (tx: IDBTransaction) => IDBRequest<T>
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      tx.onabort = () => reject(tx.error ?? new Error('Storage transaction aborted.'));
      try {
        const request = op(tx);
        tx.oncomplete = () => resolve(request.result);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  } finally {
    db.close();
  }
}

function txPromise<T>(
  storeName: string,
  mode: IDBTransactionMode,
  op: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return transaction(storeName, mode, (tx) => op(tx.objectStore(storeName)));
}

export async function saveRiderProfile(profile: RiderProfile): Promise<void> {
  if (isDemoRider(profile)) return;
  await txPromise(STORES.STATE, 'readwrite', (s) => s.put(profile, 'rider_profile'));
}

export async function loadRiderProfile(): Promise<RiderProfile | null> {
  try {
    const res = await txPromise<RiderProfile | undefined>(STORES.STATE, 'readonly', (s) =>
      s.get('rider_profile')
    );
    return res && !isDemoRider(res) ? res : null;
  } catch {
    return null;
  }
}

export async function saveBikeGarage(bikes: BikeConfig[], selectedBikeId: string): Promise<void> {
  const personal = bikes.filter((bike) => !isDemoBike(bike));
  if (!personal.length) return;
  await txPromise(STORES.STATE, 'readwrite', (store) => {
    store.put(selectedBikeId, 'selected_bike_id');
    return store.put(personal, 'bike_garage');
  });
}

export async function loadSelectedBikeId(): Promise<string | undefined> {
  return txPromise<string | undefined>(STORES.STATE, 'readonly', (s) => s.get('selected_bike_id'))
    .catch(() => undefined);
}

export async function loadBikeGarage(): Promise<BikeConfig[] | null> {
  try {
    const res = await txPromise<BikeConfig[] | undefined>(STORES.STATE, 'readonly', (s) =>
      s.get('bike_garage')
    );
    return res?.filter((bike) => !isDemoBike(bike)) ?? null;
  } catch {
    return null;
  }
}

export async function saveFitSession(
  session: SavedFitSession,
  videoBlob?: Blob | null
): Promise<void> {
  if (session.isDemo) return;
  await transaction([STORES.FIT_SESSIONS, STORES.VIDEO_BLOBS], 'readwrite', (tx) => {
    if (videoBlob) tx.objectStore(STORES.VIDEO_BLOBS).put(videoBlob, session.id);
    return tx.objectStore(STORES.FIT_SESSIONS).put(session);
  });
}

export async function listFitSessions(): Promise<SavedFitSession[]> {
  try {
    const all = await txPromise<SavedFitSession[]>(STORES.FIT_SESSIONS, 'readonly', (s) =>
      s.getAll()
    );
    return all.filter((s) => !s.isDemo).sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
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
  await transaction([STORES.FIT_SESSIONS, STORES.VIDEO_BLOBS], 'readwrite', (tx) => {
    tx.objectStore(STORES.VIDEO_BLOBS).delete(sessionId);
    return tx.objectStore(STORES.FIT_SESSIONS).delete(sessionId);
  });
}

export async function saveEnduranceSession(session: EnduranceSessionSummary): Promise<void> {
  if (isDemoRide(session)) return;
  await enqueueDraft(async () => {
    await transaction([STORES.STATE, STORES.ENDURANCE_SESSIONS], 'readwrite', tx => {
      tx.objectStore(STORES.STATE).delete(draftKey);
      return tx.objectStore(STORES.ENDURANCE_SESSIONS).put(session);
    });
  });
}

export async function listEnduranceSessions(): Promise<EnduranceSessionSummary[]> {
  try {
    const all = await txPromise<EnduranceSessionSummary[]>(
      STORES.ENDURANCE_SESSIONS,
      'readonly',
      (s) => s.getAll()
    );
    return all.filter((s) => !isDemoRide(s)).sort((a, b) => b.startedAtIso.localeCompare(a.startedAtIso));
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

export async function importBundle(bundle: import('./syncBundle').VeloFitSyncBundle) {
  await transaction([STORES.STATE, STORES.FIT_SESSIONS, STORES.ENDURANCE_SESSIONS], 'readwrite', tx => {
    const state = tx.objectStore(STORES.STATE);
    if (bundle.rider && !isDemoRider(bundle.rider)) state.put(bundle.rider, 'rider_profile');
    const bikes = bundle.bikes.filter(b => !isDemoBike(b));
    if (bikes.length) {
      state.put(bikes, 'bike_garage');
      state.put(bikes[0].id, 'selected_bike_id');
    }
    // Check keys inside this transaction so another tab cannot race an import.
    function append(storeName: string, rows: { id: string }[]) {
      const store = tx.objectStore(storeName);
      const keys = store.getAllKeys();
      keys.onsuccess = () => {
        const seen = new Set(keys.result);
        for (const row of rows) {
          if (seen.has(row.id)) continue;
          store.add(row);
          seen.add(row.id);
        }
      };
      return keys;
    }
    append(STORES.FIT_SESSIONS, bundle.fitSessions.filter(s => !s.isDemo));
    return append(STORES.ENDURANCE_SESSIONS, bundle.enduranceSessions.filter(s => !isDemoRide(s)));
  });
}

export interface MonitorDraft {
  session: EnduranceSessionSummary;
  facing: 'left' | 'right';
}

const draftKey = 'camera_monitor_draft';
// Serialize saves with navigation and recovery, including the last unmount flush.
let pendingDraft = Promise.resolve();
function enqueueDraft(operation: () => Promise<void>) {
  const result = pendingDraft.then(operation);
  pendingDraft = result.catch(() => {});
  return result;
}

export async function loadMonitorDraft(): Promise<MonitorDraft | undefined> {
  await pendingDraft;
  return txPromise(STORES.STATE, 'readonly', store => store.get(draftKey));
}

export function writeMonitorDraft(draft?: MonitorDraft) {
  return enqueueDraft(async () => {
    if (!draft) await txPromise(STORES.STATE, 'readwrite', store => store.delete(draftKey));
    else if (!isDemoRide(draft.session)) {
      await txPromise(STORES.STATE, 'readwrite', store => store.put(draft, draftKey));
    }
  });
}
