/**
 * Short, bounded, in-memory PCM16 frame buffer used ONLY during the wake-word ->
 * PolyAI connection transition so the start of a combined utterance
 * ("Hey JARVIS, what's happening with Nvidia?") is not lost while the session connects.
 *
 * Strictly bounded (default 75 frames ≈ 1.5 s at 20 ms/frame) and cleared immediately
 * after flushing or upon mute/cancel so stale audio can never be replayed.
 */
export class ActivationAudioBuffer {
  private readonly maxFrames: number;
  private readonly frames: string[] = [];

  constructor(maxFrames = 75) {
    this.maxFrames = Math.max(1, maxFrames);
  }

  push(base64Pcm16: string): void {
    if (this.frames.length >= this.maxFrames) {
      this.frames.shift();
    }
    this.frames.push(base64Pcm16);
  }

  drain(): string[] {
    return this.frames.splice(0, this.frames.length);
  }

  clear(): void {
    this.frames.length = 0;
  }

  size(): number {
    return this.frames.length;
  }
}
