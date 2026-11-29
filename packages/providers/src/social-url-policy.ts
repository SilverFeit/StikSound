import { StikSoundError, type SocialPlatform } from "@stiksound/core";

export interface ClassifiedSocialUrl {
  platform: Exclude<SocialPlatform, "local">;
  canonicalUrl: string;
  isShortLink: boolean;
  resourceId: string;
}

const IPV4_PATTERN = /^(\d{1,3}\.){3}\d{1,3}$/;
const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home", ".arpa", ".onion"];

const INSTAGRAM_HOSTS = new Set(["instagram.com", "www.instagram.com", "m.instagram.com"]);
const TIKTOK_HOSTS = new Set([
  "tiktok.com",
  "www.tiktok.com",
  "m.tiktok.com",
  "vm.tiktok.com",
  "vt.tiktok.com"
]);

const IG_DIRECT_PATH = /^\/(?:(?!share\/)[^/?#]+\/)?(p|tv|reels?)\/([A-Za-z0-9_-]{4,64})\/?$/i;
const IG_SHARE_PATH = /^\/share\/(?:(reel|reels|p)\/)?([A-Za-z0-9_-]{4,32})\/?$/i;
const TT_VIDEO_PATH = /^\/(?:@([\w.-]+)|share)\/video\/(\d{6,24})\/?$/i;
const TT_EMBED_PATH = /^\/embed(?:\/v2)?\/(\d{6,24})\/?$/i;
const TT_SHORT_T_PATH = /^\/t\/([A-Za-z0-9_-]{4,32})\/?$/i;
const TT_SHORT_ROOT_PATH = /^\/([A-Za-z0-9_-]{4,32})\/?$/i;

/**
 * Scheme, port, userinfo, and strict Instagram/TikTok domain + path validation.
 * Note: Does NOT resolve DNS in the browser/frontend; the Rust backend performs
 * DNS-pinned SSRF checks (`PublicIpResolver`) before making any outbound connection.
 */
export function classifySocialVideoUrl(rawUrl: string): ClassifiedSocialUrl {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new StikSoundError("url-rejected", "Empty URL.");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new StikSoundError("url-rejected", "Malformed URL.");
  }

  if (parsed.protocol !== "https:") {
    throw new StikSoundError("url-rejected", `Only https URLs are allowed (got ${parsed.protocol}).`);
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw new StikSoundError("url-rejected", "URL userinfo is forbidden.");
  }
  if (parsed.port !== "" && parsed.port !== "443") {
    throw new StikSoundError("url-rejected", `Non-443 port rejected: ${parsed.port}`);
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (
    host === "localhost" ||
    IPV4_PATTERN.test(host) ||
    host.includes(":") ||
    host.startsWith("[") ||
    !host.includes(".") ||
    BLOCKED_SUFFIXES.some((s) => host.endsWith(s))
  ) {
    throw new StikSoundError("url-rejected", `Non-public or literal-IP host rejected: ${host}`);
  }

  const pathname = parsed.pathname;

  if (INSTAGRAM_HOSTS.has(host)) {
    const lowerPath = pathname.toLowerCase();
    if (
      lowerPath.startsWith("/stories/") ||
      lowerPath.startsWith("/explore/") ||
      lowerPath.startsWith("/accounts/") ||
      lowerPath.startsWith("/reels/audio/") ||
      lowerPath.startsWith("/direct/")
    ) {
      throw new StikSoundError(
        "unsupported-social-resource",
        `Instagram resource type not supported: ${pathname}`
      );
    }

    const shareMatch = IG_SHARE_PATH.exec(pathname);
    if (shareMatch) {
      const kind = shareMatch[1] ? `${shareMatch[1].toLowerCase()}/` : "";
      const id = shareMatch[2]!;
      return {
        platform: "instagram",
        canonicalUrl: `https://www.instagram.com/share/${kind}${id}/`,
        isShortLink: true,
        resourceId: id
      };
    }

    const directMatch = IG_DIRECT_PATH.exec(pathname);
    if (directMatch) {
      const rawKind = directMatch[1]!.toLowerCase();
      const id = directMatch[2]!;
      if (rawKind === "reels" && id.toLowerCase() === "audio") {
        throw new StikSoundError("unsupported-social-resource", "Instagram audio pages are not videos.");
      }
      const normKind = rawKind === "reels" ? "reel" : rawKind;
      return {
        platform: "instagram",
        canonicalUrl: `https://www.instagram.com/${normKind}/${id}/`,
        isShortLink: false,
        resourceId: id
      };
    }

    throw new StikSoundError(
      "unsupported-social-resource",
      `Unsupported Instagram path (expected /reel/, /p/, /tv/, or /share/): ${pathname}`
    );
  }

  if (TIKTOK_HOSTS.has(host)) {
    const lowerPath = pathname.toLowerCase();
    if (
      /\/photo\/\d+/i.test(lowerPath) ||
      /\/live(?:\/|$)/i.test(lowerPath) ||
      lowerPath.startsWith("/music/") ||
      lowerPath.startsWith("/tag/") ||
      lowerPath.startsWith("/discover") ||
      lowerPath.startsWith("/login")
    ) {
      throw new StikSoundError(
        "unsupported-social-resource",
        `TikTok resource type not supported (photo slideshow, live, or listing): ${pathname}`
      );
    }

    if (host === "vm.tiktok.com" || host === "vt.tiktok.com") {
      const m = TT_SHORT_ROOT_PATH.exec(pathname);
      if (!m) {
        throw new StikSoundError("unsupported-social-resource", `Invalid TikTok short link: ${pathname}`);
      }
      return {
        platform: "tiktok",
        canonicalUrl: `https://${host}/${m[1]!}/`,
        isShortLink: true,
        resourceId: m[1]!
      };
    }

    const tMatch = TT_SHORT_T_PATH.exec(pathname);
    if (tMatch) {
      return {
        platform: "tiktok",
        canonicalUrl: `https://www.tiktok.com/t/${tMatch[1]!}/`,
        isShortLink: true,
        resourceId: tMatch[1]!
      };
    }

    const vidMatch = TT_VIDEO_PATH.exec(pathname);
    if (vidMatch) {
      const handle = vidMatch[1] ? `@${vidMatch[1]}` : "@_";
      const id = vidMatch[2]!;
      return {
        platform: "tiktok",
        canonicalUrl: `https://www.tiktok.com/${handle}/video/${id}`,
        isShortLink: false,
        resourceId: id
      };
    }

    const embedMatch = TT_EMBED_PATH.exec(pathname);
    if (embedMatch) {
      const id = embedMatch[1]!;
      return {
        platform: "tiktok",
        canonicalUrl: `https://www.tiktok.com/@_/video/${id}`,
        isShortLink: false,
        resourceId: id
      };
    }

    throw new StikSoundError(
      "unsupported-social-resource",
      `Unsupported TikTok path (expected /@user/video/<id> or short share link): ${pathname}`
    );
  }

  throw new StikSoundError("url-rejected", `Host is not Instagram or TikTok: ${host}`);
}

export function isSocialVideoUrl(rawUrl: string): boolean {
  try {
    classifySocialVideoUrl(rawUrl);
    return true;
  } catch {
    return false;
  }
}
