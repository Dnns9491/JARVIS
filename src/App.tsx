import { useMemo, useState } from "react";
import {
  AlertCircle,
  Bell,
  BellOff,
  ChevronDown,
  Info,
  Mic,
  MicOff,
  Radio,
  Square,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useJarvisSession } from "./hooks/useJarvisSession";
import { StatusHeader } from "./components/StatusHeader";
import { JarvisVisualizer } from "./components/JarvisVisualizer";
import { QuickActionCards } from "./components/QuickActionCards";
import { ConversationPanel } from "./components/ConversationPanel";
import { CommandBar } from "./components/CommandBar";
import { SettingsDrawer } from "./components/SettingsDrawer";

function getLondonGreeting(): string {
  const hourStr = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    hour12: false,
  }).format(new Date());
  const hour = Number.parseInt(hourStr, 10);
  if (hour < 12) return "Good morning, Sir. What would you like to investigate?";
  if (hour < 18) return "Good afternoon, Sir. What would you like to investigate?";
  return "Good evening, Sir. What would you like to investigate?";
}

export default function App() {
  const {
    config,
    connectionState,
    jarvisState,
    micMode,
    isMicMuted,
    isSpeakerMuted,
    isStandby,
    isWakeWordListening,
    handsFreeEnabled,
    chimeEnabled,
    preferredWakeEngine,
    activeWakeEngine,
    userSettings,
    audioTelemetry,
    investigationStatus,
    errorBanner,
    idleNotice,
    messages,
    connect,
    disconnect,
    sendTextMessage,
    toggleMicrophone,
    toggleHandsFree,
    toggleChime,
    toggleSpeakerMute,
    updateUserSettings,
    resetDefaultVoice,
    previewVoice,
    interruptJarvis,
    clearConversation,
    dismissError,
  } = useJarvisSession();

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const greeting = useMemo(() => getLondonGreeting(), []);
  const hasMessages = messages.length > 0;
  const isMicLive = micMode === "conversation" && !isMicMuted;

  const scrollToIntelligenceLog = () => {
    document.getElementById("intelligence-log")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="min-h-screen flex flex-col jarvis-bg-grid text-slate-100">
      <StatusHeader
        connectionState={connectionState}
        isMuted={isSpeakerMuted}
        hasMessages={hasMessages}
        config={config}
        onToggleMute={toggleSpeakerMute}
        onConnect={() => void connect()}
        onDisconnect={() => disconnect()}
        onClearMessages={clearConversation}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      <SettingsDrawer
        isOpen={isSettingsOpen}
        settings={userSettings}
        voices={config?.voices ?? []}
        languages={config?.languages ?? []}
        isSpeakerMuted={isSpeakerMuted}
        onClose={() => setIsSettingsOpen(false)}
        onUpdateSettings={updateUserSettings}
        onResetVoice={resetDefaultVoice}
        onPreviewVoice={(voiceId) => void previewVoice(voiceId)}
      />

      {/* Initial Viewport: JARVIS Command Core */}
      <main className="w-full max-w-5xl mx-auto px-4 sm:px-6 flex flex-col">
        <section className="min-h-[calc(100vh-3.5rem)] py-4 sm:py-6 flex flex-col justify-between gap-4">
          {/* Top Notices (Configuration / Error / Idle) */}
          <div className="space-y-2">
            {config && (!config.polyConfigured || !config.finnhubConfigured) && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200 flex items-start gap-2.5">
                <Info className="h-4 w-4 shrink-0 mt-0.5 text-amber-300" />
                <div>
                  <span className="font-medium">Configuration required: </span>
                  {!config.polyConfigured && (
                    <span>
                      <code className="text-amber-100">POLY_API_KEY</code> is missing in{" "}
                      <code className="text-amber-100">.env</code>.{" "}
                    </span>
                  )}
                  {!config.finnhubConfigured && (
                    <span>
                      <code className="text-amber-100">FINNHUB_API_KEY</code> is missing in{" "}
                      <code className="text-amber-100">.env</code> (financial tools will return an
                      unavailable notice).
                    </span>
                  )}
                </div>
              </div>
            )}

            {errorBanner && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2 text-xs text-rose-200 flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-400" />
                  <span>{errorBanner}</span>
                </div>
                <button
                  type="button"
                  onClick={dismissError}
                  aria-label="Dismiss error"
                  className="text-rose-300/70 hover:text-rose-200 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {idleNotice && !errorBanner && (
              <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/5 px-4 py-2 text-xs text-cyan-200/80 flex items-center gap-2">
                <Info className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                <span>{idleNotice}</span>
              </div>
            )}
          </div>

          {/* Focal Point: Enlarged JARVIS Visualiser + Voice Controls directly underneath */}
          <div className="flex-1 flex flex-col items-center justify-center gap-4 py-2 sm:py-4">
            <h1 className="text-base sm:text-xl font-light tracking-tight text-slate-200/90 text-center">
              {greeting}
            </h1>

            <JarvisVisualizer
              state={jarvisState}
              isMicMuted={isMicMuted}
              isSpeakerMuted={isSpeakerMuted}
              isStandby={isStandby}
              isWakeWordListening={isWakeWordListening}
              investigationStatus={investigationStatus}
              errorMessage={errorBanner}
              audioTelemetry={audioTelemetry}
              onCoreClick={() => void toggleMicrophone()}
            />

            {/* Voice & Audio Controls positioned directly underneath the visualiser */}
            <div className="flex flex-wrap items-center justify-center gap-2.5 mt-1">
              <button
                type="button"
                onClick={() => void toggleMicrophone()}
                aria-label={
                  isMicLive
                    ? "Mute microphone"
                    : isMicMuted
                      ? "Unmute microphone"
                      : isWakeWordListening
                        ? "Resume voice conversation"
                        : "Start voice conversation"
                }
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-medium border transition-all cursor-pointer ${
                  isMicLive
                    ? "border-cyan-300/70 bg-cyan-500/20 text-cyan-100 shadow-[0_0_20px_rgba(34,211,238,0.3)]"
                    : isMicMuted
                      ? "border-amber-400/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                      : "border-cyan-500/30 bg-[#081328]/85 text-slate-200 hover:border-cyan-400/60 hover:text-cyan-100"
                }`}
              >
                {isMicLive ? (
                  <>
                    <Mic className="h-3.5 w-3.5 animate-pulse text-cyan-300" />
                    <span>Mute Mic</span>
                  </>
                ) : isMicMuted ? (
                  <>
                    <MicOff className="h-3.5 w-3.5 text-amber-300" />
                    <span>Unmute Mic</span>
                  </>
                ) : isWakeWordListening ? (
                  <>
                    <Mic className="h-3.5 w-3.5 text-cyan-300" />
                    <span>Resume Voice</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5 text-cyan-300" />
                    <span>Start Voice</span>
                  </>
                )}
              </button>

              {/* Hands-Free "Hey JARVIS" local wake-word toggle */}
              {preferredWakeEngine !== "none" && (
                <button
                  type="button"
                  onClick={() => void toggleHandsFree()}
                  title={
                    handsFreeEnabled
                      ? `Hands-free wake word active (${
                          activeWakeEngine === "porcupine" || preferredWakeEngine === "porcupine"
                            ? "Porcupine local WASM"
                            : "Browser SpeechRecognition"
                        })`
                      : 'Enable hands-free "Hey JARVIS" activation'
                  }
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                    handsFreeEnabled && !isMicMuted
                      ? "border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20"
                      : "border-slate-700/80 bg-[#081328]/75 text-slate-400 hover:border-cyan-400/40 hover:text-slate-200"
                  }`}
                >
                  <Radio
                    className={`h-3.5 w-3.5 ${
                      isWakeWordListening ? "text-cyan-300 animate-pulse" : ""
                    }`}
                  />
                  <span>Hands-Free: {handsFreeEnabled ? "On" : "Off"}</span>
                </button>
              )}

              {/* Independent Speaker Output Mute Toggle */}
              <button
                type="button"
                onClick={toggleSpeakerMute}
                aria-label={isSpeakerMuted ? "Unmute JARVIS speaker" : "Mute JARVIS speaker"}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                  isSpeakerMuted
                    ? "border-amber-500/45 bg-amber-500/15 text-amber-200"
                    : "border-slate-700/80 bg-[#081328]/75 text-slate-300 hover:border-cyan-400/45 hover:text-cyan-200"
                }`}
              >
                {isSpeakerMuted ? (
                  <>
                    <VolumeX className="h-3.5 w-3.5" />
                    <span>Speaker Off</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>Speaker On</span>
                  </>
                )}
              </button>

              {/* Subtle optional activation chime toggle */}
              {handsFreeEnabled && preferredWakeEngine !== "none" && (
                <button
                  type="button"
                  onClick={toggleChime}
                  aria-label={chimeEnabled ? "Disable activation chime" : "Enable activation chime"}
                  title={chimeEnabled ? "Activation chime: On" : "Activation chime: Off"}
                  className={`p-2 rounded-full border transition-colors cursor-pointer ${
                    chimeEnabled
                      ? "border-slate-700/80 bg-[#081328]/75 text-slate-300 hover:border-cyan-400/45 hover:text-cyan-200"
                      : "border-slate-800 bg-[#081328]/50 text-slate-500 hover:text-slate-300"
                  }`}
                >
                  {chimeEnabled ? (
                    <Bell className="h-3.5 w-3.5" />
                  ) : (
                    <BellOff className="h-3.5 w-3.5" />
                  )}
                </button>
              )}

              {/* Interrupt button when JARVIS is speaking, processing, or investigating */}
              {(jarvisState === "speaking" ||
                jarvisState === "processing" ||
                jarvisState === "investigating") && (
                <button
                  type="button"
                  onClick={interruptJarvis}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium border border-amber-400/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25 transition-colors cursor-pointer"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>Stop</span>
                </button>
              )}
            </div>
          </div>

          {/* Lower Viewport Controls: Quick Actions + Text Input + Subtle Scroll Chevron */}
          <div className="space-y-3">
            <QuickActionCards
              onSelectPrompt={(prompt) => void sendTextMessage(prompt)}
              disabled={connectionState === "connecting"}
            />

            <CommandBar isMicLive={isMicLive} onSendText={(text) => void sendTextMessage(text)} />

            <div className="flex flex-col items-center pt-1 gap-1">
              <button
                type="button"
                onClick={scrollToIntelligenceLog}
                className="group inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-mono tracking-[0.16em] uppercase text-slate-400 hover:text-cyan-300 transition-colors cursor-pointer"
              >
                <span>
                  Intelligence Log{hasMessages ? ` (${messages.length})` : ""}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-cyan-400/70 group-hover:translate-y-0.5 transition-transform" />
              </button>
            </div>
          </div>
        </section>

        {/* Below-the-Fold Natural Page Scroll Section: Intelligence Log */}
        <section className="pt-4 pb-16 space-y-4">
          <ConversationPanel messages={messages} />

          <p className="text-center text-[10px] text-slate-500">
            Powered by PolyAI Dialog-RSN-1 &amp; Finnhub · Informational intelligence only — not
            financial advice. Sessions auto-disconnect when idle.
            {config?.watchlist && config.watchlist.length > 0 && (
              <span className="block mt-1 font-mono text-[10px] text-slate-600">
                Tracked Watchlist: {config.watchlist.join(" · ")}
              </span>
            )}
          </p>
        </section>
      </main>
    </div>
  );
}
