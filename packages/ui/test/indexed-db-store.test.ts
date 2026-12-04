// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createIndexedDbLibraryStore } from "../src/library/indexed-db-store";
import type { LibraryPutInput } from "../src/library/types";

const DB_NAME = "stiksound-library";

function asset(
  bytes: number[],
  sourceName: string,
  format: LibraryPutInput["format"],
  kind: LibraryPutInput["kind"],
  extra: Partial<LibraryPutInput> = {}
): LibraryPutInput {
  return {
    bytes: new Uint8Array(bytes),
    sourceName,
    format,
    kind,
    ...extra
  };
}

async function deleteLibraryDatabase(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error("delete-failed"));
    request.onblocked = () => reject(new Error("delete-blocked"));
  });
}

async function openRawDatabase(): Promise<IDBDatabase> {
  return await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("open-failed"));
  });
}

async function rawDelete(storeName: string, key: string): Promise<void> {
  const db = await openRawDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("delete-failed"));
      tx.onabort = () => reject(tx.error ?? new Error("delete-aborted"));
    });
  } finally {
    db.close();
  }
}

async function rawPut(storeName: string, key: string, value: unknown): Promise<void> {
  const db = await openRawDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("put-failed"));
      tx.onabort = () => reject(tx.error ?? new Error("put-aborted"));
    });
  } finally {
    db.close();
  }
}

function ensureMemoryLocalStorage(): Storage {
  const existing = (globalThis as { localStorage?: Partial<Storage> }).localStorage;
  if (existing && typeof existing.clear === "function" && typeof existing.getItem === "function") {
    return existing as Storage;
  }
  const map = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(String(key), String(value));
    }
  };
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
    writable: true
  });
  if (typeof window !== "undefined") {
    Object.defineProperty(window, "localStorage", {
      value: storage,
      configurable: true,
      writable: true
    });
  }
  return storage;
}

describe("IndexedDB library store", () => {
  beforeEach(async () => {
    ensureMemoryLocalStorage().clear();
    vi.restoreAllMocks();
    await deleteLibraryDatabase();
  });

  it("keeps the database uninitialized before consent and opens it after acceptance", async () => {
    const store = createIndexedDbLibraryStore();

    expect((await store.status()).consent).toBe("unset");
    expect(await indexedDB.databases()).toEqual([]);
    expect(await store.list()).toEqual([]);
    await expect(store.put(asset([1, 2, 3], "a.png", "png", "image"))).rejects.toThrowError(
      "library-not-enabled"
    );
    expect(await indexedDB.databases()).toEqual([]);

    await store.setConsent("declined");
    expect(await indexedDB.databases()).toEqual([]);
    expect(await store.list()).toEqual([]);
    await expect(store.put(asset([1, 2, 3], "a.png", "png", "image"))).rejects.toThrowError(
      "library-not-enabled"
    );

    await store.setConsent("accepted");
    expect((await indexedDB.databases()).map((database) => database.name)).toContain(DB_NAME);
    expect(await store.list()).toEqual([]);
  });

  it("reuses a single database connection for repeated operations", async () => {
    const openSpy = vi.spyOn(indexedDB, "open");
    const store = createIndexedDbLibraryStore();

    await store.setConsent("accepted");
    await store.list();
    await store.listCollections();
    await store.put(asset([4, 5], "reuse.png", "png", "image"));
    await store.list();

    expect(openSpy).toHaveBeenCalledTimes(1);
  });

  it("persists metadata, blobs and thumbnails across store instances", async () => {
    const first = createIndexedDbLibraryStore();
    await first.setConsent("accepted");
    const saved = await first.put(
      asset([1, 2, 3], "cat.png", "png", "image", {
        width: 32,
        height: 16,
        thumbBytes: new Uint8Array([9, 8, 7]),
        thumbMime: "image/webp"
      })
    );

    const reopened = createIndexedDbLibraryStore();
    const listed = await reopened.list();
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      id: saved.id,
      sourceName: "cat.png",
      kind: "image",
      format: "png",
      byteLength: 3,
      width: 32,
      height: 16,
      missing: false
    });
    expect(Array.from((await reopened.getBytes(saved.id)) ?? [])).toEqual([1, 2, 3]);
    expect(Array.from((await reopened.getThumb?.(saved.id))?.bytes ?? [])).toEqual([9, 8, 7]);
    expect((await reopened.getThumb?.(saved.id))?.mime).toBe("image/webp");
  });

  it("deduplicates identical content hashes and backfills missing metadata", async () => {
    const store = createIndexedDbLibraryStore();
    await store.setConsent("accepted");

    const original = await store.put(asset([7, 7, 7], "original.png", "png", "image"));
    const duplicate = await store.put(
      asset([7, 7, 7], "duplicate.png", "png", "image", { width: 48, height: 48 })
    );

    expect(duplicate.id).toBe(original.id);
    expect(duplicate.sourceName).toBe("original.png");
    expect(duplicate.width).toBe(48);
    expect(duplicate.height).toBe(48);
    const listed = await store.list();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.id).toBe(original.id);
    expect(Array.from((await store.getBytes(original.id)) ?? [])).toEqual([7, 7, 7]);
  });

  it("creates, renames and deletes collections while keeping unrelated assets intact", async () => {
    const store = createIndexedDbLibraryStore();
    await store.setConsent("accepted");
    const entry = await store.put(asset([1], "frog.png", "png", "image"));

    const reactions = await store.createCollection("Reactions");
    const sounds = await store.createCollection("Sounds");
    const renamed = await store.renameCollection(reactions.id, "Memes");
    expect(renamed?.name).toBe("Memes");
    expect((await store.listCollections()).map((collection) => collection.name)).toEqual([
      "Memes",
      "Sounds"
    ]);

    const assigned = await store.setEntryCollections(entry.id, [
      reactions.id,
      "col_missing",
      reactions.id
    ]);
    expect(assigned?.collectionIds).toEqual([reactions.id]);

    await store.deleteCollection(reactions.id);

    expect((await store.listCollections()).map((collection) => collection.id)).toEqual([sounds.id]);
    const afterDelete = (await store.list()).find((item) => item.id === entry.id);
    expect(afterDelete?.collectionIds).toEqual([]);
    expect(Array.from((await store.getBytes(entry.id)) ?? [])).toEqual([1]);
  });

  it("flags entries whose blob is missing and returns null bytes", async () => {
    const store = createIndexedDbLibraryStore();
    await store.setConsent("accepted");
    const entry = await store.put(asset([1, 2], "gone.png", "png", "image"));

    await rawDelete("blobs", entry.id);

    const listed = await store.list();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.missing).toBe(true);
    expect(await store.getBytes(entry.id)).toBeNull();
  });

  it("ignores orphaned blobs and keeps deleting entries self-contained", async () => {
    const store = createIndexedDbLibraryStore();
    await store.setConsent("accepted");
    const entry = await store.put(asset([3], "kept.png", "png", "image"));
    await rawPut("blobs", "lib_orphan01", new Uint8Array([9, 9]));

    expect((await store.list()).map((item) => item.id)).toEqual([entry.id]);

    await store.delete(entry.id);
    expect(await store.list()).toEqual([]);
    expect(await store.getBytes(entry.id)).toBeNull();
  });

  it("propagates failed transactions without corrupting saved data", async () => {
    const store = createIndexedDbLibraryStore();
    await store.setConsent("accepted");
    const entry = await store.put(asset([5, 6], "stable.png", "png", "image"));

    const transactionSpy = vi
      .spyOn(IDBDatabase.prototype, "transaction")
      .mockImplementationOnce(() => {
        throw new Error("transaction-failed");
      });
    await expect(store.getBytes(entry.id)).rejects.toThrowError("transaction-failed");
    transactionSpy.mockRestore();

    expect(Array.from((await store.getBytes(entry.id)) ?? [])).toEqual([5, 6]);
    expect((await store.list()).map((item) => item.id)).toEqual([entry.id]);
  });

  it("retries the database open after a failed connection and recovers", async () => {
    const store = createIndexedDbLibraryStore();
    const openSpy = vi.spyOn(indexedDB, "open").mockImplementationOnce(() => {
      throw new Error("open-failed");
    });

    await expect(store.setConsent("accepted")).rejects.toThrowError("open-failed");
    openSpy.mockRestore();

    expect(await store.list()).toEqual([]);
    expect((await indexedDB.databases()).map((database) => database.name)).toContain(DB_NAME);
  });

  it("respects consent restrictions and persists the auto-save preference", async () => {
    const store = createIndexedDbLibraryStore();

    expect(await store.renameEntry("lib_missing", "Nope")).toBeNull();
    expect(await store.toggleFavorite("lib_missing", true)).toBeNull();
    expect(await store.setEntryCollections("lib_missing", [])).toBeNull();
    await expect(store.createCollection("Blocked")).rejects.toThrowError("library-not-enabled");
    await store.delete("lib_missing");
    await store.touch("lib_missing");
    expect(await store.listCollections()).toEqual([]);

    await store.setConsent("accepted");
    const entry = await store.put(asset([2], "saved.png", "png", "image"));
    expect((await store.status()).autoSave).toBe(true);

    await store.setAutoSave?.(false);
    expect((await store.status()).autoSave).toBe(false);
    expect((await store.list()).map((item) => item.id)).toEqual([entry.id]);

    const reopened = createIndexedDbLibraryStore();
    expect((await reopened.status()).autoSave).toBe(false);
    expect((await reopened.list()).map((item) => item.id)).toEqual([entry.id]);

    await reopened.setAutoSave?.(true);
    expect((await reopened.status()).autoSave).toBe(true);
  });
});
