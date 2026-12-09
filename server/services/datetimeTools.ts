import type {
  PolyFunctionTool,
  ToolCapabilityProvider,
} from "../agent/toolRegistry.js";
import {
  formatIsoDate,
  formatLondonTime,
  type FinancialToolResult,
} from "./financialTools.js";

function parseJsonArgs(raw: string): Record<string, unknown> {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function getCurrentDateTimeResult(
  rawArgs: string,
  defaultTimezone = "Europe/London",
  now = new Date()
): FinancialToolResult {
  const args = parseJsonArgs(rawArgs);
  const requestedTz =
    typeof args.timezone === "string" && args.timezone.trim() ? args.timezone.trim() : "";
  const timezone = requestedTz && isValidTimezone(requestedTz) ? requestedTz : defaultTimezone;

  const formattedLocal = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZoneName: "short",
  }).format(now);

  const dayOfWeek = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    weekday: "long",
  }).format(now);

  const todayIso = formatIsoDate(now, timezone);
  const tomorrowIso = formatIsoDate(new Date(now.getTime() + 24 * 60 * 60 * 1000), timezone);
  const yesterdayIso = formatIsoDate(new Date(now.getTime() - 24 * 60 * 60 * 1000), timezone);

  return {
    ok: true,
    tool: "get_current_datetime",
    source: "Local Server Clock",
    retrievedAtIso: now.toISOString(),
    retrievedAtLondon: formatLondonTime(now),
    dataFreshness: "live",
    freshnessNote: `Live server clock in ${timezone}.`,
    data: {
      timezone,
      formattedLocal,
      dayOfWeek,
      todayIso,
      tomorrowIso,
      yesterdayIso,
      utcIso: now.toISOString(),
    },
  };
}

export function getDateTimeToolDefinitions(): PolyFunctionTool[] {
  return [
    {
      type: "function",
      name: "get_current_datetime",
      description:
        "Retrieve the exact current date, day of week, and live clock time from the local server (defaults to Europe/London). Use this whenever the user asks the current time or date, or to accurately resolve relative dates ('today', 'tomorrow', 'yesterday', 'next Friday') during long-running sessions.",
      parameters: {
        type: "object",
        properties: {
          timezone: {
            type: "string",
            description: "Optional IANA timezone name (defaults to 'Europe/London').",
          },
        },
      },
    },
  ];
}

export function createDateTimeCapabilityProvider(
  defaultTimezone = "Europe/London"
): ToolCapabilityProvider {
  const definitions = getDateTimeToolDefinitions();
  return {
    id: "datetime",
    label: "Live Clock & Date (Server)",
    isAvailable: () => true,
    getTools: () =>
      definitions.map((definition) => ({
        definition,
        capability: "datetime",
        execute: async (rawArgs: string) =>
          getCurrentDateTimeResult(rawArgs, defaultTimezone, new Date()),
      })),
  };
}
