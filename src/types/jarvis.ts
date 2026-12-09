export type JarvisState =
  | "disconnected"
  | "idle"
  | "listening"
  | "processing"
  | "investigating"
  | "speaking"
  | "muted"
  | "error";

export type MicMode = "disabled" | "wake-word-only" | "conversation";

export type WakeWordEngineType = "porcupine" | "speech-recognition" | "none";

export type ConnectionState = "disconnected" | "connecting" | "connected" | "error";

export type DataFreshness =
  | "live"
  | "delayed"
  | "historical"
  | "scheduled"
  | "unavailable";

export interface ToolSourceLink {
  title: string;
  url: string;
  cited?: boolean;
}

export interface ToolActivity {
  callId: string;
  name: string;
  label: string;
  status: "running" | "completed" | "error" | "cancelled";
  source?: string;
  retrievedAtLondon?: string;
  dataFreshness?: DataFreshness;
  freshnessNote?: string;
  errorMessage?: string;
  sources?: ToolSourceLink[];
}

export interface ConversationMessage {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  timestamp: string;
  isStreaming?: boolean;
  tools?: ToolActivity[];
  citations?: ToolSourceLink[];
}

export type ResponseDetailLevel = "concise" | "balanced" | "detailed";
export type HumourLevel = "off" | "subtle" | "witty";

export interface JarvisUserSettings {
  voiceId: string;
  language: string;
  autoLanguageSwitch: boolean;
  expressiveSpeech: boolean;
  responseDetail: ResponseDetailLevel;
  humourLevel: HumourLevel;
}

export interface VoiceOption {
  id: string;
  name: string;
  category: string;
  description: string;
  locale: string;
}

export interface LanguageOption {
  code: string;
  label: string;
  nativeName: string;
}

export interface ServerConfig {
  polyConfigured: boolean;
  finnhubConfigured: boolean;
  tavilyConfigured?: boolean;
  defaultLocation?: string | null;
  watchlist: string[];
  idleTimeoutSeconds: number;
  timezone: string;
  voices?: VoiceOption[];
  languages?: LanguageOption[];
}

export interface AudioTelemetryReader {
  getInputLevel: () => number;
  getOutputLevel: () => number;
  getInputFrequency: (target: Uint8Array<ArrayBuffer>) => void;
  getOutputFrequency: (target: Uint8Array<ArrayBuffer>) => void;
}
