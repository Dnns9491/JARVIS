import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivationAudioBuffer } from "../audio/activationBuffer";
import { playActivationChime } from "../audio/activationChime";
import { MicCaptureHandle, startMicCapture } from "../audio/micCapture";
import { PcmStreamPlayer } from "../audio/pcmPlayer";
import {
  getPreferredWakeWordEngine,
  startWakeWordEngine,
  WakeWordHandle,
} from "../audio/wakeWordEngine";
import { VoiceLatencyTracker } from "../utils/latencyTracker";
import type {
  AudioTelemetryReader,
  ConnectionState,
  ConversationMessage,
  DataFreshness,
  JarvisState,
  JarvisUserSettings,
  MicMode,
  ServerConfig,
  ToolActivity,
  ToolSourceLink,
  WakeWordEngineType,
} from "../types/jarvis";
import {
  loadUserSettings,
  saveUserSettings,
  stripSpeechTagsForDisplay,
} from "../utils/settingsStorage";

const TOOL_LABELS: Record<string, string> = {
  search_stock: "Symbol Lookup",
  get_stock_quote: "Stock Quote",
  get_stock_fundamentals: "Fundamentals",
  get_company_news: "Company News",
  get_market_news: "Market News",
  get_earnings_calendar: "Earnings Calendar",
  get_market_movers: "Watchlist Movers",
  get_market_overview: "Market Overview",
  search_web: "Web Search",
  search_news: "News Search",
  get_current_weather: "Current Weather",
  get_weather_forecast: "Weather Forecast",
  get_current_datetime: "Clock & Date",
};

function parseArgs(rawArgs?: string): Record<string, unknown> {
  if (!rawArgs) return {};
  try {
    return JSON.parse(rawArgs) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function formatToolLabel(name: string, rawArgs?: string): string {
  const base = TOOL_LABELS[name] ?? name;
  const parsed = parseArgs(rawArgs);
  if (typeof parsed.query === "string" && parsed.query.trim()) {
    return `${base} · ${parsed.query.trim()}`;
  }
  if (typeof parsed.location === "string" && parsed.location.trim()) {
    return `${base} · ${parsed.location.trim()}`;
  }
  if (typeof parsed.symbol === "string" && parsed.symbol.trim()) {
    return `${base} · ${parsed.symbol.trim().toUpperCase()}`;
  }
  if (typeof parsed.date === "string" && parsed.date.trim()) {
    return `${base} · ${parsed.date.trim()}`;
  }
  return base;
}

export function formatInvestigationMessage(name: string, rawArgs?: string): string {
  const parsed = parseArgs(rawArgs);
  const symbol =
    typeof parsed.symbol === "string" && parsed.symbol.trim()
      ? parsed.symbol.trim().toUpperCase()
      : null;
  const query =
    typeof parsed.query === "string" && parsed.query.trim() ? parsed.query.trim() : null;
  const location =
    typeof parsed.location === "string" && parsed.location.trim() ? parsed.location.trim() : null;

  switch (name) {
    case "search_stock":
      return query ? `Searching for ${query}...` : "Resolving stock symbol...";
    case "get_stock_quote":
      return symbol ? `Investigating ${symbol}...` : "Retrieving latest market data...";
    case "get_stock_fundamentals":
      return symbol ? `Analysing fundamentals for ${symbol}...` : "Retrieving company fundamentals...";
    case "get_company_news":
      return symbol ? `Analysing company news for ${symbol}...` : "Analysing company news...";
    case "get_market_news":
      return "Scanning breaking financial news...";
    case "get_earnings_calendar":
      return symbol ? `Checking earnings for ${symbol}...` : "Checking earnings calendar...";
    case "get_market_movers":
      return "Scanning watchlist movers...";
    case "get_market_overview":
      return "Preparing market briefing...";
    case "search_web":
      if (query && /\b(?:football|arsenal|premier league|champions league|chelsea|liverpool|man city|united|tottenham|score|match)\b/i.test(query)) {
        return "Checking football results...";
      }
      return "Searching the web...";
    case "search_news":
      return "Cross-referencing sources...";
    case "get_current_weather":
      return location ? `Checking weather in ${location}...` : "Checking current weather...";
    case "get_weather_forecast":
      return location
        ? `Retrieving weather forecast for ${location}...`
        : "Retrieving weather forecast...";
    case "get_current_datetime":
      return "Checking current date & time...";
    default:
      return "Cross-referencing sources...";
  }
}

function formatNowTime(): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date());
}

export function useJarvisSession() {
  const preferredWakeEngine = useMemo<WakeWordEngineType>(() => getPreferredWakeWordEngine(), []);

  const [config, setConfig] = useState<ServerConfig | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>("disconnected");
  const [micMode, setMicMode] = useState<MicMode>("disabled");
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [isStandby, setIsStandby] = useState(false);
  const [handsFreeEnabled, setHandsFreeEnabled] = useState(preferredWakeEngine !== "none");
  const [chimeEnabled, setChimeEnabled] = useState(true);
  const [userSettings, setUserSettings] = useState<JarvisUserSettings>(() => loadUserSettings());
  const userSettingsRef = useRef<JarvisUserSettings>(userSettings);
  const [activeWakeEngine, setActiveWakeEngine] = useState<WakeWordEngineType>("none");
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [investigationStatus, setInvestigationStatus] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [idleNotice, setIdleNotice] = useState<string | null>(null);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const playerRef = useRef<PcmStreamPlayer | null>(null);
  const micRef = useRef<MicCaptureHandle | null>(null);
  const wakeWordRef = useRef<WakeWordHandle | null>(null);
  const activationBufferRef = useRef(new ActivationAudioBuffer(75)); // ~1.5 s max pre-roll
  const latencyTrackerRef = useRef(new VoiceLatencyTracker());

  const micModeRef = useRef<MicMode>("disabled");
  const isMicMutedRef = useRef(false);
  const isSpeakerMutedRef = useRef(false);
  const isStandbyRef = useRef(false);
  const handsFreeEnabledRef = useRef(preferredWakeEngine !== "none");
  const chimeEnabledRef = useRef(true);
  const sessionReadyRef = useRef(false);
  const activationInFlightRef = useRef(false);
  const isPlayingRef = useRef(false);
  const isResponseActiveRef = useRef(false);
  const isUserSpeakingRef = useRef(false);
  const idleTimerRef = useRef<number | null>(null);
  const pendingToolsForTurnRef = useRef<ToolActivity[]>([]);
  const activeToolsCountRef = useRef(0);
  const activeAssistantItemIdRef = useRef<string | null>(null);
  const sessionReadyPromiseRef = useRef<Promise<void> | null>(null);
  const resolveSessionReadyRef = useRef<(() => void) | null>(null);
  const rejectSessionReadyRef = useRef<((err: Error) => void) | null>(null);
  const idleTimeoutSecondsRef = useRef(180);

  const isMicEnabled = micMode !== "disabled";
  const isWakeWordListening = micMode === "wake-word-only";

  // Derive primary visualiser state accurately across all 8 states + wake-word standby
  const jarvisState: JarvisState = useMemo(() => {
    if (connectionState === "error") return "error";
    if (isMicMuted) return "muted";
    if (investigationStatus) return "investigating";
    if (isSpeaking) return "speaking";
    if (isProcessing || connectionState === "connecting") return "processing";
    if (micMode === "wake-word-only" || isStandby) return "idle";
    if (connectionState === "disconnected") return "disconnected";
    if (micMode === "conversation") return "listening";
    return "idle";
  }, [
    connectionState,
    isMicMuted,
    investigationStatus,
    isSpeaking,
    isProcessing,
    micMode,
    isStandby,
  ]);

  // Zero-rerender audio telemetry reader consumed directly by JarvisVisualizer's rAF loop
  const audioTelemetry: AudioTelemetryReader = useMemo(
    () => ({
      getInputLevel: () => {
        if (!micRef.current || isMicMutedRef.current || micModeRef.current !== "conversation") {
          return 0;
        }
        return micRef.current.getInputLevel();
      },
      getOutputLevel: () => {
        if (!playerRef.current || isSpeakerMutedRef.current) return 0;
        return playerRef.current.getOutputLevel();
      },
      getInputFrequency: (target: Uint8Array<ArrayBuffer>) => {
        if (!micRef.current || isMicMutedRef.current || micModeRef.current !== "conversation") {
          target.fill(0);
          return;
        }
        micRef.current.getFrequencyData(target);
      },
      getOutputFrequency: (target: Uint8Array<ArrayBuffer>) => {
        if (!playerRef.current || isSpeakerMutedRef.current) {
          target.fill(0);
          return;
        }
        playerRef.current.getFrequencyData(target);
      },
    }),
    []
  );

  // Fetch non-secret server configuration on mount
  useEffect(() => {
    let active = true;
    fetch("/api/config")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ServerConfig | null) => {
        if (!active || !data) return;
        setConfig(data);
        idleTimeoutSecondsRef.current = data.idleTimeoutSeconds || 180;
      })
      .catch(() => {
        // Backend may still be booting
      });
    return () => {
      active = false;
    };
  }, []);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const stopConversationMicOnly = useCallback(() => {
    if (micRef.current) {
      micRef.current.stop();
      micRef.current = null;
    }
    activationBufferRef.current.clear();
    isUserSpeakingRef.current = false;
  }, []);

  const stopWakeWordOnly = useCallback(async () => {
    if (wakeWordRef.current) {
      const handle = wakeWordRef.current;
      wakeWordRef.current = null;
      await handle.stop();
    }
    setActiveWakeEngine("none");
  }, []);

  const closePolySocketOnly = useCallback(
    (reasonNotice?: string) => {
      clearIdleTimer();
      playerRef.current?.stopAll();
      latencyTrackerRef.current.reset();

      sessionReadyRef.current = false;
      isResponseActiveRef.current = false;
      isPlayingRef.current = false;
      activeToolsCountRef.current = 0;
      pendingToolsForTurnRef.current = [];
      activeAssistantItemIdRef.current = null;

      setIsProcessing(false);
      setIsSpeaking(false);
      setInvestigationStatus(null);

      if (wsRef.current) {
        const ws = wsRef.current;
        wsRef.current = null;
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close(1000, "Session closed");
        }
      }
      if (rejectSessionReadyRef.current) {
        rejectSessionReadyRef.current(new Error("Session closed"));
        rejectSessionReadyRef.current = null;
        resolveSessionReadyRef.current = null;
        sessionReadyPromiseRef.current = null;
      }

      setConnectionState("disconnected");
      if (reasonNotice) {
        setIdleNotice(reasonNotice);
      }
    },
    [clearIdleTimer]
  );

  const disconnect = useCallback(
    (reasonNotice?: string) => {
      stopConversationMicOnly();
      void stopWakeWordOnly();
      micModeRef.current = "disabled";
      isStandbyRef.current = false;
      setMicMode("disabled");
      setIsStandby(false);
      closePolySocketOnly(reasonNotice);
    },
    [closePolySocketOnly, stopConversationMicOnly, stopWakeWordOnly]
  );

  const resetIdleTimer = useCallback(() => {
    clearIdleTimer();
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    // Allow idle disconnect while in Standby (wake-word-only) or when mic is disabled/muted,
    // so paid PolyAI sessions are closed while local wake-word keeps listening!
    const inActiveConversation =
      micModeRef.current === "conversation" && !isMicMutedRef.current && !isStandbyRef.current;
    if (inActiveConversation || isResponseActiveRef.current || isPlayingRef.current) return;

    const timeoutMs = idleTimeoutSecondsRef.current * 1000;
    idleTimerRef.current = window.setTimeout(() => {
      stopConversationMicOnly();
      closePolySocketOnly(
        micModeRef.current === "wake-word-only"
          ? `PolyAI session paused after ${Math.round(
              idleTimeoutSecondsRef.current / 60
            )} min of standby to conserve credits. Say "Hey JARVIS" anytime to reconnect.`
          : `Session paused after ${Math.round(
              idleTimeoutSecondsRef.current / 60
            )} min of inactivity to conserve PolyAI credits. Send a message or activate voice to reconnect.`
      );
    }, timeoutMs);
  }, [clearIdleTimer, closePolySocketOnly, stopConversationMicOnly]);

  const ensureAudioContext = useCallback((): AudioContext => {
    if (!audioContextRef.current) {
      const ctx = new AudioContext();
      audioContextRef.current = ctx;
      playerRef.current = new PcmStreamPlayer(ctx, {
        onFirstAudioScheduled: () => {
          latencyTrackerRef.current.markFirstAudioPlayed();
        },
        onPlaybackStateChange: (playing) => {
          isPlayingRef.current = playing;
          setIsSpeaking(playing);
          if (!playing) {
            latencyTrackerRef.current.markPlaybackComplete();
            if (!isResponseActiveRef.current) {
              setIsProcessing(false);
              resetIdleTimer();
            }
          }
        },
      });
      playerRef.current.setMuted(isSpeakerMutedRef.current);
    }
    return audioContextRef.current;
  }, [resetIdleTimer]);

  const upsertAssistantMessage = useCallback(
    (itemId: string, deltaText: string, isFinal: boolean) => {
      setMessages((prev) => {
        const idx = prev.findIndex((m) => m.id === itemId);
        const attachedTools =
          pendingToolsForTurnRef.current.length > 0
            ? [...pendingToolsForTurnRef.current]
            : undefined;

        if (idx === -1) {
          return [
            ...prev,
            {
              id: itemId,
              role: "assistant",
              text: stripSpeechTagsForDisplay(deltaText),
              timestamp: formatNowTime(),
              isStreaming: !isFinal,
              tools: attachedTools,
            },
          ];
        }

        const existing = prev[idx];
        const next = [...prev];
        next[idx] = {
          ...existing,
          text: stripSpeechTagsForDisplay(existing.text + deltaText),
          isStreaming: !isFinal,
          tools: attachedTools ?? existing.tools,
        };
        return next;
      });
    },
    []
  );

  const upsertUserVoiceTranscript = useCallback(
    (itemId: string, text: string, isFinal: boolean) => {
      const msgId = `voice-${itemId}`;
      setMessages((prev) => {
        const idx = prev.findIndex((m) => m.id === msgId);
        if (idx === -1) {
          return [
            ...prev,
            {
              id: msgId,
              role: "user",
              text,
              timestamp: formatNowTime(),
              isStreaming: !isFinal,
            },
          ];
        }
        const existing = prev[idx];
        const next = [...prev];
        next[idx] = {
          ...existing,
          text: isFinal ? text : existing.text + text,
          isStreaming: !isFinal,
        };
        return next;
      });
    },
    []
  );

  // Forward declarations via refs so enterWakeWordStandby & connect can reference each other cleanly
  const enterWakeWordStandbyRef = useRef<() => Promise<void>>(async () => {});
  const activateFromWakeWordRef = useRef<
    (payload: { engine: WakeWordEngineType; prompt: string | null }) => Promise<void>
  >(async () => {});

  const startConversationMic = useCallback(
    async (bufferUntilReady: boolean): Promise<void> => {
      const ctx = ensureAudioContext();
      if (ctx.state === "suspended") {
        await ctx.resume();
      }
      if (micRef.current) {
        micRef.current.setMuted(false);
        return;
      }

      const handle = await startMicCapture({
        audioContext: ctx,
        onPcmFrame: (base64Pcm16) => {
          if (isMicMutedRef.current || micModeRef.current !== "conversation") {
            return;
          }
          if (
            wsRef.current &&
            wsRef.current.readyState === WebSocket.OPEN &&
            sessionReadyRef.current
          ) {
            wsRef.current.send(
              JSON.stringify({
                type: "input_audio_buffer.append",
                audio: base64Pcm16,
              })
            );
          } else if (bufferUntilReady) {
            activationBufferRef.current.push(base64Pcm16);
          }
        },
      });

      micRef.current = handle;
      micModeRef.current = "conversation";
      setMicMode("conversation");
    },
    [ensureAudioContext]
  );

  const flushActivationBuffer = useCallback(() => {
    if (
      !wsRef.current ||
      wsRef.current.readyState !== WebSocket.OPEN ||
      !sessionReadyRef.current
    ) {
      return;
    }
    const frames = activationBufferRef.current.drain();
    for (const frame of frames) {
      wsRef.current.send(
        JSON.stringify({
          type: "input_audio_buffer.append",
          audio: frame,
        })
      );
    }
  }, []);

  const connect = useCallback(async (): Promise<void> => {
    if (wsRef.current) {
      if (wsRef.current.readyState === WebSocket.OPEN && sessionReadyRef.current) {
        return;
      }
      if (
        (wsRef.current.readyState === WebSocket.CONNECTING ||
          wsRef.current.readyState === WebSocket.OPEN) &&
        sessionReadyPromiseRef.current
      ) {
        return sessionReadyPromiseRef.current;
      }
    }

    setErrorBanner(null);
    setIdleNotice(null);
    setConnectionState("connecting");
    sessionReadyRef.current = false;

    const ctx = ensureAudioContext();
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const localWakeParam = preferredWakeEngine !== "none" ? "1" : "0";
    const s = userSettingsRef.current;
    const qs = new URLSearchParams({
      sampleRate: String(ctx.sampleRate),
      localWake: localWakeParam,
      voice: s.voiceId,
      lang: s.language,
      autoLang: s.autoLanguageSwitch ? "1" : "0",
      expressive: s.expressiveSpeech ? "1" : "0",
      detail: s.responseDetail,
      humour: s.humourLevel,
    });
    const wsUrl = `${proto}//${window.location.host}/realtime-relay?${qs.toString()}`;

    const readyPromise = new Promise<void>((resolve, reject) => {
      resolveSessionReadyRef.current = resolve;
      rejectSessionReadyRef.current = reject;
    });
    sessionReadyPromiseRef.current = readyPromise;

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.addEventListener("message", (event) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(event.data as string) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type ?? "");

      switch (type) {
        case "session.updated": {
          sessionReadyRef.current = true;
          setConnectionState("connected");
          resolveSessionReadyRef.current?.();
          resolveSessionReadyRef.current = null;
          rejectSessionReadyRef.current = null;
          // Flush any short activation pre-roll frames captured during wake-word reconnect
          flushActivationBuffer();
          resetIdleTimer();
          break;
        }

        case "input_audio_buffer.speech_started": {
          if (isMicMutedRef.current || micModeRef.current !== "conversation") break;
          isUserSpeakingRef.current = true;
          playerRef.current?.stopAll();
          setIsProcessing(false);
          setInvestigationStatus(null);
          clearIdleTimer();
          break;
        }

        case "input_audio_buffer.speech_stopped": {
          isUserSpeakingRef.current = false;
          if (!isMicMutedRef.current && micModeRef.current === "conversation") {
            latencyTrackerRef.current.markSpeechStopped();
            setIsProcessing(true);
          }
          break;
        }

        case "input_audio_buffer.committed": {
          latencyTrackerRef.current.markTurnCommitted();
          break;
        }

        case "jarvis.standby_entered": {
          playerRef.current?.stopAll();
          isStandbyRef.current = true;
          isResponseActiveRef.current = false;
          isPlayingRef.current = false;
          isUserSpeakingRef.current = false;
          activeToolsCountRef.current = 0;
          pendingToolsForTurnRef.current = [];
          setIsStandby(true);
          setIsSpeaking(false);
          setIsProcessing(false);
          setInvestigationStatus(null);

          // Release getUserMedia FIRST, then start local wake-word engine if hands-free is enabled
          void enterWakeWordStandbyRef.current();
          resetIdleTimer();
          break;
        }

        case "jarvis.standby_exited": {
          isStandbyRef.current = false;
          setIsStandby(false);
          clearIdleTimer();
          break;
        }

        case "jarvis.turn_abandoned": {
          const itemId = String(msg.itemId ?? "");
          if (itemId) {
            const msgId = `voice-${itemId}`;
            setMessages((prev) => prev.filter((m) => m.id !== msgId));
          }
          isUserSpeakingRef.current = false;
          setIsProcessing(false);
          break;
        }

        case "conversation.item.input_audio_transcription.delta": {
          const itemId = String(msg.item_id ?? "user-voice");
          const delta = String(msg.delta ?? "");
          if (delta) upsertUserVoiceTranscript(itemId, delta, false);
          break;
        }

        case "conversation.item.input_audio_transcription.completed": {
          const itemId = String(msg.item_id ?? "user-voice");
          const transcript = String(msg.transcript ?? "").trim();
          if (transcript) upsertUserVoiceTranscript(itemId, transcript, true);
          break;
        }

        case "response.created": {
          isResponseActiveRef.current = true;
          latencyTrackerRef.current.markResponseCreated();
          clearIdleTimer();
          if (!isPlayingRef.current) {
            setIsProcessing(true);
          }
          break;
        }

        case "response.output_audio_transcript.delta":
        case "response.output_text.delta": {
          const itemId = String(
            msg.item_id ?? activeAssistantItemIdRef.current ?? `resp-${Date.now()}`
          );
          activeAssistantItemIdRef.current = itemId;
          const delta = String(msg.delta ?? "");
          if (delta) {
            upsertAssistantMessage(itemId, delta, false);
          }
          break;
        }

        case "response.output_audio_transcript.done":
        case "response.output_text.done": {
          const itemId = String(msg.item_id ?? activeAssistantItemIdRef.current ?? "");
          if (itemId) {
            upsertAssistantMessage(itemId, "", true);
          }
          break;
        }

        case "response.output_audio.delta": {
          const delta = String(msg.delta ?? "");
          if (delta && playerRef.current) {
            latencyTrackerRef.current.markFirstAudioReceived();
            playerRef.current.enqueueBase64Pcm16(delta);
          }
          break;
        }

        case "response.done": {
          isResponseActiveRef.current = false;
          const itemId = activeAssistantItemIdRef.current;
          if (itemId) {
            upsertAssistantMessage(itemId, "", true);
            activeAssistantItemIdRef.current = null;
          }
          const resp = msg.response as
            | { status?: string; status_details?: { error?: { message?: string } } }
            | undefined;
          if (resp?.status === "failed") {
            const errMsg =
              resp.status_details?.error?.message ?? "JARVIS response failed. Please retry.";
            setErrorBanner(errMsg);
          }
          if (resp?.status === "cancelled") {
            playerRef.current?.stopAll();
          }
          if (!isPlayingRef.current && activeToolsCountRef.current === 0) {
            setIsProcessing(false);
          }
          if (activeToolsCountRef.current === 0) {
            pendingToolsForTurnRef.current = [];
          }
          resetIdleTimer();
          break;
        }

        case "jarvis.tool_started": {
          const callId = String(msg.callId ?? "");
          const name = String(msg.name ?? "");
          const args = String(msg.arguments ?? "");
          const label = formatToolLabel(name, args);
          const statusMessage = formatInvestigationMessage(name, args);

          activeToolsCountRef.current += 1;
          latencyTrackerRef.current.markToolStart(name);
          setInvestigationStatus(statusMessage);
          setIsProcessing(true);

          const activity: ToolActivity = {
            callId,
            name,
            label,
            status: "running",
          };
          pendingToolsForTurnRef.current = [...pendingToolsForTurnRef.current, activity];
          break;
        }

        case "jarvis.tool_completed": {
          const callId = String(msg.callId ?? "");
          const result = msg.result as {
            ok?: boolean;
            source?: string;
            retrievedAtLondon?: string;
            dataFreshness?: DataFreshness;
            freshnessNote?: string;
            data?: {
              sources?: Array<{ title?: string; url?: string }>;
              articles?: Array<{ headline?: string; url?: string }>;
            };
            error?: { message?: string; limitationNote?: string };
          };
          activeToolsCountRef.current = Math.max(0, activeToolsCountRef.current - 1);
          latencyTrackerRef.current.markToolEnd();
          if (activeToolsCountRef.current === 0) {
            setInvestigationStatus(null);
          }

          const rawSources = Array.isArray(result?.data?.sources)
            ? result.data.sources
            : Array.isArray(result?.data?.articles)
              ? result.data.articles.slice(0, 3).map((a) => ({
                  title: a.headline,
                  url: a.url,
                }))
              : [];
          const sources = rawSources
            .filter(
              (s): s is { title: string; url: string } =>
                typeof s?.url === "string" && /^https?:\/\//i.test(s.url)
            )
            .map((s) => ({
              title: (s.title ?? s.url).trim(),
              url: s.url.trim(),
            }));

          pendingToolsForTurnRef.current = pendingToolsForTurnRef.current.map((t) =>
            t.callId === callId
              ? {
                  ...t,
                  status: result?.ok ? "completed" : "error",
                  source: result?.source,
                  retrievedAtLondon: result?.retrievedAtLondon,
                  dataFreshness: result?.dataFreshness,
                  freshnessNote: result?.freshnessNote,
                  errorMessage: result?.error?.limitationNote ?? result?.error?.message,
                  sources: sources.length > 0 ? sources : undefined,
                }
              : t
          );
          break;
        }

        case "jarvis.tool_cancelled": {
          const callId = String(msg.callId ?? "");
          activeToolsCountRef.current = Math.max(0, activeToolsCountRef.current - 1);
          if (activeToolsCountRef.current === 0) {
            setInvestigationStatus(null);
          }
          pendingToolsForTurnRef.current = pendingToolsForTurnRef.current.map((t) =>
            t.callId === callId ? { ...t, status: "cancelled" } : t
          );
          break;
        }

        case "jarvis.settings_synced": {
          const synced = msg.settings as Partial<JarvisUserSettings> | undefined;
          if (synced) {
            const next = { ...userSettingsRef.current, ...synced };
            userSettingsRef.current = next;
            setUserSettings(next);
            saveUserSettings(next);
          }
          break;
        }

        case "jarvis.voice_fallback": {
          const fallbackVoiceId = String(msg.fallbackVoiceId ?? "default");
          const message = String(
            msg.message ?? "Selected voice unavailable; reverted to working voice."
          );
          const next = { ...userSettingsRef.current, voiceId: fallbackVoiceId };
          userSettingsRef.current = next;
          setUserSettings(next);
          saveUserSettings(next);
          setErrorBanner(message);
          break;
        }

        case "jarvis.citations": {
          const cited = Array.isArray(msg.sources)
            ? (msg.sources as ToolSourceLink[]).filter(
                (s) => typeof s?.url === "string" && /^https?:\/\//i.test(s.url)
              )
            : [];
          if (cited.length > 0) {
            const targetId = activeAssistantItemIdRef.current;
            setMessages((prev) => {
              if (prev.length === 0) return prev;
              const idx = targetId
                ? prev.findIndex((m) => m.id === targetId)
                : prev.length - 1;
              if (idx < 0 || prev[idx]?.role !== "assistant") return prev;
              const next = [...prev];
              next[idx] = { ...next[idx], citations: cited };
              return next;
            });
          }
          break;
        }

        case "jarvis.error": {
          const message = String(msg.message ?? "Connection error");
          setErrorBanner(message);
          setConnectionState("error");
          rejectSessionReadyRef.current?.(new Error(message));
          rejectSessionReadyRef.current = null;
          resolveSessionReadyRef.current = null;
          break;
        }

        case "error": {
          const errObj = msg.error as { code?: string; message?: string } | undefined;
          const code = errObj?.code ?? "unknown";
          const message = errObj?.message ?? "PolyAI returned an error.";
          if (code !== "response_cancel_not_active" && code !== "item_not_found") {
            setErrorBanner(`PolyAI (${code}): ${message}`);
          }
          break;
        }
      }
    });

    ws.addEventListener("close", () => {
      clearIdleTimer();
      sessionReadyRef.current = false;
      isResponseActiveRef.current = false;
      activeToolsCountRef.current = 0;
      setIsProcessing(false);
      setIsSpeaking(false);
      setInvestigationStatus(null);
      if (wsRef.current === ws) {
        wsRef.current = null;
        setConnectionState((prev) => (prev === "error" ? "error" : "disconnected"));
      }
      // Keep local wake-word engine running if we are in standby; only tear down conversation mic
      if (micModeRef.current === "conversation") {
        stopConversationMicOnly();
        micModeRef.current = "disabled";
        setMicMode("disabled");
      }
      if (rejectSessionReadyRef.current) {
        rejectSessionReadyRef.current(new Error("WebSocket closed before session became ready"));
        rejectSessionReadyRef.current = null;
        resolveSessionReadyRef.current = null;
      }
    });

    ws.addEventListener("error", () => {
      setErrorBanner("Unable to connect to the JARVIS backend WebSocket relay.");
      setConnectionState("error");
    });

    return readyPromise;
  }, [
    clearIdleTimer,
    ensureAudioContext,
    flushActivationBuffer,
    preferredWakeEngine,
    resetIdleTimer,
    stopConversationMicOnly,
    upsertAssistantMessage,
    upsertUserVoiceTranscript,
  ]);

  // Implement enterWakeWordStandby & activateFromWakeWord with full guards
  enterWakeWordStandbyRef.current = async () => {
    stopConversationMicOnly();

    if (isMicMutedRef.current || !handsFreeEnabledRef.current) {
      await stopWakeWordOnly();
      micModeRef.current = "disabled";
      setMicMode("disabled");
      return;
    }

    if (wakeWordRef.current) {
      micModeRef.current = "wake-word-only";
      setMicMode("wake-word-only");
      return;
    }

    const handle = await startWakeWordEngine({
      onWake: (payload) => {
        void activateFromWakeWordRef.current(payload);
      },
      onError: (msg) => {
        setErrorBanner(msg);
      },
    });

    if (handle) {
      wakeWordRef.current = handle;
      setActiveWakeEngine(handle.engine);
      micModeRef.current = "wake-word-only";
      setMicMode("wake-word-only");
    } else {
      micModeRef.current = "disabled";
      setMicMode("disabled");
    }
  };

  activateFromWakeWordRef.current = async ({ engine, prompt }) => {
    // Prevent duplicate sessions, re-entrant activations, or overriding explicit mic mute
    if (
      activationInFlightRef.current ||
      isMicMutedRef.current ||
      micModeRef.current === "conversation"
    ) {
      return;
    }
    activationInFlightRef.current = true;

    try {
      setErrorBanner(null);
      setIdleNotice(null);
      clearIdleTimer();

      await stopWakeWordOnly();

      const ctx = ensureAudioContext();
      if (chimeEnabledRef.current && !isSpeakerMutedRef.current) {
        playActivationChime(ctx);
      }

      isStandbyRef.current = false;
      setIsStandby(false);

      const cleanPrompt = prompt?.trim() ?? "";

      if (engine === "porcupine") {
        // Start capturing immediately into the bounded pre-roll buffer while PolyAI connects/resumes
        activationBufferRef.current.clear();
        await startConversationMic(true);
        const hadOpenSocket =
          wsRef.current !== null && wsRef.current.readyState === WebSocket.OPEN;
        await connect();
        if (hadOpenSocket && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: "jarvis.exit_standby" }));
        }
        flushActivationBuffer();
      } else {
        // SpeechRecognition engine: reconnect/resume PolyAI, start conversation mic, and submit inline question if present
        const hadOpenSocket =
          wsRef.current !== null && wsRef.current.readyState === WebSocket.OPEN;
        await connect();
        await startConversationMic(false);

        if (cleanPrompt) {
          setMessages((prev) => [
            ...prev,
            {
              id: `wake-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              role: "user",
              text: cleanPrompt,
              timestamp: formatNowTime(),
            },
          ]);
          setIsProcessing(true);
        }

        if (wsRef.current?.readyState === WebSocket.OPEN) {
          if (hadOpenSocket) {
            wsRef.current.send(
              JSON.stringify({
                type: "jarvis.exit_standby",
                ...(cleanPrompt ? { prompt: cleanPrompt } : {}),
              })
            );
          } else if (cleanPrompt) {
            wsRef.current.send(
              JSON.stringify({
                type: "jarvis.text_message",
                text: cleanPrompt,
              })
            );
          }
        }
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Failed to activate JARVIS from wake word."
      );
      if (handsFreeEnabledRef.current && !isMicMutedRef.current) {
        isStandbyRef.current = true;
        setIsStandby(true);
        void enterWakeWordStandbyRef.current();
      }
    } finally {
      activationInFlightRef.current = false;
    }
  };

  const sendTextMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;

      setErrorBanner(null);
      setIdleNotice(null);

      if (isStandbyRef.current) {
        await stopWakeWordOnly();
        isStandbyRef.current = false;
        setIsStandby(false);
        if (micModeRef.current === "wake-word-only") {
          micModeRef.current = "disabled";
          setMicMode("disabled");
        }
      }

      const ctx = ensureAudioContext();
      if (ctx.state === "suspended") {
        void ctx.resume();
      }

      playerRef.current?.stopAll();
      pendingToolsForTurnRef.current = [];
      activeToolsCountRef.current = 0;
      setInvestigationStatus(null);

      setMessages((prev) => [
        ...prev,
        {
          id: `text-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: "user",
          text,
          timestamp: formatNowTime(),
        },
      ]);

      setIsProcessing(true);

      try {
        await connect();
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: "jarvis.text_message",
              text,
            })
          );
        }
      } catch (err) {
        setIsProcessing(false);
        if (err instanceof Error && !errorBanner) {
          setErrorBanner(err.message);
        }
      }
    },
    [connect, ensureAudioContext, errorBanner, stopWakeWordOnly]
  );

  /**
   * Primary microphone control:
   * - If in `conversation` mode -> explicitly mute mic (`disabled`, stops both capture & wake-word).
   * - If explicitly muted (`isMicMuted`) or `disabled` or `wake-word-only` -> enter `conversation` mode!
   */
  const toggleMicrophone = useCallback(async () => {
    // Explicit Mute from active conversation
    if (micModeRef.current === "conversation" && !isMicMutedRef.current) {
      const wasMidSpeech = isUserSpeakingRef.current;
      isMicMutedRef.current = true;
      setIsMicMuted(true);

      stopConversationMicOnly();
      await stopWakeWordOnly();
      micModeRef.current = "disabled";
      setMicMode("disabled");

      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: "jarvis.mic_muted",
            abandonTurn: wasMidSpeech,
          })
        );
      }
      resetIdleTimer();
      return;
    }

    // Unmute / Resume from standby / Start voice
    setErrorBanner(null);
    setIdleNotice(null);
    clearIdleTimer();

    isMicMutedRef.current = false;
    setIsMicMuted(false);

    const ctx = ensureAudioContext();
    if (ctx.state === "suspended") {
      await ctx.resume();
    }

    try {
      await stopWakeWordOnly();
      const wasStandby = isStandbyRef.current;
      isStandbyRef.current = false;
      setIsStandby(false);

      const hadOpenSocket = wsRef.current !== null && wsRef.current.readyState === WebSocket.OPEN;
      await connect();

      if (wsRef.current?.readyState === WebSocket.OPEN) {
        if (wasStandby && hadOpenSocket) {
          wsRef.current.send(JSON.stringify({ type: "jarvis.exit_standby" }));
        } else {
          wsRef.current.send(JSON.stringify({ type: "jarvis.mic_unmuted" }));
        }
      }

      await startConversationMic(false);
    } catch (err) {
      stopConversationMicOnly();
      micModeRef.current = "disabled";
      setMicMode("disabled");
      const message =
        err instanceof Error
          ? err.name === "NotAllowedError"
            ? "Microphone permission was denied. Allow microphone access in your browser settings to use voice mode."
            : err.message
          : "Unable to start microphone capture.";
      setErrorBanner(message);
    }
  }, [
    clearIdleTimer,
    connect,
    ensureAudioContext,
    resetIdleTimer,
    startConversationMic,
    stopConversationMicOnly,
    stopWakeWordOnly,
  ]);

  /**
   * Toggles hands-free local wake-word activation ("Hey JARVIS").
   * Enabling while disconnected or in standby starts `wake-word-only` mode locally
   * WITHOUT opening a paid PolyAI session until you say "Hey JARVIS".
   */
  const toggleHandsFree = useCallback(async () => {
    const next = !handsFreeEnabledRef.current;
    handsFreeEnabledRef.current = next;
    setHandsFreeEnabled(next);

    if (!next) {
      if (micModeRef.current === "wake-word-only") {
        await stopWakeWordOnly();
        micModeRef.current = "disabled";
        setMicMode("disabled");
      }
      return;
    }

    // Enabling hands-free: if not currently in conversation and not explicitly muted, enter wake-word standby
    if (micModeRef.current !== "conversation" && !isMicMutedRef.current) {
      isStandbyRef.current = true;
      setIsStandby(true);
      await enterWakeWordStandbyRef.current();
    }
  }, [stopWakeWordOnly]);

  const toggleChime = useCallback(() => {
    setChimeEnabled((prev) => {
      const next = !prev;
      chimeEnabledRef.current = next;
      return next;
    });
  }, []);

  /**
   * Independent speaker output mute toggle — never affects microphone or wake-word state.
   */
  const toggleSpeakerMute = useCallback(() => {
    setIsSpeakerMuted((prev) => {
      const next = !prev;
      isSpeakerMutedRef.current = next;
      playerRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const interruptJarvis = useCallback(() => {
    playerRef.current?.stopAll();
    setIsSpeaking(false);
    setIsProcessing(false);
    setInvestigationStatus(null);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "jarvis.cancel_response" }));
    }
  }, []);

  const clearConversation = useCallback(() => {
    setMessages([]);
    pendingToolsForTurnRef.current = [];
  }, []);

  // Clean up on unmount
  const updateUserSettings = useCallback((partial: Partial<JarvisUserSettings>) => {
    const next: JarvisUserSettings = { ...userSettingsRef.current, ...partial };
    userSettingsRef.current = next;
    setUserSettings(next);
    saveUserSettings(next);

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "jarvis.update_settings", settings: next }));
    }
  }, []);

  const resetDefaultVoice = useCallback(() => {
    updateUserSettings({ voiceId: "default" });
  }, [updateUserSettings]);

  const previewVoice = useCallback(
    async (voiceId: string) => {
      if (isSpeakerMutedRef.current) return;
      try {
        const ctx = ensureAudioContext();
        if (ctx.state === "suspended") {
          await ctx.resume();
        }
        if (wsRef.current?.readyState !== WebSocket.OPEN) {
          await connect();
        }
        playerRef.current?.stopAll();
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: "jarvis.preview_voice", voiceId }));
        }
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : "Unable to preview voice.");
      }
    },
    [connect, ensureAudioContext]
  );

  useEffect(() => {
    return () => {
      disconnect();
      void audioContextRef.current?.close();
    };
  }, [disconnect]);

  return {
    config,
    connectionState,
    jarvisState,
    micMode,
    isMicEnabled,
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
    dismissError: () => setErrorBanner(null),
  };
}
