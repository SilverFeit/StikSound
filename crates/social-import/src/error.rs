use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum SocialImportError {
    #[error("url-rejected: {0}")]
    UrlRejected(String),
    #[error("unsupported-social-resource: {0}")]
    UnsupportedResource(String),
    #[error("social-auth-required: {0}")]
    AuthRequired(String),
    #[error("remote-unavailable: {0}")]
    RemoteUnavailable(String),
    #[error("file-too-large: {0}")]
    FileTooLarge(String),
    #[error("unsupported-video: {0}")]
    UnsupportedVideo(String),
    #[error("import-cancelled: {0}")]
    Cancelled(String),
    #[error("extractor-unavailable: {0}")]
    ExtractorUnavailable(String),
    #[error("ffmpeg-unavailable: {0}")]
    FfmpegUnavailable(String),
    #[error("encode-failed: {0}")]
    Internal(String),
}

impl SocialImportError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::UrlRejected(_) => "url-rejected",
            Self::UnsupportedResource(_) => "unsupported-social-resource",
            Self::AuthRequired(_) => "social-auth-required",
            Self::RemoteUnavailable(_) => "remote-unavailable",
            Self::FileTooLarge(_) => "file-too-large",
            Self::UnsupportedVideo(_) => "unsupported-video",
            Self::Cancelled(_) => "import-cancelled",
            Self::ExtractorUnavailable(_) => "extractor-unavailable",
            Self::FfmpegUnavailable(_) => "ffmpeg-unavailable",
            Self::Internal(_) => "encode-failed",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SocialPlatform {
    Instagram,
    TikTok,
    Local,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SocialVideoMetadata {
    pub platform: SocialPlatform,
    pub original_url: Option<String>,
    pub resolved_url: Option<String>,
    pub video_id: Option<String>,
    pub author: Option<String>,
    pub title: Option<String>,
    pub thumbnail_url: Option<String>,
    pub duration_ms: Option<u32>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub fps: Option<f32>,
    pub video_codec: Option<String>,
    pub has_audio: Option<bool>,
    pub audio_codec: Option<String>,
    pub available_heights: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportProgressEvent {
    pub job_id: String,
    pub state: String,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percent: Option<f32>,
    pub eta_seconds: Option<u32>,
    pub message: Option<String>,
}
