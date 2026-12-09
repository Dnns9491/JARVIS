import { describe, expect, it, vi } from "vitest";
import { FinnhubClient } from "../server/services/finnhub.js";
import {
  classifyQuoteFreshness,
  FinancialToolsService,
} from "../server/services/financialTools.js";

function mockJsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

describe("classifyQuoteFreshness", () => {
  it("classifies recent quotes within 5 minutes as live", () => {
    const nowMs = 1_700_000_000_000;
    const quoteTs = Math.floor(nowMs / 1000) - 45;
    expect(classifyQuoteFreshness(quoteTs, nowMs).freshness).toBe("live");
  });

  it("classifies quotes older than 5 minutes but under 24 hours as delayed", () => {
    const nowMs = 1_700_000_000_000;
    const quoteTs = Math.floor(nowMs / 1000) - 3600;
    expect(classifyQuoteFreshness(quoteTs, nowMs).freshness).toBe("delayed");
  });

  it("classifies quotes older than 24 hours as historical", () => {
    const nowMs = 1_700_000_000_000;
    const quoteTs = Math.floor(nowMs / 1000) - 200_000;
    expect(classifyQuoteFreshness(quoteTs, nowMs).freshness).toBe("historical");
  });
});

describe("FinancialToolsService", () => {
  it("returns structured stock quote with source, freshness, and London timestamp", async () => {
    const nowSec = Math.floor(Date.now() / 1000) - 10;
    const fetchMock = vi.fn(async () =>
      mockJsonResponse({ c: 135.42, d: 4.12, dp: 3.14, h: 136.5, l: 131.0, o: 132.0, pc: 131.3, t: nowSec })
    );
    const client = new FinnhubClient({ apiKey: "test-key", fetchImpl: fetchMock as unknown as typeof fetch });
    const service = new FinancialToolsService(client, ["NVDA", "AVGO"]);

    const res = await service.getStockQuote("nvda");
    expect(res.ok).toBe(true);
    expect(res.source).toContain("Finnhub");
    expect(res.dataFreshness).toBe("live");
    expect(res.data?.symbol).toBe("NVDA");
    expect(res.data?.currentPrice).toBe(135.42);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Second call within TTL uses cache
    const cachedRes = await service.getStockQuote("NVDA");
    expect(cachedRes.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("never fabricates data when Finnhub returns 403 subscription restriction", async () => {
    const fetchMock = vi.fn(async () => mockJsonResponse({ error: "Access denied" }, 403));
    const client = new FinnhubClient({ apiKey: "test-key", fetchImpl: fetchMock as unknown as typeof fetch });
    const service = new FinancialToolsService(client, ["NVDA"]);

    const res = await service.getEarningsCalendar("2026-12-09");
    expect(res.ok).toBe(false);
    expect(res.dataFreshness).toBe("unavailable");
    expect(res.error?.code).toBe("subscription_restricted");
    expect(res.error?.limitationNote).toContain("subscription tier");
  });

  it("handles 429 rate limit errors gracefully", async () => {
    const fetchMock = vi.fn(async () =>
      mockJsonResponse({ error: "Rate limit" }, 429, { "retry-after": "15" })
    );
    const client = new FinnhubClient({ apiKey: "test-key", fetchImpl: fetchMock as unknown as typeof fetch });
    const service = new FinancialToolsService(client, ["NVDA"]);

    const res = await service.getMarketNews();
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("rate_limited");
  });

  it("sorts watchlist movers by absolute percent change and includes scope disclaimer", async () => {
    const nowSec = Math.floor(Date.now() / 1000) - 30;
    const quotes: Record<string, unknown> = {
      NVDA: { c: 140, d: 2, dp: 1.45, h: 141, l: 138, o: 139, pc: 138, t: nowSec },
      AVGO: { c: 170, d: -11, dp: -6.08, h: 181, l: 169, o: 180, pc: 181, t: nowSec },
      AMD: { c: 155, d: 5, dp: 3.33, h: 156, l: 150, o: 151, pc: 150, t: nowSec },
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const sym = url.searchParams.get("symbol") ?? "";
      return mockJsonResponse(quotes[sym] ?? { c: 0, d: null, dp: null, h: 0, l: 0, o: 0, pc: 0, t: 0 });
    });

    const client = new FinnhubClient({ apiKey: "test-key", fetchImpl: fetchMock as unknown as typeof fetch });
    const service = new FinancialToolsService(client, ["NVDA", "AVGO", "AMD"]);

    const res = await service.getMarketMovers();
    expect(res.ok).toBe(true);
    expect(res.data?.scope).toBe("configured_watchlist");
    expect(res.data?.scopeDisclaimer).toContain("NOT the entire stock market");
    expect(res.data?.movers.map((m) => m.symbol)).toEqual(["AVGO", "AMD", "NVDA"]);
  });

  it("returns symbol_not_found when Finnhub returns zeroed quote", async () => {
    const fetchMock = vi.fn(async () =>
      mockJsonResponse({ c: 0, d: null, dp: null, h: 0, l: 0, o: 0, pc: 0, t: 0 })
    );
    const client = new FinnhubClient({ apiKey: "test-key", fetchImpl: fetchMock as unknown as typeof fetch });
    const service = new FinancialToolsService(client, ["NVDA"]);

    const res = await service.getStockQuote("ZZZZZ");
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("symbol_not_found");
  });

  it("handles missing API key cleanly", async () => {
    const client = new FinnhubClient({ apiKey: "" });
    const service = new FinancialToolsService(client, ["NVDA"]);

    const res = await service.getStockQuote("NVDA");
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("missing_api_key");
  });

  it("dynamically searches and resolves stocks outside the watchlist via Finnhub /search with caching", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/search")) {
        return mockJsonResponse({
          count: 2,
          result: [
            {
              description: "CROWDSTRIKE HOLDINGS INC - A",
              displaySymbol: "CRWD.DE",
              symbol: "CRWD.DE",
              type: "Common Stock",
            },
            {
              description: "CROWDSTRIKE HOLDINGS INC - A",
              displaySymbol: "CRWD",
              symbol: "CRWD",
              type: "Common Stock",
            },
          ],
        });
      }
      return mockJsonResponse({});
    });

    const client = new FinnhubClient({ apiKey: "test-key", fetchImpl: fetchMock as unknown as typeof fetch });
    const service = new FinancialToolsService(client, ["NVDA"]);

    const res = await service.searchStock("CrowdStrike");
    expect(res.ok).toBe(true);
    expect(res.data?.bestMatch?.symbol).toBe("CRWD");
    expect(res.data?.bestMatch?.isPrimaryUsListing).toBe(true);
    expect(res.data?.ambiguous).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Second lookup uses 1-hour cache
    const res2 = await service.searchStock("CrowdStrike");
    expect(res2.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("resolves a non-watchlist company name directly inside getStockQuote and getStockFundamentals", async () => {
    const nowSec = Math.floor(Date.now() / 1000) - 20;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/search")) {
        return mockJsonResponse({
          count: 1,
          result: [
            {
              description: "SANDISK CORP",
              displaySymbol: "SNDK",
              symbol: "SNDK",
              type: "Common Stock",
            },
          ],
        });
      }
      if (url.pathname.endsWith("/quote")) {
        expect(url.searchParams.get("symbol")).toBe("SNDK");
        return mockJsonResponse({ c: 48.25, d: 1.75, dp: 3.76, h: 49.0, l: 46.5, o: 46.8, pc: 46.5, t: nowSec });
      }
      if (url.pathname.endsWith("/stock/metric")) {
        expect(url.searchParams.get("symbol")).toBe("SNDK");
        return mockJsonResponse({
          symbol: "SNDK",
          metricType: "all",
          metric: { marketCapitalization: 7200, peTTM: 18.4, "52WeekHigh": 55.0, "52WeekLow": 31.2 },
        });
      }
      return mockJsonResponse({});
    });

    const client = new FinnhubClient({ apiKey: "test-key", fetchImpl: fetchMock as unknown as typeof fetch });
    const service = new FinancialToolsService(client, ["NVDA"]);

    const quote = await service.getStockQuote("Sandisk Corp");
    expect(quote.ok).toBe(true);
    expect(quote.data?.symbol).toBe("SNDK");
    expect(quote.data?.currentPrice).toBe(48.25);

    const fundamentals = await service.getStockFundamentals("Sandisk Corp");
    expect(fundamentals.ok).toBe(true);
    expect(fundamentals.data?.symbol).toBe("SNDK");
    expect(fundamentals.data?.peRatioTtm).toBe(18.4);
  });
});
