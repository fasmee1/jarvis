/**
 * Assistant-state → visual-parameter mapping.
 *
 * Rendering code never branches on the state name: it only reads the smoothly
 * interpolated `params`. A future MEE JARVIS backend only needs to call
 * `setState()` (and feed an AudioSource), nothing in the renderer changes.
 */
export const JARVIS_STATES = ['IDLE', 'LISTENING', 'THINKING', 'SPEAKING', 'PROCESSING', 'ERROR'] as const;
export type JarvisState = (typeof JARVIS_STATES)[number];

export interface VisualParams {
  /** Ring rotation multiplier. */
  rotation: number;
  /** Energy-flow clock multiplier (travelling lights on rings). */
  flow: number;
  /** Circuit signal speed multiplier. */
  signalSpeed: number;
  /** 0..1 share of circuit paths carrying signals. */
  signalDensity: number;
  /** Scan line sweep speed and brightness. */
  scanSpeed: number;
  scanStrength: number;
  /** Radar sweep brightness inside the core. */
  sweep: number;
  /** Outer ring scanning (PROCESSING). */
  outerScan: number;
  /** Particles stream into the core (THINKING). */
  attract: number;
  /** Circular waveform visibility (LISTENING / SPEAKING). */
  waveform: number;
  /** How strongly audio drives the core. */
  audioReactivity: number;
  /** Red warning mix (ERROR). */
  alert: number;
  /** Extra core energy. */
  coreBoost: number;
  /** Sequential pathway illumination wave (PROCESSING). */
  wave: number;
  /** General activity: blink rates, indicator updates. */
  activity: number;
  /** Particle drift speed. */
  drift: number;
  /** Speed of the core's light pulses. */
  pulseRate: number;
  /** Breathing speed of the outer orb (rad/s of the breath cycle). */
  breathRate: number;
  /** Breathing depth (fraction of radius). */
  breathDepth: number;
  /** Per-state brightness multiplier on top of the global EXPOSURE. */
  exposure: number;
  /** +1 light flows into the core, −1 flows out of it (SPEAKING). */
  flowDir: number;
  /** 0..1: the orbit needles and the dashed ring open wide and stand still on a corner (SPEAKING). */
  hold: number;
}

const BASE: VisualParams = {
  rotation: 1,
  flow: 1,
  signalSpeed: 1,
  signalDensity: 0.42,
  scanSpeed: 1,
  scanStrength: 0.35,
  sweep: 0.55,
  outerScan: 0,
  attract: 0,
  waveform: 0,
  audioReactivity: 0,
  alert: 0,
  coreBoost: 0,
  wave: 0,
  activity: 0,
  drift: 1,
  pulseRate: 1,
  breathRate: 1.3,
  breathDepth: 1,
  exposure: 1,
  flowDir: 1,
  hold: 0,
};

export const STATE_TARGETS: Record<JarvisState, VisualParams> = {
  // IDLE: everything slow and soft — light drifts in gently, the orb breathes
  // about once every 6 seconds.
  IDLE: {
    ...BASE,
    rotation: 0.6,
    flow: 0.4,
    signalSpeed: 0.4,
    signalDensity: 0.32,
    scanSpeed: 0.5,
    scanStrength: 0.25,
    sweep: 0.4,
    drift: 0.6,
    pulseRate: 0.45,
    breathRate: 1.0,
    breathDepth: 1,
  },
  LISTENING: {
    ...BASE,
    breathRate: 1.6,
    pulseRate: 1.15,
    rotation: 1.35,
    flow: 1.6,
    signalDensity: 0.5,
    sweep: 0.8,
    waveform: 1,
    audioReactivity: 1,
    coreBoost: 0.55,
    activity: 0.35,
  },
  THINKING: {
    ...BASE,
    breathRate: 2.6,
    pulseRate: 1.3,
    rotation: 2.8,
    flow: 2.6,
    signalSpeed: 2.3,
    signalDensity: 0.9,
    scanSpeed: 2.6,
    scanStrength: 0.65,
    sweep: 1.2,
    attract: 1,
    coreBoost: 0.45,
    activity: 1,
    drift: 1.6,
  },
  SPEAKING: {
    ...BASE,
    // half a brightness step dimmer while speaking (0.8^0.5)
    exposure: 0.89,
    hold: 1,
    breathRate: 1.5,
    pulseRate: 1.1,
    rotation: 1.2,
    flow: 1.4,
    signalDensity: 0.55,
    waveform: 1,
    audioReactivity: 1.25,
    coreBoost: 0.35,
    activity: 0.4,
  },
  PROCESSING: {
    ...BASE,
    breathRate: 2.0,
    pulseRate: 1.15,
    rotation: 1.9,
    flow: 2,
    signalSpeed: 1.7,
    signalDensity: 0.75,
    scanSpeed: 1.8,
    scanStrength: 0.5,
    sweep: 0.9,
    outerScan: 1,
    wave: 1,
    activity: 0.8,
    coreBoost: 0.2,
  },
  ERROR: {
    ...BASE,
    breathRate: 0.8,
    pulseRate: 0.7,
    rotation: 0.45,
    flow: 0.5,
    signalSpeed: 0.6,
    signalDensity: 0.22,
    scanStrength: 0.15,
    sweep: 0.25,
    alert: 1,
    activity: 0.6,
    drift: 0.6,
  },
};

type Listener = (s: JarvisState) => void;

export class JarvisStateManager {
  private _state: JarvisState = 'IDLE';
  private listeners = new Set<Listener>();
  readonly params: VisualParams = { ...BASE };
  /** Seconds since the last state change (useful for one-shot transitions). */
  stateAge = 0;
  /** Transition responsiveness (1/s). */
  rate = 2.6;

  get state() {
    return this._state;
  }

  setState = (s: JarvisState) => {
    if (s === this._state || !JARVIS_STATES.includes(s)) return;
    this._state = s;
    this.stateAge = 0;
    this.listeners.forEach((l) => l(s));
  };

  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  getSnapshot = () => this._state;

  /** Frame-rate independent exponential approach to the target parameters. */
  update(dt: number) {
    this.stateAge += dt;
    const target = STATE_TARGETS[this._state];
    const k = 1 - Math.exp(-dt * this.rate);
    const p = this.params as unknown as Record<string, number>;
    const tg = target as unknown as Record<string, number>;
    for (const key in tg) p[key] += (tg[key] - p[key]) * k;
  }
}
