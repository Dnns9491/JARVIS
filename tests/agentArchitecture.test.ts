import { describe, expect, it, vi } from "vitest";
import { buildJarvisInstructions } from "../server/agent/persona.js";
import {
  createControlCapabilityProvider,
  createDefaultToolRegistry,
  ToolRegistry,
} from "../server/agent/toolRegistry.js";
import {
  isEmptyOrInvalidTranscript,
  isExplicitStopCommand,
  isStandbyPhrase,
  isCasualAcknowledgement,
} from "../server/agent/conversationGate.js";
import { FinancialToolsService } from "../server/services/financialTools.js";
import { FinnhubClient } from "../server/services/finnhub.js";

describe("Modular JARVIS Persona Composition", () => {
  it("composes all required sections with no duplicated section headings", () => {
    const prompt = buildJarvisInstructions({
      watchlist: ["NVDA", "AVGO"],
      availableCapabilities: ["financial", "control"],
      availableTools: ["search_stock", "get_stock_quote", "enter_standby", "stay_silent"],
      timezone: "Europe/London",
      now: new Date("2026-12-09T14:30:00Z"),
    });

    const expectedHeadings = [
      "IDENTITY & PERSONALITY",
      "CONVERSATIONAL BEHAVIOUR",
      "FINANCIAL INTELLIGENCE",
      "GENERAL KNOWLEDGE, RESEARCH & TOOL SELECTION",
      "SECURITY & DATA INTEGRITY",
      "RUNTIME CONTEXT",
    ];

    for (const heading of expectedHeadings) {
      const occurrences = prompt.split(heading).length - 1;
      expect(occurrences).toBe(1);
    }

    // Dynamic runtime context checks
    expect(prompt).toContain("2026-12-09");
    expect(prompt).toContain("Europe/London");
    expect(prompt).toContain("NVDA, AVGO");
    expect(prompt).toContain("search_stock, get_stock_quote, enter_standby, stay_silent");
    // Unconfigured research tools must not be claimed as available
    expect(prompt).toContain("Live web search is NOT currently configured");
    expect(prompt).toContain("Live weather tools are NOT currently configured");
  });

  it("omits financial instructions and watchlist when financial capability is unavailable", () => {
    const prompt = buildJarvisInstructions({
      watchlist: ["NVDA", "AVGO"],
      availableCapabilities: ["control"],
      availableTools: ["enter_standby", "stay_silent"],
      now: new Date("2026-12-09T14:30:00Z"),
    });

    expect(prompt).toContain("IDENTITY & PERSONALITY");
    expect(prompt).toContain("CONVERSATIONAL BEHAVIOUR");
    expect(prompt).toContain("SECURITY & DATA INTEGRITY");
    expect(prompt).not.toContain("FINANCIAL INTELLIGENCE");
    expect(prompt).not.toContain("NVDA, AVGO");
  });

  it("generates fresh dynamic date/time context across calls", () => {
    const morning = buildJarvisInstructions(["NVDA"], new Date("2026-06-15T08:00:00Z"));
    const nextDay = buildJarvisInstructions(["NVDA"], new Date("2026-06-16T18:00:00Z"));

    expect(morning).toContain("2026-06-15");
    expect(nextDay).toContain("2026-06-16");
    expect(morning).not.toBe(nextDay);
  });
});

describe("ToolRegistry capability gating and execution", () => {
  it("does not register or advertise financial tools when FINNHUB_API_KEY is missing", () => {
    const finnhub = new FinnhubClient({ apiKey: "" });
    const financialTools = new FinancialToolsService(finnhub, ["NVDA"]);
    const registry = createDefaultToolRegistry({ finnhubApiKey: "", tavilyApiKey: "" }, financialTools);

    expect(registry.hasCapability("financial")).toBe(false);
    expect(registry.hasCapability("web_search")).toBe(false);
    expect(registry.hasCapability("weather")).toBe(true);
    expect(registry.hasCapability("datetime")).toBe(true);
    expect(registry.hasCapability("control")).toBe(true);
    expect(registry.getToolNames()).toEqual([
      "get_current_weather",
      "get_weather_forecast",
      "get_current_datetime",
      "enter_standby",
      "stay_silent",
      "set_language",
    ]);
    expect(registry.hasTool("get_stock_quote")).toBe(false);
  });

  it("registers financial and control tools when FINNHUB_API_KEY is configured and dispatches execution", async () => {
    const finnhub = new FinnhubClient({ apiKey: "test-key" });
    const financialTools = new FinancialToolsService(finnhub, ["NVDA"]);
    const spy = vi.spyOn(financialTools, "executeTool").mockResolvedValue({
      ok: true,
      tool: "get_stock_quote",
      source: "Finnhub",
      retrievedAtIso: "2026-12-09T14:30:00.000Z",
      retrievedAtLondon: "9 Dec 2026, 14:30 GMT",
      dataFreshness: "live",
      freshnessNote: "Live quote",
      data: { symbol: "NVDA", currentPrice: 140 },
    });

    const registry = createDefaultToolRegistry(
      { finnhubApiKey: "test-key", tavilyApiKey: "" },
      financialTools
    );

    expect(registry.hasCapability("financial")).toBe(true);
    expect(registry.hasTool("search_stock")).toBe(true);
    expect(registry.hasTool("get_stock_quote")).toBe(true);
    expect(registry.getPolyTools().length).toBe(14);

    const res = await registry.executeTool("get_stock_quote", '{"symbol":"NVDA"}');
    expect(res.ok).toBe(true);
    expect(spy).toHaveBeenCalledWith("get_stock_quote", '{"symbol":"NVDA"}');
  });

  it("returns a structured error when executing an unavailable or unknown tool", async () => {
    const registry = new ToolRegistry().registerProvider(createControlCapabilityProvider());
    const res = await registry.executeTool("web_search", '{"query":"test"}');
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("tool_unavailable");
  });

  it("prevents duplicate tool registrations across providers", () => {
    const registry = new ToolRegistry().registerProvider(createControlCapabilityProvider());
    expect(() => registry.registerProvider(createControlCapabilityProvider())).toThrow(
      /Duplicate tool registration/
    );
  });
});

describe("ConversationGate empty transcript and deterministic guards", () => {
  it("detects empty or punctuation-only transcripts", () => {
    expect(isEmptyOrInvalidTranscript("")).toBe(true);
    expect(isEmptyOrInvalidTranscript("   ")).toBe(true);
    expect(isEmptyOrInvalidTranscript("... !?")).toBe(true);
    expect(isEmptyOrInvalidTranscript("I wonder why Nvidia is falling")).toBe(false);
  });

  it("keeps explicit stop/standby deterministic without blocking meaningful remarks", () => {
    expect(isExplicitStopCommand("stop talking")).toBe(true);
    expect(isStandbyPhrase("thanks, that's all")).toBe(true);
    expect(isCasualAcknowledgement("got it")).toBe(true);
    expect(isStandbyPhrase("I'm thinking of investing in Broadcom.")).toBe(false);
    expect(isCasualAcknowledgement("I'm thinking of investing in Broadcom.")).toBe(false);
  });
});
