import { buildIdentityInstructions } from "./instructions/identity.js";
import { buildConversationalInstructions } from "./instructions/conversationalInstructions.js";
import { buildFinancialInstructions } from "./instructions/financialInstructions.js";
import { buildResearchInstructions } from "./instructions/researchInstructions.js";
import { buildSecurityInstructions } from "./instructions/securityInstructions.js";
import { buildContextInstructions } from "./instructions/contextInstructions.js";
import type { ToolCapabilityId } from "./toolRegistry.js";
import type { JarvisUserSettings } from "./settings.js";

export interface JarvisPersonaOptions {
  watchlist: string[];
  availableCapabilities?: ToolCapabilityId[];
  availableTools?: string[];
  defaultLocation?: string;
  timezone?: string;
  settings?: Partial<JarvisUserSettings>;
  now?: Date;
}

/**
 * Central persona composer for JARVIS.
 * Composes independent instruction modules cleanly and includes capability-specific
 * instructions only when their corresponding capabilities are configured and available.
 *
 * Accepts either a legacy `(watchlist, now)` signature or a structured options object.
 */
export function buildJarvisInstructions(
  watchlistOrOptions: string[] | JarvisPersonaOptions,
  now = new Date()
): string {
  const options: JarvisPersonaOptions = Array.isArray(watchlistOrOptions)
    ? {
        watchlist: watchlistOrOptions,
        availableCapabilities: ["financial", "control"],
        now,
      }
    : watchlistOrOptions;

  const capabilities = options.availableCapabilities ?? ["financial", "control"];
  const hasFinancial = capabilities.includes("financial");
  const hasWebSearch = capabilities.includes("web_search");
  const hasWeather = capabilities.includes("weather");
  const hasDateTime = capabilities.includes("datetime");

  const sections = [
    buildIdentityInstructions(),
    buildConversationalInstructions(options.settings),
    hasFinancial ? buildFinancialInstructions() : "",
    buildResearchInstructions({ hasFinancial, hasWebSearch, hasWeather, hasDateTime }),
    buildSecurityInstructions(),
    buildContextInstructions({
      watchlist: options.watchlist,
      availableCapabilities: capabilities,
      availableTools: options.availableTools,
      defaultLocation: options.defaultLocation,
      timezone: options.timezone,
      now: options.now ?? now,
    }),
  ];

  return sections.filter(Boolean).join("\n\n");
}
