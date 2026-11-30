import { describe, expect, it } from "vitest";
import { StikSoundError } from "@stiksound/core";
import { classifySocialVideoUrl, isSocialVideoUrl } from "../src/social-url-policy";

describe("packages/providers social-url-policy (FR-008)", () => {
  it("normalizes supported Instagram Reel, post, TV, and share URLs", () => {
    expect(classifySocialVideoUrl("https://www.instagram.com/reel/Chunk8-jurw/?igsh=abc123&utm_source=ig")).toEqual({
      platform: "instagram",
      canonicalUrl: "https://www.instagram.com/reel/Chunk8-jurw/",
      isShortLink: false,
      resourceId: "Chunk8-jurw"
    });
    expect(classifySocialVideoUrl("https://m.instagram.com/reels/AbCdEf12345/")).toEqual({
      platform: "instagram",
      canonicalUrl: "https://www.instagram.com/reel/AbCdEf12345/",
      isShortLink: false,
      resourceId: "AbCdEf12345"
    });
    expect(classifySocialVideoUrl("https://instagram.com/p/aye83DjauH/")).toEqual({
      platform: "instagram",
      canonicalUrl: "https://www.instagram.com/p/aye83DjauH/",
      isShortLink: false,
      resourceId: "aye83DjauH"
    });
    expect(classifySocialVideoUrl("https://www.instagram.com/share/reel/BAKE12345/")).toEqual({
      platform: "instagram",
      canonicalUrl: "https://www.instagram.com/share/reel/BAKE12345/",
      isShortLink: true,
      resourceId: "BAKE12345"
    });
  });

  it("normalizes supported TikTok canonical, embed, and short URLs", () => {
    expect(
      classifySocialVideoUrl("https://www.tiktok.com/@creator.name/video/7170520270497680683?is_from_webapp=1")
    ).toEqual({
      platform: "tiktok",
      canonicalUrl: "https://www.tiktok.com/@creator.name/video/7170520270497680683",
      isShortLink: false,
      resourceId: "7170520270497680683"
    });
    expect(classifySocialVideoUrl("https://vt.tiktok.com/ZSe4FqkKd/")).toEqual({
      platform: "tiktok",
      canonicalUrl: "https://vt.tiktok.com/ZSe4FqkKd/",
      isShortLink: true,
      resourceId: "ZSe4FqkKd"
    });
    expect(classifySocialVideoUrl("https://vm.tiktok.com/ZTR45GpSF")).toEqual({
      platform: "tiktok",
      canonicalUrl: "https://vm.tiktok.com/ZTR45GpSF/",
      isShortLink: true,
      resourceId: "ZTR45GpSF"
    });
    expect(classifySocialVideoUrl("https://www.tiktok.com/t/ZTRC5xgJp/")).toEqual({
      platform: "tiktok",
      canonicalUrl: "https://www.tiktok.com/t/ZTRC5xgJp/",
      isShortLink: true,
      resourceId: "ZTRC5xgJp"
    });
  });

  it("rejects unsupported Instagram and TikTok resource types (TC-003, TC-004)", () => {
    const unsupported = [
      "https://www.instagram.com/stories/someuser/1234567890/",
      "https://www.instagram.com/explore/tags/cats/",
      "https://www.instagram.com/reels/audio/123456/",
      "https://www.instagram.com/someprofile/",
      "https://www.tiktok.com/@someuser/photo/7390000001234567890",
      "https://www.tiktok.com/@someuser/live",
      "https://www.tiktok.com/music/sound-name-123456",
      "https://www.tiktok.com/tag/funny"
    ];
    for (const url of unsupported) {
      let err: unknown;
      try {
        classifySocialVideoUrl(url);
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(StikSoundError);
      expect((err as StikSoundError).code).toBe("unsupported-social-resource");
    }
  });

  it("blocks SSRF, non-HTTPS, userinfo, non-443 ports, and lookalike domains", () => {
    const rejected = [
      "",
      "not a url",
      "http://www.tiktok.com/@u/video/7170520270497680683",
      "file:///etc/passwd",
      "https://user:pass@www.instagram.com/reel/Chunk8-jurw/",
      "https://www.instagram.com:8443/reel/Chunk8-jurw/",
      "https://127.0.0.1/reel/Chunk8-jurw/",
      "https://localhost/video/123456789",
      "https://instagram.com.evil.example/reel/Chunk8-jurw/",
      "https://my-tiktok.example/@u/video/7170520270497680683",
      "https://example.com/instagram/tiktok/video.mp4"
    ];
    for (const url of rejected) {
      expect(isSocialVideoUrl(url)).toBe(false);
      let err: unknown;
      try {
        classifySocialVideoUrl(url);
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(StikSoundError);
      expect((err as StikSoundError).code).toBe("url-rejected");
    }
  });
});
