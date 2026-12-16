/**
 * The Offline counter's storage on this PC (IndexedDB — survives a reload, a
 * closed window and a restart, unlike memory or sessionStorage).
 *
 *  entries — every entry taken on the counter, keyed by its own id
 *  kv      — small values: the device ID, the receipt counter, the
 *            encrypted branch snapshot
 */
const DB_NAME = 'banking-offline';
const DB_VERSION = 1;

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

export const OfflineDb = {
  async put<T>(store: 'entries', value: T): Promise<void> {
    const db = await open();
    await done(db.transaction(store, 'readwrite').objectStore(store).put(value as any));
  },

  async get<T>(store: 'entries', id: string): Promise<T | undefined> {
    const db = await open();
    return done(db.transaction(store).objectStore(store).get(id)) as Promise<T | undefined>;
  },

  async all<T>(store: 'entries'): Promise<T[]> {
    const db = await open();
    return done(db.transaction(store).objectStore(store).getAll()) as Promise<T[]>;
  },

  async remove(store: 'entries' | 'kv', key: string): Promise<void> {
    const db = await open();
    await done(db.transaction(store, 'readwrite').objectStore(store).delete(key));
  },

  async getKv<T>(key: string): Promise<T | undefined> {
    const db = await open();
    return done(db.transaction('kv').objectStore('kv').get(key)) as Promise<T | undefined>;
  },

  async setKv(key: string, value: unknown): Promise<void> {
    const db = await open();
    await done(db.transaction('kv', 'readwrite').objectStore('kv').put(value, key));
  },

  /** Next receipt number for this PC. The read and the write happen in ONE
   *  transaction, so two tabs can never hand out the same number. */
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
 * Encryption for the branch snapshot (member names and balances). The key is
 * made per sign-in session and kept in sessionStorage, so it disappears when
 * the window is closed: the copy saved on disk then cannot be read, and the
 * counter falls back to typing the account number. Waiting entries are NOT
 * encrypted this way — losing the key must never lose a member's cash entry.
 */
const KEY_SLOT = 'offlineSnapshotKey';

async function sessionKey(create: boolean): Promise<CryptoKey | null> {
  const saved = sessionStorage.getItem(KEY_SLOT);
  if (saved) {
    const raw = Uint8Array.from(atob(saved), (c) => c.charCodeAt(0));
    return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  }
  if (!create) return null;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key));
  sessionStorage.setItem(KEY_SLOT, btoa(String.fromCharCode(...raw)));
  return key;
}

export const OfflineCrypto = {
  async seal(value: unknown): Promise<{ iv: number[]; data: ArrayBuffer }> {
    const key = (await sessionKey(true))!;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value)));
    return { iv: [...iv], data };
  },

  async open<T>(sealed: { iv: number[]; data: ArrayBuffer } | undefined): Promise<T | null> {
    if (!sealed) return null;
    const key = await sessionKey(false);
    if (!key) return null;
    try {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(sealed.iv) }, key, sealed.data);
      return JSON.parse(new TextDecoder().decode(plain)) as T;
    } catch {
      return null;
    }
  },

  forget(): void {
    sessionStorage.removeItem(KEY_SLOT);
  },
};

/** Called at sign-out: forget who may use the counter and the member list.
 *  Waiting entries are kept on purpose — they are cash already taken, and
 *  they are sent the next time the same person signs in. */
export const OFFLINE_PASS_KEY = 'offlinePass';

export async function forgetOfflineCopies(): Promise<void> {
  localStorage.removeItem(OFFLINE_PASS_KEY);
  OfflineCrypto.forget();
  try { await OfflineDb.remove('kv', 'snapshot'); } catch { /* storage unavailable — nothing saved */ }
}
