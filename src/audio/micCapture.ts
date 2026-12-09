/**
 * Converts an ArrayBuffer of PCM16 bytes to a base64 string for PolyAI's
 * `input_audio_buffer.append` event.
 */
export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

const loadedWorkletContexts = new WeakSet<AudioContext>();

export interface MicCaptureHandle {
  sampleRate: number;
  setMuted: (muted: boolean) => void;
  isMuted: () => boolean;
  resetBuffer: () => void;
  getInputLevel: () => number;
  getFrequencyData: (target: Uint8Array<ArrayBuffer>) => void;
  stop: () => void;
}

export interface StartMicOptions {
  audioContext: AudioContext;
  onPcmFrame: (base64Pcm16: string, isSilence: boolean) => void;
  onAudioLevel?: (level: number) => void;
}

/**
 * Captures microphone audio via getUserMedia (with echo cancellation, noise
 * suppression, and automatic gain control enabled for natural barge-in) and
 * streams ~20 ms PCM16 frames from PCMWorklet.
 *
 * Also exposes a real-time AnalyserNode for frequency-accurate visualizer rendering
 * without introducing audio latency or React re-renders.
 */
export async function startMicCapture(options: StartMicOptions): Promise<MicCaptureHandle> {
  const { audioContext, onPcmFrame, onAudioLevel } = options;

  if (audioContext.state === "suspended") {
    await audioContext.resume();
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  if (!loadedWorkletContexts.has(audioContext)) {
    await audioContext.audioWorklet.addModule("/pcm-worklet.js");
    loadedWorkletContexts.add(audioContext);
  }

  const source = audioContext.createMediaStreamSource(stream);
  const analyser = audioContext.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.72;

  const worklet = new AudioWorkletNode(audioContext, "pcm-worklet", {
    processorOptions: { frameMs: 20 },
  });

  // Connect through a silent gain node so the worklet stays active in all browsers
  const silentGain = audioContext.createGain();
  silentGain.gain.value = 0;

  let muted = false;
  let latestLevel = 0;

  worklet.port.onmessage = (
    event: MessageEvent<{ pcm: ArrayBuffer; rms: number; isSilence?: boolean }>
  ) => {
    const { pcm, rms, isSilence } = event.data;
    // Hard gate on main thread too in case a frame was in flight across the worklet port
    if (muted && !isSilence) {
      return;
    }
    latestLevel = muted ? 0 : Math.min(1, rms * 4.8);
    onPcmFrame(arrayBufferToBase64(pcm), Boolean(isSilence));
    if (onAudioLevel) {
      onAudioLevel(latestLevel);
    }
  };

  source.connect(analyser);
  source.connect(worklet);
  worklet.connect(silentGain);
  silentGain.connect(audioContext.destination);

  return {
    sampleRate: audioContext.sampleRate,
    setMuted: (nextMuted: boolean) => {
      muted = nextMuted;
      if (nextMuted) {
        latestLevel = 0;
      }
      // Disable OS/browser media tracks when muted so zero real mic audio enters the graph
      for (const track of stream.getAudioTracks()) {
        track.enabled = !nextMuted;
      }
      worklet.port.postMessage({ type: "set_muted", muted: nextMuted });
    },
    isMuted: () => muted,
    resetBuffer: () => {
      worklet.port.postMessage({ type: "reset" });
    },
    getInputLevel: () => (muted ? 0 : latestLevel),
    getFrequencyData: (target: Uint8Array<ArrayBuffer>) => {
      if (muted) {
        target.fill(0);
        return;
      }
      analyser.getByteFrequencyData(target);
    },
    stop: () => {
      muted = true;
      latestLevel = 0;
      worklet.port.onmessage = null;
      try {
        source.disconnect();
        analyser.disconnect();
        worklet.disconnect();
        silentGain.disconnect();
      } catch {
        // Ignore already-disconnected nodes
      }
      for (const track of stream.getTracks()) {
        track.stop();
      }
    },
  };
}
