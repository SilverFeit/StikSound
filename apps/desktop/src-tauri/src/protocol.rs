use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use stiksound_social_import::{is_safe_job_id, JobWorkspace};
use stiksound_video_engine::VideoAnalysis;
use tauri::http::{header, Method, Request, Response, StatusCode};

use crate::library;

/// Maximum bytes read per range request chunk (2 MiB) so `<video>` seeking
/// stays fast while keeping RAM flat and immediately releasing file handles.
const MAX_RANGE_CHUNK_BYTES: u64 = 2 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct ActiveJobRecord {
    pub workspace: JobWorkspace,
    pub source_path: PathBuf,
    pub source_mime: String,
    pub original_audio_wav: Option<PathBuf>,
    pub analysis: VideoAnalysis,
    pub source_size_bytes: u64,
}

pub type ActiveJobRegistry = Arc<Mutex<HashMap<String, ActiveJobRecord>>>;

/// Builds the platform-appropriate custom-protocol URL for a registered job resource.
pub fn build_job_media_url(job_id: &str, resource: &str) -> String {
    #[cfg(target_os = "windows")]
    {
        format!("http://stiksound-job.localhost/{job_id}/{resource}")
    }
    #[cfg(not(target_os = "windows"))]
    {
        format!("stiksound-job://localhost/{job_id}/{resource}")
    }
}

/// Builds the platform-appropriate custom-protocol URL for a saved local library asset.
pub fn build_library_media_url(entry_id: &str) -> String {
    #[cfg(target_os = "windows")]
    {
        format!("http://stiksound-job.localhost/library/{entry_id}")
    }
    #[cfg(not(target_os = "windows"))]
    {
        format!("stiksound-job://localhost/library/{entry_id}")
    }
}

/// Builds the platform-appropriate custom-protocol URL for a saved library thumbnail.
pub fn build_library_thumb_url(entry_id: &str) -> String {
    #[cfg(target_os = "windows")]
    {
        format!("http://stiksound-job.localhost/library-thumb/{entry_id}")
    }
    #[cfg(not(target_os = "windows"))]
    {
        format!("stiksound-job://localhost/library-thumb/{entry_id}")
    }
}

/// Parses a single HTTP `Range: bytes=start-end` header against `total_len`.
pub fn parse_byte_range(header_val: &str, total_len: u64) -> Option<(u64, u64)> {
    if total_len == 0 {
        return None;
    }
    let spec = header_val.trim().strip_prefix("bytes=")?;
    // Only single-range requests are needed by HTML5 <video>/<audio>
    let first = spec.split(',').next()?.trim();
    let (start_str, end_str) = first.split_once('-')?;

    if start_str.is_empty() {
        // Suffix range: bytes=-500
        let suffix: u64 = end_str.trim().parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total_len.saturating_sub(suffix);
        let end = total_len - 1;
        return Some((start, end.min(start.saturating_add(MAX_RANGE_CHUNK_BYTES - 1))));
    }

    let start: u64 = start_str.trim().parse().ok()?;
    if start >= total_len {
        return None;
    }
    let requested_end = if end_str.trim().is_empty() {
        total_len - 1
    } else {
        end_str.trim().parse::<u64>().ok()?.min(total_len - 1)
    };
    if requested_end < start {
        return None;
    }
    let capped_end = requested_end.min(start.saturating_add(MAX_RANGE_CHUNK_BYTES - 1));
    Some((start, capped_end))
}

fn empty_response(status: StatusCode) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CACHE_CONTROL, "no-store")
        .body(Vec::new())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

/// Serves registered ephemeral job files (`preview` or `audio`) and local library
/// files (`library/{id}`) with HTTP 206 Partial Content support, opening and closing
/// the underlying OS file handle per chunk so Windows never holds an open lock when
/// `cleanup_job()` or `library_delete()` runs.
pub fn handle_job_protocol(
    registry: &ActiveJobRegistry,
    library_root: Option<&Path>,
    request: Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let method = request.method().clone();
    if method != Method::GET && method != Method::HEAD {
        return empty_response(StatusCode::METHOD_NOT_ALLOWED);
    }

    let path = request.uri().path().trim_start_matches('/');
    let mut parts = path.split('/');
    let Some(first) = parts.next() else {
        return empty_response(StatusCode::NOT_FOUND);
    };
    let Some(second) = parts.next() else {
        return empty_response(StatusCode::NOT_FOUND);
    };
    if parts.next().is_some() {
        return empty_response(StatusCode::FORBIDDEN);
    }

    let resolved: Option<(PathBuf, String)> = if first == "library" {
        if !library::is_safe_library_id(second) {
            return empty_response(StatusCode::FORBIDDEN);
        }
        let Some(root) = library_root else {
            return empty_response(StatusCode::NOT_FOUND);
        };
        match library::resolve_media_file(root, second) {
            Ok(Some(media)) => Some((media.path, media.mime_type)),
            Ok(None) => None,
            Err(_) => return empty_response(StatusCode::INTERNAL_SERVER_ERROR),
        }
    } else if first == "library-thumb" {
        if !library::is_safe_library_id(second) {
            return empty_response(StatusCode::FORBIDDEN);
        }
        let Some(root) = library_root else {
            return empty_response(StatusCode::NOT_FOUND);
        };
        match library::resolve_thumb_file(root, second) {
            Ok(thumb) => thumb,
            Err(_) => return empty_response(StatusCode::INTERNAL_SERVER_ERROR),
        }
    } else {
        let job_id = first;
        let resource = second;
        if !is_safe_job_id(job_id) {
            return empty_response(StatusCode::FORBIDDEN);
        }
        let guard = match registry.lock() {
            Ok(g) => g,
            Err(_) => return empty_response(StatusCode::INTERNAL_SERVER_ERROR),
        };
        guard.get(job_id).and_then(|job| match resource {
            "preview" => Some((job.source_path.clone(), job.source_mime.clone())),
            "audio" => job
                .original_audio_wav
                .clone()
                .map(|p| (p, "audio/wav".to_string())),
            _ => None,
        })
    };

    let Some((file_path, mime_type)) = resolved else {
        return empty_response(StatusCode::NOT_FOUND);
    };

    let mut file = match File::open(&file_path) {
        Ok(f) => f,
        Err(_) => return empty_response(StatusCode::NOT_FOUND),
    };
    let total_len = match file.metadata() {
        Ok(m) => m.len(),
        Err(_) => return empty_response(StatusCode::NOT_FOUND),
    };
    if total_len == 0 {
        return empty_response(StatusCode::NO_CONTENT);
    }

    let range_header = request
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok());

    if let Some(raw_range) = range_header {
        let Some((start, end)) = parse_byte_range(raw_range, total_len) else {
            return Response::builder()
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{total_len}"))
                .header(header::CACHE_CONTROL, "no-store")
                .body(Vec::new())
                .unwrap_or_else(|_| Response::new(Vec::new()));
        };
        let chunk_len = (end - start + 1) as usize;
        let body = if method == Method::HEAD {
            Vec::new()
        } else {
            if file.seek(SeekFrom::Start(start)).is_err() {
                return empty_response(StatusCode::INTERNAL_SERVER_ERROR);
            }
            let mut buf = vec![0u8; chunk_len];
            let mut read_total = 0usize;
            while read_total < chunk_len {
                match file.read(&mut buf[read_total..]) {
                    Ok(0) => break,
                    Ok(n) => read_total += n,
                    Err(_) => return empty_response(StatusCode::INTERNAL_SERVER_ERROR),
                }
            }
            buf.truncate(read_total);
            buf
        };
        drop(file); // Release OS file handle immediately

        let actual_end = if method == Method::HEAD {
            end
        } else {
            start + body.len().saturating_sub(1) as u64
        };
        return Response::builder()
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_TYPE, mime_type)
            .header(header::ACCEPT_RANGES, "bytes")
            .header(
                header::CONTENT_RANGE,
                format!("bytes {start}-{actual_end}/{total_len}"),
            )
            .header(
                header::CONTENT_LENGTH,
                if method == Method::HEAD {
                    chunk_len.to_string()
                } else {
                    body.len().to_string()
                },
            )
            .header(header::CACHE_CONTROL, "no-store")
            .body(body)
            .unwrap_or_else(|_| Response::new(Vec::new()));
    }

    // No Range header: serve 200 OK if small enough, otherwise stream first 2 MiB as 206
    if total_len <= MAX_RANGE_CHUNK_BYTES {
        let body = if method == Method::HEAD {
            Vec::new()
        } else {
            let mut buf = Vec::with_capacity(total_len as usize);
            if file.read_to_end(&mut buf).is_err() {
                return empty_response(StatusCode::INTERNAL_SERVER_ERROR);
            }
            buf
        };
        drop(file);
        return Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, mime_type)
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_LENGTH, total_len.to_string())
            .header(header::CACHE_CONTROL, "no-store")
            .body(body)
            .unwrap_or_else(|_| Response::new(Vec::new()));
    }

    let end = MAX_RANGE_CHUNK_BYTES - 1;
    let chunk_len = MAX_RANGE_CHUNK_BYTES as usize;
    let body = if method == Method::HEAD {
        Vec::new()
    } else {
        let mut buf = vec![0u8; chunk_len];
        let mut read_total = 0usize;
        while read_total < chunk_len {
            match file.read(&mut buf[read_total..]) {
                Ok(0) => break,
                Ok(n) => read_total += n,
                Err(_) => return empty_response(StatusCode::INTERNAL_SERVER_ERROR),
            }
        }
        buf.truncate(read_total);
        buf
    };
    drop(file);
    Response::builder()
        .status(StatusCode::PARTIAL_CONTENT)
        .header(header::CONTENT_TYPE, mime_type)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(
            header::CONTENT_RANGE,
            format!("bytes 0-{end}/{total_len}"),
        )
        .header(header::CONTENT_LENGTH, chunk_len.to_string())
        .header(header::CACHE_CONTROL, "no-store")
        .body(body)
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_valid_and_rejects_invalid_byte_ranges() {
        assert_eq!(parse_byte_range("bytes=0-1023", 4096), Some((0, 1023)));
        assert_eq!(parse_byte_range("bytes=100-", 4096), Some((100, 4095)));
        assert_eq!(parse_byte_range("bytes=-256", 4096), Some((3840, 4095)));
        // Caps huge open-ended ranges to MAX_RANGE_CHUNK_BYTES
        assert_eq!(
            parse_byte_range("bytes=0-", 10 * 1024 * 1024),
            Some((0, MAX_RANGE_CHUNK_BYTES - 1))
        );
        assert_eq!(parse_byte_range("bytes=5000-6000", 4096), None);
        assert_eq!(parse_byte_range("bytes=200-100", 4096), None);
        assert_eq!(parse_byte_range("items=0-10", 4096), None);
    }

    #[test]
    fn rejects_unregistered_and_traversal_job_paths() {
        let reg: ActiveJobRegistry = Arc::new(Mutex::new(HashMap::new()));
        let req_traversal = Request::builder()
            .uri("stiksound-job://localhost/..%2Fetc/preview")
            .body(Vec::new())
            .unwrap();
        let resp = handle_job_protocol(&reg, None, req_traversal);
        assert_eq!(resp.status(), StatusCode::FORBIDDEN);

        let req_missing = Request::builder()
            .uri("stiksound-job://localhost/job_abc12345/preview")
            .body(Vec::new())
            .unwrap();
        let resp2 = handle_job_protocol(&reg, None, req_missing);
        assert_eq!(resp2.status(), StatusCode::NOT_FOUND);

        let req_post = Request::builder()
            .method(Method::POST)
            .uri("stiksound-job://localhost/job_abc12345/preview")
            .body(Vec::new())
            .unwrap();
        let resp3 = handle_job_protocol(&reg, None, req_post);
        assert_eq!(resp3.status(), StatusCode::METHOD_NOT_ALLOWED);
    }

    #[test]
    fn serves_registered_preview_with_200_206_head_and_416() {
        let base = std::env::temp_dir().join(format!("stiksound_proto_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let mgr = stiksound_social_import::TemporaryWorkspaceManager::new(base.join("ephemeral")).unwrap();
        let ws = mgr.create_job().unwrap();
        let job_id = ws.job_id.clone();

        let source_path = ws.source_dir.join("source.mp4");
        let payload: Vec<u8> = (0..1024u32).map(|i| (i % 251) as u8).collect();
        std::fs::write(&source_path, &payload).unwrap();

        let reg: ActiveJobRegistry = Arc::new(Mutex::new(HashMap::new()));
        reg.lock().unwrap().insert(
            job_id.clone(),
            ActiveJobRecord {
                workspace: ws,
                source_path,
                source_mime: "video/mp4".to_string(),
                original_audio_wav: None,
                analysis: VideoAnalysis {
                    container: "mp4".to_string(),
                    duration_ms: 4000,
                    coded_width: 512,
                    coded_height: 512,
                    rotation_deg: 0,
                    display_width: 512,
                    display_height: 512,
                    aspect_ratio: 1.0,
                    fps_num: 30,
                    fps_den: 1,
                    effective_fps: 30.0,
                    is_vfr: false,
                    pix_fmt: "yuv420p".to_string(),
                    video_codec: "h264".to_string(),
                    bitrate_bps: None,
                    has_audio: false,
                    audio_streams_count: 0,
                    audio_codec: None,
                    audio_sample_rate: None,
                    audio_duration_ms: None,
                },
                source_size_bytes: payload.len() as u64,
            },
        );

        // Full 200 GET
        let req200 = Request::builder()
            .uri(format!("stiksound-job://localhost/{job_id}/preview"))
            .body(Vec::new())
            .unwrap();
        let resp200 = handle_job_protocol(&reg, None, req200);
        assert_eq!(resp200.status(), StatusCode::OK);
        assert_eq!(resp200.body(), &payload);

        // Partial 206 GET
        let req206 = Request::builder()
            .uri(format!("stiksound-job://localhost/{job_id}/preview"))
            .header(header::RANGE, "bytes=100-199")
            .body(Vec::new())
            .unwrap();
        let resp206 = handle_job_protocol(&reg, None, req206);
        assert_eq!(resp206.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(resp206.body(), &payload[100..200]);

        // HEAD returns empty body with Content-Length
        let req_head = Request::builder()
            .method(Method::HEAD)
            .uri(format!("stiksound-job://localhost/{job_id}/preview"))
            .body(Vec::new())
            .unwrap();
        let resp_head = handle_job_protocol(&reg, None, req_head);
        assert_eq!(resp_head.status(), StatusCode::OK);
        assert!(resp_head.body().is_empty());
        assert_eq!(
            resp_head.headers().get(header::CONTENT_LENGTH).unwrap(),
            "1024"
        );

        // Out-of-bounds range returns 416
        let req416 = Request::builder()
            .uri(format!("stiksound-job://localhost/{job_id}/preview"))
            .header(header::RANGE, "bytes=5000-6000")
            .body(Vec::new())
            .unwrap();
        let resp416 = handle_job_protocol(&reg, None, req416);
        assert_eq!(resp416.status(), StatusCode::RANGE_NOT_SATISFIABLE);

        // Cleanup works immediately because file handles were dropped per request
        mgr.cleanup_job(&job_id).unwrap();
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn serves_library_assets_and_blocks_invalid_ids() {
        let reg: ActiveJobRegistry = Arc::new(Mutex::new(HashMap::new()));
        let root = std::env::temp_dir().join(format!(
            "stiksound-protocol-lib-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        library::set_consent(&root, "accepted").unwrap();
        let saved = library::put_bytes(
            &root,
            b"GIF89a",
            "hi.gif",
            "gif",
            Some(4),
            Some(4),
            None,
            true,
            Some(b"thumb-jpg"),
            Some("image/jpeg"),
        )
        .unwrap();

        let req_bad = Request::builder()
            .uri("stiksound-job://localhost/library/..%2Fcatalog.json")
            .body(Vec::new())
            .unwrap();
        assert_eq!(
            handle_job_protocol(&reg, Some(&root), req_bad).status(),
            StatusCode::FORBIDDEN
        );

        let req_ok = Request::builder()
            .uri(format!("stiksound-job://localhost/library/{}", saved.id))
            .body(Vec::new())
            .unwrap();
        let resp = handle_job_protocol(&reg, Some(&root), req_ok);
        assert_eq!(resp.status(), StatusCode::OK);
        assert_eq!(resp.body().as_slice(), b"GIF89a");
        assert_eq!(
            resp.headers().get(header::CONTENT_TYPE).unwrap(),
            "image/gif"
        );

        let req_thumb = Request::builder()
            .uri(format!("stiksound-job://localhost/library-thumb/{}", saved.id))
            .body(Vec::new())
            .unwrap();
        let thumb_resp = handle_job_protocol(&reg, Some(&root), req_thumb);
        assert_eq!(thumb_resp.status(), StatusCode::OK);
        assert_eq!(thumb_resp.body().as_slice(), b"thumb-jpg");
        assert_eq!(
            thumb_resp.headers().get(header::CONTENT_TYPE).unwrap(),
            "image/jpeg"
        );
        let _ = std::fs::remove_dir_all(&root);
    }
}
