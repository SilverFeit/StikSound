import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LibraryCollection, LibraryEntryMeta, LibraryKind, LibraryStore } from "../library/types";

export interface LibraryConsentLabels {
  title: string;
  bodyBrowser: string;
  bodyDesktop: string;
  accept: string;
  decline: string;
}

export interface LibraryViewLabels {
  back: string;
  tabMedia: string;
  tabAudio: string;
  filterGif: string;
  filterVideo: string;
  filterImage: string;
  empty: string;
  loading: string;
  loadError: string;
  retry: string;
  delete: string;
  deleteConfirm: string;
  deleteCancel: string;
  missingFile: string;
  loadMore: string;
  playPreview: string;
  stopPreview: string;
  favorites: string;
  recent: string;
  searchPlaceholder: string;
  collectionsAll: string;
  collectionNew: string;
  collectionNamePlaceholder: string;
  collectionRename: string;
  collectionDeleteConfirm: string;
  collectionEmpty: string;
  collectionsBtn: string;
  rename: string;
  save: string;
  invalidEntry: string;
  autoSave: string;
  openFolder: string;
  animatedBadge: string;
}

type MediaFilter = "gif" | "video" | "image";
type LibraryTab = "media" | "audio" | "recent";

const PAGE_SIZE = 24;
const RECENT_LIMIT = 20;

function previewMime(entry: LibraryEntryMeta): string {
  if (entry.kind === "video") {
    if (entry.format === "webm") return "video/webm";
    if (entry.format === "mov") return "video/quicktime";
    return "video/mp4";
  }
  if (entry.kind === "audio") {
    switch (entry.format) {
      case "wav":
        return "audio/wav";
      case "ogg":
        return "audio/ogg";
      case "m4a":
        return "audio/mp4";
      case "aac":
        return "audio/aac";
      default:
        return "audio/mpeg";
    }
  }
  if (entry.format === "jpg" || entry.format === "jpeg") return "image/jpeg";
  return `image/${entry.format}`;
}

function formatDuration(durationMs?: number): string | null {
  if (!durationMs || durationMs <= 0) return null;
  const totalSeconds = Math.round(durationMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

function formatByteSize(bytes: number): string {
  if (bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function LibraryThumb({
  store,
  entry,
  animatedBadgeLabel
}: {
  store: LibraryStore;
  entry: LibraryEntryMeta;
  animatedBadgeLabel: string;
}) {
  const holderRef = useRef<HTMLDivElement>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [isThumbImage, setIsThumbImage] = useState(false);

  const unavailable = entry.missing === true || entry.invalid === true;
  const directThumbUrl = !unavailable ? entry.thumbUrl ?? null : null;
  const directPreviewUrl = !unavailable && !directThumbUrl ? entry.previewUrl ?? null : null;

  useEffect(() => {
    if (unavailable || directThumbUrl || directPreviewUrl) {
      setBlobUrl(null);
      setIsThumbImage(Boolean(directThumbUrl));
      return;
    }
    const node = holderRef.current;
    if (!node) return;
    let cancelled = false;
    let loading = false;
    let objectUrl: string | null = null;
    let observer: IntersectionObserver | null = null;

    const release = () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
      setBlobUrl(null);
      setIsThumbImage(false);
    };

    const setFromBytes = (bytes: Uint8Array, mime: string, thumb: boolean) => {
      if (cancelled || typeof URL.createObjectURL !== "function") return;
      const copy = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(copy).set(bytes);
      objectUrl = URL.createObjectURL(new Blob([copy], { type: mime }));
      setIsThumbImage(thumb);
      setBlobUrl(objectUrl);
    };

    const load = async () => {
      if (loading || objectUrl) return;
      loading = true;
      try {
        if (store.getThumb) {
          const thumb = await store.getThumb(entry.id);
          if (!cancelled && thumb && thumb.bytes.byteLength > 0) {
            setFromBytes(thumb.bytes, thumb.mime, true);
            loading = false;
            return;
          }
        }
        const bytes = await store.getBytes(entry.id);
        if (!cancelled && bytes && bytes.byteLength > 0) {
          setFromBytes(bytes, previewMime(entry), false);
        }
      } catch {
        // Leave fallback format badge visible
      } finally {
        loading = false;
      }
    };

    if (typeof IntersectionObserver === "undefined") {
      void load();
    } else {
      observer = new IntersectionObserver(
        (observed) => {
          const visible = observed.some((item) => item.isIntersecting);
          if (visible) {
            void load();
          } else {
            release();
          }
        },
        { rootMargin: "150px" }
      );
      observer.observe(node);
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [store, unavailable, directThumbUrl, directPreviewUrl, entry.id, entry.kind, entry.format]);

  const url = directThumbUrl ?? directPreviewUrl ?? blobUrl;
  const renderAsVideo = Boolean(url) && entry.kind === "video" && !directThumbUrl && !isThumbImage;
  const badgeText =
    entry.animated && entry.kind === "image"
      ? animatedBadgeLabel
      : (directThumbUrl || isThumbImage) && entry.kind === "gif"
        ? "GIF"
        : null;

  return (
    <div ref={holderRef} className="stik-library-thumb">
      {url && renderAsVideo ? (
        <video src={`${url}#t=0.001`} muted playsInline preload="metadata" />
      ) : url ? (
        <img src={url} alt="" loading="lazy" decoding="async" />
      ) : (
        <span className="stik-library-thumb-fallback">{entry.format.toUpperCase()}</span>
      )}
      {badgeText && <span className="stik-library-kind-badge">{badgeText}</span>}
    </div>
  );
}

export const LibraryConsentDialog: React.FC<{
  locationLabel: string | null;
  busy?: boolean;
  labels: LibraryConsentLabels;
  onAccept: () => void;
  onDecline: () => void;
  onDismiss?: () => void;
}> = ({ locationLabel, busy = false, labels, onAccept, onDecline, onDismiss }) => {
  const dismiss = onDismiss ?? onDecline;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        dismiss();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, dismiss]);

  return (
    <div
      className="stik-modal-backdrop"
      data-testid="library-consent-dialog"
      onClick={() => {
        if (!busy) dismiss();
      }}
    >
      <div
        className="stik-modal stik-library-consent"
        role="dialog"
        aria-modal="true"
        aria-labelledby="library-consent-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="library-consent-title" className="stik-library-title">
          {labels.title}
        </h2>
        <p className="stik-library-copy">{locationLabel ? labels.bodyDesktop : labels.bodyBrowser}</p>
        {locationLabel && (
          <p className="stik-library-path" data-testid="library-consent-path">
            {locationLabel}
          </p>
        )}
        <div className="stik-library-consent-actions">
          <button
            type="button"
            className="stik-pill-btn"
            data-testid="library-consent-decline"
            disabled={busy}
            onClick={onDecline}
          >
            {labels.decline}
          </button>
          <button
            type="button"
            className="stik-pill-btn stik-pill-accent"
            data-testid="library-consent-accept"
            disabled={busy}
            onClick={onAccept}
          >
            {labels.accept}
          </button>
        </div>
      </div>
    </div>
  );
};

export const LibraryView: React.FC<{
  store: LibraryStore;
  allowVideo: boolean;
  busy?: boolean;
  labels: LibraryViewLabels;
  onBack: () => void;
  onUse: (entry: LibraryEntryMeta) => void;
}> = ({ store, allowVideo, busy = false, labels, onBack, onUse }) => {
  const [tab, setTab] = useState<LibraryTab>("media");
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>("image");
  const userPickedFilterRef = useRef(false);
  const [items, setItems] = useState<LibraryEntryMeta[]>([]);
  const [collections, setCollections] = useState<LibraryCollection[]>([]);
  const [autoSave, setAutoSave] = useState<boolean>(true);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [actionError, setActionError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  // Organization & search filters
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Collection management state
  const [creatingCollection, setCreatingCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState("");
  const [renamingCollectionId, setRenamingCollectionId] = useState<string | null>(null);
  const [renameCollectionInput, setRenameCollectionInput] = useState("");
  const [confirmDeleteCollectionId, setConfirmDeleteCollectionId] = useState<string | null>(null);

  // Per-card inline editing / confirmation state
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [renamingEntryId, setRenamingEntryId] = useState<string | null>(null);
  const [renameEntryInput, setRenameEntryInput] = useState("");
  const [collectionsMenuEntryId, setCollectionsMenuEntryId] = useState<string | null>(null);

  // Audio preview state
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioObjectUrlRef = useRef<string | null>(null);

  const stopAudioPreview = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    if (audioObjectUrlRef.current && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(audioObjectUrlRef.current);
      audioObjectUrlRef.current = null;
    }
    setPlayingAudioId(null);
  }, []);

  useEffect(() => stopAudioPreview, [stopAudioPreview]);

  useEffect(() => {
    let cancelled = false;
    setPhase("loading");
    setActionError(null);
    Promise.all([store.list(), store.listCollections(), store.status()])
      .then(([nextItems, nextCollections, nextStatus]) => {
        if (cancelled) return;
        setItems(nextItems);
        setCollections(nextCollections);
        setAutoSave(nextStatus.autoSave !== false);
        setPhase("ready");
        if (!userPickedFilterRef.current) {
          const allowedMedia: MediaFilter[] = allowVideo ? ["image", "gif", "video"] : ["image", "gif"];
          const currentHasItems = nextItems.some((item) => item.kind === mediaFilter);
          if (!currentHasItems) {
            const firstNonEmpty = allowedMedia.find((kind) => nextItems.some((item) => item.kind === kind));
            if (firstNonEmpty) {
              setMediaFilter(firstNonEmpty);
            }
          }
        }
      })
      .catch(() => {
        if (!cancelled) setPhase("error");
      });
    return () => {
      cancelled = true;
    };
  }, [store, reloadToken, allowVideo]);

  const counts = useMemo(() => {
    let gif = 0;
    let video = 0;
    let image = 0;
    let audio = 0;
    let favorites = 0;
    let totalBytes = 0;
    const byCollection = new Map<string, number>();

    for (const item of items) {
      if (item.kind === "gif") gif += 1;
      else if (item.kind === "video") video += 1;
      else if (item.kind === "image") image += 1;
      else if (item.kind === "audio") audio += 1;
      if (item.favorite) favorites += 1;
      totalBytes += item.byteLength || 0;
      for (const cid of item.collectionIds ?? []) {
        byCollection.set(cid, (byCollection.get(cid) ?? 0) + 1);
      }
    }
    return {
      gif,
      video,
      image,
      audio,
      media: gif + image + (allowVideo ? video : 0),
      favorites,
      totalBytes,
      byCollection
    };
  }, [items, allowVideo]);

  const visible = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const base = items.filter((item) => {
      if (!allowVideo && item.kind === "video") return false;
      if (tab === "audio" && item.kind !== "audio") return false;
      if (tab === "media" && item.kind !== (mediaFilter as LibraryKind)) return false;
      if (favoritesOnly && !item.favorite) return false;
      if (selectedCollectionId !== "all" && !(item.collectionIds ?? []).includes(selectedCollectionId)) {
        return false;
      }
      if (query && !item.sourceName.toLowerCase().includes(query)) return false;
      return true;
    });
    if (tab === "recent") {
      return base.slice(0, RECENT_LIMIT);
    }
    return base;
  }, [items, allowVideo, tab, mediaFilter, favoritesOnly, selectedCollectionId, searchQuery]);

  const pagedVisible = visible.slice(0, visibleLimit);
  const hasMore = visible.length > visibleLimit;

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
    setPendingDelete(null);
    setCollectionsMenuEntryId(null);
  }, [tab, mediaFilter, favoritesOnly, selectedCollectionId, searchQuery]);

  const toggleAudioPreview = useCallback(
    async (entry: LibraryEntryMeta) => {
      if (playingAudioId === entry.id) {
        stopAudioPreview();
        return;
      }
      stopAudioPreview();
      if (entry.invalid) {
        setActionError(labels.invalidEntry);
        return;
      }
      if (entry.missing || typeof Audio === "undefined") {
        setActionError(labels.missingFile);
        return;
      }
      setActionError(null);
      try {
        let src = entry.previewUrl ?? null;
        if (!src) {
          const bytes = await store.getBytes(entry.id);
          if (!bytes || typeof URL.createObjectURL !== "function") {
            setActionError(labels.missingFile);
            return;
          }
          const copy = new ArrayBuffer(bytes.byteLength);
          new Uint8Array(copy).set(bytes);
          src = URL.createObjectURL(new Blob([copy], { type: previewMime(entry) }));
          audioObjectUrlRef.current = src;
        }
        const el = new Audio(src);
        audioRef.current = el;
        setPlayingAudioId(entry.id);
        el.onended = () => stopAudioPreview();
        el.onerror = () => stopAudioPreview();
        await el.play();
      } catch {
        stopAudioPreview();
      }
    },
    [playingAudioId, stopAudioPreview, store, labels.missingFile, labels.invalidEntry]
  );

  const confirmDelete = async (id: string) => {
    if (playingAudioId === id) {
      stopAudioPreview();
    }
    try {
      await store.delete(id);
      setItems((current) => current.filter((item) => item.id !== id));
      setPendingDelete(null);
      setActionError(null);
    } catch {
      setActionError(labels.loadError);
    }
  };

  const handleToggleFavorite = async (entry: LibraryEntryMeta) => {
    const nextFav = !entry.favorite;
    try {
      const updated = await store.toggleFavorite(entry.id, nextFav);
      if (updated) {
        setItems((current) => current.map((item) => (item.id === entry.id ? updated : item)));
      }
    } catch {
      setActionError(labels.loadError);
    }
  };

  const handleSaveEntryRename = async (entry: LibraryEntryMeta) => {
    const trimmed = renameEntryInput.trim();
    if (!trimmed) {
      setRenamingEntryId(null);
      return;
    }
    try {
      const updated = await store.renameEntry(entry.id, trimmed);
      if (updated) {
        setItems((current) => current.map((item) => (item.id === entry.id ? updated : item)));
      }
      setRenamingEntryId(null);
      setActionError(null);
    } catch {
      setActionError(labels.loadError);
    }
  };

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCollectionName.trim();
    if (!trimmed) return;
    try {
      const created = await store.createCollection(trimmed);
      setCollections((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setNewCollectionName("");
      setCreatingCollection(false);
      setSelectedCollectionId(created.id);
      setActionError(null);
    } catch {
      setActionError(labels.loadError);
    }
  };

  const handleRenameCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingCollectionId) return;
    const trimmed = renameCollectionInput.trim();
    if (!trimmed) {
      setRenamingCollectionId(null);
      return;
    }
    try {
      const updated = await store.renameCollection(renamingCollectionId, trimmed);
      if (updated) {
        setCollections((prev) =>
          prev.map((col) => (col.id === updated.id ? updated : col)).sort((a, b) => a.name.localeCompare(b.name))
        );
      }
      setRenamingCollectionId(null);
      setActionError(null);
    } catch {
      setActionError(labels.loadError);
    }
  };

  const handleDeleteCollection = async (colId: string) => {
    try {
      await store.deleteCollection(colId);
      setCollections((prev) => prev.filter((col) => col.id !== colId));
      setItems((prev) =>
        prev.map((item) =>
          item.collectionIds?.includes(colId)
            ? { ...item, collectionIds: item.collectionIds.filter((id) => id !== colId) }
            : item
        )
      );
      if (selectedCollectionId === colId) {
        setSelectedCollectionId("all");
      }
      setConfirmDeleteCollectionId(null);
      setActionError(null);
    } catch {
      setActionError(labels.loadError);
    }
  };

  const handleToggleEntryCollection = async (entry: LibraryEntryMeta, colId: string) => {
    const current = entry.collectionIds ?? [];
    const nextIds = current.includes(colId) ? current.filter((id) => id !== colId) : [...current, colId];
    try {
      const updated = await store.setEntryCollections(entry.id, nextIds);
      if (updated) {
        setItems((prev) => prev.map((item) => (item.id === entry.id ? updated : item)));
      }
    } catch {
      setActionError(labels.loadError);
    }
  };

  const handleToggleAutoSave = async () => {
    if (!store.setAutoSave) return;
    const next = !autoSave;
    try {
      const status = await store.setAutoSave(next);
      setAutoSave(status.autoSave !== false);
    } catch {
      setActionError(labels.loadError);
    }
  };

  const selectedCollection =
    selectedCollectionId !== "all"
      ? collections.find((col) => col.id === selectedCollectionId) ?? null
      : null;

  return (
    <section className="stik-library" data-testid="library-view">
      <div className="stik-library-toolbar">
        <button
          type="button"
          className="stik-pill-btn"
          data-testid="library-back"
          onClick={() => {
            stopAudioPreview();
            onBack();
          }}
        >
          {labels.back}
        </button>
        <div className="stik-library-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "media"}
            className={`stik-library-tab ${tab === "media" ? "active" : ""}`}
            data-testid="library-tab-media"
            onClick={() => {
              stopAudioPreview();
              setTab("media");
            }}
          >
            <span>{labels.tabMedia}</span>
            {counts.media > 0 && <span className="stik-library-count">{counts.media}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "audio"}
            className={`stik-library-tab ${tab === "audio" ? "active" : ""}`}
            data-testid="library-tab-audio"
            onClick={() => setTab("audio")}
          >
            <span>{labels.tabAudio}</span>
            {counts.audio > 0 && <span className="stik-library-count">{counts.audio}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "recent"}
            className={`stik-library-tab ${tab === "recent" ? "active" : ""}`}
            data-testid="library-filter-recent"
            onClick={() => setTab("recent")}
          >
            <span>{labels.recent}</span>
          </button>
        </div>
      </div>

      {tab === "media" && (
        <div className="stik-library-filters">
          <button
            type="button"
            className={`stik-library-filter ${mediaFilter === "gif" ? "active" : ""}`}
            data-testid="library-filter-gif"
            aria-pressed={mediaFilter === "gif"}
            onClick={() => {
              userPickedFilterRef.current = true;
              setMediaFilter("gif");
            }}
          >
            <span>{labels.filterGif}</span>
            {counts.gif > 0 && <span className="stik-library-count">{counts.gif}</span>}
          </button>
          {allowVideo && (
            <button
              type="button"
              className={`stik-library-filter ${mediaFilter === "video" ? "active" : ""}`}
              data-testid="library-filter-video"
              aria-pressed={mediaFilter === "video"}
              onClick={() => {
                userPickedFilterRef.current = true;
                setMediaFilter("video");
              }}
            >
              <span>{labels.filterVideo}</span>
              {counts.video > 0 && <span className="stik-library-count">{counts.video}</span>}
            </button>
          )}
          <button
            type="button"
            className={`stik-library-filter ${mediaFilter === "image" ? "active" : ""}`}
            data-testid="library-filter-image"
            aria-pressed={mediaFilter === "image"}
            onClick={() => {
              userPickedFilterRef.current = true;
              setMediaFilter("image");
            }}
          >
            <span>{labels.filterImage}</span>
            {counts.image > 0 && <span className="stik-library-count">{counts.image}</span>}
          </button>
        </div>
      )}

      {phase === "ready" && (
        <div className="stik-library-org-bar">
          <button
            type="button"
            className={`stik-library-filter ${favoritesOnly ? "active" : ""}`}
            data-testid="library-filter-favorites"
            aria-pressed={favoritesOnly}
            onClick={() => setFavoritesOnly((prev) => !prev)}
          >
            <span>★ {labels.favorites}</span>
            {counts.favorites > 0 && <span className="stik-library-count">{counts.favorites}</span>}
          </button>

          <div className="stik-library-collection-bar">
            <select
              className="stik-library-collection-select"
              data-testid="library-collection-select"
              aria-label={labels.collectionsAll}
              value={selectedCollectionId}
              onChange={(e) => {
                setSelectedCollectionId(e.target.value);
                setRenamingCollectionId(null);
                setConfirmDeleteCollectionId(null);
              }}
            >
              <option value="all">{labels.collectionsAll}</option>
              {collections.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.name} ({counts.byCollection.get(col.id) ?? 0})
                </option>
              ))}
            </select>
            <button
              type="button"
              className="stik-library-mini-btn"
              data-testid="library-collection-new-btn"
              title={labels.collectionNew}
              aria-label={labels.collectionNew}
              onClick={() => {
                setCreatingCollection((prev) => !prev);
                setRenamingCollectionId(null);
                setConfirmDeleteCollectionId(null);
              }}
            >
              +
            </button>
            {selectedCollection && (
              <>
                <button
                  type="button"
                  className="stik-library-mini-btn"
                  data-testid="library-collection-rename-btn"
                  title={labels.collectionRename}
                  aria-label={labels.collectionRename}
                  onClick={() => {
                    setRenamingCollectionId(selectedCollection.id);
                    setRenameCollectionInput(selectedCollection.name);
                    setCreatingCollection(false);
                    setConfirmDeleteCollectionId(null);
                  }}
                >
                  ✎
                </button>
                <button
                  type="button"
                  className="stik-library-mini-btn danger"
                  data-testid="library-collection-delete-btn"
                  title={labels.delete}
                  aria-label={labels.delete}
                  onClick={() => {
                    setConfirmDeleteCollectionId(selectedCollection.id);
                    setCreatingCollection(false);
                    setRenamingCollectionId(null);
                  }}
                >
                  ✕
                </button>
              </>
            )}
          </div>

          {items.length > 0 && (
            <input
              type="search"
              className="stik-library-search"
              data-testid="library-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={labels.searchPlaceholder}
              aria-label={labels.searchPlaceholder}
            />
          )}
        </div>
      )}

      {creatingCollection && (
        <form className="stik-library-inline-form" onSubmit={(e) => void handleCreateCollection(e)}>
          <input
            type="text"
            className="stik-url-input"
            data-testid="library-collection-name-input"
            placeholder={labels.collectionNamePlaceholder}
            value={newCollectionName}
            maxLength={60}
            autoFocus
            onChange={(e) => setNewCollectionName(e.target.value)}
          />
          <button type="submit" className="stik-pill-btn stik-pill-accent" data-testid="library-collection-create-submit">
            {labels.save}
          </button>
          <button
            type="button"
            className="stik-pill-btn"
            onClick={() => {
              setCreatingCollection(false);
              setNewCollectionName("");
            }}
          >
            {labels.deleteCancel}
          </button>
        </form>
      )}

      {renamingCollectionId && (
        <form className="stik-library-inline-form" onSubmit={(e) => void handleRenameCollection(e)}>
          <input
            type="text"
            className="stik-url-input"
            data-testid="library-collection-rename-input"
            value={renameCollectionInput}
            maxLength={60}
            autoFocus
            onChange={(e) => setRenameCollectionInput(e.target.value)}
          />
          <button type="submit" className="stik-pill-btn stik-pill-accent" data-testid="library-collection-rename-submit">
            {labels.save}
          </button>
          <button type="button" className="stik-pill-btn" onClick={() => setRenamingCollectionId(null)}>
            {labels.deleteCancel}
          </button>
        </form>
      )}

      {confirmDeleteCollectionId && (
        <div className="stik-library-confirm-banner" data-testid="library-collection-delete-banner">
          <span>{labels.collectionDeleteConfirm}</span>
          <button
            type="button"
            className="stik-pill-btn stik-cancel-btn"
            data-testid="library-collection-delete-confirm"
            onClick={() => void handleDeleteCollection(confirmDeleteCollectionId)}
          >
            {labels.delete}
          </button>
          <button type="button" className="stik-pill-btn" onClick={() => setConfirmDeleteCollectionId(null)}>
            {labels.deleteCancel}
          </button>
        </div>
      )}

      {actionError && (
        <div className="stik-toast error" data-testid="library-action-error">
          {actionError}
        </div>
      )}

      {phase === "loading" && (
        <p className="stik-library-status" data-testid="library-loading">
          {labels.loading}
        </p>
      )}
      {phase === "error" && (
        <div className="stik-library-status" data-testid="library-error">
          <p>{labels.loadError}</p>
          <button type="button" className="stik-pill-btn" onClick={() => setReloadToken((value) => value + 1)}>
            {labels.retry}
          </button>
        </div>
      )}
      {phase === "ready" && visible.length === 0 && (
        <p className="stik-library-status" data-testid="library-empty">
          {labels.empty}
        </p>
      )}
      {phase === "ready" && visible.length > 0 && (
        <div className="stik-library-scroll">
          <div className="stik-library-grid">
            {pagedVisible.map((entry) => {
              const duration = formatDuration(entry.durationMs);
              const isPlaying = playingAudioId === entry.id;
              const isRenaming = renamingEntryId === entry.id;
              const showColPicker = collectionsMenuEntryId === entry.id;
              const entryColIds = entry.collectionIds ?? [];

              return (
                <div
                  key={entry.id}
                  className={`stik-library-card${entry.missing || entry.invalid ? " missing" : ""}`}
                  data-testid="library-item"
                >
                  <button
                    type="button"
                    className="stik-library-open"
                    disabled={busy || isRenaming}
                    onClick={() => {
                      stopAudioPreview();
                      onUse(entry);
                    }}
                  >
                    {entry.kind === "audio" ? (
                      <div className="stik-library-thumb stik-library-audio-mark" aria-hidden="true">
                        ♪
                      </div>
                    ) : (
                      <LibraryThumb store={store} entry={entry} animatedBadgeLabel={labels.animatedBadge} />
                    )}
                    {!isRenaming && (
                      <span className="stik-library-name" title={entry.sourceName}>
                        {entry.sourceName}
                      </span>
                    )}
                    <span className={`stik-library-meta${entry.missing || entry.invalid ? " missing" : ""}`}>
                      {entry.invalid
                        ? labels.invalidEntry
                        : entry.missing
                          ? labels.missingFile
                          : [duration, entry.width && entry.height ? `${entry.width}×${entry.height}` : null]
                              .filter(Boolean)
                              .join(" · ") || entry.format.toUpperCase()}
                    </span>
                  </button>

                  {isRenaming && (
                    <form
                      className="stik-library-rename-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleSaveEntryRename(entry);
                      }}
                    >
                      <input
                        type="text"
                        className="stik-library-rename-input"
                        data-testid={`library-rename-input-${entry.id}`}
                        value={renameEntryInput}
                        maxLength={255}
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            setRenamingEntryId(null);
                          }
                        }}
                        onChange={(e) => setRenameEntryInput(e.target.value)}
                      />
                      <div className="stik-library-rename-actions">
                        <button
                          type="submit"
                          className="stik-pill-btn stik-pill-accent"
                          data-testid={`library-rename-save-${entry.id}`}
                        >
                          {labels.save}
                        </button>
                        <button
                          type="button"
                          className="stik-pill-btn"
                          onClick={() => setRenamingEntryId(null)}
                        >
                          {labels.deleteCancel}
                        </button>
                      </div>
                    </form>
                  )}

                  {showColPicker && (
                    <div className="stik-library-col-picker" data-testid={`library-col-picker-${entry.id}`}>
                      {collections.length === 0 ? (
                        <p className="stik-library-col-empty">{labels.collectionEmpty}</p>
                      ) : (
                        collections.map((col) => (
                          <label key={col.id} className="stik-library-col-option">
                            <input
                              type="checkbox"
                              checked={entryColIds.includes(col.id)}
                              onChange={() => void handleToggleEntryCollection(entry, col.id)}
                            />
                            <span>{col.name}</span>
                          </label>
                        ))
                      )}
                    </div>
                  )}

                  {pendingDelete === entry.id ? (
                    <div className="stik-library-confirm">
                      <p>{labels.deleteConfirm}</p>
                      <button
                        type="button"
                        className="stik-pill-btn stik-cancel-btn"
                        data-testid="library-delete-confirm"
                        onClick={() => void confirmDelete(entry.id)}
                      >
                        {labels.delete}
                      </button>
                      <button
                        type="button"
                        className="stik-pill-btn"
                        data-testid="library-delete-cancel"
                        onClick={() => setPendingDelete(null)}
                      >
                        {labels.deleteCancel}
                      </button>
                    </div>
                  ) : (
                    <div className="stik-library-card-footer">
                      <div className="stik-library-card-tools">
                        {!entry.invalid && (
                          <button
                            type="button"
                            className={`stik-library-tool-btn${entry.favorite ? " fav-active" : ""}`}
                            data-testid={`library-fav-${entry.id}`}
                            aria-pressed={Boolean(entry.favorite)}
                            aria-label={labels.favorites}
                            title={labels.favorites}
                            onClick={() => void handleToggleFavorite(entry)}
                          >
                            {entry.favorite ? "★" : "☆"}
                          </button>
                        )}
                        {entry.kind === "audio" && !entry.missing && !entry.invalid && (
                          <button
                            type="button"
                            className="stik-library-audio-play"
                            data-testid={`library-preview-${entry.id}`}
                            aria-label={isPlaying ? labels.stopPreview : labels.playPreview}
                            title={isPlaying ? labels.stopPreview : labels.playPreview}
                            onClick={() => void toggleAudioPreview(entry)}
                          >
                            {isPlaying ? "■" : "▶"}
                          </button>
                        )}
                        {!entry.invalid && (
                          <>
                            <button
                              type="button"
                              className={`stik-library-tool-btn${showColPicker || entryColIds.length > 0 ? " active" : ""}`}
                              data-testid={`library-col-${entry.id}`}
                              aria-label={labels.collectionsBtn}
                              title={labels.collectionsBtn}
                              onClick={() =>
                                setCollectionsMenuEntryId((prev) => (prev === entry.id ? null : entry.id))
                              }
                            >
                              📁
                            </button>
                            <button
                              type="button"
                              className="stik-library-tool-btn"
                              data-testid={`library-rename-${entry.id}`}
                              aria-label={labels.rename}
                              title={labels.rename}
                              onClick={() => {
                                setRenamingEntryId(entry.id);
                                setRenameEntryInput(entry.sourceName);
                                setCollectionsMenuEntryId(null);
                              }}
                            >
                              ✎
                            </button>
                          </>
                        )}
                      </div>
                      <button
                        type="button"
                        className="stik-library-delete"
                        data-testid={`library-delete-${entry.id}`}
                        onClick={() => setPendingDelete(entry.id)}
                      >
                        {labels.delete}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {hasMore && (
            <button
              type="button"
              className="stik-pill-btn stik-library-more"
              data-testid="library-load-more"
              onClick={() => setVisibleLimit((limit) => limit + PAGE_SIZE)}
            >
              {labels.loadMore}
            </button>
          )}
        </div>
      )}

      {phase === "ready" && (
        <div className="stik-library-footer-bar">
          <span className="stik-library-storage-summary" data-testid="library-storage-summary">
            {items.length} · {formatByteSize(counts.totalBytes)}
          </span>
          <div className="stik-library-footer-actions">
            {store.setAutoSave && (
              <label className="stik-library-autosave-label">
                <input
                  type="checkbox"
                  data-testid="library-autosave-toggle"
                  checked={autoSave}
                  onChange={() => void handleToggleAutoSave()}
                />
                <span>{labels.autoSave}</span>
              </label>
            )}
            {store.openFolder && (
              <button
                type="button"
                className="stik-library-mini-btn"
                data-testid="library-open-folder"
                onClick={() => void store.openFolder?.().catch(() => setActionError(labels.loadError))}
              >
                {labels.openFolder}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
