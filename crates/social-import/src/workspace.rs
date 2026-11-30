use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use stiksound_project_store::atomic_publish_file;

use crate::error::SocialImportError;

pub const MAX_EPHEMERAL_CACHE_BYTES: u64 = 500 * 1024 * 1024; // 500 MiB (NFR-207)
pub const MAX_SOURCE_VIDEO_BYTES: u64 = 100 * 1024 * 1024; // 100 MiB (NFR-204)
pub const STALE_JOB_TTL_SECS: u64 = 2 * 60 * 60; // 2 hours

static JOB_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum JobState {
    Pending,
    Downloading,
    Validating,
    ReadyForEditing,
    Processing,
    GeneratingSticker,
    ValidatingOutput,
    CleaningUp,
    Completed,
    Cancelled,
    Failed,
    CleanupRequired,
}

impl JobState {
    pub fn can_transition_to(self, next: Self) -> bool {
        use JobState::*;
        matches!(
            (self, next),
            (Pending, Downloading | Cancelled | Failed | CleanupRequired)
                | (Downloading, Validating | Cancelled | Failed | CleanupRequired)
                | (Validating, ReadyForEditing | Cancelled | Failed | CleanupRequired)
                | (
                    ReadyForEditing,
                    Processing | Cancelled | CleaningUp | Failed | CleanupRequired
                )
                | (
                    Processing,
                    GeneratingSticker | ReadyForEditing | Cancelled | Failed | CleanupRequired
                )
                | (
                    GeneratingSticker,
                    ValidatingOutput | ReadyForEditing | Cancelled | Failed | CleanupRequired
                )
                | (ValidatingOutput, CleaningUp | Failed | CleanupRequired)
                | (Cancelled | Failed | CleanupRequired, CleaningUp)
                | (CleaningUp, Completed | Cancelled | Failed | CleanupRequired)
        )
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobStateRecord {
    pub job_id: String,
    pub pid: u32,
    pub state: JobState,
    pub created_at_epoch_s: u64,
    pub updated_at_epoch_s: u64,
    pub source_file: Option<String>,
    pub source_bytes: u64,
}

#[derive(Debug, Clone)]
pub struct JobWorkspace {
    pub job_id: String,
    pub root_dir: PathBuf,
    pub source_dir: PathBuf,
    pub metadata_dir: PathBuf,
    pub processing_dir: PathBuf,
    pub output_dir: PathBuf,
}

impl JobWorkspace {
    pub fn state_file(&self) -> PathBuf {
        self.root_dir.join("job-state.json")
    }

    pub fn persist_state(
        &self,
        state: JobState,
        source_file: Option<String>,
        source_bytes: u64,
    ) -> Result<(), SocialImportError> {
        let now = now_epoch_s();
        let existing_created = fs::read(self.state_file())
            .ok()
            .and_then(|b| serde_json::from_slice::<JobStateRecord>(&b).ok())
            .map(|r| r.created_at_epoch_s)
            .unwrap_or(now);

        let rec = JobStateRecord {
            job_id: self.job_id.clone(),
            pid: std::process::id(),
            state,
            created_at_epoch_s: existing_created,
            updated_at_epoch_s: now,
            source_file,
            source_bytes,
        };
        let bytes = serde_json::to_vec_pretty(&rec)
            .map_err(|e| SocialImportError::Internal(format!("Serialize job state: {e}")))?;
        atomic_publish_file(&self.state_file(), &bytes)
            .map_err(|e| SocialImportError::Internal(format!("Persist job state: {e}")))
    }

    pub fn read_state(&self) -> Option<JobStateRecord> {
        let bytes = fs::read(self.state_file()).ok()?;
        serde_json::from_slice(&bytes).ok()
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CleanupRecoveryReport {
    pub recovered_jobs: usize,
    pub reclaimed_bytes: u64,
    pub failed_removals: usize,
}

#[derive(Debug, Clone)]
pub struct TemporaryWorkspaceManager {
    base_dir: PathBuf,
}

impl TemporaryWorkspaceManager {
    pub fn new(base_dir: PathBuf) -> Result<Self, SocialImportError> {
        create_private_dir_all(&base_dir)?;
        let lock_path = base_dir.join(format!("active-lock-{}.json", std::process::id()));
        let lock_bytes = format!(
            "{{\"pid\":{},\"started_at\":{}}}",
            std::process::id(),
            now_epoch_s()
        );
        let _ = atomic_publish_file(&lock_path, lock_bytes.as_bytes());
        Ok(Self { base_dir })
    }

    pub fn base_dir(&self) -> &Path {
        &self.base_dir
    }

    pub fn create_job(&self) -> Result<JobWorkspace, SocialImportError> {
        let used = dir_size_bytes(&self.base_dir);
        if used >= MAX_EPHEMERAL_CACHE_BYTES {
            // Attempt to reclaim stale jobs first before rejecting
            let _ = self.recover_stale_jobs();
            let used_after = dir_size_bytes(&self.base_dir);
            if used_after >= MAX_EPHEMERAL_CACHE_BYTES {
                return Err(SocialImportError::FileTooLarge(
                    "Ephemeral media cache quota (500 MiB) exceeded".to_string(),
                ));
            }
        }

        let seq = JOB_COUNTER.fetch_add(1, Ordering::Relaxed);
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let job_id = format!("job_{}_{:x}_{seq}", std::process::id(), nanos & 0xFFFF_FFFF_FFFF);

        let root_dir = self.base_dir.join(&job_id);
        let source_dir = root_dir.join("source");
        let metadata_dir = root_dir.join("metadata");
        let processing_dir = root_dir.join("processing");
        let output_dir = root_dir.join("output");

        for d in [&root_dir, &source_dir, &metadata_dir, &processing_dir, &output_dir] {
            create_private_dir_all(d)?;
        }

        let ws = JobWorkspace {
            job_id,
            root_dir,
            source_dir,
            metadata_dir,
            processing_dir,
            output_dir,
        };
        ws.persist_state(JobState::Pending, None, 0)?;
        Ok(ws)
    }

    /// Idempotently removes a job workspace with retry backoff for Windows file-handle release.
    pub fn cleanup_job(&self, job_id: &str) -> Result<u64, SocialImportError> {
        if !is_safe_job_id(job_id) {
            return Err(SocialImportError::Internal("Unsafe job_id rejected".to_string()));
        }
        let target = self.base_dir.join(job_id);
        if !target.exists() {
            return Ok(0);
        }
        let reclaimed = dir_size_bytes(&target);
        remove_dir_with_retry(&target)?;
        Ok(reclaimed)
    }

    /// Startup crash recovery janitor: sweeps any `job_*` folder owned by a dead PID,
    /// marked `CLEANUP_REQUIRED`/`FAILED`/`CANCELLED`, or older than `STALE_JOB_TTL_SECS`.
    pub fn recover_stale_jobs(&self) -> CleanupRecoveryReport {
        let mut report = CleanupRecoveryReport::default();
        let now = now_epoch_s();
        let current_pid = std::process::id();

        let entries = match fs::read_dir(&self.base_dir) {
            Ok(e) => e,
            Err(_) => return report,
        };

        for entry in entries.flatten() {
            let path = entry.path();
            let name = match path.file_name().and_then(|n| n.to_str()) {
                Some(n) => n.to_string(),
                None => continue,
            };

            if name.starts_with("active-lock-") && name.ends_with(".json") {
                if let Ok(raw) = fs::read_to_string(&path) {
                    if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                        if let Some(pid) = v.get("pid").and_then(|p| p.as_u64()) {
                            let pid32 = pid as u32;
                            if pid32 != current_pid && !is_process_alive(pid32) {
                                let _ = fs::remove_file(&path);
                            }
                        }
                    }
                }
                continue;
            }

            if !name.starts_with("job_") || !path.is_dir() {
                continue;
            }

            let state_path = path.join("job-state.json");
            let should_remove = match fs::read(&state_path)
                .ok()
                .and_then(|b| serde_json::from_slice::<JobStateRecord>(&b).ok())
            {
                Some(rec) => {
                    let dead_owner = rec.pid != current_pid && !is_process_alive(rec.pid);
                    let dirty_terminal = matches!(
                        rec.state,
                        JobState::CleanupRequired
                            | JobState::Failed
                            | JobState::Cancelled
                            | JobState::CleaningUp
                    );
                    let expired = now.saturating_sub(rec.updated_at_epoch_s) > STALE_JOB_TTL_SECS;
                    dead_owner || (rec.pid != current_pid && dirty_terminal) || expired
                }
                // Corrupt or missing job-state.json -> orphaned directory, safe to sweep
                None => true,
            };

            if should_remove {
                let bytes = dir_size_bytes(&path);
                match remove_dir_with_retry(&path) {
                    Ok(()) => {
                        report.recovered_jobs += 1;
                        report.reclaimed_bytes = report.reclaimed_bytes.saturating_add(bytes);
                    }
                    Err(_) => {
                        report.failed_removals += 1;
                    }
                }
            }
        }

        report
    }

    pub fn remove_process_lock(&self) {
        let lock_path = self.base_dir.join(format!("active-lock-{}.json", std::process::id()));
        let _ = fs::remove_file(lock_path);
    }
}

pub fn is_safe_job_id(job_id: &str) -> bool {
    job_id.starts_with("job_")
        && job_id.len() <= 64
        && job_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn now_epoch_s() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn create_private_dir_all(path: &Path) -> Result<(), SocialImportError> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        if !path.exists() {
            fs::DirBuilder::new()
                .recursive(true)
                .mode(0o700)
                .create(path)
                .map_err(|e| SocialImportError::Internal(format!("Create dir failed: {e}")))?;
        }
    }
    #[cfg(not(unix))]
    {
        fs::create_dir_all(path)
            .map_err(|e| SocialImportError::Internal(format!("Create dir failed: {e}")))?;
    }
    Ok(())
}

fn remove_dir_with_retry(path: &Path) -> Result<(), SocialImportError> {
    let mut last_err = None;
    for attempt in 0..5 {
        match fs::remove_dir_all(path) {
            Ok(()) => return Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) => {
                last_err = Some(e);
                if attempt < 4 {
                    std::thread::sleep(Duration::from_millis(25 * (attempt + 1)));
                }
            }
        }
    }
    Err(SocialImportError::Internal(format!(
        "Failed to remove ephemeral workspace: {}",
        last_err.map(|e| e.to_string()).unwrap_or_default()
    )))
}

pub fn dir_size_bytes(path: &Path) -> u64 {
    let mut total = 0u64;
    if let Ok(entries) = fs::read_dir(path) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                total = total.saturating_add(dir_size_bytes(&p));
            } else if let Ok(meta) = entry.metadata() {
                total = total.saturating_add(meta.len());
            }
        }
    }
    total
}

#[cfg(unix)]
fn is_process_alive(pid: u32) -> bool {
    if pid == 0 {
        return false;
    }
    extern "C" {
        fn kill(pid: i32, sig: i32) -> i32;
    }
    let rc = unsafe { kill(pid as i32, 0) };
    if rc == 0 {
        return true;
    }
    // EPERM (1) means process exists under another user; ESRCH (3) means dead
    std::io::Error::last_os_error().raw_os_error() == Some(1)
}

#[cfg(windows)]
fn is_process_alive(pid: u32) -> bool {
    if pid == 0 {
        return false;
    }
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(desired_access: u32, inherit_handle: i32, process_id: u32) -> *mut core::ffi::c_void;
        fn CloseHandle(handle: *mut core::ffi::c_void) -> i32;
    }
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            false
        } else {
            CloseHandle(handle);
            true
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_fsm_transitions_and_crash_recovery_janitor() {
        assert!(JobState::Pending.can_transition_to(JobState::Downloading));
        assert!(JobState::Downloading.can_transition_to(JobState::Validating));
        assert!(JobState::Validating.can_transition_to(JobState::ReadyForEditing));
        assert!(!JobState::Completed.can_transition_to(JobState::Downloading));

        let base = std::env::temp_dir().join(format!("stiksound_ws_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let mgr = TemporaryWorkspaceManager::new(base.clone()).unwrap();

        // Create a live job and a simulated crashed dead-PID job
        let live_job = mgr.create_job().unwrap();
        assert!(live_job.source_dir.is_dir());

        let stale_dir = base.join("job_dead_999999");
        fs::create_dir_all(stale_dir.join("source")).unwrap();
        fs::write(stale_dir.join("source").join("source.mp4"), vec![0u8; 4096]).unwrap();
        let stale_rec = JobStateRecord {
            job_id: "job_dead_999999".to_string(),
            pid: 999_999,
            state: JobState::Downloading,
            created_at_epoch_s: 1,
            updated_at_epoch_s: 1,
            source_file: Some("source/source.mp4".to_string()),
            source_bytes: 4096,
        };
        fs::write(
            stale_dir.join("job-state.json"),
            serde_json::to_vec(&stale_rec).unwrap(),
        )
        .unwrap();

        let report = mgr.recover_stale_jobs();
        assert_eq!(report.recovered_jobs, 1);
        assert!(report.reclaimed_bytes >= 4096);
        assert!(!stale_dir.exists());
        assert!(live_job.root_dir.exists());

        mgr.cleanup_job(&live_job.job_id).unwrap();
        assert!(!live_job.root_dir.exists());

        let _ = fs::remove_dir_all(&base);
    }
}
