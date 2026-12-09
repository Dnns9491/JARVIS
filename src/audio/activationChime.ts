/**
 * Plays a subtle, crisp two-tone activation chime via Web Audio API when
 * hands-free wake word ("Hey JARVIS") triggers. Can be disabled by the user.
 */
export function playActivationChime(audioContext: AudioContext | null): void {
  if (!audioContext || audioContext.state === "closed") return;

  const play = () => {
    const now = audioContext.currentTime;
    const tones = [
      { freq: 660, start: 0, duration: 0.08, peak: 0.06 },
      { freq: 990, start: 0.065, duration: 0.11, peak: 0.055 },
    ];

    for (const tone of tones) {
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(tone.freq, now + tone.start);

      gain.gain.setValueAtTime(0.0001, now + tone.start);
      gain.gain.exponentialRampToValueAtTime(tone.peak, now + tone.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + tone.start + tone.duration);

      osc.connect(gain);
      gain.connect(audioContext.destination);

      osc.start(now + tone.start);
      osc.stop(now + tone.start + tone.duration + 0.01);
    }
  };

  if (audioContext.state === "suspended") {
    void audioContext.resume().then(play).catch(() => {});
  } else {
    play();
  }
}
