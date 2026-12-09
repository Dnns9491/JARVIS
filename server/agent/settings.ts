/**
 * Shared JARVIS voice, language, and conversational preference definitions.
 * Contains ONLY verified public Cartesia voice IDs (from docs.cartesia.ai and
 * PolyAI's official Dialog-RSN-1 sample) and documented Dialog-RSN-1 language codes.
 */

export type ResponseDetailLevel = "concise" | "balanced" | "detailed";
export type HumourLevel = "off" | "subtle" | "witty";

export interface SupportedLanguageOption {
  code: string;
  label: string;
  nativeName: string;
  polyLanguageTag: string | null;
}

export const SUPPORTED_LANGUAGES: readonly SupportedLanguageOption[] = [
  { code: "auto", label: "Automatic (Follow User)", nativeName: "Auto", polyLanguageTag: null },
  { code: "en-GB", label: "English (UK Default)", nativeName: "English", polyLanguageTag: "en-GB" },
  { code: "es", label: "Spanish", nativeName: "Español", polyLanguageTag: "es" },
  { code: "fr", label: "French", nativeName: "Français", polyLanguageTag: "fr" },
  { code: "de", label: "German", nativeName: "Deutsch", polyLanguageTag: "de" },
  { code: "nl", label: "Dutch", nativeName: "Nederlands", polyLanguageTag: "nl" },
  { code: "pt", label: "Portuguese", nativeName: "Português", polyLanguageTag: "pt" },
  { code: "ar", label: "Arabic", nativeName: "العربية", polyLanguageTag: "ar" },
  { code: "ja", label: "Japanese", nativeName: "日本語", polyLanguageTag: "ja" },
  { code: "zh", label: "Mandarin Chinese", nativeName: "中文", polyLanguageTag: "zh" },
] as const;

export interface VoiceOption {
  id: string;
  name: string;
  category: "default" | "british_male" | "calm_female" | "professional" | "multilingual";
  description: string;
  locale: string;
}

/**
 * Verified public Cartesia Sonic voice IDs documented at:
 * - https://docs.cartesia.ai/build-with-cartesia/tts-models/latest
 * - https://github.com/polyai/dialog-rsn-1-realtime-agents
 */
export const VERIFIED_CARTESIA_VOICES: readonly VoiceOption[] = [
  {
    id: "default",
    name: "Deployment Default",
    category: "default",
    description: "PolyAI deployment default voice (or POLY_VOICE_ID from .env)",
    locale: "en-GB",
  },
  {
    id: "ef191366-f52f-447a-a398-ed8c0f2943a1",
    name: "Archie (British Male)",
    category: "british_male",
    description: "Sophisticated British male voice (Cartesia Sonic en-GB)",
    locale: "en-GB",
  },
  {
    id: "62ae83ad-4f6a-430b-af41-a9bede9286ca",
    name: "Gemma (British Female)",
    category: "calm_female",
    description: "Calm, composed British female voice (Cartesia Sonic en-GB)",
    locale: "en-GB",
  },
  {
    id: "47c38ca4-5f35-497b-b1a3-415245fb35e1",
    name: "Daniel (Neutral Professional)",
    category: "professional",
    description: "Clear, neutral professional male voice (Cartesia Sonic en-US)",
    locale: "en-US",
  },
  {
    id: "db6b0ed5-d5d3-463d-ae85-518a07d3c2b4",
    name: "Skylar (Calm Female)",
    category: "calm_female",
    description: "Warm, steady female voice (Cartesia Sonic en-US)",
    locale: "en-US",
  },
  {
    id: "9626c31c-bec5-4cca-baa8-f8ba9e84c8bc",
    name: "Jacqueline (Multilingual)",
    category: "multilingual",
    description: "Expressive multilingual Cartesia Sonic voice",
    locale: "multilingual",
  },
] as const;

export interface JarvisUserSettings {
  voiceId: string;
  language: string;
  autoLanguageSwitch: boolean;
  expressiveSpeech: boolean;
  responseDetail: ResponseDetailLevel;
  humourLevel: HumourLevel;
}

export const DEFAULT_USER_SETTINGS: JarvisUserSettings = {
  voiceId: "default",
  language: "en-GB",
  autoLanguageSwitch: true,
  expressiveSpeech: true,
  responseDetail: "balanced",
  humourLevel: "subtle",
};

const VALID_LANGUAGE_CODES = new Set(SUPPORTED_LANGUAGES.map((l) => l.code));
const VALID_DETAIL_LEVELS = new Set<ResponseDetailLevel>(["concise", "balanced", "detailed"]);
const VALID_HUMOUR_LEVELS = new Set<HumourLevel>(["off", "subtle", "witty"]);
const CARTESIA_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidVoiceId(voiceId: string): boolean {
  const clean = voiceId.trim();
  return clean === "default" || CARTESIA_UUID_RE.test(clean);
}

export function resolveLanguageOption(codeOrName: string): SupportedLanguageOption | null {
  const clean = codeOrName.trim().toLowerCase();
  if (!clean) return null;

  for (const lang of SUPPORTED_LANGUAGES) {
    if (
      lang.code.toLowerCase() === clean ||
      lang.label.toLowerCase() === clean ||
      lang.nativeName.toLowerCase() === clean
    ) {
      return lang;
    }
  }

  // Friendly aliases (e.g. "english", "mandarin", "chinese", "automatic")
  if (clean === "english" || clean === "en" || clean === "uk english" || clean === "british english") {
    return SUPPORTED_LANGUAGES.find((l) => l.code === "en-GB") ?? null;
  }
  if (clean === "mandarin" || clean === "chinese" || clean === "zh-cn") {
    return SUPPORTED_LANGUAGES.find((l) => l.code === "zh") ?? null;
  }
  if (clean === "automatic" || clean === "auto") {
    return SUPPORTED_LANGUAGES.find((l) => l.code === "auto") ?? null;
  }
  if (clean === "pt-br" || clean === "pt-pt") {
    return SUPPORTED_LANGUAGES.find((l) => l.code === "pt") ?? null;
  }

  return null;
}

export function normaliseUserSettings(raw: Partial<JarvisUserSettings> | undefined): JarvisUserSettings {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_USER_SETTINGS };
  }

  const voiceId =
    typeof raw.voiceId === "string" && isValidVoiceId(raw.voiceId)
      ? raw.voiceId.trim()
      : DEFAULT_USER_SETTINGS.voiceId;

  const language =
    typeof raw.language === "string" && VALID_LANGUAGE_CODES.has(raw.language.trim())
      ? raw.language.trim()
      : DEFAULT_USER_SETTINGS.language;

  const autoLanguageSwitch =
    typeof raw.autoLanguageSwitch === "boolean"
      ? raw.autoLanguageSwitch
      : language === "auto"
        ? true
        : DEFAULT_USER_SETTINGS.autoLanguageSwitch;

  const expressiveSpeech =
    typeof raw.expressiveSpeech === "boolean"
      ? raw.expressiveSpeech
      : DEFAULT_USER_SETTINGS.expressiveSpeech;

  const responseDetail =
    typeof raw.responseDetail === "string" &&
    VALID_DETAIL_LEVELS.has(raw.responseDetail as ResponseDetailLevel)
      ? (raw.responseDetail as ResponseDetailLevel)
      : DEFAULT_USER_SETTINGS.responseDetail;

  const humourLevel =
    typeof raw.humourLevel === "string" &&
    VALID_HUMOUR_LEVELS.has(raw.humourLevel as HumourLevel)
      ? (raw.humourLevel as HumourLevel)
      : DEFAULT_USER_SETTINGS.humourLevel;

  return {
    voiceId,
    language,
    autoLanguageSwitch,
    expressiveSpeech,
    responseDetail,
    humourLevel,
  };
}

/**
 * Resolves the PolyAI `poly_response_language` value from user settings.
 * Returns `null` when automatic mode is active so PolyAI follows the caller's language.
 */
export function resolvePolyResponseLanguage(settings: JarvisUserSettings): string | null {
  if (settings.language === "auto") {
    return null;
  }
  const match = SUPPORTED_LANGUAGES.find((l) => l.code === settings.language);
  return match?.polyLanguageTag ?? null;
}

/**
 * Strips Cartesia/PolyAI speech-control tags (e.g. `[laughter]`, `<emotion value="excited"/>`,
 * `[reassuring]`) from spoken transcripts before displaying them in the Intelligence Log.
 */
export function stripSpeechControlTags(text: string): string {
  return text
    .replace(/<emotion\s+value=["'][^"']*["']\s*\/?>/gi, "")
    .replace(/<\/emotion>/gi, "")
    .replace(
      /\[(?:laughter|laugh|chuckle|sigh|friendly|apologetic|reassuring|empathetic|patient|energized|confident|assertive|diplomatic|informative|calm|excited)\]/gi,
      ""
    )
    .replace(/[ \t]{2,}/g, " ");
}
