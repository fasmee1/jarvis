// Source of renderer/ui/vendor/hud-design.min.js (bundled by scripts/build-hud-design.js).
// Calm style: the full-screen holographic HUD (circuit board, mechanical rings, energy
// core, particles) and its boot intro. Driven only by real app state and real audio
// levels (setState / setSignals); see renderer/ui/design-state.js for the state mapping.

import { JarvisEngine } from './engine/JarvisEngine';
import { JarvisStateManager, type JarvisState } from './systems/JarvisStateManager';
import { SPECTRUM_BINS, type AudioFrame, type AudioSource } from './systems/AudioSource';
import type { IntroPhase } from './systems/IntroSequence';
import { designState } from '../../../renderer/ui/design-state.js';

/** Real audio in: level 0..1 and optional bands, resampled to the design's 64 bins. */
class AppAudioSource implements AudioSource {
  readonly frame: AudioFrame = { level: 0, spectrum: new Float32Array(SPECTRUM_BINS) };
  private level = 0;
  private bands: ArrayLike<number> | null = null;

  set(level: number, bands?: ArrayLike<number> | null) {
    this.level = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0;
    this.bands = bands && bands.length ? bands : null;
  }

  update(dt: number) {
    const k = 1 - Math.exp(-dt * (this.level > this.frame.level ? 28 : 9));
    this.frame.level += (this.level - this.frame.level) * k;
    const ks = 1 - Math.exp(-dt * 18);
    const b = this.bands;
    for (let i = 0; i < SPECTRUM_BINS; i++) {
      let v: number;
      if (b) {
        const x = (i / (SPECTRUM_BINS - 1)) * (b.length - 1);
        const i0 = Math.floor(x);
        const i1 = Math.min(b.length - 1, i0 + 1);
        v = (b[i0] ?? 0) + ((b[i1] ?? 0) - (b[i0] ?? 0)) * (x - i0);
      } else {
        // no spectrum: shape the real level like a voice (stronger in the low bins)
        const x = i / (SPECTRUM_BINS - 1);
        v = this.frame.level * (0.25 + 0.75 * Math.exp(-x * 2.5));
      }
      v = Math.max(0, Math.min(1, v));
      this.frame.spectrum[i] += (v - this.frame.spectrum[i]) * ks;
    }
  }
}

const QUALITY: Record<string, number> = { high: 1, low: 3 };

export interface DesignCoreOptions {
  quality?: string;
  reduced?: boolean;
  /** Motion "balanced": the background moves only while thinking. */
  balanced?: boolean;
  /** Redraw limit from the settings: 30 or 60 (default). */
  fps?: number;
  /** Hold the boot intro until playIntro(). */
  intro?: boolean;
  /** Only the orb, fitted to the container (the desktop Floating Orb). */
  orbOnly?: boolean;
}

export function createDesignCore(container: HTMLElement, opts: DesignCoreOptions = {}) {
  const manager = new JarvisStateManager();
  const audio = new AppAudioSource();
  const engine = new JarvisEngine(container, manager, audio, {
    intro: !!opts.intro,
    quality: QUALITY[opts.quality ?? 'high'] ?? 1,
    reduced: !!opts.reduced,
    balanced: !!opts.balanced,
    fps: opts.fps,
    orbOnly: !!opts.orbOnly,
  });
  let introWait: ((phase: IntroPhase) => void) | null = null;
  engine.onIntroPhase = (p) => {
    api.onIntroPhase?.(p);
    if (p === 'done' && introWait) {
      const w = introWait;
      introWait = null;
      w(p);
    }
  };

  const api = {
    onLost: null as (() => void) | null,
    onIntroPhase: null as ((p: IntroPhase) => void) | null,
    /** App state (STANDBY, LISTENING, …) → design state. */
    setState(s: string) {
      manager.setState(designState(s) as JarvisState);
    },
    setSignals({ level, bands }: { level?: number; bands?: ArrayLike<number> | null } = {}) {
      if (level === undefined) return; // e.g. { progress } only
      audio.set(level, bands);
    },
    setQuality(q: string) {
      engine.setQuality(QUALITY[q] ?? 1);
    },
    setReduced(on: boolean) {
      engine.setReduced(on);
    },
    setFps(fps: number) {
      engine.setFps(fps);
    },
    setBalanced(on: boolean) {
      engine.setBalanced(on);
    },
    /** Play the boot intro; resolves when it ends (or is skipped). */
    playIntro({ sound = true, volume = 1 } = {}) {
      if (engine.introDone) return Promise.resolve();
      return new Promise<void>((resolve) => {
        introWait = () => resolve();
        engine.startIntro({ sound, volume });
      });
    },
    /** The app's reactor moved / scaled (window px centre, scale, visible radius px); null = home. */
    placeOrb(p: { cx: number; cy: number; s: number; r: number; half?: number } | null) {
      engine.setOrbPlacement(p);
    },
    /** 2D canvas that shows the placed orb above popups (null = off). */
    setMirror(c: HTMLCanvasElement | null) {
      engine.setMirror(c);
    },
    /** Stop / restart drawing (hidden or faded). */
    setPaused(on: boolean) {
      engine.setPaused(on);
    },
    skipIntro() {
      engine.skipIntro();
    },
    get introDone() {
      return engine.introDone;
    },
    get voice() {
      return audio.frame.level;
    },
    dispose() {
      engine.dispose();
    },
  };
  engine.onLost = () => api.onLost?.();
  return api;
}
