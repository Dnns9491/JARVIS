import { useEffect, useState } from "react";
import { Power, Settings, Volume2, VolumeX, Trash2 } from "lucide-react";
import type { ConnectionState, ServerConfig } from "../types/jarvis";

interface StatusHeaderProps {
  connectionState: ConnectionState;
  isMuted: boolean;
  hasMessages: boolean;
  config: ServerConfig | null;
  onToggleMute: () => void;
  onConnect: () => void;
  onDisconnect: () => void;
  onClearMessages: () => void;
  onOpenSettings: () => void;
}

const CONNECTION_BADGE: Record<
  ConnectionState,
  { label: string; dotClass: string; textClass: string }
> = {
  disconnected: {
    label: "Standby (Disconnected)",
    dotClass: "bg-slate-500",
    textClass: "text-slate-400",
  },
  connecting: {
    label: "Establishing Link…",
    dotClass: "bg-amber-400 animate-pulse",
    textClass: "text-amber-300",
  },
  connected: {
    label: "PolyAI Link Active",
    dotClass: "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]",
    textClass: "text-emerald-300",
  },
  error: {
    label: "Link Interrupted",
    dotClass: "bg-rose-500",
    textClass: "text-rose-300",
  },
};

export function StatusHeader({
  connectionState,
  isMuted,
  hasMessages,
  config,
  onToggleMute,
  onConnect,
  onDisconnect,
  onClearMessages,
  onOpenSettings,
}: StatusHeaderProps) {
  const [londonClock, setLondonClock] = useState("");

  useEffect(() => {
    const update = () => {
      setLondonClock(
        new Intl.DateTimeFormat("en-GB", {
          timeZone: "Europe/London",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
          timeZoneName: "short",
        }).format(new Date())
      );
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, []);

  const badge = CONNECTION_BADGE[connectionState];

  return (
    <header className="w-full border-b border-cyan-500/10 bg-[#050b18]/80 backdrop-blur-md sticky top-0 z-20">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
        {/* Brand */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-7 w-7 rounded-full border border-cyan-400/50 bg-cyan-500/10 flex items-center justify-center shadow-[0_0_12px_rgba(34,211,238,0.2)]">
            <span className="h-2 w-2 rounded-full bg-cyan-300" />
          </div>
          <div className="flex flex-col leading-none">
            <span className="font-mono text-xs sm:text-sm font-medium tracking-[0.26em] text-cyan-100">
              J.A.R.V.I.S.
            </span>
            <span className="text-[10px] tracking-[0.14em] text-slate-400 uppercase hidden sm:block mt-0.5">
              Financial Intelligence
            </span>
          </div>
        </div>

        {/* Telemetry + Controls */}
        <div className="flex items-center gap-2 sm:gap-3">
          {londonClock && (
            <span className="hidden md:inline-block font-mono text-[11px] text-slate-400 px-2.5 py-1 rounded-md border border-slate-800/80 bg-slate-900/50">
              LDN {londonClock}
            </span>
          )}

          {/* Connection indicator */}
          <div
            className="flex items-center gap-2 px-2.5 py-1 rounded-full border border-slate-800/90 bg-slate-900/70"
            title={
              config
                ? `PolyAI: ${config.polyConfigured ? "Configured" : "Missing key"} | Finnhub: ${
                    config.finnhubConfigured ? "Configured" : "Missing key"
                  }`
                : "Checking server status"
            }
          >
            <span className={`h-2 w-2 rounded-full ${badge.dotClass}`} />
            <span className={`text-[11px] font-medium ${badge.textClass} hidden sm:inline`}>
              {badge.label}
            </span>
          </div>

          {/* Connect / Disconnect button */}
          <button
            type="button"
            onClick={connectionState === "connected" ? onDisconnect : onConnect}
            disabled={connectionState === "connecting"}
            title={
              connectionState === "connected"
                ? "Disconnect PolyAI session (stops per-minute billing)"
                : "Connect PolyAI session"
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
              connectionState === "connected"
                ? "border-cyan-500/30 bg-cyan-500/10 text-cyan-200 hover:bg-rose-500/15 hover:border-rose-400/40 hover:text-rose-200"
                : "border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-cyan-400/40 hover:text-cyan-200"
            }`}
          >
            <Power className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {connectionState === "connected" ? "Disconnect" : "Connect"}
            </span>
          </button>

          {/* Mute audio button */}
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted ? "Unmute JARVIS audio" : "Mute JARVIS audio"}
            title={isMuted ? "Unmute JARVIS audio" : "Mute JARVIS audio"}
            className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
              isMuted
                ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                : "border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-cyan-400/40 hover:text-cyan-200"
            }`}
          >
            {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          {/* Clear conversation */}
          {hasMessages && (
            <button
              type="button"
              onClick={onClearMessages}
              aria-label="Clear conversation history"
              title="Clear conversation history"
              className="p-1.5 rounded-lg border border-slate-700/80 bg-slate-900/70 text-slate-400 hover:border-slate-600 hover:text-slate-200 transition-colors cursor-pointer"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}

          {/* Settings drawer button */}
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open JARVIS settings"
            title="Voice, language & delivery settings"
            className="p-1.5 rounded-lg border border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-200 transition-colors cursor-pointer"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
