import { HyperClient } from "hyperttp";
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
export declare class HttpClient {
    private readonly fetchText?;
    private readonly client;
    private readonly ownsClient;
    private readonly usesInternalFetch;
    private closed;
    constructor(client?: HyperClient, fetchText?: typeof globalThis.fetch | undefined);
    /**
     * @ru Закрывает внутренний HTTP-клиент; переданный клиент остаётся во владении вызывающей стороны.
     * @en Closes an internally owned HTTP client; an injected client remains caller-owned.
     */
    close(): Promise<void>;
    getText(req: HttpRequest): Promise<string>;
    getTextResponse(req: HttpRequest): Promise<HttpTextResponse>;
    private asText;
    getJson<T>(req: HttpRequest): Promise<T>;
    private isNodeRuntime;
    private getNodeTextResponse;
    private requestHeaders;
}
//# sourceMappingURL=http.d.ts.map