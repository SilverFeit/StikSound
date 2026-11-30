//! Local sticker and audio library.
//!
//! The media folder is created only after the user accepts. A refusal is
//! recorded beside it and does not create that folder.

use std::collections::HashSet;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};

const CONSENT_FILE: &str = "library-consent.json";
const TRASH_DIR: &str = "trash";
const MAX_THUMB_BYTES: usize = 512 * 1024;
static LIBRARY_LOCK: Mutex<()> = Mutex::new(());

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConsentFile {
    consent: String,
    #[serde(default = "default_true")]
    auto_save: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredCollection {
    id: String,
    name: String,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryCollectionDto {
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredEntry {
    id: String,
    kind: String,
    format: String,
    source_name: String,
    byte_length: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    width: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    height: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    duration_ms: Option<u32>,
    #[serde(default)]
    animated: bool,
    #[serde(default)]
    favorite: bool,
    #[serde(default)]
    collection_ids: Vec<String>,
    content_hash: String,
    created_at: String,
    last_used_at: String,
    file_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    thumb_file_name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryEntryDto {
    pub id: String,
    pub kind: String,
    pub format: String,
    pub source_name: String,
    pub byte_length: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u32>,
    pub animated: bool,
    pub favorite: bool,
    pub collection_ids: Vec<String>,
    pub content_hash: String,
    pub created_at: String,
    pub last_used_at: String,
    pub missing: bool,
    pub invalid: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thumb_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryStatusDto {
    pub consent: String,
    pub location_label: Option<String>,
    pub auto_save: bool,
}

pub struct CopiedFileMeta {
    pub source_name: String,
    pub format: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub duration_ms: Option<u32>,
    pub thumb_bytes: Option<Vec<u8>>,
    pub thumb_mime: Option<String>,
}

pub fn data_root(app: &AppHandle) -> PathBuf {
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("StikSound"))
}

pub fn library_dir(root: &Path) -> PathBuf {
    root.join("library")
}

fn location_label(root: &Path) -> String {
    library_dir(root).display().to_string()
}

fn lock() -> Result<std::sync::MutexGuard<'static, ()>, String> {
    LIBRARY_LOCK.lock().map_err(|_| "library-locked".to_string())
}

fn utc_iso_from_unix_millis(secs: u64, millis: u32) -> String {
    let days = (secs / 86_400) as i64;
    let tod = secs % 86_400;
    let hour = tod / 3600;
    let min = (tod % 3600) / 60;
    let sec = tod % 60;
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let mut year = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    if month <= 2 {
        year += 1;
    }
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{min:02}:{sec:02}.{millis:03}Z")
}

fn now_utc_iso() -> String {
    let dur = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    utc_iso_from_unix_millis(dur.as_secs(), dur.subsec_millis())
}

fn new_prefixed_id(prefix: &str) -> String {
    use std::sync::atomic::{AtomicU64, Ordering};
    static COUNTER: AtomicU64 = AtomicU64::new(1);
    let tick = COUNTER.fetch_add(1, Ordering::Relaxed);
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_nanos() as u64)
        .unwrap_or(0);
    format!("{prefix}_{:016x}", nanos ^ tick.rotate_left(17))
}

fn new_id() -> String {
    new_prefixed_id("lib")
}

fn new_collection_id() -> String {
    new_prefixed_id("col")
}

pub fn is_safe_library_id(id: &str) -> bool {
    let bytes = id.as_bytes();
    (1..=64).contains(&bytes.len())
        && bytes
            .iter()
            .all(|byte| byte.is_ascii_alphanumeric() || *byte == b'_' || *byte == b'-')
}

fn is_safe_file_name(file_name: &str) -> bool {
    let bytes = file_name.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 96
        && !file_name.starts_with('.')
        && !file_name.contains("..")
        && bytes.iter().all(|byte| {
            byte.is_ascii_alphanumeric() || *byte == b'_' || *byte == b'-' || *byte == b'.'
        })
}

pub fn mime_for_format(format: &str) -> &'static str {
    match format {
        "png" => "image/png",
        "jpeg" | "jpg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "mp4" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        _ => "application/octet-stream",
    }
}

fn canonical_format(format: &str) -> Result<String, String> {
    let normalized = format.trim().to_ascii_lowercase();
    let canonical = if normalized == "jpg" {
        "jpeg"
    } else {
        normalized.as_str()
    };
    extension_for(canonical)?;
    Ok(canonical.to_string())
}

fn extension_for(format: &str) -> Result<&'static str, String> {
    match format {
        "png" => Ok("png"),
        "jpeg" => Ok("jpg"),
        "webp" => Ok("webp"),
        "gif" => Ok("gif"),
        "mp4" => Ok("mp4"),
        "mov" => Ok("mov"),
        "webm" => Ok("webm"),
        "mp3" => Ok("mp3"),
        "wav" => Ok("wav"),
        "ogg" => Ok("ogg"),
        "m4a" => Ok("m4a"),
        "aac" => Ok("aac"),
        _ => Err("unsupported-format".to_string()),
    }
}

fn kind_for(format: &str) -> Result<&'static str, String> {
    match format {
        "gif" => Ok("gif"),
        "mp4" | "mov" | "webm" => Ok("video"),
        "mp3" | "wav" | "ogg" | "m4a" | "aac" => Ok("audio"),
        "png" | "jpeg" | "webp" => Ok("image"),
        _ => Err("unsupported-format".to_string()),
    }
}

fn max_bytes(kind: &str) -> u64 {
    match kind {
        "video" => 100 * 1024 * 1024,
        "audio" => 25 * 1024 * 1024,
        _ => 20 * 1024 * 1024,
    }
}

fn clean_source_name(name: &str, format: &str) -> String {
    let cleaned: String = name
        .chars()
        .filter(|ch| !ch.is_control() && *ch != '/' && *ch != '\\')
        .take(255)
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        format!("asset.{}", extension_for(format).unwrap_or("bin"))
    } else {
        trimmed.to_string()
    }
}

fn clean_collection_name(name: &str) -> Result<String, String> {
    let cleaned: String = name.chars().filter(|ch| !ch.is_control()).take(60).collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        return Err("empty-collection-name".to_string());
    }
    Ok(trimmed.to_string())
}

fn hex_encode(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn read_consent_file(root: &Path) -> ConsentFile {
    let path = root.join(CONSENT_FILE);
    let Ok(text) = std::fs::read_to_string(path) else {
        return ConsentFile {
            consent: "unset".to_string(),
            auto_save: true,
        };
    };
    let Ok(parsed) = serde_json::from_str::<ConsentFile>(&text) else {
        return ConsentFile {
            consent: "unset".to_string(),
            auto_save: true,
        };
    };
    let consent = match parsed.consent.as_str() {
        "accepted" | "declined" => parsed.consent,
        _ => "unset".to_string(),
    };
    ConsentFile {
        consent,
        auto_save: parsed.auto_save,
    }
}

fn read_consent(root: &Path) -> String {
    read_consent_file(root).consent
}

fn replace_file_safely(tmp: &Path, dest: &Path) -> Result<(), String> {
    if !dest.exists() {
        return std::fs::rename(tmp, dest).map_err(|err| err.to_string());
    }
    // On POSIX, rename atomically replaces dest; on Windows, fall back to a
    // .bak swap so a transient rename error never leaves dest deleted.
    if std::fs::rename(tmp, dest).is_ok() {
        return Ok(());
    }
    let backup = dest.with_extension("bak");
    let _ = std::fs::remove_file(&backup);
    std::fs::rename(dest, &backup).map_err(|err| err.to_string())?;
    match std::fs::rename(tmp, dest) {
        Ok(()) => {
            let _ = std::fs::remove_file(&backup);
            Ok(())
        }
        Err(err) => {
            let _ = std::fs::rename(&backup, dest);
            let _ = std::fs::remove_file(tmp);
            Err(err.to_string())
        }
    }
}

fn write_consent_file(root: &Path, file: &ConsentFile) -> Result<(), String> {
    let raw = serde_json::to_vec_pretty(file).map_err(|err| err.to_string())?;
    let tmp = root.join(format!("library-consent.{}.tmp", new_id()));
    let dest = root.join(CONSENT_FILE);
    std::fs::write(&tmp, raw).map_err(|err| err.to_string())?;
    replace_file_safely(&tmp, &dest)
}

struct TolerantCatalog {
    valid: Vec<StoredEntry>,
    invalid_dtos: Vec<LibraryEntryDto>,
}

fn invalid_placeholder_dto(obj: &serde_json::Map<String, serde_json::Value>) -> Option<LibraryEntryDto> {
    let id = obj.get("id").and_then(|v| v.as_str())?.trim();
    if !is_safe_library_id(id) {
        return None;
    }
    let kind = obj
        .get("kind")
        .and_then(|v| v.as_str())
        .filter(|k| matches!(*k, "image" | "gif" | "video" | "audio"))
        .unwrap_or("image")
        .to_string();
    let format = obj
        .get("format")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "bin".to_string());
    let source_name = obj
        .get("sourceName")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| id.to_string());
    let created_at = obj
        .get("createdAt")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("1970-01-01T00:00:00.000Z")
        .to_string();
    let last_used_at = obj
        .get("lastUsedAt")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or(&created_at)
        .to_string();
    let favorite = obj.get("favorite").and_then(|v| v.as_bool()).unwrap_or(false);
    let collection_ids = obj
        .get("collectionIds")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default();

    Some(LibraryEntryDto {
        id: id.to_string(),
        kind,
        format,
        source_name,
        byte_length: obj.get("byteLength").and_then(|v| v.as_u64()).unwrap_or(0),
        width: None,
        height: None,
        duration_ms: None,
        animated: false,
        favorite,
        collection_ids,
        content_hash: String::new(),
        created_at,
        last_used_at,
        missing: true,
        invalid: true,
        preview_url: None,
        thumb_url: None,
    })
}

fn is_valid_stored_entry(entry: &StoredEntry) -> bool {
    is_safe_library_id(&entry.id)
        && matches!(entry.kind.as_str(), "image" | "gif" | "video" | "audio")
        && canonical_format(&entry.format).is_ok()
        && !entry.source_name.trim().is_empty()
}

fn read_catalog_raw_items(dir: &Path) -> Result<Vec<serde_json::Value>, String> {
    let path = dir.join("catalog.json");
    if !path.is_file() {
        return Ok(Vec::new());
    }
    let text = std::fs::read_to_string(&path).map_err(|err| err.to_string())?;
    if text.trim().is_empty() {
        return Ok(Vec::new());
    }
    let value: serde_json::Value =
        serde_json::from_str(&text).map_err(|_| "library-catalog-invalid".to_string())?;
    let Some(items) = value.as_array() else {
        return Err("library-catalog-invalid".to_string());
    };
    Ok(items.clone())
}

fn read_catalog_tolerant(dir: &Path) -> Result<TolerantCatalog, String> {
    let items = read_catalog_raw_items(dir)?;
    let mut valid = Vec::new();
    let mut invalid_dtos = Vec::new();
    for item in items {
        if let Ok(entry) = serde_json::from_value::<StoredEntry>(item.clone()) {
            if is_valid_stored_entry(&entry) {
                valid.push(entry);
                continue;
            }
        }
        if let Some(obj) = item.as_object() {
            if let Some(placeholder) = invalid_placeholder_dto(obj) {
                invalid_dtos.push(placeholder);
            }
        }
    }
    Ok(TolerantCatalog {
        valid,
        invalid_dtos,
    })
}

fn read_catalog(dir: &Path) -> Result<Vec<StoredEntry>, String> {
    Ok(read_catalog_tolerant(dir)?.valid)
}

fn write_catalog_raw(dir: &Path, items: &[serde_json::Value]) -> Result<(), String> {
    let raw = serde_json::to_vec_pretty(items).map_err(|err| err.to_string())?;
    let tmp = dir.join(format!("catalog.{}.tmp", new_id()));
    let dest = dir.join("catalog.json");
    if let Err(err) = std::fs::write(&tmp, raw) {
        let _ = std::fs::remove_file(&tmp);
        return Err(err.to_string());
    }
    if let Err(err) = replace_file_safely(&tmp, &dest) {
        let _ = std::fs::remove_file(&tmp);
        return Err(err);
    }
    Ok(())
}

fn write_catalog_preserving_unparsed(
    dir: &Path,
    valid: &[StoredEntry],
    extra_raw: &[serde_json::Value],
) -> Result<(), String> {
    let mut combined: Vec<serde_json::Value> = Vec::with_capacity(valid.len() + extra_raw.len());
    for entry in valid {
        combined.push(serde_json::to_value(entry).map_err(|err| err.to_string())?);
    }
    combined.extend(extra_raw.iter().cloned());
    write_catalog_raw(dir, &combined)
}

fn write_catalog(dir: &Path, entries: &[StoredEntry]) -> Result<(), String> {
    let items = read_catalog_raw_items(dir).unwrap_or_default();
    let extra_raw: Vec<serde_json::Value> = items
        .into_iter()
        .filter(|item| {
            serde_json::from_value::<StoredEntry>(item.clone())
                .map(|e| !is_valid_stored_entry(&e))
                .unwrap_or(true)
        })
        .collect();
    write_catalog_preserving_unparsed(dir, entries, &extra_raw)
}

fn read_collections(dir: &Path) -> Result<Vec<StoredCollection>, String> {
    let path = dir.join("collections.json");
    if !path.is_file() {
        return Ok(Vec::new());
    }
    let text = std::fs::read_to_string(&path).map_err(|err| err.to_string())?;
    if text.trim().is_empty() {
        return Ok(Vec::new());
    }
    let value: serde_json::Value = serde_json::from_str(&text).unwrap_or(serde_json::Value::Array(vec![]));
    let Some(items) = value.as_array() else {
        return Ok(Vec::new());
    };
    let mut out = Vec::new();
    for item in items {
        if let Ok(col) = serde_json::from_value::<StoredCollection>(item.clone()) {
            if is_safe_library_id(&col.id) && !col.name.trim().is_empty() {
                out.push(col);
            }
        }
    }
    Ok(out)
}

fn write_collections(dir: &Path, collections: &[StoredCollection]) -> Result<(), String> {
    let raw = serde_json::to_vec_pretty(collections).map_err(|err| err.to_string())?;
    let tmp = dir.join(format!("collections.{}.tmp", new_id()));
    let dest = dir.join("collections.json");
    std::fs::write(&tmp, raw).map_err(|err| err.to_string())?;
    replace_file_safely(&tmp, &dest)
}

fn to_collection_dto(col: &StoredCollection) -> LibraryCollectionDto {
    LibraryCollectionDto {
        id: col.id.clone(),
        name: col.name.clone(),
        created_at: col.created_at.clone(),
        updated_at: col.updated_at.clone(),
    }
}

fn to_dto(entry: &StoredEntry, dir: &Path) -> LibraryEntryDto {
    let missing =
        !is_safe_file_name(&entry.file_name) || !dir.join("files").join(&entry.file_name).is_file();
    let has_thumb = !missing
        && entry
            .thumb_file_name
            .as_deref()
            .is_some_and(|name| is_safe_file_name(name) && dir.join("thumbs").join(name).is_file());
    LibraryEntryDto {
        id: entry.id.clone(),
        kind: entry.kind.clone(),
        format: entry.format.clone(),
        source_name: entry.source_name.clone(),
        byte_length: entry.byte_length,
        width: entry.width,
        height: entry.height,
        duration_ms: entry.duration_ms,
        animated: entry.animated || entry.kind == "gif",
        favorite: entry.favorite,
        collection_ids: entry.collection_ids.clone(),
        content_hash: entry.content_hash.clone(),
        created_at: entry.created_at.clone(),
        last_used_at: entry.last_used_at.clone(),
        missing,
        invalid: false,
        preview_url: (!missing).then(|| crate::protocol::build_library_media_url(&entry.id)),
        thumb_url: has_thumb.then(|| crate::protocol::build_library_thumb_url(&entry.id)),
    }
}

pub struct ResolvedLibraryMedia {
    pub path: PathBuf,
    pub mime_type: String,
    pub format: String,
    pub source_name: String,
    pub kind: String,
}

pub fn resolve_media_file(root: &Path, id: &str) -> Result<Option<ResolvedLibraryMedia>, String> {
    let _guard = lock()?;
    if read_consent(root) != "accepted" || !is_safe_library_id(id) {
        return Ok(None);
    }
    let dir = library_dir(root);
    let entries = read_catalog(&dir)?;
    let Some(entry) = entries.into_iter().find(|item| item.id == id) else {
        return Ok(None);
    };
    if !is_safe_file_name(&entry.file_name) {
        return Ok(None);
    }
    let path = dir.join("files").join(&entry.file_name);
    if !path.is_file() {
        return Ok(None);
    }
    let mime_type = mime_for_format(&entry.format).to_string();
    Ok(Some(ResolvedLibraryMedia {
        path,
        mime_type,
        format: entry.format,
        source_name: entry.source_name,
        kind: entry.kind,
    }))
}

pub fn resolve_thumb_file(root: &Path, id: &str) -> Result<Option<(PathBuf, String)>, String> {
    let _guard = lock()?;
    if read_consent(root) != "accepted" || !is_safe_library_id(id) {
        return Ok(None);
    }
    let dir = library_dir(root);
    let entries = read_catalog(&dir)?;
    let Some(entry) = entries.into_iter().find(|item| item.id == id) else {
        return Ok(None);
    };
    let Some(thumb_name) = entry.thumb_file_name else {
        return Ok(None);
    };
    if !is_safe_file_name(&thumb_name) {
        return Ok(None);
    }
    let path = dir.join("thumbs").join(&thumb_name);
    if !path.is_file() {
        return Ok(None);
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("webp")
        .to_ascii_lowercase();
    let mime = mime_for_format(&ext).to_string();
    Ok(Some((path, mime)))
}

fn ensure_library(root: &Path) -> Result<PathBuf, String> {
    if read_consent(root) != "accepted" {
        return Err("library-not-enabled".to_string());
    }
    let dir = library_dir(root);
    std::fs::create_dir_all(dir.join("files")).map_err(|err| err.to_string())?;
    std::fs::create_dir_all(dir.join("thumbs")).map_err(|err| err.to_string())?;
    if !dir.join("catalog.json").is_file() {
        write_catalog(&dir, &[])?;
    }
    Ok(dir)
}

fn write_thumb(
    dir: &Path,
    id: &str,
    thumb_bytes: Option<&[u8]>,
    thumb_mime: Option<&str>,
) -> Result<Option<String>, String> {
    let (Some(bytes), Some(mime)) = (thumb_bytes, thumb_mime) else {
        return Ok(None);
    };
    if bytes.is_empty() || bytes.len() > MAX_THUMB_BYTES {
        return Ok(None);
    }
    let ext = match mime.trim().to_ascii_lowercase().as_str() {
        "image/webp" => "webp",
        "image/jpeg" | "image/jpg" => "jpg",
        "image/png" => "png",
        _ => return Ok(None),
    };
    std::fs::create_dir_all(dir.join("thumbs")).map_err(|err| err.to_string())?;
    let file_name = format!("{id}.{ext}");
    let dest = dir.join("thumbs").join(&file_name);
    let tmp = dir.join("thumbs").join(format!(".{id}.{ext}.tmp"));
    std::fs::write(&tmp, bytes).map_err(|err| err.to_string())?;
    replace_file_safely(&tmp, &dest)?;
    Ok(Some(file_name))
}

#[allow(clippy::too_many_arguments)]
fn finish_temp(
    dir: &Path,
    temp_path: &Path,
    hash: &str,
    byte_length: u64,
    format: &str,
    source_name: &str,
    width: Option<u32>,
    height: Option<u32>,
    duration_ms: Option<u32>,
    animated: bool,
    thumb_bytes: Option<&[u8]>,
    thumb_mime: Option<&str>,
) -> Result<LibraryEntryDto, String> {
    let mut entries = read_catalog(dir)?;
    if let Some(index) = entries.iter().position(|entry| entry.content_hash == hash) {
        if !is_safe_file_name(&entries[index].file_name) {
            let ext = extension_for(format)?;
            entries[index].file_name = format!("{}.{ext}", entries[index].id);
        }
        let dest = dir.join("files").join(&entries[index].file_name);
        if dest.is_file() {
            let _ = std::fs::remove_file(temp_path);
        } else if let Err(err) = std::fs::rename(temp_path, &dest) {
            let _ = std::fs::remove_file(temp_path);
            return Err(err.to_string());
        }
        entries[index].last_used_at = now_utc_iso();
        entries[index].byte_length = byte_length;
        if entries[index].width.is_none() {
            entries[index].width = width;
        }
        if entries[index].height.is_none() {
            entries[index].height = height;
        }
        if entries[index].duration_ms.is_none() {
            entries[index].duration_ms = duration_ms;
        }
        if animated {
            entries[index].animated = true;
        }
        if entries[index].thumb_file_name.is_none() {
            let entry_id = entries[index].id.clone();
            if let Ok(Some(thumb_name)) = write_thumb(dir, &entry_id, thumb_bytes, thumb_mime) {
                entries[index].thumb_file_name = Some(thumb_name);
            }
        }
        let dto = to_dto(&entries[index], dir);
        write_catalog(dir, &entries)?;
        return Ok(dto);
    }

    let id = new_id();
    let ext = extension_for(format)?;
    let file_name = format!("{id}.{ext}");
    let dest = dir.join("files").join(&file_name);
    if let Err(err) = std::fs::rename(temp_path, &dest) {
        let _ = std::fs::remove_file(temp_path);
        return Err(err.to_string());
    }
    let thumb_file_name = write_thumb(dir, &id, thumb_bytes, thumb_mime).unwrap_or(None);
    let now = now_utc_iso();
    let kind = kind_for(format)?.to_string();
    let stored = StoredEntry {
        id,
        animated: animated || kind == "gif",
        kind,
        format: format.to_string(),
        source_name: clean_source_name(source_name, format),
        byte_length,
        width,
        height,
        duration_ms,
        favorite: false,
        collection_ids: Vec::new(),
        content_hash: hash.to_string(),
        created_at: now.clone(),
        last_used_at: now,
        file_name,
        thumb_file_name,
    };
    let dto = to_dto(&stored, dir);
    entries.push(stored);
    write_catalog(dir, &entries)?;
    Ok(dto)
}

pub fn status(root: &Path) -> LibraryStatusDto {
    let file = read_consent_file(root);
    LibraryStatusDto {
        consent: file.consent,
        location_label: Some(location_label(root)),
        auto_save: file.auto_save,
    }
}

pub fn set_consent(root: &Path, consent: &str) -> Result<LibraryStatusDto, String> {
    let _guard = lock()?;
    if consent != "accepted" && consent != "declined" {
        return Err("invalid-consent".to_string());
    }
    std::fs::create_dir_all(root).map_err(|err| err.to_string())?;
    let existing = read_consent_file(root);
    let updated = ConsentFile {
        consent: consent.to_string(),
        auto_save: existing.auto_save,
    };
    write_consent_file(root, &updated)?;
    if consent == "accepted" {
        let dir = library_dir(root);
        std::fs::create_dir_all(dir.join("files")).map_err(|err| err.to_string())?;
        std::fs::create_dir_all(dir.join("thumbs")).map_err(|err| err.to_string())?;
        if !dir.join("catalog.json").is_file() {
            write_catalog(&dir, &[])?;
        }
    }
    Ok(LibraryStatusDto {
        consent: updated.consent,
        location_label: Some(location_label(root)),
        auto_save: updated.auto_save,
    })
}

pub fn set_auto_save(root: &Path, enabled: bool) -> Result<LibraryStatusDto, String> {
    let _guard = lock()?;
    std::fs::create_dir_all(root).map_err(|err| err.to_string())?;
    let existing = read_consent_file(root);
    let updated = ConsentFile {
        consent: existing.consent,
        auto_save: enabled,
    };
    write_consent_file(root, &updated)?;
    Ok(LibraryStatusDto {
        consent: updated.consent,
        location_label: Some(location_label(root)),
        auto_save: updated.auto_save,
    })
}

pub fn list(root: &Path) -> Result<Vec<LibraryEntryDto>, String> {
    let _guard = lock()?;
    if read_consent(root) != "accepted" {
        return Ok(Vec::new());
    }
    let dir = library_dir(root);
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    let parsed = read_catalog_tolerant(&dir)?;
    let mut dtos: Vec<LibraryEntryDto> = parsed
        .valid
        .iter()
        .map(|entry| to_dto(entry, &dir))
        .chain(parsed.invalid_dtos)
        .collect();
    dtos.sort_by(|a, b| b.last_used_at.cmp(&a.last_used_at));
    Ok(dtos)
}

#[allow(clippy::too_many_arguments)]
pub fn put_bytes(
    root: &Path,
    bytes: &[u8],
    source_name: &str,
    format: &str,
    width: Option<u32>,
    height: Option<u32>,
    duration_ms: Option<u32>,
    animated: bool,
    thumb_bytes: Option<&[u8]>,
    thumb_mime: Option<&str>,
) -> Result<LibraryEntryDto, String> {
    let _guard = lock()?;
    let dir = ensure_library(root)?;
    let format = canonical_format(format)?;
    let kind = kind_for(&format)?;
    if bytes.is_empty() {
        return Err("empty-asset".to_string());
    }
    if bytes.len() as u64 > max_bytes(kind) {
        return Err("file-too-large".to_string());
    }
    let hash = hex_encode(&Sha256::digest(bytes));
    let temp_path = dir.join("files").join(format!(".{}.tmp", new_id()));
    std::fs::write(&temp_path, bytes).map_err(|err| err.to_string())?;
    finish_temp(
        &dir,
        &temp_path,
        &hash,
        bytes.len() as u64,
        &format,
        source_name,
        width,
        height,
        duration_ms,
        animated,
        thumb_bytes,
        thumb_mime,
    )
}

pub fn put_copied_file(root: &Path, source: &Path, meta: CopiedFileMeta) -> Result<LibraryEntryDto, String> {
    let _guard = lock()?;
    let dir = ensure_library(root)?;
    let format = canonical_format(&meta.format).or_else(|_| {
        source
            .extension()
            .and_then(|ext| ext.to_str())
            .map(canonical_format)
            .unwrap_or_else(|| Err("unsupported-format".to_string()))
    })?;
    let kind = kind_for(&format)?;
    let temp_path = dir.join("files").join(format!(".{}.tmp", new_id()));
    let (hash, byte_length) = match copy_hashed(source, &temp_path, max_bytes(kind)) {
        Ok(copied) => copied,
        Err(err) => {
            let _ = std::fs::remove_file(&temp_path);
            return Err(err);
        }
    };
    if byte_length == 0 {
        let _ = std::fs::remove_file(&temp_path);
        return Err("empty-asset".to_string());
    }
    finish_temp(
        &dir,
        &temp_path,
        &hash,
        byte_length,
        &format,
        &meta.source_name,
        meta.width,
        meta.height,
        meta.duration_ms,
        false,
        meta.thumb_bytes.as_deref(),
        meta.thumb_mime.as_deref(),
    )
}

fn copy_hashed(source: &Path, dest: &Path, max_bytes: u64) -> Result<(String, u64), String> {
    let mut input = std::fs::File::open(source).map_err(|err| err.to_string())?;
    let mut output = std::fs::File::create(dest).map_err(|err| err.to_string())?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    let mut total = 0u64;
    loop {
        let read = input.read(&mut buf).map_err(|err| err.to_string())?;
        if read == 0 {
            break;
        }
        total += read as u64;
        if total > max_bytes {
            return Err("file-too-large".to_string());
        }
        hasher.update(&buf[..read]);
        output.write_all(&buf[..read]).map_err(|err| err.to_string())?;
    }
    output.flush().map_err(|err| err.to_string())?;
    if total == 0 {
        return Err("empty-asset".to_string());
    }
    Ok((hex_encode(&hasher.finalize()), total))
}

pub fn get_bytes(root: &Path, id: &str) -> Result<Option<Vec<u8>>, String> {
    let _guard = lock()?;
    if read_consent(root) != "accepted" {
        return Ok(None);
    }
    if !is_safe_library_id(id) {
        return Err("invalid-id".to_string());
    }
    let dir = library_dir(root);
    let entries = read_catalog(&dir)?;
    let Some(entry) = entries.into_iter().find(|item| item.id == id) else {
        return Ok(None);
    };
    if !is_safe_file_name(&entry.file_name) {
        return Ok(None);
    }
    let path = dir.join("files").join(&entry.file_name);
    match std::fs::read(&path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

pub fn touch(root: &Path, id: &str) -> Result<(), String> {
    let _guard = lock()?;
    if read_consent(root) != "accepted" || !is_safe_library_id(id) {
        return Ok(());
    }
    let dir = library_dir(root);
    let mut entries = read_catalog(&dir)?;
    let Some(entry) = entries.iter_mut().find(|item| item.id == id) else {
        return Ok(());
    };
    entry.last_used_at = now_utc_iso();
    write_catalog(&dir, &entries)
}

fn stage_file(path: &Path, trash: &Path, label: &str) -> Result<Option<PathBuf>, String> {
    if !path.is_file() {
        return Ok(None);
    }
    std::fs::create_dir_all(trash).map_err(|err| err.to_string())?;
    let staged = trash.join(format!("{}-{label}", new_id()));
    match std::fs::rename(path, &staged) {
        Ok(()) => Ok(Some(staged)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

fn restore_staged(staged: &[(PathBuf, PathBuf)]) -> Result<(), String> {
    for (original, temp) in staged.iter().rev() {
        if temp.is_file() {
            std::fs::rename(temp, original).map_err(|err| err.to_string())?;
        }
    }
    Ok(())
}

type CatalogCommit<'a> = &'a dyn Fn(&Path, &[serde_json::Value]) -> Result<(), String>;

fn delete_entry_with(root: &Path, id: &str, commit: CatalogCommit<'_>) -> Result<(), String> {
    if read_consent(root) != "accepted" {
        return Ok(());
    }
    if !is_safe_library_id(id) {
        return Err("invalid-id".to_string());
    }
    let dir = library_dir(root);
    let raw_items = read_catalog_raw_items(&dir)?;
    let mut remaining = Vec::with_capacity(raw_items.len());
    let mut targets: Vec<(PathBuf, String)> = Vec::new();
    let mut found = false;
    for item in raw_items {
        if item.get("id").and_then(|v| v.as_str()) != Some(id) {
            remaining.push(item);
            continue;
        }
        found = true;
        if let Some(name) = item
            .get("fileName")
            .and_then(|v| v.as_str())
            .filter(|name| is_safe_file_name(name))
        {
            targets.push((dir.join("files").join(name), name.to_string()));
        }
        if let Some(name) = item
            .get("thumbFileName")
            .and_then(|v| v.as_str())
            .filter(|name| is_safe_file_name(name))
        {
            targets.push((dir.join("thumbs").join(name), name.to_string()));
        }
    }
    if !found {
        return Ok(());
    }

    let trash = dir.join(TRASH_DIR);
    let mut staged: Vec<(PathBuf, PathBuf)> = Vec::new();
    for (path, label) in targets {
        match stage_file(&path, &trash, &label) {
            Ok(Some(staged_path)) => staged.push((path, staged_path)),
            Ok(None) => {}
            Err(err) => {
                return match restore_staged(&staged) {
                    Ok(()) => Err(err),
                    Err(restore_err) => Err(format!("{err}; restore-failed: {restore_err}")),
                };
            }
        }
    }

    if let Err(err) = commit(&dir, &remaining) {
        restore_staged(&staged)
            .map_err(|restore_err| format!("{err}; restore-failed: {restore_err}"))?;
        return Err(err);
    }

    for (_, staged_path) in &staged {
        let _ = std::fs::remove_file(staged_path);
    }
    let _ = std::fs::remove_dir(&trash);
    Ok(())
}

pub fn delete_entry(root: &Path, id: &str) -> Result<(), String> {
    let _guard = lock()?;
    delete_entry_with(root, id, &write_catalog_raw)
}

pub fn toggle_favorite(root: &Path, id: &str, favorite: bool) -> Result<Option<LibraryEntryDto>, String> {
    let _guard = lock()?;
    if read_consent(root) != "accepted" || !is_safe_library_id(id) {
        return Ok(None);
    }
    let dir = library_dir(root);
    let mut entries = read_catalog(&dir)?;
    let Some(entry) = entries.iter_mut().find(|item| item.id == id) else {
        return Ok(None);
    };
    entry.favorite = favorite;
    let dto = to_dto(entry, &dir);
    write_catalog(&dir, &entries)?;
    Ok(Some(dto))
}

pub fn rename_entry(root: &Path, id: &str, source_name: &str) -> Result<Option<LibraryEntryDto>, String> {
    let _guard = lock()?;
    if read_consent(root) != "accepted" || !is_safe_library_id(id) {
        return Ok(None);
    }
    let dir = library_dir(root);
    let mut entries = read_catalog(&dir)?;
    let Some(entry) = entries.iter_mut().find(|item| item.id == id) else {
        return Ok(None);
    };
    entry.source_name = clean_source_name(source_name, &entry.format);
    let dto = to_dto(entry, &dir);
    write_catalog(&dir, &entries)?;
    Ok(Some(dto))
}

pub fn list_collections(root: &Path) -> Result<Vec<LibraryCollectionDto>, String> {
    let _guard = lock()?;
    if read_consent(root) != "accepted" {
        return Ok(Vec::new());
    }
    let dir = library_dir(root);
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    let mut cols = read_collections(&dir)?;
    cols.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(cols.iter().map(to_collection_dto).collect())
}

pub fn create_collection(root: &Path, name: &str) -> Result<LibraryCollectionDto, String> {
    let _guard = lock()?;
    let dir = ensure_library(root)?;
    let cleaned = clean_collection_name(name)?;
    let mut cols = read_collections(&dir)?;
    let now = now_utc_iso();
    let created = StoredCollection {
        id: new_collection_id(),
        name: cleaned,
        created_at: now.clone(),
        updated_at: now,
    };
    let dto = to_collection_dto(&created);
    cols.push(created);
    write_collections(&dir, &cols)?;
    Ok(dto)
}

pub fn rename_collection(root: &Path, id: &str, name: &str) -> Result<Option<LibraryCollectionDto>, String> {
    let _guard = lock()?;
    if read_consent(root) != "accepted" || !is_safe_library_id(id) {
        return Ok(None);
    }
    let cleaned = clean_collection_name(name)?;
    let dir = library_dir(root);
    let mut cols = read_collections(&dir)?;
    let Some(col) = cols.iter_mut().find(|item| item.id == id) else {
        return Ok(None);
    };
    col.name = cleaned;
    col.updated_at = now_utc_iso();
    let dto = to_collection_dto(col);
    write_collections(&dir, &cols)?;
    Ok(Some(dto))
}

pub fn delete_collection(root: &Path, id: &str) -> Result<(), String> {
    let _guard = lock()?;
    if read_consent(root) != "accepted" {
        return Ok(());
    }
    if !is_safe_library_id(id) {
        return Err("invalid-id".to_string());
    }
    let dir = library_dir(root);
    let mut cols = read_collections(&dir)?;
    cols.retain(|col| col.id != id);
    write_collections(&dir, &cols)?;

    let mut entries = read_catalog(&dir)?;
    let mut changed = false;
    for entry in &mut entries {
        let before = entry.collection_ids.len();
        entry.collection_ids.retain(|cid| cid != id);
        if entry.collection_ids.len() != before {
            changed = true;
        }
    }
    if changed {
        write_catalog(&dir, &entries)?;
    }
    Ok(())
}

pub fn set_entry_collections(
    root: &Path,
    id: &str,
    collection_ids: Vec<String>,
) -> Result<Option<LibraryEntryDto>, String> {
    let _guard = lock()?;
    if read_consent(root) != "accepted" || !is_safe_library_id(id) {
        return Ok(None);
    }
    let dir = library_dir(root);
    let cols = read_collections(&dir)?;
    let valid_col_ids: HashSet<String> = cols.into_iter().map(|c| c.id).collect();
    let mut seen = HashSet::new();
    let filtered: Vec<String> = collection_ids
        .into_iter()
        .filter(|cid| valid_col_ids.contains(cid) && seen.insert(cid.clone()))
        .collect();

    let mut entries = read_catalog(&dir)?;
    let Some(entry) = entries.iter_mut().find(|item| item.id == id) else {
        return Ok(None);
    };
    entry.collection_ids = filtered;
    let dto = to_dto(entry, &dir);
    write_catalog(&dir, &entries)?;
    Ok(Some(dto))
}

pub fn open_library_folder(root: &Path) -> Result<(), String> {
    if read_consent(root) != "accepted" {
        return Err("library-not-enabled".to_string());
    }
    let dir = library_dir(root);
    if !dir.is_dir() {
        return Err("library-folder-missing".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|err| err.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&dir)
            .spawn()
            .map_err(|err| err.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|err| err.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn library_status(app: AppHandle) -> Result<LibraryStatusDto, String> {
    let root = data_root(&app);
    tauri::async_runtime::spawn_blocking(move || status(&root))
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn library_set_consent(app: AppHandle, consent: String) -> Result<LibraryStatusDto, String> {
    let root = data_root(&app);
    tauri::async_runtime::spawn_blocking(move || set_consent(&root, &consent))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn library_set_auto_save(app: AppHandle, enabled: bool) -> Result<LibraryStatusDto, String> {
    let root = data_root(&app);
    tauri::async_runtime::spawn_blocking(move || set_auto_save(&root, enabled))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn library_list(app: AppHandle) -> Result<Vec<LibraryEntryDto>, String> {
    let root = data_root(&app);
    tauri::async_runtime::spawn_blocking(move || list(&root))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn library_put(
    app: AppHandle,
    bytes: Vec<u8>,
    source_name: String,
    format: String,
    width: Option<u32>,
    height: Option<u32>,
    duration_ms: Option<u32>,
    animated: Option<bool>,
    thumb_bytes: Option<Vec<u8>>,
    thumb_mime: Option<String>,
) -> Result<LibraryEntryDto, String> {
    let root = data_root(&app);
    tauri::async_runtime::spawn_blocking(move || {
        put_bytes(
            &root,
            &bytes,
            &source_name,
            &format,
            width,
            height,
            duration_ms,
            animated.unwrap_or(false),
            thumb_bytes.as_deref(),
            thumb_mime.as_deref(),
        )
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn library_get(app: AppHandle, id: String) -> Result<Option<Vec<u8>>, String> {
    let root = data_root(&app);
    tauri::async_runtime::spawn_blocking(move || get_bytes(&root, &id))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn library_touch(app: AppHandle, id: String) -> Result<(), String> {
    let root = data_root(&app);
    tauri::async_runtime::spawn_blocking(move || touch(&root, &id))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn library_delete(app: AppHandle, id: String) -> Result<(), String> {
    let root = data_root(&app);
    tauri::async_runtime::spawn_blocking(move || delete_entry(&root, &id))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn library_toggle_favorite(
    app: AppHandle,
    id: String,
    favorite: bool,
) -> Result<Option<LibraryEntryDto>, String> {
    let root = data_root(&app);
    tauri::async_runtime::spawn_blocking(move || toggle_favorite(&root, &id, favorite))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn library_rename_entry(
    app: AppHandle,
    id: String,
    source_name: String,
) -> Result<Option<LibraryEntryDto>, String> {
    let root = data_root(&app);
    tauri::async_runtime::spawn_blocking(move || rename_entry(&root, &id, &source_name))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn library_list_collections(app: AppHandle) -> Result<Vec<LibraryCollectionDto>, String> {
    let root = data_root(&app);
    tauri::async_runtime::spawn_blocking(move || list_collections(&root))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn library_create_collection(
    app: AppHandle,
    name: String,
) -> Result<LibraryCollectionDto, String> {
    let root = data_root(&app);
    tauri::async_runtime::spawn_blocking(move || create_collection(&root, &name))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn library_rename_collection(
    app: AppHandle,
    id: String,
    name: String,
) -> Result<Option<LibraryCollectionDto>, String> {
    let root = data_root(&app);
    tauri::async_runtime::spawn_blocking(move || rename_collection(&root, &id, &name))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn library_delete_collection(app: AppHandle, id: String) -> Result<(), String> {
    let root = data_root(&app);
    tauri::async_runtime::spawn_blocking(move || delete_collection(&root, &id))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn library_set_entry_collections(
    app: AppHandle,
    id: String,
    collection_ids: Vec<String>,
) -> Result<Option<LibraryEntryDto>, String> {
    let root = data_root(&app);
    tauri::async_runtime::spawn_blocking(move || set_entry_collections(&root, &id, collection_ids))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn library_open_folder(app: AppHandle) -> Result<(), String> {
    let root = data_root(&app);
    tauri::async_runtime::spawn_blocking(move || open_library_folder(&root))
        .await
        .map_err(|err| err.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "stiksound-library-{name}-{}-{}",
            std::process::id(),
            now_utc_iso().replace(':', "")
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn unix_epoch_formats_as_utc_with_millis() {
        assert_eq!(utc_iso_from_unix_millis(0, 0), "1970-01-01T00:00:00.000Z");
        assert_eq!(utc_iso_from_unix_millis(86_400, 42), "1970-01-02T00:00:00.042Z");
    }

    #[test]
    fn rejects_unsafe_file_names_and_empty_copied_files() {
        assert!(is_safe_file_name("lib_abc123.png"));
        assert!(!is_safe_file_name("../secret.png"));
        assert!(!is_safe_file_name(".hidden.png"));
        assert!(!is_safe_file_name("a/b.png"));
        assert!(!is_safe_file_name("a\\b.png"));

        let root = scratch_dir("empty-copy");
        set_consent(&root, "accepted").unwrap();
        let empty_src = root.join("empty.mp4");
        std::fs::write(&empty_src, b"").unwrap();
        let err = put_copied_file(
            &root,
            &empty_src,
            CopiedFileMeta {
                source_name: "empty.mp4".to_string(),
                format: "mp4".to_string(),
                width: None,
                height: None,
                duration_ms: None,
                thumb_bytes: None,
                thumb_mime: None,
            },
        )
        .unwrap_err();
        assert_eq!(err, "empty-asset");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn heals_missing_file_on_reimport_and_flags_missing_before() {
        let root = scratch_dir("missing-heal");
        set_consent(&root, "accepted").unwrap();
        let created = put_bytes(
            &root,
            b"hello-png",
            "cat.png",
            "png",
            None,
            None,
            None,
            false,
            Some(b"thumb-webp"),
            Some("image/webp"),
        )
        .unwrap();
        assert!(!created.missing);
        assert!(created.preview_url.as_deref().unwrap().contains(&created.id));
        assert!(created.thumb_url.as_deref().unwrap().contains(&created.id));

        let stored_file = library_dir(&root).join("files").join(format!("{}.png", created.id));
        std::fs::remove_file(&stored_file).unwrap();
        let listed = list(&root).unwrap();
        assert_eq!(listed.len(), 1);
        assert!(listed[0].missing);
        assert!(listed[0].preview_url.is_none());
        assert!(listed[0].thumb_url.is_none());
        assert!(resolve_media_file(&root, &created.id).unwrap().is_none());

        let healed = put_bytes(
            &root,
            b"hello-png",
            "cat.png",
            "png",
            Some(64),
            Some(64),
            None,
            false,
            None,
            None,
        )
        .unwrap();
        assert_eq!(healed.id, created.id);
        assert!(!healed.missing);
        assert_eq!(healed.width, Some(64));
        assert_eq!(healed.height, Some(64));
        assert!(resolve_media_file(&root, &created.id).unwrap().is_some());
        assert!(resolve_thumb_file(&root, &created.id).unwrap().is_some());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn decline_does_not_create_the_media_folder_and_accept_dedups() {
        let root = scratch_dir("consent");
        let declined = set_consent(&root, "declined").unwrap();
        assert_eq!(declined.consent, "declined");
        assert!(declined.auto_save);
        assert!(!library_dir(&root).exists());
        let rejected = put_bytes(&root, b"png", "cat.png", "png", Some(1), Some(1), None, false, None, None).unwrap_err();
        assert_eq!(rejected, "library-not-enabled");

        set_consent(&root, "accepted").unwrap();
        assert!(library_dir(&root).join("files").is_dir());
        assert!(library_dir(&root).join("thumbs").is_dir());

        let paused = set_auto_save(&root, false).unwrap();
        assert!(!paused.auto_save);
        assert!(!status(&root).auto_save);
        let resumed = set_auto_save(&root, true).unwrap();
        assert!(resumed.auto_save);

        let first = put_bytes(&root, b"same-bytes", "cat.png", "png", Some(8), Some(8), None, false, None, None).unwrap();
        let second = put_bytes(&root, b"same-bytes", "other.png", "png", Some(8), Some(8), None, false, None, None).unwrap();
        assert_eq!(first.id, second.id);
        assert_eq!(first.kind, "image");

        let gif = put_bytes(&root, b"GIF89a", "dance.gif", "gif", Some(4), Some(4), Some(400), true, None, None).unwrap();
        let audio = put_bytes(&root, b"mp3", "horn.mp3", "mp3", None, None, Some(1500), false, None, None).unwrap();
        let video = put_bytes(&root, b"mp4", "clip.mp4", "mp4", Some(16), Some(16), Some(1000), false, None, None).unwrap();
        let anim_webp = put_bytes(&root, b"RIFFWEBP", "anim.webp", "webp", Some(512), Some(512), Some(900), true, Some(b"thumb"), Some("image/webp")).unwrap();
        assert!(anim_webp.animated);
        let kinds: Vec<String> = list(&root).unwrap().into_iter().map(|entry| entry.kind).collect();
        assert!(kinds.contains(&"image".to_string()));
        assert!(kinds.contains(&"gif".to_string()));
        assert!(kinds.contains(&"video".to_string()));
        assert!(kinds.contains(&"audio".to_string()));

        // Favorites & Rename
        let fav = toggle_favorite(&root, &audio.id, true).unwrap().unwrap();
        assert!(fav.favorite);
        let renamed = rename_entry(&root, &audio.id, "Airhorn").unwrap().unwrap();
        assert_eq!(renamed.source_name, "Airhorn");

        // Collections CRUD & cleanup on delete
        let col = create_collection(&root, "Reactions").unwrap();
        let col_renamed = rename_collection(&root, &col.id, "Memes").unwrap().unwrap();
        assert_eq!(col_renamed.name, "Memes");
        let assigned = set_entry_collections(&root, &audio.id, vec![col.id.clone(), "col_missing".to_string()]).unwrap().unwrap();
        assert_eq!(assigned.collection_ids, vec![col.id.clone()]);
        assert_eq!(list_collections(&root).unwrap().len(), 1);

        delete_collection(&root, &col.id).unwrap();
        assert!(list_collections(&root).unwrap().is_empty());
        let after_col_del = list(&root).unwrap().into_iter().find(|e| e.id == audio.id).unwrap();
        assert!(after_col_del.collection_ids.is_empty());

        delete_entry(&root, &anim_webp.id).unwrap();
        assert!(!library_dir(&root).join("thumbs").join(format!("{}.webp", anim_webp.id)).exists());

        delete_entry(&root, &gif.id).unwrap();
        assert!(get_bytes(&root, &gif.id).unwrap().is_none());
        assert!(!list(&root).unwrap().iter().any(|entry| entry.id == gif.id));
        assert_eq!(get_bytes(&root, &audio.id).unwrap().unwrap().as_slice(), b"mp3");
        assert_eq!(video.format, "mp4");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn tolerant_catalog_isolates_corrupted_rows_and_allows_deleting_them() {
        let root = scratch_dir("corrupt-catalog");
        set_consent(&root, "accepted").unwrap();
        let valid = put_bytes(&root, b"ok", "good.png", "png", Some(10), Some(10), None, false, None, None).unwrap();

        let dir = library_dir(&root);
        let raw_items = vec![
            serde_json::to_value(read_catalog(&dir).unwrap()[0].clone()).unwrap(),
            serde_json::json!({
                "id": "lib_badrow01",
                "sourceName": "broken-entry.png",
                "kind": 123
            }),
            serde_json::json!({ "garbage": true }),
        ];
        std::fs::write(
            dir.join("catalog.json"),
            serde_json::to_vec_pretty(&raw_items).unwrap(),
        )
        .unwrap();

        let listed = list(&root).unwrap();
        assert_eq!(listed.len(), 2);
        let good = listed.iter().find(|e| e.id == valid.id).unwrap();
        assert!(!good.invalid);
        let bad = listed.iter().find(|e| e.id == "lib_badrow01").unwrap();
        assert!(bad.invalid);
        assert!(bad.missing);

        delete_entry(&root, "lib_badrow01").unwrap();
        let after = list(&root).unwrap();
        assert_eq!(after.len(), 1);
        assert_eq!(after[0].id, valid.id);
        let _ = std::fs::remove_dir_all(&root);
    }

    fn temp_catalog_files(dir: &Path) -> Vec<PathBuf> {
        std::fs::read_dir(dir)
            .unwrap()
            .filter_map(|entry| entry.ok().map(|entry| entry.path()))
            .filter(|path| {
                path.file_name()
                    .and_then(|name| name.to_str())
                    .is_some_and(|name| name.starts_with("catalog.") && name.ends_with(".tmp"))
            })
            .collect()
    }

    #[test]
    fn deletion_removes_media_thumbnail_and_only_the_target_entry() {
        let root = scratch_dir("delete-success");
        set_consent(&root, "accepted").unwrap();
        let doomed = put_bytes(
            &root,
            b"doomed",
            "doomed.png",
            "png",
            None,
            None,
            None,
            false,
            Some(b"doomed-thumb"),
            Some("image/webp"),
        )
        .unwrap();
        let kept = put_bytes(
            &root,
            b"kept",
            "kept.png",
            "png",
            None,
            None,
            None,
            false,
            Some(b"kept-thumb"),
            Some("image/webp"),
        )
        .unwrap();
        let dir = library_dir(&root);
        let media = dir.join("files").join(format!("{}.png", doomed.id));
        let thumb = dir.join("thumbs").join(format!("{}.webp", doomed.id));
        let kept_media = dir.join("files").join(format!("{}.png", kept.id));
        let kept_thumb = dir.join("thumbs").join(format!("{}.webp", kept.id));
        assert!(media.is_file() && thumb.is_file());

        delete_entry(&root, &doomed.id).unwrap();

        assert!(!media.exists());
        assert!(!thumb.exists());
        assert!(kept_media.is_file());
        assert!(kept_thumb.is_file());
        assert_eq!(
            get_bytes(&root, &kept.id).unwrap().unwrap().as_slice(),
            b"kept"
        );
        let listed = list(&root).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, kept.id);
        assert!(temp_catalog_files(&dir).is_empty());
        assert!(!dir.join(TRASH_DIR).exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn deletion_is_idempotent_when_media_and_thumbnail_are_missing() {
        let root = scratch_dir("delete-missing-media");
        set_consent(&root, "accepted").unwrap();
        let entry = put_bytes(
            &root,
            b"missing",
            "missing.png",
            "png",
            None,
            None,
            None,
            false,
            Some(b"missing-thumb"),
            Some("image/webp"),
        )
        .unwrap();
        let dir = library_dir(&root);
        std::fs::remove_file(dir.join("files").join(format!("{}.png", entry.id))).unwrap();
        std::fs::remove_file(dir.join("thumbs").join(format!("{}.webp", entry.id))).unwrap();

        delete_entry(&root, &entry.id).unwrap();
        delete_entry(&root, &entry.id).unwrap();

        assert!(list(&root).unwrap().is_empty());
        assert!(temp_catalog_files(&dir).is_empty());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn deletion_leaves_catalog_and_files_intact_when_staging_fails() {
        let root = scratch_dir("delete-staging-failure");
        set_consent(&root, "accepted").unwrap();
        let entry = put_bytes(
            &root,
            b"staged",
            "staged.png",
            "png",
            None,
            None,
            None,
            false,
            Some(b"staged-thumb"),
            Some("image/webp"),
        )
        .unwrap();
        let dir = library_dir(&root);
        let media = dir.join("files").join(format!("{}.png", entry.id));
        let thumb = dir.join("thumbs").join(format!("{}.webp", entry.id));
        std::fs::write(dir.join(TRASH_DIR), b"not-a-directory").unwrap();

        let err = delete_entry(&root, &entry.id).unwrap_err();
        assert!(!err.is_empty());

        assert!(media.is_file());
        assert!(thumb.is_file());
        let listed = list(&root).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, entry.id);
        assert!(temp_catalog_files(&dir).is_empty());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn deletion_restores_staged_files_when_catalog_commit_fails() {
        let root = scratch_dir("delete-commit-failure");
        set_consent(&root, "accepted").unwrap();
        let entry = put_bytes(
            &root,
            b"rollback",
            "rollback.png",
            "png",
            None,
            None,
            None,
            false,
            Some(b"rollback-thumb"),
            Some("image/webp"),
        )
        .unwrap();
        let dir = library_dir(&root);
        let media = dir.join("files").join(format!("{}.png", entry.id));
        let thumb = dir.join("thumbs").join(format!("{}.webp", entry.id));

        let err = delete_entry_with(&root, &entry.id, &|_, _| {
            Err("catalog-write-failed".to_string())
        })
        .unwrap_err();
        assert_eq!(err, "catalog-write-failed");

        assert!(media.is_file());
        assert!(thumb.is_file());
        assert_eq!(
            get_bytes(&root, &entry.id).unwrap().unwrap().as_slice(),
            b"rollback"
        );
        let listed = list(&root).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, entry.id);
        let trash = dir.join(TRASH_DIR);
        if trash.is_dir() {
            assert_eq!(std::fs::read_dir(&trash).unwrap().count(), 0);
        }
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn deletion_rejects_invalid_ids_and_never_deletes_outside_the_library() {
        let root = scratch_dir("delete-path-traversal");
        set_consent(&root, "accepted").unwrap();
        let dir = library_dir(&root);

        for id in ["", "..", "../catalog", "lib/../x", "lib id", "lib\\id"] {
            assert_eq!(delete_entry(&root, id).unwrap_err(), "invalid-id");
        }

        let outside_media = dir.join("outside.png");
        let outside_thumb = dir.join("outside-thumb.png");
        std::fs::write(&outside_media, b"outside").unwrap();
        std::fs::write(&outside_thumb, b"outside-thumb").unwrap();
        let items = vec![serde_json::json!({
            "id": "lib_escape01",
            "kind": "image",
            "format": "png",
            "sourceName": "escape.png",
            "byteLength": 7,
            "contentHash": "hash",
            "createdAt": "2026-01-01T00:00:00.000Z",
            "lastUsedAt": "2026-01-01T00:00:00.000Z",
            "fileName": "../outside.png",
            "thumbFileName": "../outside-thumb.png"
        })];
        std::fs::write(
            dir.join("catalog.json"),
            serde_json::to_vec_pretty(&items).unwrap(),
        )
        .unwrap();

        delete_entry(&root, "lib_escape01").unwrap();

        assert!(outside_media.is_file());
        assert!(outside_thumb.is_file());
        assert!(list(&root).unwrap().is_empty());
        let _ = std::fs::remove_dir_all(&root);
    }
}
