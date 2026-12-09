import { Globe, Play, RotateCcw, Sliders, Sparkles, Volume2, X } from "lucide-react";
import type {
  HumourLevel,
  JarvisUserSettings,
  LanguageOption,
  ResponseDetailLevel,
  VoiceOption,
} from "../types/jarvis";

interface SettingsDrawerProps {
  isOpen: boolean;
  settings: JarvisUserSettings;
  voices: VoiceOption[];
  languages: LanguageOption[];
  isSpeakerMuted: boolean;
  onClose: () => void;
  onUpdateSettings: (partial: Partial<JarvisUserSettings>) => void;
  onResetVoice: () => void;
  onPreviewVoice: (voiceId: string) => void;
}

const FALLBACK_VOICES: VoiceOption[] = [
  {
    id: "default",
    name: "Deployment Default",
    category: "default",
    description: "PolyAI deployment default voice",
    locale: "en-GB",
  },
  {
    id: "ef191366-f52f-447a-a398-ed8c0f2943a1",
    name: "Archie (British Male)",
    category: "british_male",
    description: "Sophisticated British male voice (Cartesia en-GB)",
    locale: "en-GB",
  },
  {
    id: "62ae83ad-4f6a-430b-af41-a9bede9286ca",
    name: "Gemma (British Female)",
    category: "calm_female",
    description: "Calm British female voice (Cartesia en-GB)",
    locale: "en-GB",
  },
  {
    id: "47c38ca4-5f35-497b-b1a3-415245fb35e1",
    name: "Daniel (Neutral Professional)",
    category: "professional",
    description: "Neutral professional male voice (Cartesia en-US)",
    locale: "en-US",
  },
  {
    id: "db6b0ed5-d5d3-463d-ae85-518a07d3c2b4",
    name: "Skylar (Calm Female)",
    category: "calm_female",
    description: "Warm, steady female voice (Cartesia en-US)",
    locale: "en-US",
  },
  {
    id: "9626c31c-bec5-4cca-baa8-f8ba9e84c8bc",
    name: "Jacqueline (Multilingual)",
    category: "multilingual",
    description: "Multilingual Cartesia Sonic voice",
    locale: "multilingual",
  },
];

const FALLBACK_LANGUAGES: LanguageOption[] = [
  { code: "auto", label: "Automatic (Follow User)", nativeName: "Auto" },
  { code: "en-GB", label: "English (UK Default)", nativeName: "English" },
  { code: "es", label: "Spanish", nativeName: "Español" },
  { code: "fr", label: "French", nativeName: "Français" },
  { code: "de", label: "German", nativeName: "Deutsch" },
  { code: "nl", label: "Dutch", nativeName: "Nederlands" },
  { code: "pt", label: "Portuguese", nativeName: "Português" },
  { code: "ar", label: "Arabic", nativeName: "العربية" },
  { code: "ja", label: "Japanese", nativeName: "日本語" },
  { code: "zh", label: "Mandarin Chinese", nativeName: "中文" },
];

export function SettingsDrawer({
  isOpen,
  settings,
  voices,
  languages,
  isSpeakerMuted,
  onClose,
  onUpdateSettings,
  onResetVoice,
  onPreviewVoice,
}: SettingsDrawerProps) {
  if (!isOpen) return null;

  const voiceList = voices.length > 0 ? voices : FALLBACK_VOICES;
  const languageList = languages.length > 0 ? languages : FALLBACK_LANGUAGES;
  const activeVoice = voiceList.find((v) => v.id === settings.voiceId);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#020612]/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="JARVIS Settings"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md h-full bg-[#060f22] border-l border-cyan-500/20 shadow-[0_0_50px_rgba(6,182,212,0.12)] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-cyan-500/15 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Sliders className="h-4 w-4 text-cyan-300" />
            <h2 className="font-mono text-xs tracking-[0.22em] uppercase text-cyan-100">
              J.A.R.V.I.S. Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1.5 rounded-lg text-slate-400 hover:text-cyan-200 hover:bg-slate-800/70 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6 text-sm">
          {/* Voice Selection */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="jarvis-voice-select"
                className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.16em] uppercase text-cyan-300/90"
              >
                <Volume2 className="h-3.5 w-3.5" />
                Voice (Cartesia)
              </label>
              {settings.voiceId !== "default" && (
                <button
                  type="button"
                  onClick={onResetVoice}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-cyan-200 transition-colors cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset Default
                </button>
              )}
            </div>

            <select
              id="jarvis-voice-select"
              value={settings.voiceId}
              onChange={(e) => onUpdateSettings({ voiceId: e.target.value })}
              className="w-full rounded-xl bg-[#0a162e] border border-cyan-500/25 px-3 py-2.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
            >
              {voiceList.map((voice) => (
                <option key={voice.id} value={voice.id}>
                  {voice.name}
                </option>
              ))}
            </select>

            {activeVoice && (
              <p className="text-[11px] text-slate-400 leading-relaxed">{activeVoice.description}</p>
            )}

            <button
              type="button"
              disabled={isSpeakerMuted}
              onClick={() => onPreviewVoice(settings.voiceId)}
              title={
                isSpeakerMuted
                  ? "Unmute JARVIS speaker to preview voice"
                  : "Speak a brief preview line in the selected voice"
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-cyan-500/35 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Play className="h-3 w-3" />
              <span>{isSpeakerMuted ? "Speaker Muted" : "Preview Voice"}</span>
            </button>
          </section>

          {/* Language Selection */}
          <section className="space-y-3 pt-4 border-t border-cyan-500/10">
            <label
              htmlFor="jarvis-language-select"
              className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.16em] uppercase text-cyan-300/90"
            >
              <Globe className="h-3.5 w-3.5" />
              Language
            </label>

            <select
              id="jarvis-language-select"
              value={settings.language}
              onChange={(e) => onUpdateSettings({ language: e.target.value })}
              className="w-full rounded-xl bg-[#0a162e] border border-cyan-500/25 px-3 py-2.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
            >
              {languageList.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                  {lang.nativeName !== lang.label && lang.code !== "auto"
                    ? ` (${lang.nativeName})`
                    : ""}
                </option>
              ))}
            </select>

            <label className="flex items-start justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-xs font-medium text-slate-200">
                  Automatic language switching
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Allow JARVIS to switch languages naturally when you speak or request another
                  language.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoLanguageSwitch}
                onChange={(e) => onUpdateSettings({ autoLanguageSwitch: e.target.checked })}
                className="mt-0.5 h-4 w-4 accent-cyan-400 cursor-pointer"
              />
            </label>
          </section>

          {/* Expressive Speech & Personality Preferences */}
          <section className="space-y-4 pt-4 border-t border-cyan-500/10">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.16em] uppercase text-cyan-300/90">
              <Sparkles className="h-3.5 w-3.5" />
              Delivery & Style
            </div>

            {/* Expressive speech toggle */}
            <label className="flex items-start justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-xs font-medium text-slate-200">Expressive speech</div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Enable subtle Cartesia voice expressions (laughter, warmth, calm analytical tone).
                  Control tags are stripped from transcripts.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.expressiveSpeech}
                onChange={(e) => onUpdateSettings({ expressiveSpeech: e.target.checked })}
                className="mt-0.5 h-4 w-4 accent-cyan-400 cursor-pointer"
              />
            </label>

            {/* Response Detail */}
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-200">Response detail</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(["concise", "balanced", "detailed"] as ResponseDetailLevel[]).map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => onUpdateSettings({ responseDetail: level })}
                    className={`py-1.5 rounded-lg text-xs capitalize border transition-colors cursor-pointer ${
                      settings.responseDetail === level
                        ? "border-cyan-400/70 bg-cyan-500/20 text-cyan-100"
                        : "border-slate-700/80 bg-[#0a162e]/70 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>

            {/* Humour Preference */}
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-200">Humour & wit</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(["off", "subtle", "witty"] as HumourLevel[]).map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => onUpdateSettings({ humourLevel: level })}
                    className={`py-1.5 rounded-lg text-xs capitalize border transition-colors cursor-pointer ${
                      settings.humourLevel === level
                        ? "border-cyan-400/70 bg-cyan-500/20 text-cyan-100"
                        : "border-slate-700/80 bg-[#0a162e]/70 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>
          </section>
        </div>

        {/* Footer note */}
        <div className="px-5 py-3 border-t border-cyan-500/10 text-[11px] text-slate-500">
          Preferences are saved locally in your browser. API keys remain strictly on the backend
          server.
        </div>
      </div>
    </div>
  );
}
