import { HyperClient, Request } from "hyperttp";
import { CacheManager } from "hcacher";
import { parseHtml, type HtmlElement } from "./html.js";
import { DEFAULT_HTTP_CONFIG } from "./config.js";
import { TrackNotFoundError } from "./errors.js";
import { HttpClient } from "./http.js";
import { isSupportedPageUrl, getSearchHosts, trackPagePath } from "./hosts.js";
import { normalizeText, normalizeTrackId } from "./normalize.js";

export interface HostCacheState {
  value: string | null;
  expiresAt: number;
}

export class Retry {
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly pageCache = new Map<string, string>();
  private readonly missingTrackCache = new CacheManager<true>(500, 3 * 60_000);
  private readonly http: HttpClient;
  private sessionCookie?: string;

  private hostPromise: Promise<string> | null = null;
  private hostCache: HostCacheState = { value: null, expiresAt: 0 };

  constructor(options?: { httpClient?: HyperClient; sessionCookie?: string }) {
    this.http = new HttpClient(options?.httpClient);
    this.sessionCookie = options?.sessionCookie;
  }

  setSessionCookie(cookie: string) {
    this.sessionCookie = cookie;
  }

  /**
   * @ru Закрывает внутренний HTTP-клиент Retry.
   * @en Closes the HTTP client owned by Retry.
   */
  async close(): Promise<void> {
    await this.http.close();
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async withRetry<T>(
    fn: () => Promise<T>,
    options: {
      attempts?: number;
      baseDelayMs?: number;
      maxDelayMs?: number;
      retryOn?: (error: unknown) => boolean;
    } = {},
  ): Promise<T> {
    const attempts = options.attempts ?? 3;
    const baseDelayMs = options.baseDelayMs ?? 300;
    const maxDelayMs = options.maxDelayMs ?? 3000;
    const retryOn = options.retryOn ?? (() => true);

    let lastError: unknown;

    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        return await fn();
      } catch (error) {
        lastError = error;

        if (attempt >= attempts || !retryOn(error)) {
          throw error;
        }

        const jitter = Math.floor(Math.random() * 150);
        const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1) + jitter);
        await this.sleep(delay);
      }
    }

    throw lastError;
  }

  asText(value: unknown): string {
    return typeof value === "string" ? value : String(value ?? "");
  }

  normalizeText(value?: string | null): string {
    return normalizeText(value);
  }

  parseDuration(durationStr: string): number {
    if (!durationStr) return 0;

    const match = durationStr.match(/(\d+):(\d+)/);
    if (match) {
      return parseInt(match[1]!, 10) * 60 + parseInt(match[2]!, 10);
    }

    return parseInt(durationStr, 10) || 0;
  }

  parseOgTitle(ogTitle: string): { title: string; artist: string } {
    const cleaned = normalizeText(ogTitle)
      .replace(/\s*-\s*скачать.*$/i, "")
      .replace(/\s*-\s*download.*$/i, "")
      .trim();

    if (!cleaned) return { title: "Unknown", artist: "Unknown" };

    const parenMatch = cleaned.match(/^(.+?)\s*\((.+?)\)$/);
    if (parenMatch) {
      return {
        title: normalizeText(parenMatch[1]),
        artist: normalizeText(parenMatch[2]),
      };
    }

    const dashParts = cleaned
      .split(" - ")
      .map((part) => normalizeText(part))
      .filter(Boolean);

    if (dashParts.length >= 2) {
      return {
        artist: dashParts[0]!,
        title: dashParts.slice(1).join(" - "),
      };
    }

    return { title: cleaned, artist: "Unknown" };
  }

  extractDuration(root: HtmlElement): number {
    const candidates = [
      root.querySelector("span.shrink-0")?.textContent,
      root.querySelector(".track__fulltime")?.textContent,
      root.querySelector("[class*=duration]")?.textContent,
      root.querySelector("time")?.textContent,
      root.querySelector(".section span.text-gray")?.textContent,
    ];

    for (const candidate of candidates) {
      if (!candidate) continue;
      const parsed = this.parseDuration(candidate.trim());
      if (parsed > 0) return parsed;
    }

    return 0;
  }

  extractImage(host: string, root: HtmlElement): string {
    const ogImage =
      root.querySelector('meta[property="og:image"]')?.getAttribute("content")?.trim() || "";

    if (
      ogImage &&
      !ogImage.includes("default") &&
      !ogImage.includes("android-chrome") &&
      !ogImage.endsWith(".svg")
    ) {
      return ogImage.startsWith("http") ? ogImage : `https://${host}${ogImage}`;
    }

    const imgEl = root.querySelector(".section img[src*='cover'], .section img[src*='art'], img");

    if (imgEl) {
      const src = imgEl.getAttribute("src") || "";
      if (src) return src.startsWith("http") ? src : `https://${host}${src}`;
    }

    const rscImages = this.extractRscImage(root.innerHTML);
    if (rscImages) return rscImages;

    return "";
  }

  private extractRscImage(html: string): string | null {
    const imageUrls: string[] = [];
    const rscRegex = /self\.__next_f\.push\(\[1,"(.*?)"\]\)/gs;
    let match: RegExpExecArray | null;

    while ((match = rscRegex.exec(html)) !== null) {
      const payload = match[1]!
        .replace(/\\u003c/g, "<")
        .replace(/\\u003e/g, ">")
        .replace(/\\u0026/g, "&")
        .replace(/\\(["\\/bfnrt])/g, "$1")
        .replace(/\\"/g, '"');

      const urls = [...payload.matchAll(/"imageUrl":"(https?:\/\/[^"]+_large\.jpg)"/g)];

      for (const u of urls) {
        const url = u[1]!;
        if (!url.includes("radio") && !url.includes("default") && !url.includes("android-chrome")) {
          imageUrls.push(url);
        }
      }
    }

    if (imageUrls.length === 0) return null;

    const albumArt = imageUrls.find((u) => u.includes("/album/"));
    if (albumArt) return albumArt;

    const artistArt = imageUrls.find((u) => u.includes("/collection/"));
    if (artistArt) return artistArt;

    return imageUrls[0]!;
  }

  async dedupe<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(key);
    if (existing) return existing as Promise<T>;

    const promise = (async () => {
      try {
        return await fn();
      } finally {
        this.inflight.delete(key);
      }
    })();

    this.inflight.set(key, promise);
    return promise;
  }

  invalidateHost(): void {
    this.hostCache.value = null;
    this.hostCache.expiresAt = 0;
    this.pageCache.clear();
  }

  async probeHost(candidateHost: string): Promise<string | null> {
    try {
      const res = await fetch(`https://${candidateHost}/`, {
        redirect: "follow",
        signal: AbortSignal.timeout(DEFAULT_HTTP_CONFIG.timeout),
      });

      if (!res.ok) return null;
      const resolvedUrl = new URL(res.url);
      if (!isSupportedPageUrl(resolvedUrl)) return null;

      const html = await res.text();
      const root = parseHtml(html);

      const canonical =
        root.querySelector('link[rel="canonical"]')?.getAttribute("href") ||
        root.querySelector('meta[property="og:url"]')?.getAttribute("content") ||
        "";

      if (canonical) {
        try {
          const canonicalUrl = new URL(canonical, resolvedUrl);
          if (isSupportedPageUrl(canonicalUrl) && canonicalUrl.hostname === resolvedUrl.hostname) {
            return canonicalUrl.hostname;
          }
        } catch {
          // ignore
        }
      }

      return resolvedUrl.hostname;
    } catch {
      return null;
    }
  }

  async resolveHost(forceRefresh = false): Promise<string> {
    const now = Date.now();

    if (!forceRefresh && this.hostCache.value && this.hostCache.expiresAt > now) {
      return this.hostCache.value;
    }

    if (this.hostPromise && !forceRefresh) {
      return this.hostPromise;
    }

    this.hostPromise = (async (): Promise<string> => {
      const candidates = getSearchHosts();

      for (const candidate of candidates) {
        const host = await this.probeHost(candidate);

        if (host) {
          this.hostCache = {
            value: host,
            expiresAt: Date.now() + 30 * 60_000,
          };
          return host;
        }
      }

      throw new Error("No available Hitmo hosts found");
    })();

    try {
      return await this.hostPromise;
    } finally {
      this.hostPromise = null;
    }
  }

  async fetchTrackPage(
    trackId: string,
    preferredHost?: string,
  ): Promise<{ html: string; root: HtmlElement; host: string }> {
    const id = normalizeTrackId(trackId);
    const host = preferredHost ?? (await this.resolveHost());
    const cacheKey = `page:${host}:${id}`;

    if (this.missingTrackCache.get(cacheKey)) {
      throw new TrackNotFoundError(id, 404, host);
    }

    const cached = this.pageCache.get(cacheKey);
    if (cached) {
      return { html: cached, root: parseHtml(cached), host };
    }

    const req = new Request({
      scheme: "https",
      host,
      port: 443,
      path: trackPagePath(host, id),
      headers: {
        "User-Agent": DEFAULT_HTTP_CONFIG.userAgent,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        Referer: `https://${host}/`,
        ...(this.sessionCookie && { Cookie: `sid=${this.sessionCookie}` }),
      },
    });

    try {
      const response = await this.withRetry(
        async () => {
          const value = await this.http.getTextResponse(req);

          if (value.status === 429 || value.status >= 500) {
            throw new Error(`Track page request failed with HTTP ${value.status}`);
          }

          return value;
        },
        {
          attempts: 3,
          retryOn: (error) => this.isRetryableError(error),
        },
      );

      if (response.status === 404 || response.status === 410) {
        this.missingTrackCache.set(cacheKey, true);
        throw new TrackNotFoundError(id, response.status, host);
      }

      if (!response.ok) {
        throw new Error(`Failed to fetch track ${id}: HTTP ${response.status}`);
      }

      const html = this.asText(response.data);
      this.pageCache.set(cacheKey, html);
      return { html, root: parseHtml(html), host };
    } catch (error) {
      if (error instanceof TrackNotFoundError) throw error;
      this.invalidateHost();
      throw error;
    }
  }

  private isRetryableError(error: unknown): boolean {
    const status =
      typeof error === "object" && error !== null && "status" in error
        ? Number((error as { status?: unknown }).status)
        : 0;
    const message = String(
      typeof error === "object" && error !== null && "message" in error
        ? (error as { message?: unknown }).message
        : error,
    );

    return (
      status === 429 ||
      status >= 500 ||
      /timeout|ECONNRESET|429|5\d\d|network|ENOTFOUND|ETIMEDOUT/i.test(message)
    );
  }
}
