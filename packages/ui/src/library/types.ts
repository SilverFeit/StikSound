import type { ImportedVideoJob } from "../social-video-types";

export type LibraryConsent = "unset" | "accepted" | "declined";

/** Visual media is split into GIF, video and still images. Audio is separate. */
export type LibraryKind = "image" | "gif" | "video" | "audio";

export interface LibraryCollection {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryThumbnailData {
  bytes: Uint8Array;
  mime: string;
}

export interface LibraryEntryMeta {
  id: string;
  kind: LibraryKind;
  format: string;
  sourceName: string;
  byteLength: number;
  width?: number;
  height?: number;
  durationMs?: number;
  /** True for GIFs and animated WebP stickers. */
  animated?: boolean;
  /** Marked as favorite by the user. */
  favorite?: boolean;
  /** Collection IDs this asset belongs to. */
  collectionIds?: string[];
  contentHash: string;
  createdAt: string;
  lastUsedAt: string;
  /** The catalog row exists, but the bytes are gone. */
  missing?: boolean;
  /** The catalog row itself was corrupted or invalid. */
  invalid?: boolean;
  /**
   * Optional direct media URL (e.g. desktop custom protocol) used for streaming
   * previews and audio playback without pulling full bytes over IPC.
   */
  previewUrl?: string;
  /**
   * Optional lightweight thumbnail URL (e.g. desktop custom protocol) for fast
   * grid rendering without decoding the full original asset.
   */
  thumbUrl?: string;
}

export interface LibraryPutInput {
  bytes: Uint8Array;
  sourceName: string;
  kind: LibraryKind;
  format: string;
  width?: number;
  height?: number;
  durationMs?: number;
  animated?: boolean;
  thumbBytes?: Uint8Array;
  thumbMime?: string;
}

export interface LibraryStatus {
  consent: LibraryConsent;
  /**
   * Folder that will hold the library on desktop.
   * Null in the browser, where files stay in origin storage.
   */
  locationLabel: string | null;
  /** Whether imported media in Create is saved automatically once accepted. Default true. */
  autoSave?: boolean;
}

export interface LibraryStore {
  status(): Promise<LibraryStatus>;
  /** Accept creates the store. Decline records the choice and does not create it. */
  setConsent(value: "accepted" | "declined"): Promise<LibraryStatus>;
  /** Pause or resume automatic saving of imported media without deleting the library. */
  setAutoSave?(enabled: boolean): Promise<LibraryStatus>;
  list(): Promise<LibraryEntryMeta[]>;
  put(input: LibraryPutInput): Promise<LibraryEntryMeta>;
  /**
   * Desktop only: copy a video job's source file on disk.
   * Avoids sending the clip through the webview a second time.
   */
  putVideoJob?(jobId: string, sourceName: string): Promise<LibraryEntryMeta>;
  /**
   * Desktop only: open a saved library video directly as an ephemeral video job
   * on disk without round-tripping the raw video bytes through JS IPC.
   */
  openVideoJob?(id: string): Promise<ImportedVideoJob>;
  getBytes(id: string): Promise<Uint8Array | null>;
  /** Optional lightweight thumbnail bytes stored alongside the full asset (browser/memory). */
  getThumb?(id: string): Promise<LibraryThumbnailData | null>;
  touch(id: string): Promise<void>;
  delete(id: string): Promise<void>;
  /** Toggle favorite flag on a library entry. */
  toggleFavorite(id: string, favorite: boolean): Promise<LibraryEntryMeta | null>;
  /** Rename the display name of a saved library entry. */
  renameEntry(id: string, sourceName: string): Promise<LibraryEntryMeta | null>;
  /** Collection CRUD & assignment. */
  listCollections(): Promise<LibraryCollection[]>;
  createCollection(name: string): Promise<LibraryCollection>;
  renameCollection(id: string, name: string): Promise<LibraryCollection | null>;
  deleteCollection(id: string): Promise<void>;
  setEntryCollections(id: string, collectionIds: string[]): Promise<LibraryEntryMeta | null>;
  /** Desktop only: reveal the local library folder in the OS file manager. */
  openFolder?(): Promise<void>;
}
