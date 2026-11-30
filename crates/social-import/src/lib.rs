pub mod dns_guard;
pub mod error;
pub mod process;
pub mod provider;
pub mod url_resolver;
pub mod workspace;

pub use dns_guard::{build_dns_pinned_client, is_disallowed_ip, PublicIpResolver};
pub use error::{ImportProgressEvent, SocialImportError, SocialPlatform, SocialVideoMetadata};
pub use process::{
    configure_isolated_command, kill_child_tree, scrub_log_line, sha256_hex,
    verify_sha256_manifest, ExtractorToolStatus, ToolManager,
};
pub use provider::{
    build_ytdlp_download_args, classify_ytdlp_stderr, extract_og_meta_content,
    is_allowed_instagram_image_url, parse_ytdlp_metadata_json, retrieve_instagram_public_photo,
    retrieve_local_video, retrieve_social_video_via_ytdlp, sniff_image_extension,
    sniff_video_container, RetrievedMedia, RetrievedSocialImage, MAX_SOCIAL_IMAGE_BYTES,
};
pub use url_resolver::{
    classify_social_url, redact_url_for_log, resolve_short_link, ResolvedSocialUrl,
    MAX_SOCIAL_REDIRECTS,
};
pub use workspace::{
    dir_size_bytes, is_safe_job_id, CleanupRecoveryReport, JobState, JobStateRecord, JobWorkspace,
    TemporaryWorkspaceManager, MAX_EPHEMERAL_CACHE_BYTES, MAX_SOURCE_VIDEO_BYTES,
};
