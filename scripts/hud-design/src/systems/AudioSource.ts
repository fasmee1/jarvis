import type { JarvisState } from './JarvisStateManager';

export const SPECTRUM_BINS = 64;

/** What the visuals consume each frame. Values are normalised 0..1. */
export interface AudioFrame {
  level: number;
  spectrum: Float32Array;
}

/**
 * Integration point for real audio. A future implementation can wrap a
 * microphone AnalyserNode (LISTENING) or the TTS output stream (SPEAKING) and
 * fill the same AudioFrame — the renderer does not need to change.
 */
export interface AudioSource {
  readonly frame: AudioFrame;
  update(dt: number, state: JarvisState): void;
  dispose?(): void;
}

/**
 * SIMULATED audio — no microphone, speech recognition or TTS is connected.
 * Produces speech-like envelopes (syllables + pauses) and a formant-shaped
 * spectrum so LISTENING / SPEAKING can be designed and tested.
 */
export class SimulatedAudioSource implements AudioSource {
  readonly frame: AudioFrame = { level: 0, spectrum: new Float32Array(SPECTRUM_BINS) };
  private target = 0;
  private timer = 0;
  private phrase = 0;
  private bins = new Float32Array(SPECTRUM_BINS);
  private formants = [0.12, 0.3, 0.55];

  update(dt: number, state: JarvisState) {
    const voiced = state === 'LISTENING' || state === 'SPEAKING';
    this.timer -= dt;
    this.phrase -= dt;

    if (voiced) {
      if (this.phrase < -0.6) this.phrase = 1.2 + Math.random() * 2.4; // new phrase
      const inPhrase = this.phrase > 0;
      if (this.timer <= 0) {
        const syll = state === 'SPEAKING' ? 0.09 + Math.random() * 0.12 : 0.12 + Math.random() * 0.22;
        this.timer = syll;
        const loud = state === 'SPEAKING' ? 0.55 + Math.random() * 0.45 : 0.35 + Math.random() * 0.55;
        this.target = inPhrase ? (Math.random() < 0.15 ? 0.08 : loud) : 0.03;
        this.formants = [0.06 + Math.random() * 0.12, 0.22 + Math.random() * 0.15, 0.45 + Math.random() * 0.2];
      }
    } else {
      this.target = 0;
    }

    const k = 1 - Math.exp(-dt * (this.target > this.frame.level ? 28 : 9));
    this.frame.level += (this.target - this.frame.level) * k;

    const lvl = this.frame.level;
    const ks = 1 - Math.exp(-dt * 18);
    for (let i = 0; i < SPECTRUM_BINS; i++) {
      const x = i / (SPECTRUM_BINS - 1);
      let shape = 0.12 * (1 - x);
      for (const f of this.formants) shape += Math.exp(-((x - f) * (x - f)) / 0.004) * 0.9;
      const v = Math.min(1, lvl * shape * (0.65 + Math.random() * 0.7));
      this.bins[i] += (v - this.bins[i]) * ks;
      this.frame.spectrum[i] = this.bins[i];
    }
  }
}
