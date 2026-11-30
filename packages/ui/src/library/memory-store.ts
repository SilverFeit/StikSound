import {
  cleanCollectionName,
  cleanLibrarySourceName,
  newCollectionId,
  newLibraryId,
  nowIso,
  prepareLibraryPut
} from "./classify";
import type {
  LibraryCollection,
  LibraryConsent,
  LibraryEntryMeta,
  LibraryPutInput,
  LibraryStatus,
  LibraryStore,
  LibraryThumbnailData
} from "./types";

interface MemoryRecord {
  meta: LibraryEntryMeta;
  bytes: Uint8Array;
  thumb?: LibraryThumbnailData;
}

function copyBytes(bytes: Uint8Array): Uint8Array {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

/**
 * In-memory library used by tests and as the behavior contract for the
 * IndexedDB and desktop adapters. Nothing is written until consent is accepted.
 */
export function createMemoryLibraryStore(): LibraryStore {
  let consent: LibraryConsent = "unset";
  let autoSave = true;
  const records = new Map<string, MemoryRecord>();
  const collections = new Map<string, LibraryCollection>();

  const status = async (): Promise<LibraryStatus> => ({
    consent,
    locationLabel: null,
    autoSave
  });

  const list = async (): Promise<LibraryEntryMeta[]> => {
    if (consent !== "accepted") return [];
    return [...records.values()]
      .map((record) => ({
        ...record.meta,
        collectionIds: [...(record.meta.collectionIds ?? [])]
      }))
      .sort((a, b) => (a.lastUsedAt < b.lastUsedAt ? 1 : a.lastUsedAt > b.lastUsedAt ? -1 : 0));
  };

  return {
    status,
    async setConsent(value) {
      consent = value;
      return status();
    },
    async setAutoSave(enabled) {
      autoSave = enabled;
      return status();
    },
    list,
    async put(input: LibraryPutInput) {
      if (consent !== "accepted") {
        throw new Error("library-not-enabled");
      }
      const prepared = await prepareLibraryPut(input);
      const existing = [...records.values()].find((record) => record.meta.contentHash === prepared.contentHash);
      const usedAt = nowIso();
      if (existing) {
        existing.bytes = prepared.bytes;
        if (!existing.thumb && prepared.thumbBytes && prepared.thumbMime) {
          existing.thumb = { bytes: prepared.thumbBytes, mime: prepared.thumbMime };
        }
        existing.meta = {
          ...existing.meta,
          byteLength: prepared.byteLength,
          ...(existing.meta.width === undefined && prepared.width ? { width: prepared.width } : {}),
          ...(existing.meta.height === undefined && prepared.height ? { height: prepared.height } : {}),
          ...(existing.meta.durationMs === undefined && prepared.durationMs
            ? { durationMs: prepared.durationMs }
            : {}),
          ...(existing.meta.animated === undefined && prepared.animated ? { animated: prepared.animated } : {}),
          lastUsedAt: usedAt,
          missing: false,
          invalid: false
        };
        return { ...existing.meta, collectionIds: [...(existing.meta.collectionIds ?? [])] };
      }
      const meta: LibraryEntryMeta = {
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
      records.set(meta.id, {
        meta,
        bytes: prepared.bytes,
        ...(prepared.thumbBytes && prepared.thumbMime
          ? { thumb: { bytes: prepared.thumbBytes, mime: prepared.thumbMime } }
          : {})
      });
      return { ...meta, collectionIds: [] };
    },
    async getBytes(id) {
      const record = records.get(id);
      if (!record || record.meta.missing || record.meta.invalid) return null;
      return copyBytes(record.bytes);
    },
    async getThumb(id) {
      const record = records.get(id);
      if (!record || record.meta.missing || record.meta.invalid || !record.thumb) return null;
      return { bytes: copyBytes(record.thumb.bytes), mime: record.thumb.mime };
    },
    async touch(id) {
      const record = records.get(id);
      if (!record || consent !== "accepted") return;
      record.meta = { ...record.meta, lastUsedAt: nowIso() };
    },
    async delete(id) {
      records.delete(id);
    },
    async toggleFavorite(id, favorite) {
      if (consent !== "accepted") return null;
      const record = records.get(id);
      if (!record) return null;
      record.meta = { ...record.meta, favorite };
      return { ...record.meta, collectionIds: [...(record.meta.collectionIds ?? [])] };
    },
    async renameEntry(id, sourceName) {
      if (consent !== "accepted") return null;
      const record = records.get(id);
      if (!record) return null;
      const cleaned = cleanLibrarySourceName(sourceName, record.meta.format);
      record.meta = { ...record.meta, sourceName: cleaned };
      return { ...record.meta, collectionIds: [...(record.meta.collectionIds ?? [])] };
    },
    async listCollections() {
      if (consent !== "accepted") return [];
      return [...collections.values()]
        .map((c) => ({ ...c }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
    async createCollection(name) {
      if (consent !== "accepted") {
        throw new Error("library-not-enabled");
      }
      const cleaned = cleanCollectionName(name);
      const now = nowIso();
      const col: LibraryCollection = {
        id: newCollectionId(),
        name: cleaned,
        createdAt: now,
        updatedAt: now
      };
      collections.set(col.id, col);
      return { ...col };
    },
    async renameCollection(id, name) {
      if (consent !== "accepted") return null;
      const col = collections.get(id);
      if (!col) return null;
      const cleaned = cleanCollectionName(name);
      const updated: LibraryCollection = {
        ...col,
        name: cleaned,
        updatedAt: nowIso()
      };
      collections.set(id, updated);
      return { ...updated };
    },
    async deleteCollection(id) {
      if (consent !== "accepted") return;
      collections.delete(id);
      for (const record of records.values()) {
        if (record.meta.collectionIds?.includes(id)) {
          record.meta = {
            ...record.meta,
            collectionIds: record.meta.collectionIds.filter((cid) => cid !== id)
          };
        }
      }
    },
    async setEntryCollections(id, collectionIds) {
      if (consent !== "accepted") return null;
      const record = records.get(id);
      if (!record) return null;
      const validIds = Array.from(new Set(collectionIds.filter((cid) => collections.has(cid))));
      record.meta = { ...record.meta, collectionIds: validIds };
      return { ...record.meta, collectionIds: [...validIds] };
    }
  };
}
