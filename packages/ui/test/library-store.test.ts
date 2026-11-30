import { describe, expect, it, vi } from "vitest";
import { normalizeStoredEntry } from "../src/library/classify";
import { createMemoryLibraryStore } from "../src/library/memory-store";
import type { LibraryPutInput } from "../src/library/types";

function asset(bytes: number[], sourceName: string, format: LibraryPutInput["format"], kind: LibraryPutInput["kind"]): LibraryPutInput {
  return {
    bytes: new Uint8Array(bytes),
    sourceName,
    format,
    kind
  };
}

describe("memory library store", () => {
  it("does not write until the library is accepted, then dedups and separates kinds", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    const store = createMemoryLibraryStore();
    try {

    await expect(store.put(asset([1, 2, 3], "a.gif", "gif", "gif"))).rejects.toThrowError("library-not-enabled");
    await store.setConsent("declined");
    await expect(store.put(asset([1, 2, 3], "a.gif", "gif", "gif"))).rejects.toThrowError("library-not-enabled");
    expect(await store.list()).toEqual([]);
    expect((await store.status()).consent).toBe("declined");

    await store.setConsent("accepted");
    const gif = await store.put(asset([1, 2, 3], "dance.gif", "gif", "gif"));
    vi.setSystemTime(new Date("2026-01-01T00:00:02.000Z"));
    const again = await store.put(asset([1, 2, 3], "dance-copy.gif", "gif", "image"));
    expect(again.id).toBe(gif.id);
    expect(again.kind).toBe("gif");
    expect(again.lastUsedAt > gif.lastUsedAt).toBe(true);
    expect(await store.list()).toHaveLength(1);

    vi.setSystemTime(new Date("2026-01-01T00:00:03.000Z"));
    const image = await store.put(asset([9], "still.png", "png", "image"));
    vi.setSystemTime(new Date("2026-01-01T00:00:04.000Z"));
    const video = await store.put(asset([8], "clip.mp4", "mp4", "video"));
    vi.setSystemTime(new Date("2026-01-01T00:00:05.000Z"));
    const audio = await store.put(asset([7], "horn.mp3", "mp3", "audio"));
    const kinds = new Set((await store.list()).map((entry) => entry.kind));
    expect(kinds).toEqual(new Set(["gif", "image", "video", "audio"]));

    await store.delete(image.id);
    expect(await store.getBytes(image.id)).toBeNull();
    expect((await store.list()).some((entry) => entry.id === image.id)).toBe(false);

    vi.setSystemTime(new Date("2026-01-01T00:00:06.000Z"));
    await store.touch(gif.id);
    const ordered = await store.list();
    expect(ordered[0]?.id).toBe(gif.id);
    expect(ordered.map((entry) => entry.id)).toEqual([gif.id, audio.id, video.id]);
    expect(Array.from((await store.getBytes(audio.id)) ?? [])).toEqual([7]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("validates payload limits, normalizes jpg format, sanitizes names, and backfills metadata on dedup", async () => {
    const store = createMemoryLibraryStore();
    await store.setConsent("accepted");

    await expect(store.put(asset([], "empty.png", "png", "image"))).rejects.toThrowError("empty-asset");
    await expect(store.put(asset([1], "bad.exe", "exe", "image"))).rejects.toThrowError("unsupported-format");

    const first = await store.put({
      bytes: new Uint8Array([10, 20, 30]),
      sourceName: "dir/sub\\photo.jpg",
      format: "JPG",
      kind: "image"
    });
    expect(first.format).toBe("jpeg");
    expect(first.kind).toBe("image");
    expect(first.sourceName).toBe("dir sub photo.jpg");
    expect(first.width).toBeUndefined();

    const backfilled = await store.put({
      bytes: new Uint8Array([10, 20, 30]),
      sourceName: "renamed.jpg",
      format: "jpg",
      kind: "image",
      width: 512,
      height: 512
    });
    expect(backfilled.id).toBe(first.id);
    expect(backfilled.width).toBe(512);
    expect(backfilled.height).toBe(512);
  });

  it("supports favorites, renaming, collections, autoSave, thumbnails, and corrupted row normalization", async () => {
    const store = createMemoryLibraryStore();
    await store.setConsent("accepted");

    const entry = await store.put({
      bytes: new Uint8Array([1, 2, 3, 4]),
      sourceName: "pasted.webp",
      format: "webp",
      kind: "image",
      animated: true,
      thumbBytes: new Uint8Array([9, 8, 7]),
      thumbMime: "image/webp"
    });
    expect(entry.animated).toBe(true);
    const thumb = await store.getThumb?.(entry.id);
    expect(thumb?.mime).toBe("image/webp");
    expect(Array.from(thumb?.bytes ?? [])).toEqual([9, 8, 7]);

    const fav = await store.toggleFavorite(entry.id, true);
    expect(fav?.favorite).toBe(true);

    const renamed = await store.renameEntry(entry.id, "Dancing Frog");
    expect(renamed?.sourceName).toBe("Dancing Frog");

    const col = await store.createCollection("Reactions");
    const col2 = await store.createCollection("Soundboard");
    const renamedCol = await store.renameCollection(col.id, "Memes");
    expect(renamedCol?.name).toBe("Memes");
    expect((await store.listCollections()).map((c) => c.name)).toEqual(["Memes", "Soundboard"]);

    const assigned = await store.setEntryCollections(entry.id, [col.id, "col_nonexistent", col.id]);
    expect(assigned?.collectionIds).toEqual([col.id]);

    await store.deleteCollection(col.id);
    expect((await store.list())[0]?.collectionIds).toEqual([]);
    expect((await store.listCollections()).map((c) => c.id)).toEqual([col2.id]);

    await store.setAutoSave?.(false);
    expect((await store.status()).autoSave).toBe(false);

    // Corrupted row with safe id becomes a safe invalid placeholder; garbage returns null
    expect(normalizeStoredEntry({ garbage: true })).toBeNull();
    const normalizedInvalid = normalizeStoredEntry({ id: "lib_corrupt1", sourceName: "broken.png", kind: 42 });
    expect(normalizedInvalid?.invalid).toBe(true);
    expect(normalizedInvalid?.missing).toBe(true);
    expect(normalizedInvalid?.sourceName).toBe("broken.png");
  });
});
