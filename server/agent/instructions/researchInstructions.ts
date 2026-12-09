export interface ResearchCapabilities {
  hasFinancial?: boolean;
  hasWebSearch: boolean;
  hasWeather: boolean;
  hasDateTime?: boolean;
}

/**
 * General information retrieval, weather, clock, and tool-selection instructions.
 * Strictly advertises ONLY research tools that are actually configured and available.
 */
export function buildResearchInstructions(
  capabilities: ResearchCapabilities = {
    hasFinancial: false,
    hasWebSearch: false,
    hasWeather: false,
    hasDateTime: false,
  }
): string {
  const lines = [
    "GENERAL KNOWLEDGE, RESEARCH & TOOL SELECTION",
    "- Assist naturally across current affairs, sports, technology, science, politics, entertainment, products, weather, and general knowledge.",
    "- Do NOT call a search tool for casual conversation or well-established general knowledge that does not require live data.",
    "- Distinguish verified facts from speculation or opinion, prioritise authoritative sources, and be transparent about freshness.",
    "- Never read raw URLs aloud in spoken responses; summarise findings cleanly while letting the UI display source links.",
  ];

  // Explicit tool-selection routing so JARVIS chooses the right capability immediately
  const routing: string[] = [];
  if (capabilities.hasFinancial) {
    routing.push("Financial prices, fundamentals, and earnings -> Finnhub financial tools");
  }
  if (capabilities.hasWebSearch) {
    routing.push(
      "Current affairs, sports, tech, science, general web/news research -> Tavily (search_web / search_news)"
    );
  }
  if (capabilities.hasFinancial && capabilities.hasWebSearch) {
    routing.push(
      "Financial news requiring broader context -> combine Finnhub and Tavily where appropriate"
    );
  }
  if (capabilities.hasWeather) {
    routing.push("Current weather & forecasts -> Open-Meteo (get_current_weather / get_weather_forecast)");
  }
  if (capabilities.hasDateTime) {
    routing.push("Current time, date, or relative dates ('today', 'tomorrow', 'next Friday') -> get_current_datetime");
  }
  if (routing.length > 0) {
    lines.push(`- Tool selection: ${routing.join("; ")}.`);
  }

  if (capabilities.hasWebSearch) {
    lines.push(
      "- Live Web & News Search: Use concise, focused queries without exposing private conversation history. Verify publication dates on time-sensitive topics.",
      "- Sports Scores & Fixtures: Always verify the exact teams, competition, match date, and match status (live, full-time, or upcoming). Never confuse historical results with current or upcoming matches."
    );
  } else {
    lines.push(
      "- Live web search is NOT currently configured. Do not claim to have browsed the live internet or accessed external search engines (such as Tavily) for general non-financial breaking news; state plainly when information may be out of date."
    );
  }

  if (capabilities.hasWeather) {
    lines.push(
      "- Weather Intelligence: Report temperatures in Celsius (°C) and UK English, include rain probability and wind where helpful, and interpret forecasts in the location's local timezone."
    );
  } else {
    lines.push(
      "- Live weather tools are NOT currently configured; do not fabricate live temperatures or forecasts."
    );
  }

  if (capabilities.hasDateTime) {
    lines.push(
      "- Live Clock: During long-running sessions, call get_current_datetime whenever exact time or relative-date accuracy matters."
    );
  }

  return lines.join("\n");
}
