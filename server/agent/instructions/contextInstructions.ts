import { formatIsoDate, formatLondonTime } from "../../services/financialTools.js";

export interface RuntimeContextOptions {
  watchlist: string[];
  availableCapabilities: string[];
  availableTools?: string[];
  defaultLocation?: string;
  timezone?: string;
  now?: Date;
}

/**
 * Dynamic runtime context generated fresh on every session initialisation
 * so date, time, watchlist, and active capabilities never become stale.
 */
export function buildContextInstructions(options: RuntimeContextOptions): string {
  const now = options.now ?? new Date();
  const timezone = options.timezone ?? "Europe/London";
  const formattedTime = formatLondonTime(now);
  const isoDate = formatIsoDate(now, timezone);

  const lines = [
    "RUNTIME CONTEXT",
    `- Default timezone: ${timezone}.`,
    `- Session start date and time: ${formattedTime} (ISO date: ${isoDate}).`,
    `- Active capabilities: ${
      options.availableCapabilities.length > 0
        ? options.availableCapabilities.join(", ")
        : "conversation only"
    }.`,
  ];

  if (options.defaultLocation && options.defaultLocation.trim()) {
    lines.push(`- Default weather location (when user omits a city): ${options.defaultLocation.trim()}.`);
  }

  if (options.availableTools && options.availableTools.length > 0) {
    lines.push(`- Available tools: ${options.availableTools.join(", ")}.`);
  }

  if (options.availableCapabilities.includes("financial") && options.watchlist.length > 0) {
    lines.push(
      `- Personalised watchlist (monitoring scans only — NOT an allowlist): ${options.watchlist.join(", ")}.`
    );
  }

  return lines.join("\n");
}
