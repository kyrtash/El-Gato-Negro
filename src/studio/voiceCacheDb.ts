export interface StoredVoiceClip {
  key: string;
  shotId: string;
  speaker: string;
  musicCue: string;
  mimeType: 'audio/wav';
  wavBase64: string;
  byteLength: number;
  updatedAt: number;
}

const DB_NAME = 'diorama_voice_cache_v1';
const DB_VERSION = 1;
const STORE_NAME = 'voice_clips';

function openVoiceCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadAllVoiceClipsFromIdb(): Promise<StoredVoiceClip[]> {
  const db = await openVoiceCacheDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as StoredVoiceClip[]) : [];
        resolve(list.filter((item) => item && typeof item.key === 'string' && typeof item.wavBase64 === 'string'));
      };
      req.onerror = () => resolve([]);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
      resolve([]);
    }
  });
}

export async function getVoiceClipFromIdb(key: string): Promise<StoredVoiceClip | null> {
  const db = await openVoiceCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const item = req.result as StoredVoiceClip | undefined;
        resolve(item && typeof item.wavBase64 === 'string' ? item : null);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function saveVoiceClipToIdb(clip: StoredVoiceClip): Promise<void> {
  const db = await openVoiceCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(clip);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
