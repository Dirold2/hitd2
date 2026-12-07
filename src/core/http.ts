import { HyperClient } from "hyperttp";
import { DEFAULT_HTTP_CONFIG } from "./config.js";

export interface HttpRequest {
  url: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export interface HttpTextResponse {
  data: string;
  ok: boolean;
  status: number;
}

export class HttpClient {
  private readonly client: HyperClient;
  private readonly ownsClient: boolean;
  private readonly usesInternalFetch: boolean;
  private closed = false;

  constructor(
    client?: HyperClient,
    private readonly fetchText?: typeof globalThis.fetch,
  ) {
    this.client = client ?? new HyperClient(DEFAULT_HTTP_CONFIG);
    this.ownsClient = !client;
    this.usesInternalFetch = !client && !fetchText;
    if (this.usesInternalFetch) this.fetchText = (...args) => globalThis.fetch(...args);
  }

  /**
   * @ru Закрывает внутренний HTTP-клиент; переданный клиент остаётся во владении вызывающей стороны.
   * @en Closes an internally owned HTTP client; an injected client remains caller-owned.
   */
  async close(): Promise<void> {
    if (this.closed || !this.ownsClient) return;
    this.closed = true;
    await this.client.destroy(true);
  }

  async getText(req: HttpRequest): Promise<string> {
    return this.client
      .request(req.url)
      .get()
      .headers(this.requestHeaders(req.headers))
      .text()
      .send<string>();
  }

  async getTextResponse(req: HttpRequest): Promise<HttpTextResponse> {
    req.signal?.throwIfAborted();
    // Deadline-bound search requests bypass transport plugins/retries, keeping
    // cancellation active through consumption of the response body. Native
    // Node requests use non-persistent agents because hyperttp's fallback
    // FetchTransport cannot close the keep-alive sockets it creates.
    if (this.usesInternalFetch && this.isNodeRuntime()) {
      return this.getNodeTextResponse(req);
    }
    if (req.signal && this.fetchText) {
      const response = await this.fetchText(req.url, {
        headers: this.requestHeaders(req.headers),
        signal: req.signal,
        redirect: "error",
      });
      return { data: await response.text(), ok: response.ok, status: response.status };
    }
    const response = await this.client.rest.get<unknown>(req.url, {
      headers: this.requestHeaders(req.headers),
      signal: req.signal,
    });
    req.signal?.throwIfAborted();

    const rawBody = (response.raw as { body?: unknown } | undefined)?.body;

    return {
      data: this.asText(rawBody ?? response.data),
      ok: response.ok,
      status: response.status,
    };
  }

  private asText(data: unknown): string {
    if (typeof data === "string") return data;

    if (data instanceof Uint8Array) {
      return new TextDecoder().decode(data);
    }

    if (data instanceof ArrayBuffer) {
      return new TextDecoder().decode(new Uint8Array(data));
    }

    if (ArrayBuffer.isView(data)) {
      return new TextDecoder().decode(
        new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
      );
    }

    return String(data ?? "");
  }

  async getJson<T>(req: HttpRequest): Promise<T> {
    return this.client
      .request(req.url)
      .get()
      .headers(this.requestHeaders(req.headers))
      .json()
      .send<T>();
  }

  private isNodeRuntime(): boolean {
    return (
      typeof process !== "undefined" &&
      Boolean(process.versions?.node) &&
      !process.versions?.bun
    );
  }

  private async getNodeTextResponse(
    req: HttpRequest,
    redirects = 0,
  ): Promise<HttpTextResponse> {
    const url = new URL(req.url);
    const transport = url.protocol === "https:" ? await import("node:https") : await import("node:http");
    const headers = req.headers;

    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (callback: () => void) => {
        if (settled) return;
        settled = true;
        req.signal?.removeEventListener("abort", onAbort);
        callback();
      };
      const onAbort = () => {
        request.destroy(new Error("The operation was aborted"));
      };
      const request = transport.request(url, {
        method: "GET",
        headers,
        agent: false,
        signal: req.signal,
      }, (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => finish(() => {
          const status = response.statusCode ?? 0;
          const location = response.headers.location;
          if (location && status >= 300 && status < 400) {
            if (redirects >= 5) {
              reject(new Error(`Too many redirects for ${url.href}`));
              return;
            }
            void this.getNodeTextResponse(
              { ...req, url: new URL(location, url).href },
              redirects + 1,
            ).then(resolve, reject);
            return;
          }

          resolve({
            data: Buffer.concat(chunks).toString("utf8"),
            ok: status >= 200 && status < 300,
            status,
          });
        }));
        response.on("error", (error) => finish(() => reject(error)));
      });
      request.on("error", (error) => finish(() => reject(error)));
      req.signal?.addEventListener("abort", onAbort, { once: true });
      request.end();
    });
  }

  private requestHeaders(headers?: Record<string, string>): Record<string, string> {
    return { ...headers };
  }
}
