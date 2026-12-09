import type {
  PolyFunctionTool,
  ToolCapabilityProvider,
} from "../agent/toolRegistry.js";
import {
  formatIsoDate,
  formatLondonTime,
  type FinancialToolResult,
} from "./financialTools.js";
import {
  describeWmoWeatherCode,
  OpenMeteoApiError,
  OpenMeteoClient,
  type GeocodedLocation,
} from "./openMeteo.js";

function parseJsonArgs(raw: string): Record<string, unknown> {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function formatLocationLabel(loc: GeocodedLocation): string {
  const parts = [loc.name];
  if (loc.admin1 && loc.admin1.toLowerCase() !== loc.name.toLowerCase()) {
    parts.push(loc.admin1);
  }
  if (loc.country) {
    parts.push(loc.country);
  }
  return parts.join(", ");
}

function resolveRequestedIsoDate(
  dateInput: string | undefined,
  timezone: string,
  now: Date
): string | null {
  if (!dateInput || !dateInput.trim()) return null;
  const clean = dateInput.trim().toLowerCase();

  if (clean === "today") {
    return formatIsoDate(now, timezone);
  }
  if (clean === "tomorrow") {
    return formatIsoDate(new Date(now.getTime() + 24 * 60 * 60 * 1000), timezone);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    return clean;
  }
  return null;
}

export class WeatherToolsService {
  private readonly client: OpenMeteoClient;
  private readonly defaultLocation: string;

  constructor(client: OpenMeteoClient, defaultLocation = "") {
    this.client = client;
    this.defaultLocation = defaultLocation.trim();
  }

  async executeTool(name: string, rawArgs: string): Promise<FinancialToolResult> {
    const args = parseJsonArgs(rawArgs);
    switch (name) {
      case "get_current_weather":
        return this.getCurrentWeather(typeof args.location === "string" ? args.location : undefined);
      case "get_weather_forecast":
        return this.getWeatherForecast(
          typeof args.location === "string" ? args.location : undefined,
          typeof args.date === "string" ? args.date : undefined,
          typeof args.days === "number" ? args.days : undefined
        );
      default: {
        const now = new Date();
        return {
          ok: false,
          tool: name,
          source: "Open-Meteo",
          retrievedAtIso: now.toISOString(),
          retrievedAtLondon: formatLondonTime(now),
          dataFreshness: "unavailable",
          freshnessNote: "Unknown weather tool.",
          error: {
            code: "unknown_tool",
            message: `Unknown weather tool "${name}".`,
          },
        };
      }
    }
  }

  async getCurrentWeather(locationInput?: string): Promise<FinancialToolResult> {
    const now = new Date();
    const target = (locationInput ?? "").trim() || this.defaultLocation;
    if (!target) {
      return this.buildErrorResult(
        "get_current_weather",
        now,
        "missing_location",
        "Please specify a city or location (or configure DEFAULT_LOCATION in .env)."
      );
    }

    try {
      const loc = await this.client.geocode(target);
      const forecast = await this.client.getForecast(loc.latitude, loc.longitude, 2);
      const current = forecast.current;

      if (!current) {
        return this.buildErrorResult(
          "get_current_weather",
          now,
          "no_weather_data",
          `Current weather observations are unavailable for ${formatLocationLabel(loc)}.`
        );
      }

      const todayRainProbability = forecast.daily?.precipitation_probability_max?.[0] ?? null;

      return {
        ok: true,
        tool: "get_current_weather",
        source: "Open-Meteo",
        retrievedAtIso: now.toISOString(),
        retrievedAtLondon: formatLondonTime(now),
        dataFreshness: "live",
        freshnessNote: `Current conditions for ${formatLocationLabel(loc)} (${forecast.timezone}).`,
        data: {
          location: formatLocationLabel(loc),
          timezone: forecast.timezone,
          observationTimeLocal: current.time,
          condition: describeWmoWeatherCode(current.weather_code),
          temperatureC: current.temperature_2m,
          feelsLikeC: current.apparent_temperature,
          humidityPercent: current.relative_humidity_2m,
          precipitationMm: current.precipitation,
          rainProbabilityTodayPercent: todayRainProbability,
          windSpeedKmh: current.wind_speed_10m,
          units: { temperature: "°C", wind: "km/h", precipitation: "mm" },
          sources: [{ title: "Open-Meteo Weather API", url: "https://open-meteo.com" }],
        },
      };
    } catch (err) {
      return this.handleError("get_current_weather", now, err);
    }
  }

  async getWeatherForecast(
    locationInput?: string,
    dateInput?: string,
    daysInput?: number
  ): Promise<FinancialToolResult> {
    const now = new Date();
    const target = (locationInput ?? "").trim() || this.defaultLocation;
    if (!target) {
      return this.buildErrorResult(
        "get_weather_forecast",
        now,
        "missing_location",
        "Please specify a city or location (or configure DEFAULT_LOCATION in .env)."
      );
    }

    try {
      const loc = await this.client.geocode(target);
      const forecastDays =
        typeof daysInput === "number" && Number.isFinite(daysInput)
          ? Math.min(Math.max(Math.round(daysInput), 1), 7)
          : 7;

      const forecast = await this.client.getForecast(loc.latitude, loc.longitude, forecastDays);
      const daily = forecast.daily;

      if (!daily || !daily.time.length) {
        return this.buildErrorResult(
          "get_weather_forecast",
          now,
          "no_forecast_data",
          `Weather forecast data is unavailable for ${formatLocationLabel(loc)}.`
        );
      }

      const timezone = forecast.timezone || loc.timezone || "Europe/London";
      const requestedDate = resolveRequestedIsoDate(dateInput, timezone, now);

      const allDays = daily.time.map((dateStr, i) => ({
        date: dateStr,
        condition: describeWmoWeatherCode(daily.weather_code[i] ?? 0),
        tempMaxC: daily.temperature_2m_max[i] ?? null,
        tempMinC: daily.temperature_2m_min[i] ?? null,
        rainProbabilityPercent: daily.precipitation_probability_max?.[i] ?? null,
        precipitationMm: daily.precipitation_sum?.[i] ?? null,
        windMaxKmh: daily.wind_speed_10m_max?.[i] ?? null,
      }));

      const matchedDay = requestedDate
        ? allDays.find((d) => d.date === requestedDate) ?? null
        : null;

      return {
        ok: true,
        tool: "get_weather_forecast",
        source: "Open-Meteo",
        retrievedAtIso: now.toISOString(),
        retrievedAtLondon: formatLondonTime(now),
        dataFreshness: "scheduled",
        freshnessNote: `Forecast in local timezone ${timezone} for ${formatLocationLabel(loc)}.`,
        data: {
          location: formatLocationLabel(loc),
          timezone,
          requestedDate,
          matchedDay,
          forecastDays: matchedDay ? [matchedDay] : allDays,
          units: { temperature: "°C", wind: "km/h", precipitation: "mm" },
          sources: [{ title: "Open-Meteo Weather Forecast", url: "https://open-meteo.com" }],
        },
      };
    } catch (err) {
      return this.handleError("get_weather_forecast", now, err);
    }
  }

  private handleError(tool: string, now: Date, err: unknown): FinancialToolResult {
    if (err instanceof OpenMeteoApiError) {
      return this.buildErrorResult(tool, now, err.code, err.message);
    }
    return this.buildErrorResult(
      tool,
      now,
      "unexpected_error",
      err instanceof Error ? err.message : "Unexpected error retrieving weather."
    );
  }

  private buildErrorResult(
    tool: string,
    now: Date,
    code: string,
    message: string
  ): FinancialToolResult {
    return {
      ok: false,
      tool,
      source: "Open-Meteo",
      retrievedAtIso: now.toISOString(),
      retrievedAtLondon: formatLondonTime(now),
      dataFreshness: "unavailable",
      freshnessNote: "Weather data temporarily unavailable.",
      error: { code, message },
    };
  }
}

export function getWeatherToolDefinitions(): PolyFunctionTool[] {
  return [
    {
      type: "function",
      name: "get_current_weather",
      description:
        "Retrieve live current weather conditions (temperature in Celsius, feels-like, condition, rain probability, humidity, wind) for any city or location via Open-Meteo.",
      parameters: {
        type: "object",
        properties: {
          location: {
            type: "string",
            description:
              "City or place name (e.g. 'London', 'Edinburgh', 'New York'). Optional if DEFAULT_LOCATION is configured.",
          },
        },
      },
    },
    {
      type: "function",
      name: "get_weather_forecast",
      description:
        "Retrieve daily weather forecast (high/low °C, rain probability, precipitation, wind, conditions) in the location's local timezone via Open-Meteo.",
      parameters: {
        type: "object",
        properties: {
          location: {
            type: "string",
            description:
              "City or place name (e.g. 'London', 'Manchester', 'Tokyo'). Optional if DEFAULT_LOCATION is configured.",
          },
          date: {
            type: "string",
            description:
              "Optional target date: 'today', 'tomorrow', or ISO date 'YYYY-MM-DD' (interpreted in the location's local timezone).",
          },
          days: {
            type: "number",
            description: "Number of forecast days to retrieve when no single date is requested (1-7, default 7).",
          },
        },
      },
    },
  ];
}

export function createWeatherCapabilityProvider(
  service: WeatherToolsService
): ToolCapabilityProvider {
  const definitions = getWeatherToolDefinitions();
  return {
    id: "weather",
    label: "Weather Intelligence (Open-Meteo)",
    isAvailable: () => true,
    getTools: () =>
      definitions.map((definition) => ({
        definition,
        capability: "weather",
        execute: (rawArgs: string) => service.executeTool(definition.name, rawArgs),
      })),
  };
}
