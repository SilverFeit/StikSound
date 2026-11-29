import { LIMITS, StikSoundError } from "@stiksound/core";
import type { FetchLike } from "./myinstants-provider";

export const TENOR_API_HOST = "tenor.googleapis.com";
export const ALLOWED_TENOR_CDN_HOSTS: readonly string[] = [
  "media.tenor.com",
  "c.tenor.com",
  "media1.tenor.com"
] as const;

export interface GifCatalogCandidate {
  id: string;
  title: string;
  source_page: string;
  media_url: string;
}

export interface GifSearchOptions {
  query?: string;
  random?: boolean;
  limit?: number;
}

export interface GifCatalogProvider {
  readonly id: string;
  search(options: GifSearchOptions): Promise<GifCatalogCandidate[]>;
  download(mediaUrl: string): Promise<Uint8Array>;
}

export class MissingGifApiKeyError extends Error {
  public readonly code = "missing-api-key";

  constructor(message = "STIKSOUND_TENOR_KEY environment variable is required for Tenor GIF search.") {
    super(message);
    this.name = "MissingGifApiKeyError";
  }
}

export function validateTenorHostUrl(rawUrl: string, allowedHosts: readonly string[]): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new StikSoundError("url-rejected", "Invalid Tenor URL.");
  }
  if (parsed.protocol !== "https:") {
    throw new StikSoundError("url-rejected", "Tenor URL must use HTTPS.");
  }
  if (parsed.username || parsed.password) {
    throw new StikSoundError("url-rejected", "Credentials in URL are not allowed.");
  }
  if (parsed.port && parsed.port !== "443") {
    throw new StikSoundError("url-rejected", "Non-standard ports are not allowed.");
  }
  const host = parsed.hostname.toLowerCase();
  if (!allowedHosts.includes(host)) {
    throw new StikSoundError("url-rejected", `Host "${host}" is not in the Tenor allowlist.`);
  }
  return parsed;
}

interface TenorMediaFormat {
  url?: string;
  size?: number;
}

interface TenorResultItem {
  id?: string;
  title?: string;
  content_description?: string;
  itemurl?: string;
  url?: string;
  media_formats?: {
    gif?: TenorMediaFormat;
    mediumgif?: TenorMediaFormat;
    tinygif?: TenorMediaFormat;
  };
}

interface TenorSearchResponse {
  results?: TenorResultItem[];
}

export interface TenorGifProviderOptions {
  getApiKey?: () => string | undefined;
}

export class TenorGifProvider implements GifCatalogProvider {
  public readonly id = "tenor";

  constructor(
    private readonly fetchFn: FetchLike = globalThis.fetch,
    private readonly options: TenorGifProviderOptions = {}
  ) {}

  public async search(options: GifSearchOptions): Promise<GifCatalogCandidate[]> {
    const apiKey = (this.options.getApiKey?.() ?? process.env.STIKSOUND_TENOR_KEY)?.trim();
    if (!apiKey) {
      throw new MissingGifApiKeyError();
    }

    const query = options.query?.trim() ?? "";
    const random = Boolean(options.random);
    const limit = Math.max(1, Math.min(10, Math.floor(options.limit ?? 5)));

    if (!query && !random) {
      throw new StikSoundError("url-rejected", "Pass a search query or random: true.");
    }

    const endpoint = query ? "https://tenor.googleapis.com/v2/search" : "https://tenor.googleapis.com/v2/featured";
    const url = new URL(endpoint);
    url.searchParams.set("key", apiKey);
    url.searchParams.set("limit", String(limit));
    url.searchParams.set("media_filter", "gif,mediumgif");
    url.searchParams.set("contentfilter", "medium");
    if (query) {
      url.searchParams.set("q", query);
    }
    if (random) {
      url.searchParams.set("random", "true");
    }

    const bytes = await this.fetchLimitedBytes(url.toString(), [TENOR_API_HOST], 2 * 1024 * 1024);
    let parsed: TenorSearchResponse;
    try {
      parsed = JSON.parse(new TextDecoder().decode(bytes)) as TenorSearchResponse;
    } catch {
      throw new StikSoundError("remote-unavailable", "Tenor returned invalid JSON.");
    }

    const out: GifCatalogCandidate[] = [];
    for (const item of parsed.results ?? []) {
      const mediaUrl = item.media_formats?.gif?.url ?? item.media_formats?.mediumgif?.url;
      if (!mediaUrl) continue;
      // Only expose candidates whose media URL sits on pinned Tenor CDN hosts.
      try {
        validateTenorHostUrl(mediaUrl, ALLOWED_TENOR_CDN_HOSTS);
      } catch {
        continue;
      }
      const title = (item.content_description || item.title || query || "GIF").trim();
      const sourcePage = (item.itemurl || item.url || "https://tenor.com").trim();
      out.push({
        id: String(item.id ?? out.length + 1),
        title,
        source_page: sourcePage,
        media_url: mediaUrl
      });
    }
    return out;
  }

  public async download(mediaUrl: string): Promise<Uint8Array> {
    return this.fetchLimitedBytes(mediaUrl, ALLOWED_TENOR_CDN_HOSTS, LIMITS.MAX_IMAGE_BYTES);
  }

  private async fetchLimitedBytes(
    targetUrl: string,
    allowedHosts: readonly string[],
    maxBytes: number
  ): Promise<Uint8Array> {
    let currentUrl = validateTenorHostUrl(targetUrl, allowedHosts).toString();

    for (let redirectCount = 0; redirectCount <= LIMITS.MAX_REDIRECTS; redirectCount++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), LIMITS.FETCH_TIMEOUT_MS);
      let response: Response;
      try {
        response = await this.fetchFn(currentUrl, {
          method: "GET",
          redirect: "manual",
          credentials: "omit",
          signal: controller.signal
        });
      } catch (err) {
        clearTimeout(timer);
        if (err instanceof StikSoundError) throw err;
        throw new StikSoundError("remote-unavailable", "Network error or timeout while contacting Tenor.");
      }
      clearTimeout(timer);

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location || redirectCount === LIMITS.MAX_REDIRECTS) {
          throw new StikSoundError("url-rejected", "Too many redirects or missing Location header.");
        }
        const resolvedRedirect = new URL(location, currentUrl).toString();
        currentUrl = validateTenorHostUrl(resolvedRedirect, allowedHosts).toString();
        continue;
      }

      if (response.status === 413) {
        throw new StikSoundError("file-too-large", `Remote response exceeds ${maxBytes} bytes.`);
      }
      if (response.status === 403 || response.status === 401) {
        throw new StikSoundError("remote-unavailable", `Tenor rejected the request (HTTP ${response.status}).`);
      }
      if (!response.ok) {
        throw new StikSoundError("remote-unavailable", `HTTP ${response.status} from Tenor.`);
      }

      const contentLengthHeader = response.headers.get("content-length");
      if (contentLengthHeader) {
        const len = Number(contentLengthHeader);
        if (Number.isFinite(len) && len > maxBytes) {
          throw new StikSoundError("file-too-large", `Remote response exceeds ${maxBytes} bytes.`);
        }
      }

      if (!response.body) {
        const arr = new Uint8Array(await response.arrayBuffer());
        if (arr.byteLength > maxBytes) {
          throw new StikSoundError("file-too-large", `Remote body exceeds ${maxBytes} bytes.`);
        }
        return arr;
      }

      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel();
            throw new StikSoundError("file-too-large", `Remote stream exceeded ${maxBytes} bytes.`);
          }
          chunks.push(value);
        }
      }

      const out = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        out.set(c, offset);
        offset += c.byteLength;
      }
      return out;
    }

    throw new StikSoundError("url-rejected", "Redirect limit exceeded.");
  }
}
