export type FinnhubErrorCode =
  | "missing_api_key"
  | "unauthorized"
  | "subscription_restricted"
  | "rate_limited"
  | "invalid_symbol"
  | "upstream_error"
  | "network_error";

export class FinnhubApiError extends Error {
  readonly code: FinnhubErrorCode;
  readonly status?: number;
  readonly retryAfterSeconds?: number;

  constructor(
    code: FinnhubErrorCode,
    message: string,
    options?: { status?: number; retryAfterSeconds?: number }
  ) {
    super(message);
    this.name = "FinnhubApiError";
    this.code = code;
    this.status = options?.status;
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

export interface FinnhubQuote {
  /** Current price */
  c: number;
  /** Change */
  d: number | null;
  /** Percent change */
  dp: number | null;
  /** High price of the day */
  h: number;
  /** Low price of the day */
  l: number;
  /** Open price of the day */
  o: number;
  /** Previous close price */
  pc: number;
  /** UNIX timestamp in seconds */
  t: number;
}

export interface FinnhubNewsItem {
  category: string;
  datetime: number;
  headline: string;
  id: number;
  image?: string;
  related?: string;
  source: string;
  summary: string;
  url: string;
}

export interface FinnhubEarningsEntry {
  date: string;
  epsActual: number | null;
  epsEstimate: number | null;
  hour: string;
  quarter: number | null;
  revenueActual: number | null;
  revenueEstimate: number | null;
  symbol: string;
  year: number | null;
}

export interface FinnhubEarningsResponse {
  earningsCalendar: FinnhubEarningsEntry[];
}

export interface FinnhubSymbolMatch {
  description: string;
  displaySymbol: string;
  symbol: string;
  type: string;
}

export interface FinnhubSearchResponse {
  count: number;
  result: FinnhubSymbolMatch[];
}

export interface FinnhubBasicFinancials {
  symbol: string;
  metricType: string;
  metric: Record<string, number | string | null>;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export interface FinnhubClientOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxRequestsPerMinute?: number;
}

export class FinnhubClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly maxRequestsPerMinute: number;
  private readonly cache = new Map<string, CacheEntry<unknown>>();
  private readonly requestTimestamps: number[] = [];

  constructor(options: FinnhubClientOptions) {
    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl ?? "https://finnhub.io/api/v1").replace(/\/$/, "");
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? 8000;
    this.maxRequestsPerMinute = options.maxRequestsPerMinute ?? 55; // Safe margin under free-tier 60/min
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  private assertRateBudget(): void {
    const now = Date.now();
    const cutoff = now - 60_000;
    while (this.requestTimestamps.length > 0 && this.requestTimestamps[0] < cutoff) {
      this.requestTimestamps.shift();
    }
    if (this.requestTimestamps.length >= this.maxRequestsPerMinute) {
      const oldest = this.requestTimestamps[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000));
      throw new FinnhubApiError(
        "rate_limited",
        `Local Finnhub rate-limit guard reached (${this.maxRequestsPerMinute} requests/min). Retry in ~${retryAfterSeconds}s.`,
        { status: 429, retryAfterSeconds }
      );
    }
    this.requestTimestamps.push(now);
  }

  private async request<T>(
    path: string,
    params: Record<string, string>,
    cacheTtlMs: number
  ): Promise<T> {
    if (!this.apiKey) {
      throw new FinnhubApiError(
        "missing_api_key",
        "FINNHUB_API_KEY is not configured on the backend server."
      );
    }

    const search = new URLSearchParams(params).toString();
    const cacheKey = `${path}?${search}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value as T;
    }

    this.assertRateBudget();

    const url = `${this.baseUrl}${path}${search ? `?${search}` : ""}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await this.fetchImpl(url, {
        method: "GET",
        headers: {
          "X-Finnhub-Token": this.apiKey,
          Accept: "application/json",
        },
        signal: controller.signal,
      });

      if (res.status === 401) {
        throw new FinnhubApiError(
          "unauthorized",
          "Finnhub rejected the API key (401 Unauthorized). Check FINNHUB_API_KEY in .env.",
          { status: 401 }
        );
      }

      if (res.status === 403) {
        throw new FinnhubApiError(
          "subscription_restricted",
          `Finnhub endpoint "${path}" is not available under your current Finnhub subscription plan (403 Forbidden).`,
          { status: 403 }
        );
      }

      if (res.status === 429) {
        const retryHeader = res.headers.get("retry-after");
        const retryAfterSeconds = retryHeader ? Number.parseInt(retryHeader, 10) : 30;
        throw new FinnhubApiError(
          "rate_limited",
          "Finnhub API rate limit exceeded (429 Too Many Requests). Please wait a moment and try again.",
          {
            status: 429,
            retryAfterSeconds: Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : 30,
          }
        );
      }

      if (!res.ok) {
        throw new FinnhubApiError(
          "upstream_error",
          `Finnhub returned HTTP ${res.status} for ${path}.`,
          { status: res.status }
        );
      }

      const data = (await res.json()) as T;
      this.cache.set(cacheKey, { value: data, expiresAt: Date.now() + cacheTtlMs });
      return data;
    } catch (err) {
      if (err instanceof FinnhubApiError) {
        throw err;
      }
      if (err instanceof Error && err.name === "AbortError") {
        throw new FinnhubApiError(
          "network_error",
          `Finnhub request to ${path} timed out after ${this.timeoutMs}ms.`
        );
      }
      throw new FinnhubApiError(
        "network_error",
        `Unable to reach Finnhub (${err instanceof Error ? err.message : "network error"}).`
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async getQuote(symbol: string): Promise<FinnhubQuote> {
    const clean = symbol.trim().toUpperCase();
    if (!/^[A-Z0-9.-]{1,12}$/.test(clean)) {
      throw new FinnhubApiError(
        "invalid_symbol",
        `Invalid ticker symbol "${symbol}". Provide a valid exchange ticker such as NVDA or AAPL.`
      );
    }
    return this.request<FinnhubQuote>("/quote", { symbol: clean }, 30_000);
  }

  async getCompanyNews(
    symbol: string,
    fromDate: string,
    toDate: string
  ): Promise<FinnhubNewsItem[]> {
    const clean = symbol.trim().toUpperCase();
    if (!/^[A-Z0-9.-]{1,12}$/.test(clean)) {
      throw new FinnhubApiError(
        "invalid_symbol",
        `Invalid ticker symbol "${symbol}".`
      );
    }
    return this.request<FinnhubNewsItem[]>(
      "/company-news",
      { symbol: clean, from: fromDate, to: toDate },
      120_000
    );
  }

  async getMarketNews(category = "general"): Promise<FinnhubNewsItem[]> {
    return this.request<FinnhubNewsItem[]>("/news", { category }, 120_000);
  }

  async getEarningsCalendar(
    fromDate: string,
    toDate: string,
    symbol?: string
  ): Promise<FinnhubEarningsResponse> {
    const params: Record<string, string> = { from: fromDate, to: toDate };
    if (symbol && symbol.trim()) {
      params.symbol = symbol.trim().toUpperCase();
    }
    return this.request<FinnhubEarningsResponse>(
      "/calendar/earnings",
      params,
      180_000
    );
  }

  async searchSymbol(query: string): Promise<FinnhubSearchResponse> {
    const clean = query.trim();
    if (!clean) {
      throw new FinnhubApiError(
        "invalid_symbol",
        "Provide a company name or ticker symbol to search."
      );
    }
    // Cache successful symbol lookups for 1 hour to minimise Finnhub API usage
    return this.request<FinnhubSearchResponse>("/search", { q: clean }, 3_600_000);
  }

  async getBasicFinancials(symbol: string): Promise<FinnhubBasicFinancials> {
    const clean = symbol.trim().toUpperCase();
    if (!/^[A-Z0-9.-]{1,12}$/.test(clean)) {
      throw new FinnhubApiError(
        "invalid_symbol",
        `Invalid ticker symbol "${symbol}".`
      );
    }
    return this.request<FinnhubBasicFinancials>(
      "/stock/metric",
      { symbol: clean, metric: "all" },
      300_000
    );
  }

  clearCache(): void {
    this.cache.clear();
  }
}
