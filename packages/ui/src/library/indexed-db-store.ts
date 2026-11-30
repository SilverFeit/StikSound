import {
  cleanCollectionName,
  cleanLibrarySourceName,
  newCollectionId,
  newLibraryId,
  normalizeStoredEntry,
  nowIso,
  prepareLibraryPut
} from "./classify";
import type {
  LibraryCollection,
  LibraryConsent,
  LibraryEntryMeta,
  LibraryStatus,
  LibraryStore,
  LibraryThumbnailData
} from "./types";

const DB_NAME = "stiksound-library";
const DB_VERSION = 2;
const CONSENT_KEY = "stiksound.library.consent";
const AUTOSAVE_KEY = "stiksound.library.autosave";

function readConsent(): LibraryConsent {
  try {
    const raw = localStorage.getItem(CONSENT_KEY);
    if (raw === "accepted" || raw === "declined") return raw;
  } catch {
    // Private mode can block localStorage. Treat that as no decision yet.
  }
  return "unset";
}

function writeConsent(value: LibraryConsent): void {
  try {
    if (value === "unset") localStorage.removeItem(CONSENT_KEY);
    else localStorage.setItem(CONSENT_KEY, value);
  } catch {
    throw new Error("library-consent-unavailable");
  }
}

function readAutoSave(): boolean {
  try {
    return localStorage.getItem(AUTOSAVE_KEY) !== "false";
  } catch {
    return true;
  }
}

function writeAutoSave(enabled: boolean): void {
  try {
    localStorage.setItem(AUTOSAVE_KEY, enabled ? "true" : "false");
  } catch {
    // Non-fatal if storage is restricted
  }
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("indexeddb-request-failed"));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("indexeddb-write-failed"));
    tx.onabort = () => reject(tx.error ?? new Error("indexeddb-write-failed"));
  });
}

function openLibraryDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    throw new Error("indexeddb-unavailable");
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("entries")) {
        const entries = db.createObjectStore("entries", { keyPath: "id" });
        entries.createIndex("byHash", "contentHash", { unique: false });
      }
      if (!db.objectStoreNames.contains("blobs")) {
        db.createObjectStore("blobs");
      }
      if (!db.objectStoreNames.contains("collections")) {
        db.createObjectStore("collections", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("thumbs")) {
        db.createObjectStore("thumbs");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("indexeddb-open-failed"));
  });
}

function bytesFromStored(stored: unknown): Uint8Array | null {
  if (!stored) return null;
  if (stored instanceof ArrayBuffer) {
    if (stored.byteLength === 0) return null;
    return new Uint8Array(stored.slice(0));
  }
  if (ArrayBuffer.isView(stored)) {
    if (stored.byteLength === 0) return null;
    const view = new Uint8Array(stored.buffer, stored.byteOffset, stored.byteLength);
    const copy = new Uint8Array(view.byteLength);
    copy.set(view);
    return copy;
  }
  return null;
}

function thumbFromStored(stored: unknown): LibraryThumbnailData | null {
  if (!stored || typeof stored !== "object") return null;
  const obj = stored as { bytes?: unknown; mime?: unknown };
  const bytes = bytesFromStored(obj.bytes);
  const mime = typeof obj.mime === "string" && obj.mime.startsWith("image/") ? obj.mime : null;
  if (!bytes || !mime) return null;
  return { bytes, mime };
}

function sortByLastUsed(entries: LibraryEntryMeta[]): LibraryEntryMeta[] {
  return [...entries].sort((a, b) => (a.lastUsedAt < b.lastUsedAt ? 1 : a.lastUsedAt > b.lastUsedAt ? -1 : 0));
}

/**
 * Browser library. The database is opened only after the user accepts,
 * so a refusal does not create origin storage for media.
 */
export function createIndexedDbLibraryStore(): LibraryStore {
  let dbPromise: Promise<IDBDatabase> | null = null;

  const getDb = (): Promise<IDBDatabase> => {
    if (!dbPromise) {
      dbPromise = openLibraryDb().then(
        (db) => {
          db.onversionchange = () => {
            db.close();
            dbPromise = null;
          };
          db.onclose = () => {
            dbPromise = null;
          };
          return db;
        },
        (err) => {
          dbPromise = null;
          throw err;
        }
      );
    }
    return dbPromise;
  };

  const status = async (): Promise<LibraryStatus> => ({
    consent: readConsent(),
    locationLabel: null,
    autoSave: readAutoSave()
  });

  const updateEntry = async (
    id: string,
    updater: (current: LibraryEntryMeta, tx: IDBTransaction) => LibraryEntryMeta | null
  ): Promise<LibraryEntryMeta | null> => {
    if (readConsent() !== "accepted") return null;
    const db = await getDb();
    const tx = db.transaction("entries", "readwrite");
    const store = tx.objectStore("entries");
    return await new Promise<LibraryEntryMeta | null>((resolve, reject) => {
      let result: LibraryEntryMeta | null = null;
      const lookup = store.get(id);
      lookup.onerror = () => reject(lookup.error ?? new Error("indexeddb-request-failed"));
      lookup.onsuccess = () => {
        const normalized = normalizeStoredEntry(lookup.result);
        if (!normalized) {
          result = null;
          return;
        }
        const next = updater(normalized, tx);
        if (next) {
          store.put(next);
          result = next;
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error ?? new Error("indexeddb-write-failed"));
      tx.onabort = () => reject(tx.error ?? new Error("indexeddb-write-failed"));
    });
  };

  return {
    status,
    async setConsent(value) {
      writeConsent(value);
      if (value === "accepted") {
        await getDb();
      }
      return status();
    },
    async setAutoSave(enabled) {
      writeAutoSave(enabled);
      return status();
    },
    async list() {
      if (readConsent() !== "accepted") return [];
      const db = await getDb();
      const tx = db.transaction(["entries", "blobs"], "readonly");
      const [rawEntries, blobKeys] = await Promise.all([
        requestToPromise(tx.objectStore("entries").getAll()),
        requestToPromise(tx.objectStore("blobs").getAllKeys())
      ]);
      const presentKeys = new Set(blobKeys.map((key) => String(key)));
      const normalized: LibraryEntryMeta[] = [];
      for (const raw of rawEntries) {
        const entry = normalizeStoredEntry(raw);
        if (!entry) continue;
        normalized.push({
          ...entry,
          missing: entry.missing === true || !presentKeys.has(entry.id)
        });
      }
      return sortByLastUsed(normalized);
    },
    async put(input) {
      if (readConsent() !== "accepted") {
        throw new Error("library-not-enabled");
      }
      const prepared = await prepareLibraryPut(input);
      const db = await getDb();
      const usedAt = nowIso();
      const tx = db.transaction(["entries", "blobs", "thumbs"], "readwrite");
      const entries = tx.objectStore("entries");
      const saved = new Promise<LibraryEntryMeta>((resolve, reject) => {
        const lookup = entries.index("byHash").get(prepared.contentHash);
        lookup.onerror = () => reject(lookup.error ?? new Error("indexeddb-request-failed"));
        lookup.onsuccess = () => {
          const existing = normalizeStoredEntry(lookup.result);
          const meta: LibraryEntryMeta = existing
            ? {
                ...existing,
                byteLength: prepared.byteLength,
                ...(existing.width === undefined && prepared.width ? { width: prepared.width } : {}),
                ...(existing.height === undefined && prepared.height ? { height: prepared.height } : {}),
                ...(existing.durationMs === undefined && prepared.durationMs
                  ? { durationMs: prepared.durationMs }
                  : {}),
                ...(existing.animated === undefined && prepared.animated ? { animated: prepared.animated } : {}),
                lastUsedAt: usedAt,
                missing: false,
                invalid: false
              }
            : {
                id: newLibraryId(),
                kind: prepared.kind,
                format: prepared.format,
                sourceName: prepared.sourceName,
                byteLength: prepared.byteLength,
                ...(prepared.width ? { width: prepared.width } : {}),
                ...(prepared.height ? { height: prepared.height } : {}),
                ...(prepared.durationMs ? { durationMs: prepared.durationMs } : {}),
                ...(prepared.animated ? { animated: true } : {}),
                favorite: false,
                collectionIds: [],
                contentHash: prepared.contentHash,
                createdAt: usedAt,
                lastUsedAt: usedAt
              };
          entries.put(meta);
          tx.objectStore("blobs").put(prepared.bytes, meta.id);
          if (prepared.thumbBytes && prepared.thumbMime) {
            tx.objectStore("thumbs").put({ bytes: prepared.thumbBytes, mime: prepared.thumbMime }, meta.id);
          }
          tx.oncomplete = () => resolve(meta);
        };
        tx.onerror = () => reject(tx.error ?? new Error("indexeddb-write-failed"));
        tx.onabort = () => reject(tx.error ?? new Error("indexeddb-write-failed"));
      });
      return await saved;
    },
    async getBytes(id) {
      if (readConsent() !== "accepted") return null;
      const db = await getDb();
      const stored = await requestToPromise(db.transaction("blobs", "readonly").objectStore("blobs").get(id));
      return bytesFromStored(stored);
    },
    async getThumb(id) {
      if (readConsent() !== "accepted") return null;
      const db = await getDb();
      const stored = await requestToPromise(db.transaction("thumbs", "readonly").objectStore("thumbs").get(id));
      return thumbFromStored(stored);
    },
    async touch(id) {
      await updateEntry(id, (current) => ({ ...current, lastUsedAt: nowIso() }));
    },
    async delete(id) {
      if (readConsent() !== "accepted") return;
      const db = await getDb();
      const tx = db.transaction(["entries", "blobs", "thumbs"], "readwrite");
      tx.objectStore("entries").delete(id);
      tx.objectStore("blobs").delete(id);
      tx.objectStore("thumbs").delete(id);
      await transactionDone(tx);
    },
    async toggleFavorite(id, favorite) {
      return updateEntry(id, (current) => ({ ...current, favorite }));
    },
    async renameEntry(id, sourceName) {
      return updateEntry(id, (current) => ({
        ...current,
        sourceName: cleanLibrarySourceName(sourceName, current.format)
      }));
    },
    async listCollections() {
      if (readConsent() !== "accepted") return [];
      const db = await getDb();
      const rows = await requestToPromise(
        db.transaction("collections", "readonly").objectStore("collections").getAll()
      );
      return (rows as LibraryCollection[]).sort((a, b) => a.name.localeCompare(b.name));
    },
    async createCollection(name) {
      if (readConsent() !== "accepted") {
        throw new Error("library-not-enabled");
      }
      const cleaned = cleanCollectionName(name);
      const db = await getDb();
      const now = nowIso();
      const col: LibraryCollection = {
        id: newCollectionId(),
        name: cleaned,
        createdAt: now,
        updatedAt: now
      };
      const tx = db.transaction("collections", "readwrite");
      tx.objectStore("collections").put(col);
      await transactionDone(tx);
      return col;
    },
    async renameCollection(id, name) {
      if (readConsent() !== "accepted") return null;
      const cleaned = cleanCollectionName(name);
      const db = await getDb();
      const tx = db.transaction("collections", "readwrite");
      const store = tx.objectStore("collections");
      return await new Promise<LibraryCollection | null>((resolve, reject) => {
        let updated: LibraryCollection | null = null;
        const lookup = store.get(id);
        lookup.onerror = () => reject(lookup.error ?? new Error("indexeddb-request-failed"));
        lookup.onsuccess = () => {
          const current = lookup.result as LibraryCollection | undefined;
          if (!current) return;
          updated = { ...current, name: cleaned, updatedAt: nowIso() };
          store.put(updated);
        };
        tx.oncomplete = () => resolve(updated);
        tx.onerror = () => reject(tx.error ?? new Error("indexeddb-write-failed"));
        tx.onabort = () => reject(tx.error ?? new Error("indexeddb-write-failed"));
      });
    },
    async deleteCollection(id) {
      if (readConsent() !== "accepted") return;
      const db = await getDb();
      const tx = db.transaction(["collections", "entries"], "readwrite");
      tx.objectStore("collections").delete(id);
      const entriesStore = tx.objectStore("entries");
      const req = entriesStore.getAll();
      req.onsuccess = () => {
        for (const raw of req.result) {
          const entry = normalizeStoredEntry(raw);
          if (entry && entry.collectionIds?.includes(id)) {
            entriesStore.put({
              ...entry,
              collectionIds: entry.collectionIds.filter((cid) => cid !== id)
            });
          }
        }
      };
      await transactionDone(tx);
    },
    async setEntryCollections(id, collectionIds) {
      if (readConsent() !== "accepted") return null;
      const db = await getDb();
      const tx = db.transaction(["collections", "entries"], "readwrite");
      const colStore = tx.objectStore("collections");
      const entriesStore = tx.objectStore("entries");
      return await new Promise<LibraryEntryMeta | null>((resolve, reject) => {
        let updated: LibraryEntryMeta | null = null;
        const keysReq = colStore.getAllKeys();
        keysReq.onerror = () => reject(keysReq.error ?? new Error("indexeddb-request-failed"));
        keysReq.onsuccess = () => {
          const validSet = new Set(keysReq.result.map((k) => String(k)));
          const filtered = Array.from(new Set(collectionIds.filter((cid) => validSet.has(cid))));
          const entryReq = entriesStore.get(id);
          entryReq.onerror = () => reject(entryReq.error ?? new Error("indexeddb-request-failed"));
          entryReq.onsuccess = () => {
            const current = normalizeStoredEntry(entryReq.result);
            if (!current) return;
            updated = { ...current, collectionIds: filtered };
            entriesStore.put(updated);
          };
        };
        tx.oncomplete = () => resolve(updated);
        tx.onerror = () => reject(tx.error ?? new Error("indexeddb-write-failed"));
        tx.onabort = () => reject(tx.error ?? new Error("indexeddb-write-failed"));
      });
    }
  };
}
