export type OpenMeteoErrorCode =
  | "location_not_found"
  | "bad_request"
  | "rate_limited"
  | "timeout"
  | "upstream_error"
  | "network_error";

export class OpenMeteoApiError extends Error {
  readonly code: OpenMeteoErrorCode;
  readonly status?: number;

  constructor(code: OpenMeteoErrorCode, message: string, options?: { status?: number }) {
    super(message);
    this.name = "OpenMeteoApiError";
    this.code = code;
    this.status = options?.status;
  }
}

export interface GeocodedLocation {
  name: string;
  country: string;
  admin1?: string;
  latitude: number;
  longitude: number;
  timezone: string;
}

export interface OpenMeteoForecastResponse {
  latitude: number;
  longitude: number;
  timezone: string;
  timezone_abbreviation?: string;
  current?: {
    time: string;
    temperature_2m: number;
    apparent_temperature: number;
    relative_humidity_2m: number;
    precipitation: number;
    rain?: number;
    weather_code: number;
    wind_speed_10m: number;
    is_day?: number;
  };
  daily?: {
    time: string[];
    weather_code: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_probability_max?: (number | null)[];
    precipitation_sum?: (number | null)[];
    wind_speed_10m_max?: (number | null)[];
  };
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export interface OpenMeteoClientOptions {
  geocodingBaseUrl?: string;
  forecastBaseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/**
 * Maps WMO Weather Interpretation Codes to natural UK English descriptions.
 */
export function describeWmoWeatherCode(code: number): string {
  switch (code) {
    case 0:
      return "Clear sky";
    case 1:
      return "Mainly clear";
    case 2:
      return "Partly cloudy";
    case 3:
      return "Overcast";
    case 45:
      return "Fog";
    case 48:
      return "Depositing rime fog";
    case 51:
      return "Light drizzle";
    case 53:
      return "Moderate drizzle";
    case 55:
      return "Dense drizzle";
    case 56:
    case 57:
      return "Freezing drizzle";
    case 61:
      return "Slight rain";
    case 63:
      return "Moderate rain";
    case 65:
      return "Heavy rain";
    case 66:
    case 67:
      return "Freezing rain";
    case 71:
      return "Slight snowfall";
    case 73:
      return "Moderate snowfall";
    case 75:
      return "Heavy snowfall";
    case 77:
      return "Snow grains";
    case 80:
      return "Slight rain showers";
    case 81:
      return "Moderate rain showers";
    case 82:
      return "Heavy rain showers";
    case 85:
    case 86:
      return "Snow showers";
    case 95:
      return "Thunderstorm";
    case 96:
    case 99:
      return "Thunderstorm with hail";
    default:
      return "Mixed conditions";
  }
}

/**
 * Lightweight HTTP client for Open-Meteo Geocoding & Forecast APIs.
 * No API key required for personal non-commercial use.
 */
export class OpenMeteoClient {
  private readonly geocodingBaseUrl: string;
  private readonly forecastBaseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly geoCache = new Map<string, CacheEntry<GeocodedLocation>>();
  private readonly forecastCache = new Map<string, CacheEntry<OpenMeteoForecastResponse>>();

  constructor(options: OpenMeteoClientOptions = {}) {
    this.geocodingBaseUrl = (
      options.geocodingBaseUrl ?? "https://geocoding-api.open-meteo.com/v1"
    ).replace(/\/+$/, "");
    this.forecastBaseUrl = (
      options.forecastBaseUrl ?? "https://api.open-meteo.com/v1"
    ).replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 8_000;
  }

  async geocode(locationQuery: string): Promise<GeocodedLocation> {
    const clean = locationQuery.trim();
    if (!clean) {
      throw new OpenMeteoApiError("bad_request", "A location name is required.");
    }

    const cacheKey = clean.toLowerCase();
    const cached = this.geoCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const url = `${this.geocodingBaseUrl}/search?name=${encodeURIComponent(
      clean
    )}&count=5&language=en&format=json`;

    const data = await this.fetchJson<{
      results?: Array<{
        name: string;
        country?: string;
        admin1?: string;
        latitude: number;
        longitude: number;
        timezone?: string;
      }>;
    }>(url);

    const best = data.results?.[0];
    if (!best) {
      throw new OpenMeteoApiError(
        "location_not_found",
        `Could not find a location matching "${clean}".`
      );
    }

    const location: GeocodedLocation = {
      name: best.name,
      country: best.country ?? "",
      admin1: best.admin1,
      latitude: best.latitude,
      longitude: best.longitude,
      timezone: best.timezone ?? "auto",
    };

    // Geocoding coordinates are stable; cache for 15 minutes
    this.geoCache.set(cacheKey, { value: location, expiresAt: Date.now() + 15 * 60_000 });
    return location;
  }

  async getForecast(
    latitude: number,
    longitude: number,
    forecastDays = 7
  ): Promise<OpenMeteoForecastResponse> {
    const days = Math.min(Math.max(Math.round(forecastDays), 1), 10);
    const cacheKey = `${latitude.toFixed(3)},${longitude.toFixed(3)},${days}`;
    const cached = this.forecastCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const params = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      timezone: "auto",
      temperature_unit: "celsius",
      wind_speed_unit: "kmh",
      precipitation_unit: "mm",
      forecast_days: String(days),
      current:
        "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,rain,weather_code,wind_speed_10m,is_day",
      daily:
        "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max",
    });

    const data = await this.fetchJson<OpenMeteoForecastResponse>(
      `${this.forecastBaseUrl}/forecast?${params.toString()}`
    );

    // Cache weather forecast for 10 minutes
    this.forecastCache.set(cacheKey, { value: data, expiresAt: Date.now() + 10 * 60_000 });
    return data;
  }

  private async fetchJson<T>(url: string): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });

      if (!response.ok) {
        if (response.status === 429) {
          throw new OpenMeteoApiError(
            "rate_limited",
            "Open-Meteo rate limit reached. Please try again shortly.",
            { status: 429 }
          );
        }
        if (response.status === 400) {
          throw new OpenMeteoApiError(
            "bad_request",
            `Open-Meteo rejected the request (HTTP ${response.status}).`,
            { status: 400 }
          );
        }
        throw new OpenMeteoApiError(
          "upstream_error",
          `Open-Meteo service returned HTTP ${response.status}.`,
          { status: response.status }
        );
      }

      return (await response.json()) as T;
    } catch (err) {
      if (err instanceof OpenMeteoApiError) {
        throw err;
      }
      if (err instanceof Error && err.name === "AbortError") {
        throw new OpenMeteoApiError(
          "timeout",
          `Open-Meteo request timed out after ${this.timeoutMs}ms.`
        );
      }
      throw new OpenMeteoApiError(
        "network_error",
        err instanceof Error ? err.message : "Network error contacting Open-Meteo."
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
