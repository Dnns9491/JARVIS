export type TavilyErrorCode =
  | "missing_api_key"
  | "unauthorized"
  | "rate_limited"
  | "bad_request"
  | "timeout"
  | "upstream_error"
  | "network_error";

export class TavilyApiError extends Error {
  readonly code: TavilyErrorCode;
  readonly status?: number;

  constructor(code: TavilyErrorCode, message: string, options?: { status?: number }) {
    super(message);
    this.name = "TavilyApiError";
    this.code = code;
    this.status = options?.status;
  }
}

export type TavilyTopic = "general" | "news";
export type TavilyTimeRange = "day" | "week" | "month" | "year";

export interface TavilySearchParams {
  query: string;
  topic?: TavilyTopic;
  searchDepth?: "basic" | "advanced";
  maxResults?: number;
  timeRange?: TavilyTimeRange;
}

export interface TavilySearchResultItem {
  title: string;
  url: string;
  content: string;
  score?: number;
  published_date?: string;
}

export interface TavilySearchResponse {
  query: string;
  results: TavilySearchResultItem[];
  response_time?: number;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export interface TavilyClientOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/**
 * Lightweight HTTP client for the Tavily Search API (`POST /search`).
 * Uses `search_depth: "basic"` by default for low latency and minimal credit consumption.
 */
export class TavilyClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly cache = new Map<string, CacheEntry<TavilySearchResponse>>();

  constructor(options: TavilyClientOptions) {
    this.apiKey = options.apiKey.trim();
    this.baseUrl = (options.baseUrl ?? "https://api.tavily.com").replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 8_000;
  }

  isConfigured(): boolean {
    return this.apiKey.length > 0;
  }

  async search(params: TavilySearchParams): Promise<TavilySearchResponse> {
    if (!this.apiKey) {
      throw new TavilyApiError(
        "missing_api_key",
        "TAVILY_API_KEY is not configured on the backend server."
      );
    }

    const query = params.query.trim();
    if (!query) {
      throw new TavilyApiError("bad_request", "Search query must not be empty.");
    }

    const topic: TavilyTopic = params.topic ?? "general";
    const searchDepth = params.searchDepth ?? "basic";
    const maxResults = Math.min(Math.max(params.maxResults ?? 5, 1), 8);
    const timeRange = params.timeRange;

    const cacheKey = JSON.stringify({ query: query.toLowerCase(), topic, searchDepth, maxResults, timeRange });
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const body: Record<string, unknown> = {
      query,
      topic,
      search_depth: searchDepth,
      max_results: maxResults,
      include_answer: false,
      include_raw_content: false,
    };
    if (timeRange) {
      body.time_range = timeRange;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(`${this.baseUrl}/search`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new TavilyApiError(
            "unauthorized",
            "Tavily rejected the API key. Check TAVILY_API_KEY in your .env file.",
            { status: response.status }
          );
        }
        if (response.status === 429) {
          throw new TavilyApiError(
            "rate_limited",
            "Tavily rate limit or monthly credit quota reached. Please try again shortly.",
            { status: 429 }
          );
        }
        if (response.status === 400 || response.status === 422) {
          throw new TavilyApiError(
            "bad_request",
            `Tavily rejected the search parameters (HTTP ${response.status}).`,
            { status: response.status }
          );
        }
        throw new TavilyApiError(
          "upstream_error",
          `Tavily search service returned HTTP ${response.status}.`,
          { status: response.status }
        );
      }

      const data = (await response.json()) as TavilySearchResponse;
      const normalised: TavilySearchResponse = {
        query: data.query ?? query,
        results: Array.isArray(data.results) ? data.results : [],
        response_time: data.response_time,
      };

      // Short TTL cache: 45s for breaking news, 90s for general web queries
      const ttlMs = topic === "news" ? 45_000 : 90_000;
      this.cache.set(cacheKey, { value: normalised, expiresAt: Date.now() + ttlMs });

      return normalised;
    } catch (err) {
      if (err instanceof TavilyApiError) {
        throw err;
      }
      if (err instanceof Error && err.name === "AbortError") {
        throw new TavilyApiError(
          "timeout",
          `Tavily search timed out after ${this.timeoutMs}ms.`
        );
      }
      throw new TavilyApiError(
        "network_error",
        err instanceof Error ? err.message : "Network error contacting Tavily."
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
