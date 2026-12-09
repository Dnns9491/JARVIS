/**
 * AudioWorkletProcessor that captures mono microphone input, batches it into
 * ~20 ms PCM16 little-endian frames (as recommended by PolyAI Dialog-RSN-1),
 * and posts PCM16 ArrayBuffers + RMS levels to the main thread.
 *
 * Supports immediate mute/reset commands:
 * - On mute or reset: immediately discards any locally buffered partial frame.
 * - While muted: transmits synthetic zeroed PCM16 silence frames so PolyAI's
 *   continuous audio stream stays healthy without capturing or sending real mic audio.
 */
class PCMWorklet extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const targetMs = options?.processorOptions?.frameMs ?? 20;
    this.frameSize = Math.max(128, Math.round((sampleRate * targetMs) / 1000));
    this.buffer = new Float32Array(this.frameSize);
    this.offset = 0;
    this.muted = false;
    this.silenceSampleCount = 0;

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "set_muted") {
        this.muted = Boolean(msg.muted);
        this.buffer.fill(0);
        this.offset = 0;
        this.silenceSampleCount = 0;
      } else if (msg.type === "reset") {
        this.buffer.fill(0);
        this.offset = 0;
        this.silenceSampleCount = 0;
      }
    };
  }

  process(inputs) {
    const channel = inputs?.[0]?.[0];
    const blockLen = channel ? channel.length : 128;

    if (this.muted) {
      // Emit synthetic silence frames at the exact 20 ms cadence without reading mic samples
      this.silenceSampleCount += blockLen;
      while (this.silenceSampleCount >= this.frameSize) {
        const silentPcm = new Int16Array(this.frameSize);
        this.port.postMessage({ pcm: silentPcm.buffer, rms: 0, isSilence: true }, [
          silentPcm.buffer,
        ]);
        this.silenceSampleCount -= this.frameSize;
      }
      return true;
    }

    if (!channel || channel.length === 0) return true;

    let readIndex = 0;
    while (readIndex < channel.length) {
      const remaining = this.frameSize - this.offset;
      const toCopy = Math.min(remaining, channel.length - readIndex);
      this.buffer.set(channel.subarray(readIndex, readIndex + toCopy), this.offset);
      this.offset += toCopy;
      readIndex += toCopy;

      if (this.offset >= this.frameSize) {
        const pcm16 = new Int16Array(this.frameSize);
        let sumSq = 0;
        for (let i = 0; i < this.frameSize; i++) {
          const s = Math.max(-1, Math.min(1, this.buffer[i]));
          sumSq += s * s;
          pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        const rms = Math.sqrt(sumSq / this.frameSize);
        this.port.postMessage({ pcm: pcm16.buffer, rms, isSilence: false }, [pcm16.buffer]);
        this.offset = 0;
      }
    }

    return true;
  }
}

registerProcessor("pcm-worklet", PCMWorklet);
