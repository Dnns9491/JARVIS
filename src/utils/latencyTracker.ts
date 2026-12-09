/**
 * Lightweight development-only voice latency instrumentation.
 * Measures and logs turn timings without recording credentials or audio data.
 */
export interface TurnTimings {
  turnId: number;
  speechStoppedMs?: number;
  turnCommittedMs?: number;
  responseCreatedMs?: number;
  toolStartMs?: number;
  toolEndMs?: number;
  toolName?: string;
  firstAudioReceivedMs?: number;
  firstAudioPlayedMs?: number;
  playbackCompleteMs?: number;
}

const IS_DEV = Boolean(import.meta.env?.DEV);

export class VoiceLatencyTracker {
  private turnCounter = 0;
  private current: TurnTimings | null = null;

  private ensureTurn(): TurnTimings {
    if (!this.current) {
      this.turnCounter += 1;
      this.current = { turnId: this.turnCounter };
    }
    return this.current;
  }

  markSpeechStopped(): void {
    if (!IS_DEV) return;
    this.turnCounter += 1;
    this.current = {
      turnId: this.turnCounter,
      speechStoppedMs: performance.now(),
    };
  }

  markTurnCommitted(): void {
    if (!IS_DEV) return;
    const turn = this.ensureTurn();
    turn.turnCommittedMs = performance.now();
  }

  markResponseCreated(): void {
    if (!IS_DEV) return;
    const turn = this.ensureTurn();
    if (turn.responseCreatedMs === undefined) {
      turn.responseCreatedMs = performance.now();
    }
  }

  markToolStart(toolName: string): void {
    if (!IS_DEV) return;
    const turn = this.ensureTurn();
    turn.toolName = toolName;
    turn.toolStartMs = performance.now();
  }

  markToolEnd(): void {
    if (!IS_DEV) return;
    const turn = this.ensureTurn();
    turn.toolEndMs = performance.now();
  }

  markFirstAudioReceived(): void {
    if (!IS_DEV) return;
    const turn = this.ensureTurn();
    if (turn.firstAudioReceivedMs === undefined) {
      turn.firstAudioReceivedMs = performance.now();
    }
  }

  markFirstAudioPlayed(): void {
    if (!IS_DEV) return;
    const turn = this.ensureTurn();
    if (turn.firstAudioPlayedMs === undefined) {
      turn.firstAudioPlayedMs = performance.now();
    }
  }

  markPlaybackComplete(): void {
    if (!IS_DEV || !this.current) return;
    const t = this.current;
    t.playbackCompleteMs = performance.now();

    const origin = t.speechStoppedMs ?? t.turnCommittedMs ?? t.responseCreatedMs;
    const diff = (a?: number, b?: number) =>
      a !== undefined && b !== undefined ? `${Math.round(a - b)}ms` : "n/a";

    console.debug(
      `[JARVIS latency · turn #${t.turnId}] ` +
        `end-to-first-audio=${diff(t.firstAudioPlayedMs, origin)} | ` +
        `polyai-commit=${diff(t.turnCommittedMs, t.speechStoppedMs)} | ` +
        `polyai-resp-start=${diff(t.responseCreatedMs, t.turnCommittedMs ?? t.speechStoppedMs)} | ` +
        `polyai-tts-first-chunk=${diff(t.firstAudioReceivedMs, t.responseCreatedMs)} | ` +
        `finnhub-tool(${t.toolName ?? "none"})=${diff(t.toolEndMs, t.toolStartMs)} | ` +
        `local-audio-schedule=${diff(t.firstAudioPlayedMs, t.firstAudioReceivedMs)} | ` +
        `total-playback=${diff(t.playbackCompleteMs, t.firstAudioPlayedMs)}`
    );

    this.current = null;
  }

  reset(): void {
    this.current = null;
  }
}
