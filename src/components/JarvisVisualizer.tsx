import { useEffect, useRef } from "react";
import { MicOff, VolumeX } from "lucide-react";
import type { AudioTelemetryReader, JarvisState } from "../types/jarvis";

interface JarvisVisualizerProps {
  state: JarvisState;
  isMicMuted: boolean;
  isSpeakerMuted: boolean;
  isStandby?: boolean;
  isWakeWordListening?: boolean;
  investigationStatus: string | null;
  errorMessage?: string | null;
  audioTelemetry: AudioTelemetryReader;
  onCoreClick?: () => void;
}

const BAR_COUNT = 48;
const CENTER = 160;
const WAVE_RADIUS = 88;

const STATE_CONFIG: Record<
  JarvisState,
  {
    label: string;
    sublabel: string;
    ringStroke: string;
    glowRgba: string;
    targetSpeed: number;
    targetBrightness: number;
  }
> = {
  disconnected: {
    label: "DISCONNECTED",
    sublabel: "Session offline · click Connect or Mic to begin",
    ringStroke: "rgba(100, 116, 139, 0.42)",
    glowRgba: "rgba(14, 165, 233, 0.08)",
    targetSpeed: 0.08,
    targetBrightness: 0.45,
  },
  idle: {
    label: "STANDBY",
    sublabel: "Connected · ready for voice or text command",
    ringStroke: "rgba(34, 211, 238, 0.58)",
    glowRgba: "rgba(14, 165, 233, 0.22)",
    targetSpeed: 0.25,
    targetBrightness: 0.72,
  },
  listening: {
    label: "LISTENING",
    sublabel: "Live voice channel · speak naturally",
    ringStroke: "rgba(34, 211, 238, 0.95)",
    glowRgba: "rgba(6, 182, 212, 0.42)",
    targetSpeed: 0.48,
    targetBrightness: 0.95,
  },
  processing: {
    label: "PROCESSING",
    sublabel: "Formulating response",
    ringStroke: "rgba(96, 165, 250, 0.95)",
    glowRgba: "rgba(59, 130, 246, 0.42)",
    targetSpeed: 1.45,
    targetBrightness: 1.05,
  },
  investigating: {
    label: "INVESTIGATING",
    sublabel: "Querying live financial intelligence",
    ringStroke: "rgba(56, 189, 248, 1)",
    glowRgba: "rgba(14, 165, 233, 0.5)",
    targetSpeed: 2.0,
    targetBrightness: 1.12,
  },
  speaking: {
    label: "SPEAKING",
    sublabel: "Interrupt naturally at any time",
    ringStroke: "rgba(56, 189, 248, 1)",
    glowRgba: "rgba(34, 211, 238, 0.48)",
    targetSpeed: 0.7,
    targetBrightness: 1.0,
  },
  muted: {
    label: "MICROPHONE MUTED",
    sublabel: "Microphone disabled · unmute to speak",
    ringStroke: "rgba(100, 116, 139, 0.55)",
    glowRgba: "rgba(14, 165, 233, 0.14)",
    targetSpeed: 0.16,
    targetBrightness: 0.58,
  },
  error: {
    label: "ATTENTION",
    sublabel: "Connection or service issue detected",
    ringStroke: "rgba(245, 158, 11, 0.85)",
    glowRgba: "rgba(245, 158, 11, 0.25)",
    targetSpeed: 0.15,
    targetBrightness: 0.78,
  },
};

export function JarvisVisualizer({
  state,
  isMicMuted,
  isSpeakerMuted,
  isStandby = false,
  isWakeWordListening = false,
  investigationStatus,
  errorMessage,
  audioTelemetry,
  onCoreClick,
}: JarvisVisualizerProps) {
  const outerRingRef = useRef<SVGGElement | null>(null);
  const innerRingRef = useRef<SVGGElement | null>(null);
  const scanArcRef = useRef<SVGGElement | null>(null);
  const reactiveCircleRef = useRef<SVGCircleElement | null>(null);
  const coreGroupRef = useRef<SVGGElement | null>(null);
  const glowDivRef = useRef<HTMLDivElement | null>(null);
  const waveBarsRef = useRef<(SVGLineElement | null)[]>([]);

  const stateRef = useRef<JarvisState>(state);
  const isMicMutedRef = useRef(isMicMuted);
  const isSpeakerMutedRef = useRef(isSpeakerMuted);

  stateRef.current = state;
  isMicMutedRef.current = isMicMuted;
  isSpeakerMutedRef.current = isSpeakerMuted;

  // 60 fps SVG/DOM animation loop with smooth state interpolation and real FFT data (0 React re-renders)
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let outerAngle = 0;
    let innerAngle = 0;
    let scanAngle = 0;
    let currentSpeed = STATE_CONFIG[stateRef.current].targetSpeed;
    let currentLevel = 0;
    let currentBrightness = STATE_CONFIG[stateRef.current].targetBrightness;

    const freqBuffer = new Uint8Array(new ArrayBuffer(128));
    const smoothedBars = new Float32Array(BAR_COUNT);

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const s = stateRef.current;
      const cfg = STATE_CONFIG[s];

      // Smoothly interpolate rotational speed & brightness across state transitions
      currentSpeed += (cfg.targetSpeed - currentSpeed) * Math.min(1, dt * 5.5);
      currentBrightness += (cfg.targetBrightness - currentBrightness) * Math.min(1, dt * 5.0);

      outerAngle = (outerAngle + currentSpeed * 28 * dt) % 360;
      innerAngle = (innerAngle - currentSpeed * 42 * dt) % 360;
      scanAngle = (scanAngle + (s === "investigating" ? 190 : 50) * dt) % 360;

      // Read real audio amplitude + frequency data (never simulated when silent)
      let rawLevel = 0;
      let hasFreq = false;
      if (s === "speaking" && !isSpeakerMutedRef.current) {
        rawLevel = audioTelemetry.getOutputLevel();
        audioTelemetry.getOutputFrequency(freqBuffer);
        hasFreq = true;
      } else if (s === "listening" && !isMicMutedRef.current) {
        rawLevel = audioTelemetry.getInputLevel();
        audioTelemetry.getInputFrequency(freqBuffer);
        hasFreq = true;
      } else {
        freqBuffer.fill(0);
      }

      // Fast attack, smooth release on overall amplitude
      const levelLerp = rawLevel > currentLevel ? 0.35 : 0.14;
      currentLevel += (rawLevel - currentLevel) * levelLerp;

      if (outerRingRef.current) {
        outerRingRef.current.setAttribute("transform", `rotate(${outerAngle.toFixed(2)} ${CENTER} ${CENTER})`);
      }
      if (innerRingRef.current) {
        innerRingRef.current.setAttribute("transform", `rotate(${innerAngle.toFixed(2)} ${CENTER} ${CENTER})`);
      }
      if (scanArcRef.current) {
        scanArcRef.current.setAttribute("transform", `rotate(${scanAngle.toFixed(2)} ${CENTER} ${CENTER})`);
        scanArcRef.current.setAttribute("opacity", s === "investigating" ? "0.95" : "0");
      }

      // Update reactive ring radius & core scale
      const idleBreath = s === "idle" ? Math.sin(now * 0.0018) * 0.028 : 0;
      const coreScale =
        s === "disconnected"
          ? 0.94
          : 1 + idleBreath + currentLevel * (s === "speaking" ? 0.2 : 0.15);

      if (coreGroupRef.current) {
        coreGroupRef.current.setAttribute(
          "transform",
          `translate(${CENTER} ${CENTER}) scale(${coreScale.toFixed(4)}) translate(${-CENTER} ${-CENTER})`
        );
        coreGroupRef.current.setAttribute("opacity", currentBrightness.toFixed(3));
      }

      if (reactiveCircleRef.current) {
        const radius = 72 + currentLevel * 14 + (s === "processing" ? 3 : 0);
        reactiveCircleRef.current.setAttribute("r", radius.toFixed(2));
      }

      if (glowDivRef.current) {
        const glowScale = 1 + currentLevel * 0.3 + idleBreath;
        glowDivRef.current.style.transform = `scale(${glowScale.toFixed(3)})`;
        glowDivRef.current.style.opacity = Math.min(1, currentBrightness * (0.75 + currentLevel * 0.5)).toFixed(3);
      }

      // Update radial circular FFT waveform bars from real frequency bins
      for (let i = 0; i < BAR_COUNT; i++) {
        const line = waveBarsRef.current[i];
        if (!line) continue;
        // Map lower-to-mid voice frequencies (bins 1..48) symmetrically around the circle
        const binIndex = 1 + Math.floor((i % (BAR_COUNT / 2)) * 1.4);
        const targetNorm = hasFreq ? (freqBuffer[binIndex] ?? 0) / 255 : 0;
        const barLerp = targetNorm > smoothedBars[i] ? 0.42 : 0.16;
        smoothedBars[i] += (targetNorm - smoothedBars[i]) * barLerp;

        const length = smoothedBars[i] * 26;
        const angle = (i / BAR_COUNT) * Math.PI * 2 - Math.PI / 2;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);

        const r1 = WAVE_RADIUS;
        const r2 = WAVE_RADIUS + Math.max(0.5, length);
        line.setAttribute("x1", (CENTER + cos * r1).toFixed(2));
        line.setAttribute("y1", (CENTER + sin * r1).toFixed(2));
        line.setAttribute("x2", (CENTER + cos * r2).toFixed(2));
        line.setAttribute("y2", (CENTER + sin * r2).toFixed(2));
        line.setAttribute("opacity", length > 0.8 ? Math.min(0.95, 0.25 + smoothedBars[i] * 0.85).toFixed(2) : "0");
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [audioTelemetry]);

  const cfg = STATE_CONFIG[state];

  // Build overlapping status tag when secondary mute state is active
  const secondaryFlags: string[] = [];
  if (isMicMuted && state !== "muted" && state !== "disconnected") {
    secondaryFlags.push("MIC MUTED");
  }
  if (isSpeakerMuted) {
    secondaryFlags.push("SPEAKER MUTED");
  }

  return (
    <div className="flex flex-col items-center select-none">
      <button
        type="button"
        onClick={onCoreClick}
        aria-label="Toggle JARVIS voice interaction"
        className="relative w-[250px] h-[250px] sm:w-[320px] sm:h-[320px] lg:w-[390px] lg:h-[390px] flex items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60 group cursor-pointer transition-opacity duration-500"
      >
        {/* Ambient multi-layer depth glow */}
        <div
          ref={glowDivRef}
          className="absolute inset-4 rounded-full blur-3xl transition-colors duration-500 pointer-events-none"
          style={{
            background: `radial-gradient(circle, ${cfg.glowRgba} 0%, rgba(14, 165, 233, 0.06) 50%, transparent 74%)`,
          }}
        />

        {/* Subtle sonar ripple while actively listening or speaking */}
        {(state === "listening" || state === "speaking") && (
          <span className="absolute inset-8 rounded-full border border-cyan-400/25 animate-ripple pointer-events-none" />
        )}

        <svg
          viewBox="0 0 320 320"
          className="w-full h-full overflow-visible"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id="jarvis-core-grad-v2" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#cffafe" stopOpacity="0.92" />
              <stop offset="35%" stopColor="#22d3ee" stopOpacity="0.46" />
              <stop offset="72%" stopColor="#1d4ed8" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#040812" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="jarvis-error-grad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#fef3c7" stopOpacity="0.85" />
              <stop offset="40%" stopColor="#f59e0b" stopOpacity="0.38" />
              <stop offset="80%" stopColor="#b45309" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#040812" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Outermost precision HUD ring */}
          <g ref={outerRingRef}>
            <circle
              cx={CENTER}
              cy={CENTER}
              r="146"
              fill="none"
              stroke="rgba(56, 189, 248, 0.14)"
              strokeWidth="1"
              strokeDasharray="2 8"
            />
            <circle
              cx={CENTER}
              cy={CENTER}
              r="136"
              fill="none"
              stroke={cfg.ringStroke}
              strokeWidth="1.5"
              strokeDasharray="64 34 18 34 40 34"
              strokeLinecap="round"
              className="transition-[stroke] duration-500"
            />
            <circle
              cx={CENTER}
              cy={CENTER}
              r="128"
              fill="none"
              stroke="rgba(34, 211, 238, 0.14)"
              strokeWidth="0.8"
            />
          </g>

          {/* Counter-rotating telemetry arc ring */}
          <g ref={innerRingRef}>
            <circle
              cx={CENTER}
              cy={CENTER}
              r="116"
              fill="none"
              stroke="rgba(34, 211, 238, 0.2)"
              strokeWidth="1"
            />
            <circle
              cx={CENTER}
              cy={CENTER}
              r="116"
              fill="none"
              stroke={
                state === "error"
                  ? "#f59e0b"
                  : state === "processing" || state === "investigating"
                    ? "#60a5fa"
                    : "#22d3ee"
              }
              strokeWidth="2.4"
              strokeDasharray={
                state === "investigating"
                  ? "44 42 22 42"
                  : state === "processing"
                    ? "36 58 18 58"
                    : "78 120 26 95"
              }
              strokeLinecap="round"
              opacity={state === "disconnected" ? 0.35 : 0.85}
              className="transition-[stroke,opacity] duration-500"
            />
          </g>

          {/* Distinct orbital sweep arc during active financial investigation */}
          <g ref={scanArcRef} opacity="0">
            <circle
              cx={CENTER}
              cy={CENTER}
              r="102"
              fill="none"
              stroke="#38bdf8"
              strokeWidth="2.6"
              strokeDasharray="55 585"
              strokeLinecap="round"
            />
            <circle
              cx={CENTER}
              cy={CENTER}
              r="102"
              fill="none"
              stroke="#67e8f9"
              strokeWidth="1.2"
              strokeDasharray="16 624"
              strokeDashoffset="-140"
              strokeLinecap="round"
            />
          </g>

          {/* Real-time radial FFT audio waveform bars */}
          <g>
            {Array.from({ length: BAR_COUNT }).map((_, i) => (
              <line
                key={i}
                ref={(el) => {
                  waveBarsRef.current[i] = el;
                }}
                x1={CENTER}
                y1={CENTER - WAVE_RADIUS}
                x2={CENTER}
                y2={CENTER - WAVE_RADIUS}
                stroke={state === "speaking" ? "#38bdf8" : "#22d3ee"}
                strokeWidth="2.2"
                strokeLinecap="round"
                opacity="0"
              />
            ))}
          </g>

          {/* Reactive amplitude ring */}
          <circle
            ref={reactiveCircleRef}
            cx={CENTER}
            cy={CENTER}
            r="72"
            fill="none"
            stroke={cfg.ringStroke}
            strokeWidth={state === "speaking" || state === "listening" ? 2 : 1.2}
            opacity={state === "disconnected" || state === "muted" ? 0.3 : 0.82}
            className="transition-[stroke,opacity] duration-500"
          />

          {/* Inner precision ring */}
          <circle
            cx={CENTER}
            cy={CENTER}
            r="58"
            fill="none"
            stroke="rgba(148, 163, 184, 0.2)"
            strokeWidth="1"
            strokeDasharray="2 6"
          />

          {/* Luminous core */}
          <g ref={coreGroupRef}>
            <circle
              cx={CENTER}
              cy={CENTER}
              r="54"
              fill={state === "error" ? "url(#jarvis-error-grad)" : "url(#jarvis-core-grad-v2)"}
            />
            <circle
              cx={CENTER}
              cy={CENTER}
              r="22"
              fill="rgba(207, 250, 254, 0.12)"
              stroke={
                state === "error"
                  ? "rgba(251, 191, 36, 0.75)"
                  : state === "muted" || state === "disconnected"
                    ? "rgba(148, 163, 184, 0.45)"
                    : "rgba(103, 232, 249, 0.78)"
              }
              strokeWidth="1.3"
            />
            <circle
              cx={CENTER}
              cy={CENTER}
              r="6"
              fill={
                state === "error"
                  ? "#fbbf24"
                  : state === "muted" || state === "disconnected"
                    ? "#94a3b8"
                    : "#67e8f9"
              }
            />
          </g>
        </svg>

        {/* Subtle mic-disabled badge on core when muted */}
        {isMicMuted && state !== "disconnected" && (
          <span
            title="Microphone muted"
            className="absolute bottom-6 right-1/2 translate-x-1/2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-950/85 border border-slate-600/60 text-[10px] font-mono text-slate-300 pointer-events-none"
          >
            <MicOff className="h-2.5 w-2.5 text-amber-300" />
            MUTED
          </span>
        )}
      </button>

      {/* Status telemetry readout + real live investigation message */}
      <div className="mt-2 flex flex-col items-center gap-1 text-center min-h-[48px]">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              state === "disconnected"
                ? "bg-slate-500"
                : state === "error"
                  ? "bg-amber-400 animate-pulse"
                  : state === "muted"
                    ? "bg-slate-400"
                    : state === "idle"
                      ? "bg-cyan-400/70"
                      : state === "listening"
                        ? "bg-cyan-300 animate-pulse"
                        : state === "investigating" || state === "processing"
                          ? "bg-blue-400 animate-ping"
                          : "bg-sky-300 animate-pulse"
            }`}
          />
          <span
            className={`font-mono text-[11px] tracking-[0.28em] uppercase ${
              state === "error"
                ? "text-amber-300"
                : state === "disconnected" || state === "muted"
                  ? "text-slate-400"
                  : "text-cyan-300/95"
            }`}
          >
            {cfg.label}
          </span>

          {secondaryFlags.map((flag) => (
            <span
              key={flag}
              className="inline-flex items-center gap-1 font-mono text-[9px] tracking-[0.18em] px-1.5 py-0.5 rounded border border-slate-700/80 bg-slate-900/80 text-slate-300"
            >
              {flag === "SPEAKER MUTED" && <VolumeX className="h-2.5 w-2.5 text-amber-300" />}
              {flag === "MIC MUTED" && <MicOff className="h-2.5 w-2.5 text-amber-300" />}
              {flag}
            </span>
          ))}
        </div>

        {/* Live backend investigation feedback or descriptive status */}
        <p className="text-xs text-slate-400 max-w-md px-2">
          {investigationStatus ? (
            <span className="inline-flex items-center gap-1.5 text-cyan-200/95 font-medium">
              <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 animate-pulse" />
              {investigationStatus}
            </span>
          ) : state === "error" && errorMessage ? (
            <span className="text-amber-200/90">{errorMessage}</span>
          ) : isWakeWordListening && state === "idle" ? (
            `Say "Hey JARVIS" to activate`
          ) : isStandby && state === "idle" ? (
            "Standby · click Start Voice or enable Hands-Free"
          ) : (
            cfg.sublabel
          )}
        </p>
      </div>
    </div>
  );
}
