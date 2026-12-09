import { describe, expect, it } from "vitest";
import { getJarvisTools } from "../server/polyai/tools.js";
import { buildJarvisInstructions } from "../server/polyai/persona.js";
import {
  describePolyCloseCode,
  describePolyHandshakeError,
  isAllowedOrigin,
} from "../server/polyai/relay.js";
import {
  extractWakeCommand,
  isCasualAcknowledgement,
  isExplicitStopCommand,
  isStandbyPhrase,
} from "../server/polyai/conversationGate.js";
import { formatInvestigationMessage } from "../src/hooks/useJarvisSession.js";
import { extractWakeCommandLocal } from "../src/audio/wakeWordEngine.js";
import { ActivationAudioBuffer } from "../src/audio/activationBuffer.js";

describe("PolyAI JARVIS configuration", () => {
  it("registers all financial discovery tools and silent standby control tools", () => {
    const tools = getJarvisTools();
    const names = tools.map((t) => t.name);
    expect(names).toEqual([
      "search_stock",
      "get_stock_quote",
      "get_stock_fundamentals",
      "get_company_news",
      "get_market_news",
      "get_earnings_calendar",
      "get_market_movers",
      "get_market_overview",
      "enter_standby",
      "stay_silent",
      "set_language",
    ]);

    const enterStandby = tools.find((t) => t.name === "enter_standby");
    const staySilent = tools.find((t) => t.name === "stay_silent");
    expect(enterStandby?.poly_speech).toBe("none");
    expect(staySilent?.poly_speech).toBe("none");

    for (const tool of tools) {
      expect(tool.type).toBe("function");
      expect(tool.description.length).toBeGreaterThan(15);
      expect(tool.parameters.type).toBe("object");
    }
  });

  it("builds JARVIS persona with natural companion engagement, silence comfort, dynamic stock discovery, and UK English", () => {
    const instructions = buildJarvisInstructions(["NVDA", "AVGO", "PLTR"]);
    expect(instructions).toContain("JARVIS");
    expect(instructions).toContain("UK English");
    expect(instructions).toContain("GBP");
    expect(instructions).toContain("Europe/London");
    expect(instructions).toContain("natural conversational companion");
    expect(instructions).toContain("meaningful statement can invite a response");
    expect(instructions).toContain("comfortable with silence, without being excessively passive");
    expect(instructions).toContain("search_stock");
    expect(instructions).toContain("NOT an allowlist");
  });

  it("restricts WebSocket relay origins to localhost / 127.0.0.1", () => {
    expect(isAllowedOrigin("http://localhost:5173")).toBe(true);
    expect(isAllowedOrigin("http://127.0.0.1:8787")).toBe(true);
    expect(isAllowedOrigin("https://evil.example.com")).toBe(false);
  });

  it("maps PolyAI HTTP and WebSocket close codes to actionable user messages", () => {
    expect(describePolyHandshakeError(401)).toContain("401 Unauthorized");
    expect(describePolyHandshakeError(402)).toContain("insufficient credits");
    expect(describePolyHandshakeError(429)).toContain("concurrent session limit");
    expect(describePolyCloseCode(4402)).toContain("no remaining credit");
    expect(describePolyCloseCode(4408)).toContain("inactivity");
  });

  it("formats real backend investigation status messages from tool calls", () => {
    expect(formatInvestigationMessage("search_stock", '{"query":"Sandisk"}')).toBe(
      "Searching for Sandisk..."
    );
    expect(formatInvestigationMessage("get_stock_quote", '{"symbol":"sndk"}')).toBe(
      "Investigating SNDK..."
    );
    expect(formatInvestigationMessage("get_stock_fundamentals", '{"symbol":"ASML"}')).toBe(
      "Analysing fundamentals for ASML..."
    );
    expect(formatInvestigationMessage("get_company_news", '{"symbol":"NVDA"}')).toBe(
      "Analysing company news for NVDA..."
    );
    expect(formatInvestigationMessage("get_earnings_calendar", "{}")).toBe(
      "Checking earnings calendar..."
    );
    expect(formatInvestigationMessage("get_market_overview", "{}")).toBe(
      "Preparing market briefing..."
    );
  });
});

describe("Application-level conversation gating", () => {
  it("recognises explicit stop commands and standalone standby phrases without suppressing meaningful remarks", () => {
    expect(isExplicitStopCommand("Stop talking")).toBe(true);
    expect(isExplicitStopCommand("Go quiet")).toBe(true);
    expect(isExplicitStopCommand("Stand by")).toBe(true);
    expect(isExplicitStopCommand("Be quiet")).toBe(true);
    expect(isExplicitStopCommand("Thank you, that's all.")).toBe(false);

    expect(isStandbyPhrase("Thank you, that's all.")).toBe(true);
    expect(isStandbyPhrase("That's all.")).toBe(true);
    expect(isStandbyPhrase("I'm good for now")).toBe(true);
    expect(isStandbyPhrase("All good, thanks")).toBe(true);
    expect(isStandbyPhrase("That's enough.")).toBe(true);
    expect(isStandbyPhrase("Go quiet")).toBe(true);
    expect(isStandbyPhrase("Stand by")).toBe(true);
    expect(isStandbyPhrase("Stop talking")).toBe(true);
    expect(isStandbyPhrase("Be quiet")).toBe(true);

    // Meaningful statements or utterances merely containing "all good" / "thanks" / "okay" must NOT trigger standby
    expect(isStandbyPhrase("All good")).toBe(false);
    expect(isStandbyPhrase("This is actually working really well.")).toBe(false);
    expect(isStandbyPhrase("All good, I wonder why Nvidia is falling.")).toBe(false);
    expect(isStandbyPhrase("Thanks, I think Broadcom might be a good investment.")).toBe(false);
    expect(isStandbyPhrase("Why is Nvidia dropping today?")).toBe(false);
  });

  it("recognises isolated filler acknowledgements without blocking meaningful statements or opinions", () => {
    expect(isCasualAcknowledgement("okay")).toBe(true);
    expect(isCasualAcknowledgement("cool")).toBe(true);
    expect(isCasualAcknowledgement("got it")).toBe(true);
    expect(isCasualAcknowledgement("yeah")).toBe(true);

    // Expressive remarks, opinions, indirect questions, and statements must NOT be deterministically suppressed
    expect(isCasualAcknowledgement("Okay, I think Broadcom might be a good investment.")).toBe(false);
    expect(isCasualAcknowledgement("Okay, what about Broadcom?")).toBe(false);
    expect(isCasualAcknowledgement("This is actually working really well.")).toBe(false);
    expect(isCasualAcknowledgement("I don't think the market will recover tomorrow.")).toBe(false);
    expect(isCasualAcknowledgement("I'm thinking of investing in Broadcom.")).toBe(false);
    expect(isCasualAcknowledgement("I wonder why Nvidia is falling.")).toBe(false);
    expect(isCasualAcknowledgement("that's interesting")).toBe(false);
  });

  it("extracts deliberate wake-word reactivation and rejects accidental background mentions", () => {
    expect(extractWakeCommand("Hey JARVIS")).toEqual({ woke: true, prompt: null });
    expect(extractWakeCommand("Hey JARVIS.")).toEqual({ woke: true, prompt: null });
    expect(extractWakeCommand("OK JARVIS")).toEqual({ woke: true, prompt: null });
    expect(extractWakeCommand("Hi JARVIS, give me a market briefing.")).toEqual({
      woke: true,
      prompt: "give me a market briefing.",
    });
    expect(extractWakeCommand("JARVIS, what's happening with Nvidia?")).toEqual({
      woke: true,
      prompt: "what's happening with Nvidia?",
    });
    expect(extractWakeCommand("hey jarvis check Broadcom earnings")).toEqual({
      woke: true,
      prompt: "check Broadcom earnings",
    });

    // Accidental background mentions must NOT trigger activation
    expect(extractWakeCommand("Can you pass the salt?")).toEqual({
      woke: false,
      prompt: null,
    });
    expect(extractWakeCommand("I was telling Sarah about Jarvis yesterday")).toEqual({
      woke: false,
      prompt: null,
    });
    expect(extractWakeCommand("Jarvis is a great AI assistant")).toEqual({
      woke: false,
      prompt: null,
    });
    expect(extractWakeCommand("Did you hear what Jarvis said earlier?")).toEqual({
      woke: false,
      prompt: null,
    });
    expect(extractWakeCommand("Jarvis")).toEqual({
      woke: false,
      prompt: null,
    });

    // Local wake-word parser stays in sync with server gate
    expect(extractWakeCommandLocal("Hey JARVIS, give me a market briefing")).toEqual({
      woke: true,
      prompt: "give me a market briefing",
    });
    expect(extractWakeCommandLocal("We talked about Jarvis at lunch")).toEqual({
      woke: false,
      prompt: null,
    });
  });
});

describe("ActivationAudioBuffer", () => {
  it("stores bounded PCM16 frames in chronological order and clears immediately after drain", () => {
    const buffer = new ActivationAudioBuffer(3);
    buffer.push(new Int16Array([1, 2]));
    buffer.push(new Int16Array([3, 4]));
    buffer.push(new Int16Array([5, 6]));
    buffer.push(new Int16Array([7, 8])); // evicts oldest [1, 2]

    expect(buffer.size()).toBe(3);

    const drained = buffer.drain();
    expect(drained.map((f) => Array.from(f))).toEqual([
      [3, 4],
      [5, 6],
      [7, 8],
    ]);

    // Buffer must be empty after drain so stale audio is never replayed
    expect(buffer.size()).toBe(0);
    expect(buffer.drain()).toEqual([]);
  });

  it("discards buffered frames immediately when cleared (e.g. on mute)", () => {
    const buffer = new ActivationAudioBuffer(5);
    buffer.push(new Int16Array([10, 20]));
    buffer.push(new Int16Array([30, 40]));
    expect(buffer.size()).toBe(2);

    buffer.clear();
    expect(buffer.size()).toBe(0);
    expect(buffer.drain()).toEqual([]);
  });
});
