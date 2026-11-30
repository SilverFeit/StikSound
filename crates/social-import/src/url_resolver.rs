use std::net::IpAddr;
use std::str::FromStr;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use url::Url;

use crate::dns_guard::build_dns_pinned_client;
use crate::error::{SocialImportError, SocialPlatform};

pub const MAX_SOCIAL_REDIRECTS: usize = 4;

const BLOCKED_SUFFIXES: &[&str] = &[
    ".localhost",
    ".local",
    ".internal",
    ".lan",
    ".home",
    ".arpa",
    ".onion",
];

const INSTAGRAM_HOSTS: &[&str] = &["instagram.com", "www.instagram.com", "m.instagram.com"];
const TIKTOK_HOSTS: &[&str] = &[
    "tiktok.com",
    "www.tiktok.com",
    "m.tiktok.com",
    "vm.tiktok.com",
    "vt.tiktok.com",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResolvedSocialUrl {
    pub platform: SocialPlatform,
    pub original_url: String,
    pub canonical_url: String,
    pub is_short_link: bool,
    pub resource_id: String,
}

/// Removes query string and fragment before writing URLs to logs or job state.
pub fn redact_url_for_log(raw: &str) -> String {
    match Url::parse(raw.trim()) {
        Ok(mut u) => {
            u.set_query(None);
            u.set_fragment(None);
            let _ = u.set_username("");
            let _ = u.set_password(None);
            u.to_string()
        }
        Err(_) => "<malformed-url>".to_string(),
    }
}

fn parse_and_validate_https_host(raw: &str) -> Result<(Url, String), SocialImportError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(SocialImportError::UrlRejected("Empty URL".to_string()));
    }
    let parsed = Url::parse(trimmed)
        .map_err(|_| SocialImportError::UrlRejected("Malformed URL".to_string()))?;

    if parsed.scheme() != "https" {
        return Err(SocialImportError::UrlRejected(format!(
            "Only https URLs are allowed (got {})",
            parsed.scheme()
        )));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(SocialImportError::UrlRejected(
            "URL userinfo is forbidden".to_string(),
        ));
    }
    if let Some(port) = parsed.port() {
        if port != 443 {
            return Err(SocialImportError::UrlRejected(format!(
                "Non-443 port rejected: {port}"
            )));
        }
    }

    let host = parsed
        .host_str()
        .ok_or_else(|| SocialImportError::UrlRejected("Missing host".to_string()))?
        .to_ascii_lowercase()
        .trim_end_matches('.')
        .to_string();

    if host == "localhost"
        || host.contains(':')
        || host.starts_with('[')
        || IpAddr::from_str(&host).is_ok()
        || !host.contains('.')
        || BLOCKED_SUFFIXES.iter().any(|s| host.ends_with(s))
    {
        return Err(SocialImportError::UrlRejected(format!(
            "Non-public or literal IP host rejected: {host}"
        )));
    }

    Ok((parsed, host))
}

fn is_valid_id_token(token: &str, min_len: usize, max_len: usize) -> bool {
    let len = token.len();
    len >= min_len
        && len <= max_len
        && token
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// Validates and classifies a public Instagram or TikTok URL without executing network I/O.
pub fn classify_social_url(raw: &str) -> Result<ResolvedSocialUrl, SocialImportError> {
    let (parsed, host) = parse_and_validate_https_host(raw)?;
    let segments: Vec<&str> = parsed.path().split('/').filter(|s| !s.is_empty()).collect();
    let redacted_original = redact_url_for_log(raw);

    if INSTAGRAM_HOSTS.contains(&host.as_str()) {
        if segments.is_empty() {
            return Err(SocialImportError::UnsupportedResource(
                "Instagram root page is not a video".to_string(),
            ));
        }

        let first = segments[0].to_ascii_lowercase();
        if matches!(
            first.as_str(),
            "stories" | "explore" | "accounts" | "direct" | "about" | "legal"
        ) {
            return Err(SocialImportError::UnsupportedResource(format!(
                "Instagram /{first}/ resources are not supported"
            )));
        }

        if first == "share" {
            let (kind, id) = match segments.as_slice() {
                [_, id] => (None, *id),
                [_, k, id] => {
                    let kl = k.to_ascii_lowercase();
                    if matches!(kl.as_str(), "reel" | "reels" | "p" | "r" | "v") {
                        (Some(kl), *id)
                    } else {
                        return Err(SocialImportError::UnsupportedResource(format!(
                            "Unsupported Instagram share kind: {k}"
                        )));
                    }
                }
                _ => {
                    return Err(SocialImportError::UnsupportedResource(
                        "Invalid Instagram share URL".to_string(),
                    ))
                }
            };
            if !is_valid_id_token(id, 4, 64) {
                return Err(SocialImportError::UnsupportedResource(
                    "Invalid Instagram share identifier".to_string(),
                ));
            }
            let canonical = match kind {
                Some(k) => format!("https://www.instagram.com/share/{k}/{id}/"),
                None => format!("https://www.instagram.com/share/{id}/"),
            };
            return Ok(ResolvedSocialUrl {
                platform: SocialPlatform::Instagram,
                original_url: redacted_original,
                canonical_url: canonical,
                is_short_link: true,
                resource_id: id.to_string(),
            });
        }

        // Matches /{p|tv|reel|reels}/{id} or /{username}/{p|tv|reel|reels}/{id}
        let (kind_raw, id) = if matches!(first.as_str(), "p" | "tv" | "reel" | "reels")
            && segments.len() >= 2
        {
            (first.as_str(), segments[1])
        } else if segments.len() >= 3
            && matches!(
                segments[1].to_ascii_lowercase().as_str(),
                "p" | "tv" | "reel" | "reels"
            )
        {
            (segments[1], segments[2])
        } else {
            return Err(SocialImportError::UnsupportedResource(
                "Instagram URL is not a post or Reel".to_string(),
            ));
        };

        let kind_lower = kind_raw.to_ascii_lowercase();
        if kind_lower == "reels" && id.eq_ignore_ascii_case("audio") {
            return Err(SocialImportError::UnsupportedResource(
                "Instagram audio pages are not supported".to_string(),
            ));
        }
        if !is_valid_id_token(id, 4, 64) {
            return Err(SocialImportError::UnsupportedResource(
                "Invalid Instagram shortcode".to_string(),
            ));
        }
        let norm_kind = if kind_lower == "reels" {
            "reel"
        } else {
            kind_lower.as_str()
        };
        return Ok(ResolvedSocialUrl {
            platform: SocialPlatform::Instagram,
            original_url: redacted_original,
            canonical_url: format!("https://www.instagram.com/{norm_kind}/{id}/"),
            is_short_link: false,
            resource_id: id.to_string(),
        });
    }

    if TIKTOK_HOSTS.contains(&host.as_str()) {
        if segments.is_empty() {
            return Err(SocialImportError::UnsupportedResource(
                "TikTok root page is not a video".to_string(),
            ));
        }

        let lower_path = parsed.path().to_ascii_lowercase();
        if lower_path.contains("/photo/")
            || lower_path.ends_with("/live")
            || lower_path.contains("/live/")
            || matches!(
                segments[0].to_ascii_lowercase().as_str(),
                "music" | "tag" | "discover" | "login" | "explore" | "foryou"
            )
        {
            return Err(SocialImportError::UnsupportedResource(
                "TikTok photo slideshows, live streams, and discovery pages are not supported"
                    .to_string(),
            ));
        }

        if host == "vm.tiktok.com" || host == "vt.tiktok.com" {
            let code = segments[0];
            if !is_valid_id_token(code, 4, 32) {
                return Err(SocialImportError::UnsupportedResource(
                    "Invalid TikTok short link code".to_string(),
                ));
            }
            return Ok(ResolvedSocialUrl {
                platform: SocialPlatform::TikTok,
                original_url: redacted_original,
                canonical_url: format!("https://{host}/{code}/"),
                is_short_link: true,
                resource_id: code.to_string(),
            });
        }

        if segments[0].eq_ignore_ascii_case("t") && segments.len() >= 2 {
            let code = segments[1];
            if !is_valid_id_token(code, 4, 32) {
                return Err(SocialImportError::UnsupportedResource(
                    "Invalid TikTok /t/ short link code".to_string(),
                ));
            }
            return Ok(ResolvedSocialUrl {
                platform: SocialPlatform::TikTok,
                original_url: redacted_original,
                canonical_url: format!("https://www.tiktok.com/t/{code}/"),
                is_short_link: true,
                resource_id: code.to_string(),
            });
        }

        if segments.len() >= 3
            && (segments[0].starts_with('@') || segments[0].eq_ignore_ascii_case("share"))
            && segments[1].eq_ignore_ascii_case("video")
        {
            let id = segments[2];
            if !(6..=24).contains(&id.len()) || !id.bytes().all(|b| b.is_ascii_digit()) {
                return Err(SocialImportError::UnsupportedResource(
                    "Invalid TikTok numeric video ID".to_string(),
                ));
            }
            let handle = if segments[0].starts_with('@') {
                segments[0]
            } else {
                "@_"
            };
            return Ok(ResolvedSocialUrl {
                platform: SocialPlatform::TikTok,
                original_url: redacted_original,
                canonical_url: format!("https://www.tiktok.com/{handle}/video/{id}"),
                is_short_link: false,
                resource_id: id.to_string(),
            });
        }

        if segments[0].eq_ignore_ascii_case("embed") {
            let id_opt = match segments.as_slice() {
                [_, id] => Some(*id),
                [_, v, id] if v.eq_ignore_ascii_case("v2") => Some(*id),
                _ => None,
            };
            if let Some(id) = id_opt {
                if (6..=24).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit()) {
                    return Ok(ResolvedSocialUrl {
                        platform: SocialPlatform::TikTok,
                        original_url: redacted_original,
                        canonical_url: format!("https://www.tiktok.com/@_/video/{id}"),
                        is_short_link: false,
                        resource_id: id.to_string(),
                    });
                }
            }
        }

        return Err(SocialImportError::UnsupportedResource(
            "Unsupported TikTok URL format".to_string(),
        ));
    }

    Err(SocialImportError::UrlRejected(format!(
        "Host not on Instagram/TikTok allowlist: {host}"
    )))
}

/// Unwraps an Instagram login-wall redirect like
/// `https://www.instagram.com/accounts/login/?next=%2Freel%2FDegylmhxHMw%2F`
/// when `next` points directly to a valid public Instagram post/reel URL.
fn unwrap_instagram_login_next(login_url: &Url) -> Option<ResolvedSocialUrl> {
    let next_val = login_url
        .query_pairs()
        .find(|(k, _)| k == "next")
        .map(|(_, v)| v.into_owned())?;
    let candidate = if next_val.starts_with("https://") {
        next_val
    } else if next_val.starts_with('/') {
        format!("https://www.instagram.com{next_val}")
    } else {
        return None;
    };
    let classified = classify_social_url(&candidate).ok()?;
    if classified.platform == SocialPlatform::Instagram && !classified.is_short_link {
        Some(classified)
    } else {
        None
    }
}

/// Resolves shortened Instagram `/share/` and TikTok `vm.`/`vt.`/`/t/` URLs safely using
/// manual redirect hopping (`<= MAX_SOCIAL_REDIRECTS`) and `PublicIpResolver` DNS pinning.
pub async fn resolve_short_link(
    initial: &ResolvedSocialUrl,
) -> Result<ResolvedSocialUrl, SocialImportError> {
    if !initial.is_short_link {
        return Ok(initial.clone());
    }

    let ua = match initial.platform {
        SocialPlatform::Instagram => "curl/8.7.1",
        SocialPlatform::TikTok => "facebookexternalhit/1.1",
        SocialPlatform::Local => return Ok(initial.clone()),
    };

    let client = build_dns_pinned_client(ua, Duration::from_secs(15))
        .map_err(|e| SocialImportError::RemoteUnavailable(format!("HTTP client init failed: {e}")))?;

    let mut current = Url::parse(&initial.canonical_url)
        .map_err(|_| SocialImportError::UrlRejected("Invalid canonical URL".to_string()))?;

    for hop in 0..=MAX_SOCIAL_REDIRECTS {
        let mut resp = match client.head(current.as_str()).send().await {
            Ok(r) => r,
            Err(e) => {
                let msg = e.to_string();
                if msg.contains("url-rejected") {
                    return Err(SocialImportError::UrlRejected(msg));
                }
                // Transient probe error on an already-allowlisted short link: let yt-dlp resolve it
                return Ok(initial.clone());
            }
        };

        // Some CDN edges ignore or reject HEAD on /share/ links; retry with GET (headers only)
        if !resp.status().is_redirection() {
            if let Ok(get_resp) = client.get(current.as_str()).send().await {
                if get_resp.status().is_redirection() {
                    resp = get_resp;
                }
            }
        }

        let status = resp.status();
        if status.is_redirection() {
            if hop == MAX_SOCIAL_REDIRECTS {
                return Err(SocialImportError::UrlRejected(
                    "Too many redirects resolving share link".to_string(),
                ));
            }
            let loc = resp
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| {
                    SocialImportError::UrlRejected("Missing Location header".to_string())
                })?;
            let next_url = current
                .join(loc)
                .map_err(|_| SocialImportError::UrlRejected("Malformed redirect URL".to_string()))?;

            // Detect login wall redirect; unwrap public post/reel target if carried in `?next=`
            if next_url.path().starts_with("/accounts/login") || next_url.path() == "/login" {
                if initial.platform == SocialPlatform::Instagram {
                    if let Some(unwrapped) = unwrap_instagram_login_next(&next_url) {
                        return Ok(ResolvedSocialUrl {
                            original_url: initial.original_url.clone(),
                            ..unwrapped
                        });
                    }
                }
                return Err(SocialImportError::AuthRequired(
                    "Platform redirected short link to login page".to_string(),
                ));
            }

            let classified = classify_social_url(next_url.as_str())?;
            if classified.platform != initial.platform {
                return Err(SocialImportError::UrlRejected(
                    "Cross-platform redirect rejected".to_string(),
                ));
            }
            if !classified.is_short_link {
                return Ok(ResolvedSocialUrl {
                    original_url: initial.original_url.clone(),
                    ..classified
                });
            }
            current = Url::parse(&classified.canonical_url)
                .map_err(|_| SocialImportError::UrlRejected("Invalid next URL".to_string()))?;
            continue;
        }

        // Some short-link endpoints ignore redirects; keep original canonical URL for extractor fallback
        break;
    }

    Ok(initial.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_valid_instagram_and_tiktok_urls() {
        let ig = classify_social_url("https://www.instagram.com/reel/Chunk8-jurw/?igsh=secret").unwrap();
        assert_eq!(ig.platform, SocialPlatform::Instagram);
        assert_eq!(ig.canonical_url, "https://www.instagram.com/reel/Chunk8-jurw/");
        assert!(!ig.is_short_link);
        assert_eq!(ig.resource_id, "Chunk8-jurw");

        let ig_share = classify_social_url("https://instagram.com/share/reel/BAKE12345/").unwrap();
        assert!(ig_share.is_short_link);

        let ig_share_plain = classify_social_url("https://www.instagram.com/share/F-0oiluGd").unwrap();
        assert!(ig_share_plain.is_short_link);
        assert_eq!(ig_share_plain.canonical_url, "https://www.instagram.com/share/F-0oiluGd/");

        let login_next = Url::parse(
            "https://www.instagram.com/accounts/login/?next=%2Freel%2FDegylmhxHMw%2F",
        )
        .unwrap();
        let unwrapped = unwrap_instagram_login_next(&login_next).unwrap();
        assert_eq!(unwrapped.canonical_url, "https://www.instagram.com/reel/DegylmhxHMw/");
        assert!(!unwrapped.is_short_link);

        let tt = classify_social_url("https://www.tiktok.com/@creator/video/7170520270497680683?t=1").unwrap();
        assert_eq!(tt.platform, SocialPlatform::TikTok);
        assert_eq!(tt.canonical_url, "https://www.tiktok.com/@creator/video/7170520270497680683");
        assert!(!tt.is_short_link);

        let tt_vt = classify_social_url("https://vt.tiktok.com/ZSe4FqkKd/").unwrap();
        assert_eq!(tt_vt.platform, SocialPlatform::TikTok);
        assert!(tt_vt.is_short_link);
    }

    #[test]
    fn rejects_unsupported_resources_and_ssrf_urls() {
        assert!(matches!(
            classify_social_url("https://www.instagram.com/stories/u/123456/"),
            Err(SocialImportError::UnsupportedResource(_))
        ));
        assert!(matches!(
            classify_social_url("https://www.tiktok.com/@u/photo/7170520270497680683"),
            Err(SocialImportError::UnsupportedResource(_))
        ));
        assert!(matches!(
            classify_social_url("https://www.tiktok.com/@u/live"),
            Err(SocialImportError::UnsupportedResource(_))
        ));
        assert!(matches!(
            classify_social_url("http://www.tiktok.com/@u/video/7170520270497680683"),
            Err(SocialImportError::UrlRejected(_))
        ));
        assert!(matches!(
            classify_social_url("https://instagram.com.evil.test/reel/Chunk8-jurw/"),
            Err(SocialImportError::UrlRejected(_))
        ));
        assert!(matches!(
            classify_social_url("file:///tmp/video.mp4"),
            Err(SocialImportError::UrlRejected(_))
        ));
        assert!(matches!(
            classify_social_url("https://127.0.0.1/reel/Chunk8-jurw/"),
            Err(SocialImportError::UrlRejected(_))
        ));
    }

    #[test]
    fn redacts_query_and_credentials_for_logs() {
        assert_eq!(
            redact_url_for_log("https://user:pass@www.tiktok.com/@a/video/123?token=secret#frag"),
            "https://www.tiktok.com/@a/video/123"
        );
    }
}
