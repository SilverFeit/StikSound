import { invoke } from "@tauri-apps/api/core";
import type {
  ImportedVideoJob,
  LibraryCollection,
  LibraryEntryMeta,
  LibraryPutInput,
  LibraryStatus,
  LibraryStore
} from "@stiksound/ui";

function toMeta(raw: LibraryEntryMeta): LibraryEntryMeta {
  return {
    ...raw,
    missing: raw.missing === true,
    invalid: raw.invalid === true,
    favorite: raw.favorite === true,
    collectionIds: Array.isArray(raw.collectionIds) ? raw.collectionIds : []
  };
}

/** Desktop library. Rust creates `app_data_dir/library` only after consent. */
export function createTauriLibraryStore(): LibraryStore {
  return {
    status() {
      return invoke<LibraryStatus>("library_status");
    },
    setConsent(consent) {
      return invoke<LibraryStatus>("library_set_consent", { consent });
    },
    setAutoSave(enabled) {
      return invoke<LibraryStatus>("library_set_auto_save", { enabled });
    },
    async list() {
      const rows = await invoke<LibraryEntryMeta[]>("library_list");
      return rows.map(toMeta);
    },
    async put(input: LibraryPutInput) {
      const row = await invoke<LibraryEntryMeta>("library_put", {
        bytes: Array.from(input.bytes),
        sourceName: input.sourceName,
        format: input.format,
        width: input.width,
        height: input.height,
        durationMs: input.durationMs,
        animated: input.animated ?? false,
        thumbBytes: input.thumbBytes ? Array.from(input.thumbBytes) : null,
        thumbMime: input.thumbMime ?? null
      });
      return toMeta(row);
    },
    async putVideoJob(jobId, sourceName) {
      const row = await invoke<LibraryEntryMeta>("library_put_job_source", { jobId, sourceName });
      return toMeta(row);
    },
    openVideoJob(id) {
      return invoke<ImportedVideoJob>("library_open_video_job", { id });
    },
    async getBytes(id) {
      const bytes = await invoke<number[] | null>("library_get", { id });
      return bytes ? Uint8Array.from(bytes) : null;
    },
    touch(id) {
      return invoke("library_touch", { id });
    },
    delete(id) {
      return invoke("library_delete", { id });
    },
    async toggleFavorite(id, favorite) {
      const row = await invoke<LibraryEntryMeta | null>("library_toggle_favorite", { id, favorite });
      return row ? toMeta(row) : null;
    },
    async renameEntry(id, sourceName) {
      const row = await invoke<LibraryEntryMeta | null>("library_rename_entry", { id, sourceName });
      return row ? toMeta(row) : null;
    },
    listCollections() {
      return invoke<LibraryCollection[]>("library_list_collections");
    },
    createCollection(name) {
      return invoke<LibraryCollection>("library_create_collection", { name });
    },
    renameCollection(id, name) {
      return invoke<LibraryCollection | null>("library_rename_collection", { id, name });
    },
    deleteCollection(id) {
      return invoke("library_delete_collection", { id });
    },
    async setEntryCollections(id, collectionIds) {
      const row = await invoke<LibraryEntryMeta | null>("library_set_entry_collections", { id, collectionIds });
      return row ? toMeta(row) : null;
    },
    openFolder() {
      return invoke("library_open_folder");
    }
  };
}
