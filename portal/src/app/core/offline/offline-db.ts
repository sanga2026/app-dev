/**
 * Offline mode's storage on this PC (IndexedDB — survives a reload, a closed
 * window and a restart). See docs/offline-mode.md.
 *
 *  entries — every entry taken while offline, keyed by its own id
 *  kv      — small values: device ID, receipt counter, the encryption key,
 *            the encrypted branch snapshot
 *  http    — encrypted copies of pages' data (GET responses) saved while
 *            online, so the normal screens still open with no connection
 */
const DB_NAME = 'banking-offline';
const DB_VERSION = 2;

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('entries')) {
        const s = db.createObjectStore('entries', { keyPath: 'id' });
        s.createIndex('userId', 'userId');
      }
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('http')) {
        const h = db.createObjectStore('http', { keyPath: 'key' });
        h.createIndex('savedAt', 'savedAt');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbPromise = null; reject(req.error); };
  });
  return dbPromise;
}

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

type Store = 'entries' | 'kv' | 'http';

export const OfflineDb = {
  async put<T>(store: 'entries' | 'http', value: T): Promise<void> {
    const db = await open();
    await done(db.transaction(store, 'readwrite').objectStore(store).put(value as any));
  },

  async get<T>(store: 'entries' | 'http', id: string): Promise<T | undefined> {
    const db = await open();
    return done(db.transaction(store).objectStore(store).get(id)) as Promise<T | undefined>;
  },

  async all<T>(store: 'entries'): Promise<T[]> {
    const db = await open();
    return done(db.transaction(store).objectStore(store).getAll()) as Promise<T[]>;
  },

  async remove(store: Store, key: string): Promise<void> {
    const db = await open();
    await done(db.transaction(store, 'readwrite').objectStore(store).delete(key));
  },

  async clear(store: Store): Promise<void> {
    const db = await open();
    await done(db.transaction(store, 'readwrite').objectStore(store).clear());
  },

  async count(store: Store): Promise<number> {
    const db = await open();
    return done(db.transaction(store).objectStore(store).count());
  },

  /** Drop the oldest `n` saved pages. */
  async dropOldest(n: number): Promise<void> {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('http', 'readwrite');
      let left = n;
      const cur = tx.objectStore('http').index('savedAt').openCursor();
      cur.onsuccess = () => {
        const c = cur.result;
        if (c && left-- > 0) { c.delete(); c.continue(); }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  async getKv<T>(key: string): Promise<T | undefined> {
    const db = await open();
    return done(db.transaction('kv').objectStore('kv').get(key)) as Promise<T | undefined>;
  },

  async setKv(key: string, value: unknown): Promise<void> {
    const db = await open();
    await done(db.transaction('kv', 'readwrite').objectStore('kv').put(value, key));
  },

  /** Next receipt number for this PC. Read and write in ONE transaction, so
   *  two tabs can never hand out the same number. */
  async nextSequence(): Promise<number> {
    const db = await open();
    return new Promise<number>((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      const store = tx.objectStore('kv');
      const req = store.get('receiptSeq');
      let next = 1;
      req.onsuccess = () => {
        next = (Number(req.result) || 0) + 1;
        store.put(next, 'receiptSeq');
      };
      tx.oncomplete = () => resolve(next);
      tx.onerror = () => reject(tx.error);
    });
  },
};

/**
 * Encryption for member data kept on the PC (the branch snapshot and saved
 * pages). The key is a NON-EXTRACTABLE browser key kept in IndexedDB: the
 * data survives a restart — the line can be down for days and the PC
 * switched off at night — but the key itself can never be read out or
 * copied, so the saved files are useless off this browser profile. Both are
 * erased at sign-out. Waiting entries are not encrypted this way: losing the
 * key must never lose a member's cash entry.
 */
async function storeKey(create: boolean): Promise<CryptoKey | null> {
  const existing = await OfflineDb.getKv<CryptoKey>('cacheKey');
  if (existing) return existing;
  if (!create) return null;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await OfflineDb.setKv('cacheKey', key);
  return key;
}

export interface Sealed { iv: number[]; data: ArrayBuffer }

export const OfflineCrypto = {
  async seal(value: unknown): Promise<Sealed> {
    const key = (await storeKey(true))!;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value)));
    return { iv: [...iv], data };
  },

  async open<T>(sealed: Sealed | undefined): Promise<T | null> {
    if (!sealed) return null;
    const key = await storeKey(false);
    if (!key) return null;
    try {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(sealed.iv) }, key, sealed.data);
      return JSON.parse(new TextDecoder().decode(plain)) as T;
    } catch {
      return null;
    }
  },
};

/** Who may work offline on this PC (saved at sign-in). */
export const OFFLINE_PASS_KEY = 'offlinePass';

/** Called at sign-out: forget who may work offline, the member list and the
 *  saved pages. Waiting entries are kept on purpose — they are cash (or
 *  forms) already taken, and they are sent the next time the same person
 *  signs in. */
export async function forgetOfflineCopies(): Promise<void> {
  localStorage.removeItem(OFFLINE_PASS_KEY);
  try {
    await OfflineDb.remove('kv', 'snapshot');
    await OfflineDb.remove('kv', 'cacheKey');
    await OfflineDb.clear('http');
  } catch { /* storage unavailable — nothing saved */ }
}
