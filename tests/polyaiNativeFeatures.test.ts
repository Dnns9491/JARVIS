import { describe, expect, it } from "vitest";
import {
  DEFAULT_USER_SETTINGS,
  isValidVoiceId,
  normaliseUserSettings,
  resolveLanguageOption,
  resolvePolyResponseLanguage,
  stripSpeechControlTags,
  SUPPORTED_LANGUAGES,
  VERIFIED_CARTESIA_VOICES,
} from "../server/agent/settings.js";
import { buildJarvisInstructions } from "../server/agent/persona.js";
import { isExplicitStopCommand, isStandbyPhrase } from "../server/agent/conversationGate.js";
import { createControlCapabilityProvider } from "../server/agent/toolRegistry.js";
import { stripSpeechTagsForDisplay } from "../src/utils/settingsStorage.js";

describe("PolyAI Multilingual, Voice & Settings Configuration", () => {
  it("supports all documented languages and resolves poly_response_language accurately", () => {
    const codes = SUPPORTED_LANGUAGES.map((l) => l.code);
    expect(codes).toEqual([
      "auto",
      "en-GB",
      "es",
      "fr",
      "de",
      "nl",
      "pt",
      "ar",
      "ja",
      "zh",
    ]);

    expect(
      resolvePolyResponseLanguage({ ...DEFAULT_USER_SETTINGS, language: "es" })
    ).toBe("es");
    expect(
      resolvePolyResponseLanguage({ ...DEFAULT_USER_SETTINGS, language: "en-GB" })
    ).toBe("en-GB");
    expect(
      resolvePolyResponseLanguage({ ...DEFAULT_USER_SETTINGS, language: "auto" })
    ).toBeNull();

    expect(resolveLanguageOption("Spanish")?.code).toBe("es");
    expect(resolveLanguageOption("Mandarin")?.code).toBe("zh");
    expect(resolveLanguageOption("English")?.code).toBe("en-GB");
    expect(resolveLanguageOption("automatic")?.code).toBe("auto");
  });

  it("exposes verified Cartesia voice presets and validates voice IDs", () => {
    expect(VERIFIED_CARTESIA_VOICES.some((v) => v.id === "default")).toBe(true);
    expect(
      VERIFIED_CARTESIA_VOICES.some((v) => v.id === "ef191366-f52f-447a-a398-ed8c0f2943a1")
    ).toBe(true);
    expect(isValidVoiceId("default")).toBe(true);
    expect(isValidVoiceId("ef191366-f52f-447a-a398-ed8c0f2943a1")).toBe(true);
    expect(isValidVoiceId("not-a-valid-voice")).toBe(false);

    const sanitised = normaliseUserSettings({
      voiceId: "invalid-voice",
      language: "xx-INVALID",
      responseDetail: "concise",
      humourLevel: "witty",
      expressiveSpeech: false,
    });
    expect(sanitised.voiceId).toBe("default");
    expect(sanitised.language).toBe("en-GB");
    expect(sanitised.responseDetail).toBe("concise");
    expect(sanitised.humourLevel).toBe("witty");
    expect(sanitised.expressiveSpeech).toBe(false);
  });

  it("strips Cartesia expressive speech tags cleanly from displayed transcripts", () => {
    const raw =
      '[laughter] <emotion value="excited"/> Good news, Sir — Nvidia is up 4% today. [reassuring] Everything else looks steady.';
    const expected = "Good news, Sir — Nvidia is up 4% today. Everything else looks steady.";
    expect(stripSpeechControlTags(raw).trim()).toBe(expected);
    expect(stripSpeechTagsForDisplay(raw).trim()).toBe(expected);
  });

  it("adapts composed persona instructions for language, expressive speech, detail, and humour", () => {
    const spanishExpressive = buildJarvisInstructions({
      watchlist: ["NVDA"],
      availableCapabilities: ["financial", "control"],
      settings: {
        language: "es",
        autoLanguageSwitch: true,
        expressiveSpeech: true,
        responseDetail: "concise",
        humourLevel: "witty",
      },
    });
    expect(spanishExpressive).toContain("Active Language: Spanish");
    expect(spanishExpressive).toContain("[laughter]");
    expect(spanishExpressive).toContain("1–2 sentences");
    expect(spanishExpressive).toContain("WITHOUT calling set_language");

    const disabledExpressive = buildJarvisInstructions({
      watchlist: ["NVDA"],
      availableCapabilities: ["control"],
      settings: {
        language: "auto",
        expressiveSpeech: false,
        responseDetail: "detailed",
        humourLevel: "off",
      },
    });
    expect(disabledExpressive).toContain("Multilingual Mode (Automatic)");
    expect(disabledExpressive).toContain("Expressive Speech is disabled");
    expect(disabledExpressive).toContain("free of jokes or dry wit");
  });

  it("recognises multilingual explicit stop and standby commands and registers set_language", () => {
    expect(isExplicitStopCommand("para de hablar")).toBe(true);
    expect(isExplicitStopCommand("arrête de parler")).toBe(true);
    expect(isExplicitStopCommand("hör auf zu reden")).toBe(true);
    expect(isStandbyPhrase("gracias, eso es todo")).toBe(true);
    expect(isStandbyPhrase("merci, c'est tout")).toBe(true);
    expect(isStandbyPhrase("das war's, danke")).toBe(true);
    expect(isStandbyPhrase("dat was het")).toBe(true);
    expect(isStandbyPhrase("só isso, obrigado")).toBe(true);

    const controlTools = createControlCapabilityProvider()
      .getTools()
      .map((t) => t.definition.name);
    expect(controlTools).toContain("set_language");
  });
});
