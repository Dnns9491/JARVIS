import { describe, expect, it, vi } from "vitest";
import { createDefaultToolRegistry } from "../server/agent/toolRegistry.js";
import { buildJarvisInstructions } from "../server/agent/persona.js";
import { TavilyClient } from "../server/services/tavily.js";
import { WebSearchToolsService } from "../server/services/webSearchTools.js";
import { OpenMeteoClient, describeWmoWeatherCode } from "../server/services/openMeteo.js";
import { WeatherToolsService } from "../server/services/weatherTools.js";
import { getCurrentDateTimeResult } from "../server/services/datetimeTools.js";
import { FinancialToolsService } from "../server/services/financialTools.js";
import { FinnhubClient } from "../server/services/finnhub.js";
import { formatInvestigationMessage } from "../src/hooks/useJarvisSession.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Capability registration with and without TAVILY_API_KEY", () => {
  it("omits Tavily web search tools when TAVILY_API_KEY is missing, while registering weather, datetime, and control", () => {
    const finnhub = new FinnhubClient({ apiKey: "finnhub-key" });
    const financialTools = new FinancialToolsService(finnhub, ["NVDA"]);

    const registry = createDefaultToolRegistry(
      { finnhubApiKey: "finnhub-key", tavilyApiKey: "", defaultLocation: "London" },
      financialTools
    );

    expect(registry.hasCapability("financial")).toBe(true);
    expect(registry.hasCapability("web_search")).toBe(false);
    expect(registry.hasCapability("weather")).toBe(true);
    expect(registry.hasCapability("datetime")).toBe(true);
    expect(registry.hasCapability("control")).toBe(true);

    expect(registry.hasTool("search_web")).toBe(false);
    expect(registry.hasTool("search_news")).toBe(false);
    expect(registry.hasTool("get_current_weather")).toBe(true);
    expect(registry.hasTool("get_weather_forecast")).toBe(true);
    expect(registry.hasTool("get_current_datetime")).toBe(true);
  });

  it("registers Tavily search_web and search_news when TAVILY_API_KEY is configured", () => {
    const finnhub = new FinnhubClient({ apiKey: "finnhub-key" });
    const financialTools = new FinancialToolsService(finnhub, ["NVDA"]);

    const registry = createDefaultToolRegistry(
      { finnhubApiKey: "finnhub-key", tavilyApiKey: "tvly-test-key", defaultLocation: "London" },
      financialTools
    );

    expect(registry.hasCapability("web_search")).toBe(true);
    expect(registry.hasTool("search_web")).toBe(true);
    expect(registry.hasTool("search_news")).toBe(true);
  });
});

describe("Tavily Web Search capability", () => {
  it("constructs basic POST /search requests with Bearer auth and returns attributed sources", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        query: "Arsenal latest match result",
        results: [
          {
            title: "BBC Sport — Arsenal 2-1 Chelsea",
            url: "https://www.bbc.co.uk/sport/football/123",
            content: "Arsenal beat Chelsea 2-1 at the Emirates Stadium.",
            published_date: "2026-12-09",
          },
        ],
      })
    );

    const client = new TavilyClient({ apiKey: "tvly-secret", fetchImpl: mockFetch });
    const service = new WebSearchToolsService(client);
    const result = await service.executeTool(
      "search_web",
      JSON.stringify({ query: "Arsenal latest match result" })
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0]!;
    expect(url).toBe("https://api.tavily.com/search");
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer tvly-secret");

    const sentBody = JSON.parse(String(init?.body));
    expect(sentBody).toMatchObject({
      query: "Arsenal latest match result",
      topic: "general",
      search_depth: "basic",
      max_results: 5,
    });

    expect(result.ok).toBe(true);
    expect(result.source).toBe("Tavily Web Search");
    const data = result.data as {
      results: Array<{ domain: string; publishedDate: string; url: string }>;
      sources: Array<{ title: string; url: string }>;
    };
    expect(data.results[0]?.domain).toBe("bbc.co.uk");
    expect(data.results[0]?.publishedDate).toBe("2026-12-09");
    expect(data.sources).toEqual([
      {
        title: "BBC Sport — Arsenal 2-1 Chelsea",
        url: "https://www.bbc.co.uk/sport/football/123",
      },
    ]);
  });

  it("sends news topic and time_range for search_news", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        query: "latest AI news",
        results: [
          {
            title: "Major AI Breakthrough",
            url: "https://reuters.com/tech/ai",
            content: "New research announced today.",
            published_date: "2026-12-09",
          },
        ],
      })
    );

    const service = new WebSearchToolsService(
      new TavilyClient({ apiKey: "tvly-key", fetchImpl: mockFetch })
    );
    const result = await service.executeTool(
      "search_news",
      JSON.stringify({ query: "latest AI news", time_range: "day" })
    );

    const sentBody = JSON.parse(String(mockFetch.mock.calls[0]?.[1]?.body));
    expect(sentBody.topic).toBe("news");
    expect(sentBody.time_range).toBe("day");
    expect(sentBody.search_depth).toBe("basic");
    expect(result.ok).toBe(true);
  });

  it("handles Tavily rate limits (429) and timeouts gracefully", async () => {
    const rateLimitedFetch = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({ error: "Too many requests" }, 429)
    );
    const service429 = new WebSearchToolsService(
      new TavilyClient({ apiKey: "tvly-key", fetchImpl: rateLimitedFetch })
    );
    const res429 = await service429.searchWeb("world news");
    expect(res429.ok).toBe(false);
    expect(res429.error?.code).toBe("rate_limited");

    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    const timeoutFetch = vi.fn<typeof fetch>().mockRejectedValue(abortErr);
    const serviceTimeout = new WebSearchToolsService(
      new TavilyClient({ apiKey: "tvly-key", fetchImpl: timeoutFetch, timeoutMs: 50 })
    );
    const resTimeout = await serviceTimeout.searchWeb("world news");
    expect(resTimeout.ok).toBe(false);
    expect(resTimeout.error?.code).toBe("timeout");
  });
});

describe("Open-Meteo Weather capability", () => {
  it("resolves location dynamically, returns Celsius current weather, and supports DEFAULT_LOCATION", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("geocoding-api.open-meteo.com")) {
        return jsonResponse({
          results: [
            {
              name: "London",
              admin1: "England",
              country: "United Kingdom",
              latitude: 51.5085,
              longitude: -0.1257,
              timezone: "Europe/London",
            },
          ],
        });
      }
      return jsonResponse({
        latitude: 51.5085,
        longitude: -0.1257,
        timezone: "Europe/London",
        current: {
          time: "2026-12-09T14:00",
          temperature_2m: 9.4,
          apparent_temperature: 7.2,
          relative_humidity_2m: 78,
          precipitation: 0.2,
          weather_code: 51,
          wind_speed_10m: 18.5,
        },
        daily: {
          time: ["2026-12-09", "2026-12-10"],
          weather_code: [51, 2],
          temperature_2m_max: [11.0, 12.5],
          temperature_2m_min: [5.0, 6.0],
          precipitation_probability_max: [65, 20],
          precipitation_sum: [1.4, 0.0],
          wind_speed_10m_max: [22.0, 14.0],
        },
      });
    });

    const weatherService = new WeatherToolsService(
      new OpenMeteoClient({ fetchImpl: mockFetch }),
      "London"
    );

    // Omitting location uses DEFAULT_LOCATION ("London")
    const current = await weatherService.executeTool("get_current_weather", "{}");
    expect(current.ok).toBe(true);
    expect(current.source).toBe("Open-Meteo");
    const data = current.data as {
      location: string;
      condition: string;
      temperatureC: number;
      rainProbabilityTodayPercent: number;
    };
    expect(data.location).toBe("London, England, United Kingdom");
    expect(data.condition).toBe("Light drizzle");
    expect(data.temperatureC).toBe(9.4);
    expect(data.rainProbabilityTodayPercent).toBe(65);

    // Forecast for explicit date in location timezone
    const forecast = await weatherService.executeTool(
      "get_weather_forecast",
      JSON.stringify({ location: "London", date: "2026-12-10" })
    );
    expect(forecast.ok).toBe(true);
    const fData = forecast.data as {
      matchedDay: { date: string; condition: string; tempMaxC: number; rainProbabilityPercent: number };
    };
    expect(fData.matchedDay).toMatchObject({
      date: "2026-12-10",
      condition: "Partly cloudy",
      tempMaxC: 12.5,
      rainProbabilityPercent: 20,
    });
  });

  it("returns location_not_found cleanly when geocoding yields no matches", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ results: [] }));
    const service = new WeatherToolsService(new OpenMeteoClient({ fetchImpl: mockFetch }));
    const res = await service.getCurrentWeather("Atlantis99999");
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("location_not_found");
    expect(describeWmoWeatherCode(95)).toBe("Thunderstorm");
  });
});

describe("Dynamic server clock (get_current_datetime)", () => {
  it("returns live Europe/London date, day of week, and relative ISO dates without external APIs", () => {
    const fixedNow = new Date("2026-12-09T15:45:00Z");
    const result = getCurrentDateTimeResult("{}", "Europe/London", fixedNow);

    expect(result.ok).toBe(true);
    expect(result.source).toBe("Local Server Clock");
    const data = result.data as {
      timezone: string;
      dayOfWeek: string;
      todayIso: string;
      tomorrowIso: string;
      yesterdayIso: string;
    };
    expect(data.timezone).toBe("Europe/London");
    expect(data.dayOfWeek).toBe("Wednesday");
    expect(data.todayIso).toBe("2026-12-09");
    expect(data.tomorrowIso).toBe("2026-12-10");
    expect(data.yesterdayIso).toBe("2026-12-08");
  });
});

describe("Persona composition & UI investigation status for new capabilities", () => {
  it("advertises Tavily, Open-Meteo, and live clock instructions when those capabilities are active", () => {
    const prompt = buildJarvisInstructions({
      watchlist: ["NVDA"],
      availableCapabilities: ["financial", "web_search", "weather", "datetime", "control"],
      availableTools: ["search_web", "search_news", "get_current_weather", "get_current_datetime"],
      defaultLocation: "London",
      now: new Date("2026-12-09T15:00:00Z"),
    });

    expect(prompt).toContain("Tavily (search_web / search_news)");
    expect(prompt).toContain("Open-Meteo (get_current_weather / get_weather_forecast)");
    expect(prompt).toContain("get_current_datetime");
    expect(prompt).toContain("Sports Scores & Fixtures");
    expect(prompt).toContain("Default weather location (when user omits a city): London");
    expect(prompt).not.toContain("Live web search is NOT currently configured");
    expect(prompt).not.toContain("Live weather tools are NOT currently configured");
  });

  it("formats live UI investigation status messages for web, football, news, weather, and datetime tools", () => {
    expect(formatInvestigationMessage("search_web", '{"query":"Arsenal score"}')).toBe(
      "Checking football results..."
    );
    expect(formatInvestigationMessage("search_web", '{"query":"next Formula One race"}')).toBe(
      "Searching the web..."
    );
    expect(formatInvestigationMessage("search_news", '{"query":"AI news"}')).toBe(
      "Cross-referencing sources..."
    );
    expect(formatInvestigationMessage("get_weather_forecast", '{"location":"London"}')).toBe(
      "Retrieving weather forecast for London..."
    );
    expect(formatInvestigationMessage("get_current_datetime", "{}")).toBe(
      "Checking current date & time..."
    );
  });
});
