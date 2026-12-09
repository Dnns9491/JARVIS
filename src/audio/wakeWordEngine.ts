import type { WakeWordEngineType } from "../types/jarvis";

/**
 * Matches ONLY deliberate wake phrases anchored at the start of an utterance.
 * Mirrors server/polyai/conversationGate.ts extractWakeCommand().
 */
export function extractWakeCommandLocal(transcript: string): {
  woke: boolean;
  prompt: string | null;
} {
  const clean = transcript.trim().replace(/\s+/g, " ");
  if (!clean) return { woke: false, prompt: null };

  const explicitWake = clean.match(
    /^(?:hey|hi|ok|okay)\s+jarv(?:is|as|es)\b[,.:!?\s]*(.*)$/i
  );
  if (explicitWake) {
    const remainder = (explicitWake[1] ?? "").trim();
    return { woke: true, prompt: remainder.length >= 3 ? remainder : null };
  }

  const directAddress = clean.match(/^jarv(?:is|as|es)[,.:!?\s]+(.+)$/i);
  if (directAddress) {
    const remainder = (directAddress[1] ?? "").trim();
    if (/^(?:is|was|are|were|has|had|looks|seems|sounds)\b/i.test(remainder)) {
      return { woke: false, prompt: null };
    }
    if (remainder.length >= 3) {
      return { woke: true, prompt: remainder };
    }
  }

  return { woke: false, prompt: null };
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function isPorcupineConfigured(): boolean {
  return Boolean((import.meta.env.VITE_PICOVOICE_ACCESS_KEY ?? "").trim());
}

export function getPreferredWakeWordEngine(): WakeWordEngineType {
  if (isPorcupineConfigured()) return "porcupine";
  if (isSpeechRecognitionSupported()) return "speech-recognition";
  return "none";
}

export interface WakeWordHandle {
  engine: WakeWordEngineType;
  stop: () => Promise<void>;
}

export interface StartWakeWordOptions {
  onWake: (payload: { engine: WakeWordEngineType; prompt: string | null }) => void;
  onError?: (message: string) => void;
}

async function fileExistsInPublic(path: string): Promise<boolean> {
  try {
    const res = await fetch(path, { method: "HEAD" });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Starts 100% local on-device Picovoice Porcupine WebAssembly wake-word detection.
 * Uses custom `/porcupine/hey-jarvis.ppn` if placed in `public/porcupine/`,
 * otherwise falls back to Porcupine's built-in `BuiltInKeyword.Jarvis`.
 * Requires `/porcupine/porcupine_params.pv` and `VITE_PICOVOICE_ACCESS_KEY`.
 */
async function startPorcupineEngine(options: StartWakeWordOptions): Promise<WakeWordHandle> {
  const accessKey = (import.meta.env.VITE_PICOVOICE_ACCESS_KEY ?? "").trim();
  const modelPath =
    (import.meta.env.VITE_PICOVOICE_MODEL_PATH ?? "").trim() || "/porcupine/porcupine_params.pv";
  const customKeywordPath =
    (import.meta.env.VITE_PICOVOICE_KEYWORD_PATH ?? "").trim() || "/porcupine/hey-jarvis.ppn";
  const sensitivityRaw = Number.parseFloat(import.meta.env.VITE_PICOVOICE_SENSITIVITY ?? "0.65");
  const sensitivity =
    Number.isFinite(sensitivityRaw) && sensitivityRaw >= 0 && sensitivityRaw <= 1
      ? sensitivityRaw
      : 0.65;

  const hasModel = await fileExistsInPublic(modelPath);
  if (!hasModel) {
    throw new Error(
      `Picovoice model not found at ${modelPath}. Place porcupine_params.pv in public/porcupine/ (see README).`
    );
  }

  const [{ BuiltInKeyword, PorcupineWorker }, { WebVoiceProcessor }] = await Promise.all([
    import("@picovoice/porcupine-web"),
    import("@picovoice/web-voice-processor"),
  ]);

  const hasCustomKeyword = await fileExistsInPublic(customKeywordPath);
  const keyword = hasCustomKeyword
    ? { publicPath: customKeywordPath, label: "Hey Jarvis", sensitivity }
    : { builtin: BuiltInKeyword.Jarvis, sensitivity };

  let stopped = false;
  let triggered = false;

  const worker = await PorcupineWorker.create(
    accessKey,
    keyword,
    () => {
      if (stopped || triggered) return;
      triggered = true;
      options.onWake({ engine: "porcupine", prompt: null });
    },
    { publicPath: modelPath },
    {
      processErrorCallback: (err) => {
        if (!stopped) {
          options.onError?.(`Porcupine audio error: ${err.message}`);
        }
      },
    }
  );

  await WebVoiceProcessor.subscribe(worker);

  return {
    engine: "porcupine",
    stop: async () => {
      if (stopped) return;
      stopped = true;
      try {
        await WebVoiceProcessor.unsubscribe(worker);
      } catch {
        // Ignore already-unsubscribed errors
      }
      try {
        await worker.release();
      } catch {
        // Ignore release errors
      }
      try {
        worker.terminate();
      } catch {
        // Ignore terminate errors
      }
    },
  };
}

/**
 * Fallback zero-key browser SpeechRecognition wake-word listener.
 * IMPORTANT: Only started AFTER getUserMedia has been released so macOS/Chrome/Safari
 * do not suffer microphone hardware contention.
 */
function startSpeechRecognitionEngine(options: StartWakeWordOptions): WakeWordHandle {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    throw new Error("Browser SpeechRecognition API is not supported.");
  }

  let stopped = false;
  let triggered = false;
  let restartTimer: number | null = null;
  let finalizeTimer: number | null = null;
  let pendingPrompt: string | null = null;

  const recognition = new Ctor();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = "en-GB";

  const fireWake = (prompt: string | null) => {
    if (stopped || triggered) return;
    triggered = true;
    stopped = true;
    if (finalizeTimer !== null) {
      window.clearTimeout(finalizeTimer);
      finalizeTimer = null;
    }
    try {
      recognition.stop();
    } catch {
      // Ignore stop errors
    }
    options.onWake({ engine: "speech-recognition", prompt });
  };

  recognition.onresult = (event) => {
    if (stopped || triggered) return;

    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const transcript = result?.[0]?.transcript ?? "";
      if (!transcript) continue;

      const { woke, prompt } = extractWakeCommandLocal(transcript);
      if (!woke) continue;

      if (result.isFinal) {
        fireWake(prompt);
        return;
      }

      // Interim result detected "Hey JARVIS": wait briefly (550 ms) to see if the user
      // continues directly into a question ("Hey JARVIS, give me a market briefing")
      pendingPrompt = prompt;
      if (finalizeTimer !== null) {
        window.clearTimeout(finalizeTimer);
      }
      finalizeTimer = window.setTimeout(() => {
        fireWake(pendingPrompt);
      }, 550);
    }
  };

  recognition.onerror = (event) => {
    if (stopped) return;
    if (event.error === "not-allowed" || event.error === "service-not-allowed") {
      stopped = true;
      options.onError?.(
        "Microphone permission denied for hands-free wake word. Allow microphone access in browser settings."
      );
    }
  };

  recognition.onend = () => {
    if (stopped || triggered) return;
    restartTimer = window.setTimeout(() => {
      if (stopped || triggered) return;
      try {
        recognition.start();
      } catch {
        // Ignore restart race
      }
    }, 300);
  };

  recognition.start();

  return {
    engine: "speech-recognition",
    stop: async () => {
      stopped = true;
      if (restartTimer !== null) {
        window.clearTimeout(restartTimer);
        restartTimer = null;
      }
      if (finalizeTimer !== null) {
        window.clearTimeout(finalizeTimer);
        finalizeTimer = null;
      }
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try {
        recognition.abort();
      } catch {
        // Ignore already-stopped errors
      }
    },
  };
}

/**
 * Starts the best available local wake-word engine:
 * 1. Picovoice Porcupine WebAssembly (100% local on-device) if configured.
 * 2. Browser SpeechRecognition fallback if available.
 */
export async function startWakeWordEngine(
  options: StartWakeWordOptions
): Promise<WakeWordHandle | null> {
  if (isPorcupineConfigured()) {
    try {
      return await startPorcupineEngine(options);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Porcupine initialisation failed.";
      if (isSpeechRecognitionSupported()) {
        options.onError?.(`${msg} Falling back to browser wake-word listener.`);
        return startSpeechRecognitionEngine(options);
      }
      options.onError?.(msg);
      return null;
    }
  }

  if (isSpeechRecognitionSupported()) {
    try {
      return startSpeechRecognitionEngine(options);
    } catch (err) {
      options.onError?.(
        err instanceof Error ? err.message : "Unable to start browser wake-word listener."
      );
      return null;
    }
  }

  return null;
}
