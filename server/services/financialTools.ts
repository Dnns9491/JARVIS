import { MARKET_INDEX_PROXIES } from "../config.js";
import {
  FinnhubApiError,
  FinnhubClient,
  FinnhubEarningsEntry,
  FinnhubNewsItem,
  FinnhubQuote,
  FinnhubSymbolMatch,
} from "./finnhub.js";

export type DataFreshness =
  | "live"
  | "delayed"
  | "historical"
  | "scheduled"
  | "unavailable";

export interface FinancialToolResult<T = unknown> {
  ok: boolean;
  tool: string;
  source: string;
  retrievedAtIso: string;
  retrievedAtLondon: string;
  dataFreshness: DataFreshness;
  freshnessNote: string;
  data?: T;
  error?: {
    code: string;
    message: string;
    limitationNote?: string;
  };
}

export interface FormattedQuote {
  symbol: string;
  currentPrice: number;
  change: number | null;
  percentChange: number | null;
  high: number;
  low: number;
  open: number;
  previousClose: number;
  quoteTimestampIso: string | null;
  quoteTimestampLondon: string | null;
  dataFreshness: DataFreshness;
}

export interface FormattedNewsItem {
  headline: string;
  source: string;
  publishedAtIso: string;
  publishedAtLondon: string;
  summary: string;
  url: string;
  related?: string;
}

export interface ResolvedStockCandidate {
  symbol: string;
  displaySymbol: string;
  description: string;
  type: string;
  exchange: string;
  isPrimaryUsListing: boolean;
}

export interface FormattedFundamentals {
  symbol: string;
  resolvedFromQuery?: string;
  marketCapMillions: number | null;
  peRatioTtm: number | null;
  epsTtm: number | null;
  week52High: number | null;
  week52Low: number | null;
  beta: number | null;
  dividendYieldPercent: number | null;
  revenueGrowthTtmYoy: number | null;
}

const EXCHANGE_SUFFIX_MAP: Record<string, string> = {
  L: "London Stock Exchange (LSE)",
  TO: "Toronto Stock Exchange (TSX)",
  DE: "Deutsche Börse (XETRA)",
  PA: "Euronext Paris",
  AS: "Euronext Amsterdam",
  SW: "SIX Swiss Exchange",
  HK: "Hong Kong Stock Exchange",
  T: "Tokyo Stock Exchange",
  AX: "Australian Securities Exchange (ASX)",
  NS: "National Stock Exchange of India",
  SS: "Shanghai Stock Exchange",
  SZ: "Shenzhen Stock Exchange",
  KS: "Korea Exchange",
  TW: "Taiwan Stock Exchange",
  MI: "Borsa Italiana",
  MC: "Bolsa de Madrid",
  ST: "Nasdaq Stockholm",
};

export function inferExchangeFromSymbol(symbol: string): {
  exchange: string;
  isPrimaryUsListing: boolean;
} {
  const dotIdx = symbol.lastIndexOf(".");
  if (dotIdx === -1) {
    return { exchange: "US Exchange (NYSE/NASDAQ)", isPrimaryUsListing: true };
  }
  const suffix = symbol.slice(dotIdx + 1).toUpperCase();
  // US share classes like BRK.B or BF.B are still US listings
  if (suffix.length === 1 && /^[AB]$/.test(suffix) && !symbol.endsWith(".L") && !symbol.endsWith(".T")) {
    return { exchange: "US Exchange (NYSE/NASDAQ)", isPrimaryUsListing: true };
  }
  return {
    exchange: EXCHANGE_SUFFIX_MAP[suffix] ?? `Non-US Exchange (.${suffix})`,
    isPrimaryUsListing: false,
  };
}

export function rankSymbolMatches(
  query: string,
  matches: FinnhubSymbolMatch[]
): {
  candidates: ResolvedStockCandidate[];
  bestMatch: ResolvedStockCandidate | null;
  ambiguous: boolean;
} {
  const qUpper = query.trim().toUpperCase();
  const qWords = qUpper.split(/\s+/).filter(Boolean);

  const scored = matches
    .filter((m) => m && m.symbol)
    .map((m) => {
      const sym = m.symbol.trim().toUpperCase();
      const desc = (m.description ?? "").trim().toUpperCase();
      const type = (m.type ?? "Unknown").trim();
      const { exchange, isPrimaryUsListing } = inferExchangeFromSymbol(sym);

      let score = 0;
      if (sym === qUpper) score += 120;
      else if (sym.startsWith(qUpper) && qUpper.length <= 5 && !qUpper.includes(" ")) score += 45;

      if (desc === qUpper) score += 100;
      else if (desc.startsWith(qUpper)) score += 65;
      else if (qWords.length > 0 && qWords.every((w) => desc.includes(w))) score += 45;

      if (isPrimaryUsListing) score += 35;

      const typeLower = type.toLowerCase();
      if (typeLower === "common stock" || typeLower === "adr") score += 30;
      else if (typeLower === "etp" || typeLower === "etf") score += 20;
      else if (typeLower.includes("warrant") || typeLower.includes("unit") || typeLower.includes("right")) {
        score -= 40;
      }

      return {
        score,
        candidate: {
          symbol: sym,
          displaySymbol: m.displaySymbol || sym,
          description: m.description || sym,
          type,
          exchange,
          isPrimaryUsListing,
        },
      };
    })
    .sort((a, b) => b.score - a.score);

  const candidates = scored.slice(0, 8).map((s) => s.candidate);
  const bestMatch = candidates[0] ?? null;

  // Consider ambiguous only when two genuinely distinct primary equities score very closely
  let ambiguous = false;
  if (scored.length >= 2) {
    const first = scored[0];
    const second = scored[1];
    const distinctDescriptions =
      first.candidate.description.toUpperCase() !== second.candidate.description.toUpperCase();
    const notExactTicker = first.candidate.symbol !== qUpper;
    if (
      notExactTicker &&
      distinctDescriptions &&
      first.candidate.isPrimaryUsListing &&
      second.candidate.isPrimaryUsListing &&
      first.score - second.score <= 10
    ) {
      ambiguous = true;
    }
  }

  return { candidates, bestMatch, ambiguous };
}

function toNumberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function formatLondonTime(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZoneName: "short",
  }).format(date);
}

export function formatIsoDate(date: Date, timeZone = "Europe/London"): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function classifyQuoteFreshness(
  quoteUnixSeconds: number,
  nowMs = Date.now()
): { freshness: DataFreshness; note: string } {
  if (!quoteUnixSeconds || quoteUnixSeconds <= 0) {
    return {
      freshness: "unavailable",
      note: "Quote timestamp unavailable from Finnhub.",
    };
  }
  const ageSeconds = Math.max(0, Math.floor(nowMs / 1000) - quoteUnixSeconds);
  if (ageSeconds <= 300) {
    return {
      freshness: "live",
      note: `Live / near real-time quote (updated ${ageSeconds}s ago).`,
    };
  }
  if (ageSeconds <= 86_400) {
    const mins = Math.round(ageSeconds / 60);
    return {
      freshness: "delayed",
      note: `Delayed or last trading session quote (last trade ~${mins} min ago; regular market may be closed).`,
    };
  }
  const days = Math.round(ageSeconds / 86_400);
  return {
    freshness: "historical",
    note: `Historical last closing quote from ~${days} day(s) ago (market closed / weekend / holiday).`,
  };
}

function formatQuote(symbol: string, q: FinnhubQuote, nowMs = Date.now()): FormattedQuote {
  const { freshness } = classifyQuoteFreshness(q.t, nowMs);
  const quoteDate = q.t > 0 ? new Date(q.t * 1000) : null;
  return {
    symbol: symbol.toUpperCase(),
    currentPrice: q.c,
    change: q.d,
    percentChange: q.dp,
    high: q.h,
    low: q.l,
    open: q.o,
    previousClose: q.pc,
    quoteTimestampIso: quoteDate ? quoteDate.toISOString() : null,
    quoteTimestampLondon: quoteDate ? formatLondonTime(quoteDate) : null,
    dataFreshness: freshness,
  };
}

function formatNewsItems(items: FinnhubNewsItem[], limit: number): FormattedNewsItem[] {
  return items
    .filter((item) => item && item.headline)
    .sort((a, b) => (b.datetime ?? 0) - (a.datetime ?? 0))
    .slice(0, limit)
    .map((item) => {
      const dt = new Date((item.datetime ?? 0) * 1000);
      return {
        headline: item.headline,
        source: item.source || "Unknown",
        publishedAtIso: dt.toISOString(),
        publishedAtLondon: formatLondonTime(dt),
        summary: (item.summary ?? "").slice(0, 320),
        url: item.url,
        related: item.related || undefined,
      };
    });
}

function makeErrorResult(tool: string, err: unknown, now = new Date()): FinancialToolResult {
  const retrievedAtIso = now.toISOString();
  const retrievedAtLondon = formatLondonTime(now);

  if (err instanceof FinnhubApiError) {
    const limitationNote =
      err.code === "subscription_restricted"
        ? "This Finnhub endpoint requires a higher subscription tier. Do not fabricate data; clearly inform the user of this plan limitation."
        : err.code === "missing_api_key"
          ? "FINNHUB_API_KEY is not set on the server."
          : err.code === "rate_limited"
            ? "Finnhub free-tier rate limit reached; wait briefly before retrying."
            : undefined;

    return {
      ok: false,
      tool,
      source: "Finnhub",
      retrievedAtIso,
      retrievedAtLondon,
      dataFreshness: "unavailable",
      freshnessNote: "Data unavailable due to upstream API error.",
      error: {
        code: err.code,
        message: err.message,
        limitationNote,
      },
    };
  }

  return {
    ok: false,
    tool,
    source: "Finnhub",
    retrievedAtIso,
    retrievedAtLondon,
    dataFreshness: "unavailable",
    freshnessNote: "Data unavailable due to unexpected server error.",
    error: {
      code: "internal_error",
      message: err instanceof Error ? err.message : "Unexpected error executing financial tool.",
    },
  };
}

export class FinancialToolsService {
  private readonly finnhub: FinnhubClient;
  private readonly watchlist: string[];

  constructor(finnhub: FinnhubClient, watchlist: string[]) {
    this.finnhub = finnhub;
    this.watchlist = watchlist.map((s) => s.toUpperCase());
  }

  getWatchlist(): string[] {
    return [...this.watchlist];
  }

  /**
   * Dynamically resolves a company name or ticker symbol using Finnhub's /search API.
   * Accepts clean tickers directly without unnecessary lookup, and falls back to /search
   * for company names, spoken variations, or unknown tickers.
   */
  private async resolveSymbolInput(
    symbolOrQuery: string
  ): Promise<{ symbol: string; resolvedFromQuery?: string; candidate?: ResolvedStockCandidate }> {
    const trimmed = symbolOrQuery.trim();
    const upper = trimmed.toUpperCase();
    const looksLikeTicker = /^[A-Z0-9]{1,5}(\.[A-Z]{1,2})?$/.test(upper) && !trimmed.includes(" ");

    if (looksLikeTicker) {
      return { symbol: upper };
    }

    const search = await this.finnhub.searchSymbol(trimmed);
    const { bestMatch } = rankSymbolMatches(trimmed, Array.isArray(search?.result) ? search.result : []);
    if (!bestMatch) {
      throw new FinnhubApiError(
        "invalid_symbol",
        `No matching stock symbol found on Finnhub for "${trimmed}".`
      );
    }
    return {
      symbol: bestMatch.symbol,
      resolvedFromQuery: trimmed,
      candidate: bestMatch,
    };
  }

  async searchStock(query: string): Promise<
    FinancialToolResult<{
      query: string;
      ambiguous: boolean;
      bestMatch: ResolvedStockCandidate | null;
      matches: ResolvedStockCandidate[];
      note: string;
    }>
  > {
    const now = new Date();
    try {
      const clean = query.trim();
      const raw = await this.finnhub.searchSymbol(clean);
      const list = Array.isArray(raw?.result) ? raw.result : [];
      const { candidates, bestMatch, ambiguous } = rankSymbolMatches(clean, list);

      if (candidates.length === 0) {
        return {
          ok: false,
          tool: "search_stock",
          source: "Finnhub (/search)",
          retrievedAtIso: now.toISOString(),
          retrievedAtLondon: formatLondonTime(now),
          dataFreshness: "unavailable",
          freshnessNote: `No matching securities found on Finnhub for "${clean}".`,
          error: {
            code: "symbol_not_found",
            message: `Finnhub Symbol Lookup returned no matches for "${clean}". The company may be private, delisted, or outside Finnhub's coverage.`,
          },
        };
      }

      return {
        ok: true,
        tool: "search_stock",
        source: "Finnhub (/search)",
        retrievedAtIso: now.toISOString(),
        retrievedAtLondon: formatLondonTime(now),
        dataFreshness: "live",
        freshnessNote: `Resolved ${candidates.length} candidate(s) for "${clean}" via Finnhub Symbol Lookup (cached 1h).`,
        data: {
          query: clean,
          ambiguous,
          bestMatch,
          matches: candidates,
          note: ambiguous
            ? "Multiple distinct equities closely match this query. Ask the user to clarify which company they mean."
            : bestMatch && !bestMatch.isPrimaryUsListing
              ? `Best match (${bestMatch.symbol}) trades on ${bestMatch.exchange}. Note that Finnhub's free tier covers US equities primarily, so non-US quotes may be restricted.`
              : `Best match resolved to ${bestMatch?.symbol} (${bestMatch?.description}).`,
        },
      };
    } catch (err) {
      return makeErrorResult("search_stock", err, now) as FinancialToolResult<{
        query: string;
        ambiguous: boolean;
        bestMatch: ResolvedStockCandidate | null;
        matches: ResolvedStockCandidate[];
        note: string;
      }>;
    }
  }

  async getStockFundamentals(
    symbolOrQuery: string
  ): Promise<FinancialToolResult<FormattedFundamentals>> {
    const now = new Date();
    try {
      const { symbol, resolvedFromQuery } = await this.resolveSymbolInput(symbolOrQuery);
      const raw = await this.finnhub.getBasicFinancials(symbol);
      const m = raw?.metric ?? {};

      const hasAnyMetric = Object.keys(m).length > 0;
      if (!hasAnyMetric) {
        return {
          ok: false,
          tool: "get_stock_fundamentals",
          source: "Finnhub (/stock/metric)",
          retrievedAtIso: now.toISOString(),
          retrievedAtLondon: formatLondonTime(now),
          dataFreshness: "unavailable",
          freshnessNote: `No fundamental metrics available on Finnhub for "${symbol}".`,
          error: {
            code: "fundamentals_unavailable",
            message: `Finnhub returned no fundamental metrics for "${symbol}". Coverage may be unavailable for this security or exchange.`,
          },
        };
      }

      return {
        ok: true,
        tool: "get_stock_fundamentals",
        source: "Finnhub (/stock/metric)",
        retrievedAtIso: now.toISOString(),
        retrievedAtLondon: formatLondonTime(now),
        dataFreshness: "historical",
        freshnessNote: `Reported fundamental metrics (TTM / latest filings) for ${symbol} from Finnhub.`,
        data: {
          symbol,
          resolvedFromQuery,
          marketCapMillions: toNumberOrNull(m.marketCapitalization),
          peRatioTtm: toNumberOrNull(m.peTTM ?? m.peBasicExclExtraTTM),
          epsTtm: toNumberOrNull(m.epsTTM ?? m.epsBasicExclExtraItemsTTM),
          week52High: toNumberOrNull(m["52WeekHigh"]),
          week52Low: toNumberOrNull(m["52WeekLow"]),
          beta: toNumberOrNull(m.beta),
          dividendYieldPercent: toNumberOrNull(m.dividendYieldIndicatedAnnual),
          revenueGrowthTtmYoy: toNumberOrNull(m.revenueGrowthTTMYoy),
        },
      };
    } catch (err) {
      return makeErrorResult(
        "get_stock_fundamentals",
        err,
        now
      ) as FinancialToolResult<FormattedFundamentals>;
    }
  }

  async getStockQuote(symbolOrQuery: string): Promise<FinancialToolResult<FormattedQuote>> {
    const now = new Date();
    try {
      let { symbol } = await this.resolveSymbolInput(symbolOrQuery);
      let raw = await this.finnhub.getQuote(symbol);

      // If a direct ticker lookup returned zeros, attempt dynamic /search resolution once
      if (raw.c === 0 && raw.pc === 0 && raw.t === 0) {
        try {
          const search = await this.finnhub.searchSymbol(symbolOrQuery.trim());
          const { bestMatch } = rankSymbolMatches(
            symbolOrQuery,
            Array.isArray(search?.result) ? search.result : []
          );
          if (bestMatch && bestMatch.symbol !== symbol) {
            symbol = bestMatch.symbol;
            raw = await this.finnhub.getQuote(symbol);
          }
        } catch {
          // Preserve original not-found response below
        }
      }

      if (raw.c === 0 && raw.pc === 0 && raw.t === 0) {
        return {
          ok: false,
          tool: "get_stock_quote",
          source: "Finnhub",
          retrievedAtIso: now.toISOString(),
          retrievedAtLondon: formatLondonTime(now),
          dataFreshness: "unavailable",
          freshnessNote: `No quote data returned for symbol "${symbol}".`,
          error: {
            code: "symbol_not_found",
            message: `Finnhub returned no market data for "${symbol}". It may be a non-US exchange listing not covered by your Finnhub subscription, or an invalid symbol.`,
          },
        };
      }

      const { freshness, note } = classifyQuoteFreshness(raw.t, now.getTime());
      return {
        ok: true,
        tool: "get_stock_quote",
        source: "Finnhub (/quote)",
        retrievedAtIso: now.toISOString(),
        retrievedAtLondon: formatLondonTime(now),
        dataFreshness: freshness,
        freshnessNote: note,
        data: formatQuote(symbol, raw, now.getTime()),
      };
    } catch (err) {
      return makeErrorResult("get_stock_quote", err, now) as FinancialToolResult<FormattedQuote>;
    }
  }

  async getCompanyNews(
    symbolOrQuery: string,
    daysBack = 7
  ): Promise<FinancialToolResult<{ symbol: string; range: { from: string; to: string }; articles: FormattedNewsItem[] }>> {
    const now = new Date();
    try {
      const { symbol } = await this.resolveSymbolInput(symbolOrQuery);
      const clampedDays = Math.min(Math.max(1, Math.round(daysBack)), 30);
      const from = new Date(now.getTime() - clampedDays * 86_400_000);
      const fromStr = formatIsoDate(from);
      const toStr = formatIsoDate(now);

      const raw = await this.finnhub.getCompanyNews(symbol, fromStr, toStr);
      const articles = formatNewsItems(Array.isArray(raw) ? raw : [], 8);

      return {
        ok: true,
        tool: "get_company_news",
        source: "Finnhub (/company-news)",
        retrievedAtIso: now.toISOString(),
        retrievedAtLondon: formatLondonTime(now),
        dataFreshness: articles.length > 0 ? "live" : "historical",
        freshnessNote: `Company news for ${symbol} from ${fromStr} to ${toStr} (${articles.length} recent articles returned).`,
        data: {
          symbol,
          range: { from: fromStr, to: toStr },
          articles,
        },
      };
    } catch (err) {
      return makeErrorResult("get_company_news", err, now) as FinancialToolResult<{
        symbol: string;
        range: { from: string; to: string };
        articles: FormattedNewsItem[];
      }>;
    }
  }

  async getMarketNews(
    category = "general"
  ): Promise<FinancialToolResult<{ category: string; articles: FormattedNewsItem[] }>> {
    const now = new Date();
    const allowed = new Set(["general", "forex", "crypto", "merger"]);
    const safeCategory = allowed.has(category) ? category : "general";
    try {
      const raw = await this.finnhub.getMarketNews(safeCategory);
      const articles = formatNewsItems(Array.isArray(raw) ? raw : [], 10);

      return {
        ok: true,
        tool: "get_market_news",
        source: "Finnhub (/news)",
        retrievedAtIso: now.toISOString(),
        retrievedAtLondon: formatLondonTime(now),
        dataFreshness: "live",
        freshnessNote: `Latest ${safeCategory} market news feed from Finnhub (${articles.length} headlines).`,
        data: {
          category: safeCategory,
          articles,
        },
      };
    } catch (err) {
      return makeErrorResult("get_market_news", err, now) as FinancialToolResult<{
        category: string;
        articles: FormattedNewsItem[];
      }>;
    }
  }

  async getEarningsCalendar(
    date?: string,
    toDate?: string,
    symbolOrQuery?: string
  ): Promise<
    FinancialToolResult<{
      from: string;
      to: string;
      symbol?: string;
      totalReturned: number;
      watchlistMatches: FinnhubEarningsEntry[];
      upcomingHighlights: FinnhubEarningsEntry[];
    }>
  > {
    const now = new Date();
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    const from = date && dateRegex.test(date) ? date : formatIsoDate(now);
    const defaultTo = symbolOrQuery
      ? formatIsoDate(new Date(now.getTime() + 90 * 86_400_000))
      : from;
    const to = toDate && dateRegex.test(toDate) ? toDate : defaultTo;

    try {
      let resolvedSymbol: string | undefined;
      if (symbolOrQuery && symbolOrQuery.trim()) {
        resolvedSymbol = (await this.resolveSymbolInput(symbolOrQuery)).symbol;
      }

      const raw = await this.finnhub.getEarningsCalendar(from, to, resolvedSymbol);
      const entries = Array.isArray(raw?.earningsCalendar) ? raw.earningsCalendar : [];
      const watchlistSet = new Set(this.watchlist);

      const watchlistMatches = entries.filter((e) => watchlistSet.has(e.symbol?.toUpperCase()));
      const upcomingHighlights = entries
        .filter((e) => e.symbol && (resolvedSymbol || e.revenueEstimate !== null || e.epsEstimate !== null))
        .sort((a, b) => (b.revenueEstimate ?? 0) - (a.revenueEstimate ?? 0))
        .slice(0, 15);

      return {
        ok: true,
        tool: "get_earnings_calendar",
        source: "Finnhub (/calendar/earnings)",
        retrievedAtIso: now.toISOString(),
        retrievedAtLondon: formatLondonTime(now),
        dataFreshness: "scheduled",
        freshnessNote: resolvedSymbol
          ? `Scheduled earnings for ${resolvedSymbol} from ${from} to ${to} (${entries.length} entries).`
          : `Scheduled earnings calendar from ${from} to ${to} (${entries.length} entries total).`,
        data: {
          from,
          to,
          ...(resolvedSymbol ? { symbol: resolvedSymbol } : {}),
          totalReturned: entries.length,
          watchlistMatches,
          upcomingHighlights,
        },
      };
    } catch (err) {
      return makeErrorResult("get_earnings_calendar", err, now) as FinancialToolResult<{
        from: string;
        to: string;
        symbol?: string;
        totalReturned: number;
        watchlistMatches: FinnhubEarningsEntry[];
        upcomingHighlights: FinnhubEarningsEntry[];
      }>;
    }
  }

  async getMarketMovers(): Promise<
    FinancialToolResult<{
      scope: "configured_watchlist";
      scopeDisclaimer: string;
      watchlist: string[];
      movers: FormattedQuote[];
      failedSymbols: Array<{ symbol: string; reason: string }>;
    }>
  > {
    const now = new Date();
    try {
      if (!this.finnhub.isConfigured()) {
        throw new FinnhubApiError(
          "missing_api_key",
          "FINNHUB_API_KEY is not configured on the backend server."
        );
      }

      const movers: FormattedQuote[] = [];
      const failedSymbols: Array<{ symbol: string; reason: string }> = [];

      // Fetch watchlist quotes concurrently (capped to 10 symbols per wave, well under 55 req/min guard)
      const batchSize = 10;
      for (let i = 0; i < this.watchlist.length; i += batchSize) {
        const batch = this.watchlist.slice(i, i + batchSize);
        const settled = await Promise.allSettled(
          batch.map(async (symbol) => {
            const raw = await this.finnhub.getQuote(symbol);
            return { symbol, raw };
          })
        );

        for (let j = 0; j < settled.length; j++) {
          const item = settled[j];
          const symbol = batch[j];
          if (item.status === "fulfilled") {
            const { raw } = item.value;
            if (raw.c === 0 && raw.pc === 0 && raw.t === 0) {
              failedSymbols.push({ symbol, reason: "No quote data returned" });
            } else {
              movers.push(formatQuote(symbol, raw, now.getTime()));
            }
          } else {
            const err = item.reason;
            if (err instanceof FinnhubApiError && (err.code === "unauthorized" || err.code === "rate_limited")) {
              throw err;
            }
            failedSymbols.push({
              symbol,
              reason: err instanceof Error ? err.message : "Failed to fetch quote",
            });
          }
        }
      }

      movers.sort((a, b) => Math.abs(b.percentChange ?? 0) - Math.abs(a.percentChange ?? 0));

      const hasLive = movers.some((m) => m.dataFreshness === "live");
      const hasDelayed = movers.some((m) => m.dataFreshness === "delayed");
      const overallFreshness: DataFreshness =
        movers.length === 0 ? "unavailable" : hasLive ? "live" : hasDelayed ? "delayed" : "historical";

      return {
        ok: movers.length > 0,
        tool: "get_market_movers",
        source: "Finnhub (/quote across configured watchlist)",
        retrievedAtIso: now.toISOString(),
        retrievedAtLondon: formatLondonTime(now),
        dataFreshness: overallFreshness,
        freshnessNote:
          overallFreshness === "live"
            ? "Live / near real-time quotes across your tracked watchlist."
            : "Last session / delayed quotes across your tracked watchlist (US regular market may be closed).",
        data: {
          scope: "configured_watchlist",
          scopeDisclaimer:
            "These movers reflect only the configured personal watchlist, NOT the entire stock market.",
          watchlist: this.getWatchlist(),
          movers,
          failedSymbols,
        },
      };
    } catch (err) {
      return makeErrorResult("get_market_movers", err, now) as FinancialToolResult<{
        scope: "configured_watchlist";
        scopeDisclaimer: string;
        watchlist: string[];
        movers: FormattedQuote[];
        failedSymbols: Array<{ symbol: string; reason: string }>;
      }>;
    }
  }

  async getMarketOverview(): Promise<
    FinancialToolResult<{
      indices: Array<{ name: string; quote: FormattedQuote }>;
      topHeadlines: FormattedNewsItem[];
      watchlistCount: number;
      failedIndices: Array<{ symbol: string; reason: string }>;
    }>
  > {
    const now = new Date();
    try {
      if (!this.finnhub.isConfigured()) {
        throw new FinnhubApiError(
          "missing_api_key",
          "FINNHUB_API_KEY is not configured on the backend server."
        );
      }

      const [indexResults, newsResult] = await Promise.all([
        Promise.allSettled(
          MARKET_INDEX_PROXIES.map(async (proxy) => {
            const raw = await this.finnhub.getQuote(proxy.symbol);
            return { proxy, raw };
          })
        ),
        this.finnhub.getMarketNews("general").catch(() => [] as FinnhubNewsItem[]),
      ]);

      const indices: Array<{ name: string; quote: FormattedQuote }> = [];
      const failedIndices: Array<{ symbol: string; reason: string }> = [];

      for (let i = 0; i < indexResults.length; i++) {
        const res = indexResults[i];
        const proxy = MARKET_INDEX_PROXIES[i];
        if (res.status === "fulfilled") {
          const { raw } = res.value;
          if (raw.c !== 0 || raw.pc !== 0) {
            indices.push({
              name: proxy.name,
              quote: formatQuote(proxy.symbol, raw, now.getTime()),
            });
          } else {
            failedIndices.push({ symbol: proxy.symbol, reason: "No quote data" });
          }
        } else {
          const err = res.reason;
          if (err instanceof FinnhubApiError && (err.code === "unauthorized" || err.code === "rate_limited")) {
            throw err;
          }
          failedIndices.push({
            symbol: proxy.symbol,
            reason: err instanceof Error ? err.message : "Failed to fetch",
          });
        }
      }

      const topHeadlines = formatNewsItems(newsResult, 6);
      const hasLive = indices.some((i) => i.quote.dataFreshness === "live");
      const hasDelayed = indices.some((i) => i.quote.dataFreshness === "delayed");
      const overallFreshness: DataFreshness =
        indices.length === 0 && topHeadlines.length === 0
          ? "unavailable"
          : hasLive
            ? "live"
            : hasDelayed
              ? "delayed"
              : "historical";

      return {
        ok: indices.length > 0 || topHeadlines.length > 0,
        tool: "get_market_overview",
        source: "Finnhub (/quote ETF proxies & /news)",
        retrievedAtIso: now.toISOString(),
        retrievedAtLondon: formatLondonTime(now),
        dataFreshness: overallFreshness,
        freshnessNote:
          "Broad US market overview using major index ETF proxies (SPY, QQQ, DIA, IWM) plus latest Finnhub headlines.",
        data: {
          indices,
          topHeadlines,
          watchlistCount: this.watchlist.length,
          failedIndices,
        },
      };
    } catch (err) {
      return makeErrorResult("get_market_overview", err, now) as FinancialToolResult<{
        indices: Array<{ name: string; quote: FormattedQuote }>;
        topHeadlines: FormattedNewsItem[];
        watchlistCount: number;
        failedIndices: Array<{ symbol: string; reason: string }>;
      }>;
    }
  }

  async executeTool(name: string, rawArgs: string): Promise<FinancialToolResult> {
    let args: Record<string, unknown> = {};
    if (rawArgs && rawArgs.trim()) {
      try {
        args = JSON.parse(rawArgs) as Record<string, unknown>;
      } catch {
        return {
          ok: false,
          tool: name,
          source: "JARVIS Backend",
          retrievedAtIso: new Date().toISOString(),
          retrievedAtLondon: formatLondonTime(new Date()),
          dataFreshness: "unavailable",
          freshnessNote: "Tool call arguments could not be parsed as JSON.",
          error: {
            code: "invalid_arguments",
            message: `Invalid JSON arguments for tool "${name}".`,
          },
        };
      }
    }

    switch (name) {
      case "search_stock":
        return this.searchStock(String(args.query ?? ""));
      case "get_stock_quote":
        return this.getStockQuote(String(args.symbol ?? ""));
      case "get_stock_fundamentals":
        return this.getStockFundamentals(String(args.symbol ?? ""));
      case "get_company_news":
        return this.getCompanyNews(
          String(args.symbol ?? ""),
          typeof args.days_back === "number" ? args.days_back : 7
        );
      case "get_market_news":
        return this.getMarketNews(
          typeof args.category === "string" ? args.category : "general"
        );
      case "get_earnings_calendar":
        return this.getEarningsCalendar(
          typeof args.date === "string" ? args.date : undefined,
          typeof args.to_date === "string" ? args.to_date : undefined,
          typeof args.symbol === "string" ? args.symbol : undefined
        );
      case "get_market_movers":
        return this.getMarketMovers();
      case "get_market_overview":
        return this.getMarketOverview();
      default:
        return {
          ok: false,
          tool: name,
          source: "JARVIS Backend",
          retrievedAtIso: new Date().toISOString(),
          retrievedAtLondon: formatLondonTime(new Date()),
          dataFreshness: "unavailable",
          freshnessNote: "Unknown tool requested.",
          error: {
            code: "unknown_tool",
            message: `Tool "${name}" is not implemented.`,
          },
        };
    }
  }
}
