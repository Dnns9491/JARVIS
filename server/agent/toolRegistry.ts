import type { AppConfig } from "../config.js";
import {
  FinancialToolsService,
  FinancialToolResult,
  formatLondonTime,
} from "../services/financialTools.js";
import {
  createWebSearchCapabilityProvider,
  WebSearchToolsService,
} from "../services/webSearchTools.js";
import {
  createWeatherCapabilityProvider,
  WeatherToolsService,
} from "../services/weatherTools.js";
import { createDateTimeCapabilityProvider } from "../services/datetimeTools.js";
import { TavilyClient } from "../services/tavily.js";
import { OpenMeteoClient } from "../services/openMeteo.js";

export interface PolyFunctionTool {
  type: "function";
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
  poly_speech?: "optional" | "required" | "none";
}

export type ToolCapabilityId =
  | "control"
  | "financial"
  | "web_search"
  | "weather"
  | "datetime"
  | (string & {});

export interface RegisteredTool {
  definition: PolyFunctionTool;
  capability: ToolCapabilityId;
  /**
   * Optional async executor. Silent protocol-level control tools (`enter_standby`,
   * `stay_silent`) are intercepted directly by the relay and omit `execute`.
   */
  execute?: (rawArgs: string) => Promise<FinancialToolResult>;
}

export interface ToolCapabilityProvider {
  id: ToolCapabilityId;
  label: string;
  isAvailable: () => boolean;
  getTools: () => RegisteredTool[];
}

/**
 * Central tool registry that decouples capability registration, availability checks,
 * PolyAI tool advertisement, and tool execution from the WebSocket relay.
 */
export class ToolRegistry {
  private readonly capabilities = new Set<ToolCapabilityId>();
  private readonly toolsByName = new Map<string, RegisteredTool>();
  private readonly orderedTools: RegisteredTool[] = [];

  registerProvider(provider: ToolCapabilityProvider): this {
    if (!provider.isAvailable()) {
      return this;
    }

    this.capabilities.add(provider.id);
    for (const tool of provider.getTools()) {
      if (this.toolsByName.has(tool.definition.name)) {
        throw new Error(`Duplicate tool registration: "${tool.definition.name}"`);
      }
      this.toolsByName.set(tool.definition.name, tool);
      this.orderedTools.push(tool);
    }
    return this;
  }

  getPolyTools(): PolyFunctionTool[] {
    return this.orderedTools.map((t) => t.definition);
  }

  getToolNames(): string[] {
    return this.orderedTools.map((t) => t.definition.name);
  }

  getAvailableCapabilities(): ToolCapabilityId[] {
    return Array.from(this.capabilities);
  }

  hasCapability(id: ToolCapabilityId): boolean {
    return this.capabilities.has(id);
  }

  hasTool(name: string): boolean {
    return this.toolsByName.has(name);
  }

  async executeTool(name: string, rawArgs: string): Promise<FinancialToolResult> {
    const entry = this.toolsByName.get(name);
    if (!entry || !entry.execute) {
      const now = new Date();
      return {
        ok: false,
        tool: name,
        source: "JARVIS ToolRegistry",
        retrievedAtIso: now.toISOString(),
        retrievedAtLondon: formatLondonTime(now),
        dataFreshness: "unavailable",
        freshnessNote: "Tool is not registered or not configured.",
        error: {
          code: "tool_unavailable",
          message: `The tool "${name}" is not available in the current configuration.`,
        },
      };
    }

    return entry.execute(rawArgs);
  }
}

/**
 * Silent conversational control tools (always available).
 */
export function createControlCapabilityProvider(): ToolCapabilityProvider {
  const definitions: PolyFunctionTool[] = [
    {
      type: "function",
      name: "enter_standby",
      description:
        "Transition JARVIS into silent standby mode without speaking a farewell. Call this IMMEDIATELY for explicit stop commands ('stop talking', 'go quiet', 'stand by', 'be quiet') or standalone conversation endings ('that's all', 'thanks, that's all', 'that will be all', 'I'm good for now'). Do NOT call this just because a meaningful remark contains words like 'all good', 'okay', or 'thanks'.",
      parameters: {
        type: "object",
        properties: {
          reason: {
            type: "string",
            description: "Short reason such as 'conversation_ended' or 'stop_talking'.",
          },
        },
      },
      poly_speech: "none",
    },
    {
      type: "function",
      name: "stay_silent",
      description:
        "Intentionally remain completely silent without speaking. Call this ONLY for unambiguous isolated filler acknowledgements ('okay', 'got it', 'yeah'), incidental sound, television audio, or background conversation clearly not directed at JARVIS. Do NOT call this for meaningful statements, personal observations, opinions, humour, excitement, or indirect questions.",
      parameters: {
        type: "object",
        properties: {
          reason: {
            type: "string",
            description: "Short reason such as 'casual_acknowledgement' or 'background_noise'.",
          },
        },
      },
      poly_speech: "none",
    },
    {
      type: "function",
      name: "set_language",
      description:
        "Change the active conversation language when the user explicitly asks to switch languages (e.g. 'let's speak Spanish', 'respond in French', 'switch back to English', or 'automatic language mode'). Do NOT call this for one-off translation requests.",
      parameters: {
        type: "object",
        properties: {
          language: {
            type: "string",
            enum: ["auto", "en-GB", "es", "fr", "de", "nl", "pt", "ar", "ja", "zh"],
            description: "Target language code ('auto' for automatic, 'en-GB' for UK English, 'es', 'fr', 'de', 'nl', 'pt', 'ar', 'ja', 'zh').",
          },
        },
        required: ["language"],
      },
      poly_speech: "none",
    },
  ];

  return {
    id: "control",
    label: "Conversational Controls",
    isAvailable: () => true,
    getTools: () =>
      definitions.map((definition) => ({
        definition,
        capability: "control",
      })),
  };
}

/**
 * Finnhub-backed financial intelligence tools.
 * Only registered and advertised to PolyAI when FINNHUB_API_KEY is configured.
 */
export function getFinancialToolDefinitions(): PolyFunctionTool[] {
  return [
    {
      type: "function",
      name: "search_stock",
      description:
        "Dynamically search Finnhub for ANY publicly traded company by company name, abbreviation, spoken variation, or stock ticker (not restricted to the watchlist). Use this first whenever the user asks about a company whose exact ticker you are not 100% certain of.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description:
              "Company name, abbreviation, or ticker symbol to resolve (e.g. 'Sandisk', 'CrowdStrike', 'Rolls-Royce', 'ASML', 'TSMC').",
          },
        },
        required: ["query"],
      },
    },
    {
      type: "function",
      name: "get_stock_quote",
      description:
        "Retrieve the current available stock price, daily change, percentage change, intraday high/low, open, previous close, and timestamp for ANY stock ticker or company name.",
      parameters: {
        type: "object",
        properties: {
          symbol: {
            type: "string",
            description: "The stock ticker symbol (e.g. NVDA, SNDK, ASML, CRWD) or company name.",
          },
        },
        required: ["symbol"],
      },
    },
    {
      type: "function",
      name: "get_stock_fundamentals",
      description:
        "Retrieve fundamental financial metrics (market cap, P/E ratio, EPS, 52-week high/low, beta, dividend yield, revenue growth) for ANY stock ticker or company name.",
      parameters: {
        type: "object",
        properties: {
          symbol: {
            type: "string",
            description: "The stock ticker symbol (e.g. NVDA, AAPL, ASML) or company name.",
          },
        },
        required: ["symbol"],
      },
    },
    {
      type: "function",
      name: "get_company_news",
      description:
        "Retrieve recent company-specific financial news headlines, sources, summaries, and timestamps for ANY stock ticker or company name. Use together with get_stock_quote to explain why a stock is moving.",
      parameters: {
        type: "object",
        properties: {
          symbol: {
            type: "string",
            description: "The stock ticker symbol or company name.",
          },
          days_back: {
            type: "number",
            description: "Number of days of recent news to fetch (default 7, max 30).",
          },
        },
        required: ["symbol"],
      },
    },
    {
      type: "function",
      name: "get_market_news",
      description:
        "Retrieve the latest general breaking financial and macroeconomic market news headlines.",
      parameters: {
        type: "object",
        properties: {
          category: {
            type: "string",
            enum: ["general", "forex", "crypto", "merger"],
            description: "News category (defaults to 'general').",
          },
        },
      },
    },
    {
      type: "function",
      name: "get_earnings_calendar",
      description:
        "Retrieve scheduled corporate earnings announcements for a date, date range (YYYY-MM-DD), or a specific stock symbol/company name.",
      parameters: {
        type: "object",
        properties: {
          date: {
            type: "string",
            description: "Start date in YYYY-MM-DD format (defaults to today in Europe/London).",
          },
          to_date: {
            type: "string",
            description: "Optional end date in YYYY-MM-DD format.",
          },
          symbol: {
            type: "string",
            description:
              "Optional ticker symbol or company name to check upcoming earnings for a specific company.",
          },
        },
      },
    },
    {
      type: "function",
      name: "get_market_movers",
      description:
        "Identify the most significant price movements across the user's personalised watchlist ONLY (NOT the entire stock market), sorted by absolute percentage change.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
    {
      type: "function",
      name: "get_market_overview",
      description:
        "Provide a broad summary of major US market index ETF proxies (SPY, QQQ, DIA, IWM) along with the latest breaking market headlines.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  ];
}

export function createFinancialCapabilityProvider(
  financialTools: FinancialToolsService,
  options: { configured: boolean }
): ToolCapabilityProvider {
  const definitions = getFinancialToolDefinitions();
  return {
    id: "financial",
    label: "Financial Intelligence (Finnhub)",
    isAvailable: () => options.configured,
    getTools: () =>
      definitions.map((definition) => ({
        definition,
        capability: "financial",
        execute: (rawArgs: string) => financialTools.executeTool(definition.name, rawArgs),
      })),
  };
}

export interface DefaultRegistryServices {
  financialTools: FinancialToolsService;
  webSearchTools?: WebSearchToolsService;
  weatherTools?: WeatherToolsService;
}

/**
 * Builds the default JARVIS ToolRegistry from runtime config and implemented services.
 * Only implemented and configured capabilities are registered and advertised to PolyAI.
 */
export function createDefaultToolRegistry(
  config: Pick<AppConfig, "finnhubApiKey"> &
    Partial<Pick<AppConfig, "tavilyApiKey" | "defaultLocation" | "defaultTimezone">>,
  servicesOrFinancialTools: FinancialToolsService | DefaultRegistryServices
): ToolRegistry {
  const services: DefaultRegistryServices =
    servicesOrFinancialTools instanceof FinancialToolsService
      ? { financialTools: servicesOrFinancialTools }
      : servicesOrFinancialTools;

  const tavilyApiKey = (config.tavilyApiKey ?? "").trim();
  const webSearchTools =
    services.webSearchTools ?? new WebSearchToolsService(new TavilyClient({ apiKey: tavilyApiKey }));
  const weatherTools =
    services.weatherTools ??
    new WeatherToolsService(new OpenMeteoClient(), config.defaultLocation ?? "");

  return new ToolRegistry()
    .registerProvider(
      createFinancialCapabilityProvider(services.financialTools, {
        configured: Boolean(config.finnhubApiKey),
      })
    )
    .registerProvider(
      createWebSearchCapabilityProvider(webSearchTools, {
        configured: Boolean(tavilyApiKey),
      })
    )
    .registerProvider(createWeatherCapabilityProvider(weatherTools))
    .registerProvider(createDateTimeCapabilityProvider(config.defaultTimezone ?? "Europe/London"))
    .registerProvider(createControlCapabilityProvider());
}
