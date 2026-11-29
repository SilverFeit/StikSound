import { afterEach, describe, expect, it } from "vitest";
import { LIMITS } from "@stiksound/core";
import {
  ALLOWED_TENOR_CDN_HOSTS,
  MissingGifApiKeyError,
  TENOR_API_HOST,
  TenorGifProvider,
  validateTenorHostUrl,
  type FetchLike
} from "../src/index";

describe("packages/providers TenorGifProvider & host security", () => {
  const originalKey = process.env.STIKSOUND_TENOR_KEY;

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.STIKSOUND_TENOR_KEY;
    } else {
      process.env.STIKSOUND_TENOR_KEY = originalKey;
    }
  });

  it("throws MissingGifApiKeyError with code missing-api-key when STIKSOUND_TENOR_KEY is absent", async () => {
    delete process.env.STIKSOUND_TENOR_KEY;
    const provider = new TenorGifProvider(async () => new Response("{}"), { getApiKey: () => undefined });
    await expect(provider.search({ query: "shocked cat" })).rejects.toBeInstanceOf(MissingGifApiKeyError);
    await expect(provider.search({ query: "shocked cat" })).rejects.toMatchObject({ code: "missing-api-key" });
  });

  it("validates strict HTTPS pinned host allowlist", () => {
    expect(validateTenorHostUrl(`https://${TENOR_API_HOST}/v2/search?q=cat`, [TENOR_API_HOST]).hostname).toBe(
      TENOR_API_HOST
    );
    expect(() => validateTenorHostUrl("http://media.tenor.com/a.gif", ALLOWED_TENOR_CDN_HOSTS)).toThrowError(
      /url-rejected/
    );
    expect(() => validateTenorHostUrl("https://evil.example/a.gif", ALLOWED_TENOR_CDN_HOSTS)).toThrowError(
      /url-rejected/
    );
    expect(() =>
      validateTenorHostUrl("https://media.tenor.com@evil.example/a.gif", ALLOWED_TENOR_CDN_HOSTS)
    ).toThrowError(/url-rejected/);
    expect(() => validateTenorHostUrl("https://media.tenor.com:8443/a.gif", ALLOWED_TENOR_CDN_HOSTS)).toThrowError(
      /url-rejected/
    );
  });

  it("calls v2/search vs v2/featured and filters out non-allowlisted CDN hosts", async () => {
    const requested: string[] = [];
    const mockFetch: FetchLike = async (input) => {
      requested.push(String(input));
      return new Response(
        JSON.stringify({
          results: [
            {
              id: "1",
              content_description: "Shocked Cat GIF",
              itemurl: "https://tenor.com/view/shocked-cat-1",
              media_formats: { gif: { url: "https://media.tenor.com/abc/cat.gif" } }
            },
            {
              id: "2",
              content_description: "Disallowed CDN",
              media_formats: { gif: { url: "https://evil.example/bad.gif" } }
            },
            {
              id: "3",
              title: "Backup Medium",
              media_formats: { mediumgif: { url: "https://c.tenor.com/def/med.gif" } }
            }
          ]
        }),
        { status: 200 }
      );
    };

    const provider = new TenorGifProvider(mockFetch, { getApiKey: () => "test-tenor-key" });
    const searched = await provider.search({ query: "shocked cat", limit: 3 });
    expect(requested[0]).toContain("https://tenor.googleapis.com/v2/search");
    expect(requested[0]).toContain("q=shocked+cat");
    expect(requested[0]).toContain("key=test-tenor-key");
    expect(searched).toEqual([
      {
        id: "1",
        title: "Shocked Cat GIF",
        source_page: "https://tenor.com/view/shocked-cat-1",
        media_url: "https://media.tenor.com/abc/cat.gif"
      },
      {
        id: "3",
        title: "Backup Medium",
        source_page: "https://tenor.com",
        media_url: "https://c.tenor.com/def/med.gif"
      }
    ]);

    await provider.search({ random: true, limit: 2 });
    expect(requested[1]).toContain("https://tenor.googleapis.com/v2/featured");
    expect(requested[1]).toContain("random=true");
  });

  it("rejects redirects to non-allowlisted hosts and aborts oversized CDN downloads", async () => {
    const redirectFetch: FetchLike = async () =>
      new Response(null, { status: 302, headers: { location: "https://evil.example/payload.gif" } });
    const provider1 = new TenorGifProvider(redirectFetch, { getApiKey: () => "key" });
    await expect(provider1.download("https://media.tenor.com/abc/cat.gif")).rejects.toMatchObject({
      code: "url-rejected"
    });

    const oversizeFetch: FetchLike = async () =>
      new Response(null, {
        status: 200,
        headers: { "content-length": String(LIMITS.MAX_IMAGE_BYTES + 1) }
      });
    const provider2 = new TenorGifProvider(oversizeFetch, { getApiKey: () => "key" });
    await expect(provider2.download("https://media.tenor.com/abc/big.gif")).rejects.toMatchObject({
      code: "file-too-large"
    });
  });
});
