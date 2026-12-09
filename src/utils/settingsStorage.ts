import type { JarvisUserSettings } from "../types/jarvis";

export const DEFAULT_CLIENT_SETTINGS: JarvisUserSettings = {
  voiceId: "default",
  language: "en-GB",
  autoLanguageSwitch: true,
  expressiveSpeech: true,
  responseDetail: "balanced",
  humourLevel: "subtle",
};

const STORAGE_KEY = "jarvis.user.settings.v1";

/**
 * Persists ONLY non-sensitive UI/voice/language preferences in localStorage.
 * Never stores API keys, tokens, or credentials.
 */
export function loadUserSettings(): JarvisUserSettings {
  if (typeof window === "undefined") return { ...DEFAULT_CLIENT_SETTINGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CLIENT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<JarvisUserSettings>;
    return {
      voiceId: typeof parsed.voiceId === "string" && parsed.voiceId.trim() ? parsed.voiceId.trim() : "default",
      language: typeof parsed.language === "string" && parsed.language.trim() ? parsed.language.trim() : "en-GB",
      autoLanguageSwitch:
        typeof parsed.autoLanguageSwitch === "boolean"
          ? parsed.autoLanguageSwitch
          : DEFAULT_CLIENT_SETTINGS.autoLanguageSwitch,
      expressiveSpeech:
        typeof parsed.expressiveSpeech === "boolean"
          ? parsed.expressiveSpeech
          : DEFAULT_CLIENT_SETTINGS.expressiveSpeech,
      responseDetail:
        parsed.responseDetail === "concise" ||
        parsed.responseDetail === "balanced" ||
        parsed.responseDetail === "detailed"
          ? parsed.responseDetail
          : DEFAULT_CLIENT_SETTINGS.responseDetail,
      humourLevel:
        parsed.humourLevel === "off" ||
        parsed.humourLevel === "subtle" ||
        parsed.humourLevel === "witty"
          ? parsed.humourLevel
          : DEFAULT_CLIENT_SETTINGS.humourLevel,
    };
  } catch {
    return { ...DEFAULT_CLIENT_SETTINGS };
  }
}

export function saveUserSettings(settings: JarvisUserSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / private browsing errors
  }
}

export function stripSpeechTagsForDisplay(text: string): string {
  return text
    .replace(/<emotion\s+value=["'][^"']*["']\s*\/?>/gi, "")
    .replace(/<\/emotion>/gi, "")
    .replace(
      /\[(?:laughter|laugh|chuckle|sigh|friendly|apologetic|reassuring|empathetic|patient|energized|confident|assertive|diplomatic|informative|calm|excited)\]/gi,
      ""
    )
    .replace(/[ \t]{2,}/g, " ");
}
