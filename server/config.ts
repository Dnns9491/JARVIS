import "dotenv/config";

export const DEFAULT_WATCHLIST = [
  "NVDA",
  "AVGO",
  "AMD",
  "AAPL",
  "MSFT",
  "AMZN",
  "GOOGL",
  "META",
  "TSLA",
  "PLTR",
] as const;

export const MARKET_INDEX_PROXIES = [
  { symbol: "SPY", name: "S&P 500 (SPY ETF)" },
  { symbol: "QQQ", name: "Nasdaq-100 (QQQ ETF)" },
  { symbol: "DIA", name: "Dow Jones (DIA ETF)" },
  { symbol: "IWM", name: "Russell 2000 (IWM ETF)" },
] as const;

export interface AppConfig {
  port: number;
  polyApiKey: string;
  finnhubApiKey: string;
  tavilyApiKey: string;
  defaultLocation: string;
  dialogRealtimeUrl: string;
  polyVoiceId: string | undefined;
  watchlist: string[];
  idleTimeoutSeconds: number;
  defaultTimezone: string;
}

function parseWatchlist(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) {
    return [...DEFAULT_WATCHLIST];
  }
  const parsed = raw
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^[A-Z0-9.-]{1,10}$/.test(s));
  return parsed.length > 0 ? Array.from(new Set(parsed)) : [...DEFAULT_WATCHLIST];
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const num = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

export function loadConfig(): AppConfig {
  return {
    port: parsePositiveInt(process.env.PORT, 8787),
    polyApiKey: (process.env.POLY_API_KEY ?? "").trim(),
    finnhubApiKey: (process.env.FINNHUB_API_KEY ?? "").trim(),
    tavilyApiKey: (process.env.TAVILY_API_KEY ?? "").trim(),
    defaultLocation: (process.env.DEFAULT_LOCATION ?? "").trim(),
    dialogRealtimeUrl:
      (process.env.DIALOG_REALTIME_URL ?? "").trim() ||
      "wss://api.studio.poly.ai/v1/realtime",
    polyVoiceId: (process.env.POLY_VOICE_ID ?? "").trim() || undefined,
    watchlist: parseWatchlist(process.env.WATCHLIST_SYMBOLS),
    idleTimeoutSeconds: parsePositiveInt(process.env.IDLE_TIMEOUT_SECONDS, 180),
    defaultTimezone: "Europe/London",
  };
}
