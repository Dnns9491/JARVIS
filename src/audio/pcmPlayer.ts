const OUTPUT_SAMPLE_RATE = 24000;

/**
 * Streams 24 kHz mono PCM16 audio chunks from PolyAI Dialog-RSN-1 (`response.output_audio.delta`)
 * back-to-back through Web Audio API, supports instant cancellation on user barge-in,
 * independent speaker mute toggling, and live output amplitude + frequency metering.
 */
export class PcmStreamPlayer {
  private readonly audioContext: AudioContext;
  private readonly gainNode: GainNode;
  private readonly analyser: AnalyserNode;
  private readonly timeDomainData: Uint8Array<ArrayBuffer>;
  private readonly activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private muted = false;
  private onPlaybackStateChange?: (playing: boolean) => void;
  private onFirstAudioScheduled?: () => void;

  constructor(
    audioContext: AudioContext,
    callbacks?: {
      onPlaybackStateChange?: (playing: boolean) => void;
      onFirstAudioScheduled?: () => void;
    }
  ) {
    this.audioContext = audioContext;
    this.onPlaybackStateChange = callbacks?.onPlaybackStateChange;
    this.onFirstAudioScheduled = callbacks?.onFirstAudioScheduled;

    this.gainNode = audioContext.createGain();
    this.gainNode.gain.value = 1;

    this.analyser = audioContext.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.72;
    this.timeDomainData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

    this.gainNode.connect(this.analyser);
    this.analyser.connect(audioContext.destination);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.gainNode.gain.setTargetAtTime(muted ? 0 : 1, this.audioContext.currentTime, 0.015);
  }

  isMuted(): boolean {
    return this.muted;
  }

  isPlaying(): boolean {
    return this.activeSources.size > 0;
  }

  enqueueBase64Pcm16(base64: string): void {
    if (this.audioContext.state === "suspended") {
      void this.audioContext.resume().then(() => this.scheduleBase64Pcm16(base64));
      return;
    }
    this.scheduleBase64Pcm16(base64);
  }

  private scheduleBase64Pcm16(base64: string): void {
    const binary = atob(base64);
    const sampleCount = Math.floor(binary.length / 2);
    if (sampleCount === 0) return;

    const bytes = new Uint8Array(sampleCount * 2);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    const pcm16 = new Int16Array(bytes.buffer);
    const float32 = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      float32[i] = pcm16[i] / 32768;
    }

    const audioBuffer = this.audioContext.createBuffer(1, sampleCount, OUTPUT_SAMPLE_RATE);
    audioBuffer.copyToChannel(float32, 0);

    const source = this.audioContext.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.gainNode);

    const now = this.audioContext.currentTime;
    // Small 8 ms lookahead cushion prevents clicks without adding perceptible latency
    const startAt = Math.max(now + 0.008, this.nextStartTime);
    this.nextStartTime = startAt + audioBuffer.duration;

    const wasEmpty = this.activeSources.size === 0;
    this.activeSources.add(source);
    if (wasEmpty) {
      this.onFirstAudioScheduled?.();
      this.onPlaybackStateChange?.(true);
    }

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.nextStartTime = 0;
        this.onPlaybackStateChange?.(false);
      }
    };

    source.start(startAt);
  }

  /**
   * Immediately halts all scheduled audio buffers and clears the playback queue
   * (called on barge-in, user interrupt, or disconnect).
   */
  stopAll(): void {
    const hadSources = this.activeSources.size > 0;
    for (const source of this.activeSources) {
      source.onended = null;
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeSources.clear();
    this.nextStartTime = 0;
    if (hadSources) {
      this.onPlaybackStateChange?.(false);
    }
  }

  /**
   * Returns a normalized [0, 1] output amplitude for driving the speaking visualizer.
   * Returns 0 when silent or speaker-muted (never simulates audio).
   */
  getOutputLevel(): number {
    if (this.activeSources.size === 0 || this.muted) return 0;
    this.analyser.getByteTimeDomainData(this.timeDomainData);
    let sumSq = 0;
    for (let i = 0; i < this.timeDomainData.length; i++) {
      const normalized = (this.timeDomainData[i] - 128) / 128;
      sumSq += normalized * normalized;
    }
    const rms = Math.sqrt(sumSq / this.timeDomainData.length);
    return Math.min(1, rms * 3.8);
  }

  /**
   * Populates `target` with real FFT frequency magnitudes [0..255] while speaking.
   */
  getFrequencyData(target: Uint8Array<ArrayBuffer>): void {
    if (this.activeSources.size === 0 || this.muted) {
      target.fill(0);
      return;
    }
    this.analyser.getByteFrequencyData(target);
  }
}
