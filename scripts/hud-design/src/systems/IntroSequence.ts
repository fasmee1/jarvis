import type { Material, Mesh, Object3D, PerspectiveCamera, Scene, ShaderMaterial } from 'three';
import { createRing, type RingMesh } from '../core/materials';
import { hueColor } from '../core/palette';
import type { CircuitNetwork } from '../components/CircuitNetwork';
import type { IndicatorField } from '../components/DigitalIndicators';
import type { SignalParticles } from '../components/SignalParticles';
import type { MechanicalRings } from '../components/MechanicalRings';
import type { EnergyRing } from '../components/EnergyRing';
import type { CentralCore } from '../components/CentralCore';
import type { ScanningSystem } from '../components/ScanningSystem';
import type { OrbitMarkers } from '../components/OrbitMarkers';
import type { AtmosphereParticles } from '../components/AtmosphereParticles';
import type { HolographicLighting } from '../components/HolographicLighting';
import type { FrameContext, Updatable } from './AnimationManager';
import type { IntroCues } from './IntroSound';

/**
 * CINEMATIC BOOT SEQUENCE (≈7 s, one continuous shot)
 *
 *  1 IGNITION          0.0–1.2  centre point flickers on → shockwave
 *  2 BOARD AWAKENS     1.0–2.2  board traces draw on in the shockwave's wake → axes fire
 *  3 CIRCUIT NETWORK   2.0–3.2  main circuitry builds outward, nodes snap on → energy rushes inward
 *  4 MECHANICAL        3.0–4.2  rings fly in from depth and lock into orbit, brackets slam in
 *  5 ENERGY IGNITION   4.0–5.2  light head draws the energy ring, dashes follow, needles launch
 *  6 ONLINE            5.0–7.0  breathing, signals, particles; settles on the live IDLE frame
 *
 * The intro assembles the REAL HUD: it only drives the build uniforms that
 * every holographic material already carries (see introUniforms), plus the
 * camera, so its last frame is exactly the live interface.
 */
export const INTRO_DURATION = 7.0;

export type IntroPhase = 'start' | 'online' | 'done';

export interface IntroRig {
  scene: Scene;
  camera: PerspectiveCamera;
  cameraDistance: number;
  circuits: CircuitNetwork;
  board: IndicatorField;
  signals: SignalParticles;
  rings: MechanicalRings;
  energy: EnergyRing;
  core: CentralCore;
  scanning: ScanningSystem;
  orbit: OrbitMarkers;
  particles: AtmosphereParticles;
  lighting: HolographicLighting;
}

export interface IntroOptions {
  play: boolean;
  reducedMotion: boolean;
  /** Freeze the timeline at this time (seconds) — for inspecting single frames. */
  seek: number | null;
  /** Master clock (seconds) — the sound engine's, so picture follows the audio. */
  clock?: (() => number | null) | null;
}

// ── easing ──
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const outCubic = (k: number) => 1 - (1 - k) ** 3;
const outExpo = (k: number) => (k >= 1 ? 1 : 1 - 2 ** (-10 * k));
const inOutCubic = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
const outBack = (k: number, s = 1.2) => 1 + (s + 1) * (k - 1) ** 3 + s * (k - 1) ** 2;
const bump = (t: number, at: number, width: number) => Math.exp(-(((t - at) / width) ** 2));
/** Exponential decay that starts at time `at`. */
const decay = (t: number, at: number, rate: number) => (t < at ? 0 : Math.exp(-(t - at) * rate));

type Uniforms = Record<string, { value: unknown }>;
const U = (m: Mesh | { material: Material }) => (m.material as ShaderMaterial).uniforms as Uniforms;
const set = (m: Mesh | { material: Material }, key: string, v: number) => {
  const u = U(m)[key];
  if (u) u.value = v;
};

interface RingPlan {
  mesh: RingMesh;
  baseZ: number;
  start: number;
  dur: number;
  fromZ: number;
  spin: number;
  appliedSpin: number;
}

export class IntroSequence implements Updatable {
  t = 0;
  done = false;
  /** Multiplier on the orb's breathing (0 until the system comes online). */
  breathGain = 1;
  onPhase: ((p: IntroPhase) => void) | null = null;

  private shock: RingMesh;
  private plans: RingPlan[] = [];
  private breathReset = false;
  private onlineSent = false;
  private started = false;

  constructor(
    private rig: IntroRig,
    private opts: IntroOptions,
  ) {
    this.shock = createRing({
      inner: 0.955,
      outer: 1.0,
      color: hueColor('cyan'),
      color2: hueColor('white'),
      intensity: 2.4,
      profile: 1,
      z: 0.3,
    });
    this.shock.renderOrder = 70;
    this.shock.visible = false;
    rig.scene.add(this.shock);

    // Scene 4 choreography: every mechanical ring except the energy ring and
    // the dashed ring (those ignite in scene 5), ordered inside → outside.
    const dashed = rig.rings.named.get('dashed');
    const rings = [...rig.core.rings, ...rig.rings.rings.filter((r) => r !== dashed)];
    rings.sort((a, b) => (a.material.uniforms.uInner.value as number) - (b.material.uniforms.uInner.value as number));
    const n = rings.length;
    rings.forEach((mesh, i) => {
      this.plans.push({
        mesh,
        baseZ: mesh.position.z,
        start: 3.0 + (i / n) * 0.95,
        dur: 0.42,
        // alternate: some arrive from in front of the camera, some from far behind
        fromZ: i % 2 === 0 ? 22 : -45,
        spin: (i % 2 === 0 ? 1 : -1) * (0.6 + (i % 3) * 0.35),
        appliedSpin: 0,
      });
    });

    if (!opts.play) this.finish();
  }

  /** Engine asks once whether the breath cycle should restart (first inhale). */
  takeBreathReset() {
    const r = this.breathReset;
    this.breathReset = false;
    return r;
  }

  /** Sound cue times derived from the actual choreography. */
  get cues(): IntroCues {
    return {
      rings: this.plans.map((p, i) => ({ start: p.start, lock: p.start + p.dur, pan: (i % 2 === 0 ? -1 : 1) * (0.25 + (i % 3) * 0.2) })),
    };
  }

  /** Start a held timeline (constructed with seek = 0); clock = the sound's clock, if any. */
  release(clock: (() => number | null) | null) {
    if (this.done) return;
    this.opts.seek = null;
    this.opts.clock = clock;
    this.t = 0;
  }

  skip() {
    if (!this.done) this.finish();
  }

  update({ dt }: FrameContext) {
    if (this.done) return;
    if (!this.started) {
      this.started = true;
      this.onPhase?.('start');
    }
    const prevT = this.t;
    const clock = this.opts.clock?.() ?? null; // audio clock once sound is playing
    this.t = this.opts.seek ?? (clock !== null ? Math.max(this.t, clock) : this.t + Math.max(0, dt));
    const t = this.t;

    if (this.opts.reducedMotion) {
      this.applyReduced(t);
    } else {
      this.applyFull(t, prevT);
    }

    if (!this.onlineSent && t >= (this.opts.reducedMotion ? 0.6 : 5.6)) {
      this.onlineSent = true;
      this.onPhase?.('online');
    }
    const end = this.opts.reducedMotion ? 1.0 : INTRO_DURATION;
    if (t >= end && this.opts.seek === null) this.finish();
  }

  // ───────────────────────────── full sequence ─────────────────────────────
  private applyFull(t: number, prevT: number) {
    const r = this.rig;
    const { main, soft, back } = r.circuits;

    // ── CAMERA: one continuous push-back + un-tilt over the whole shot ──
    const dist = 0.42 + 0.58 * outCubic(seg(t, 0, 6.8));
    r.camera.position.z = r.cameraDistance * dist;
    r.camera.lookAt(0, 0, 0);
    r.camera.rotateZ(-0.11 * (1 - outCubic(seg(t, 0, 6.2))));

    // ── 1 IGNITION ──
    const flicker = t < 0.15 ? 0 : t < 0.22 ? 1 : t < 0.3 ? 0.12 : t < 0.36 ? 1 : t < 0.42 ? 0.3 : 1;
    const ignite = decay(t, 0.42, 5);
    set(r.core.center.mesh, 'uGain', flicker * (1 + ignite * 2.5));
    r.core.center.mesh.scale.multiplyScalar(1 + ignite * 1.8);

    set(r.lighting.backdrop, 'uGain', outCubic(seg(t, 0.35, 1.8)));

    // fast burst, then a steady sweep so the board visibly builds in its wake
    const sk = seg(t, 0.5, 2.3);
    const shockR = 0.05 + 11 * (0.25 * outCubic(sk) + 0.75 * sk ** 1.8);
    this.shock.visible = t >= 0.5 && t < 2.3;
    this.shock.scale.setScalar(shockR);
    set(this.shock, 'uGain', seg(t, 0.5, 0.58) * (1 - seg(t, 1.5, 2.3)));

    // ── 2 BOARD AWAKENS: background traces draw on in the shockwave's wake ──
    set(back, 'uRevealR', t < 0.5 ? 0 : shockR - 0.15);
    set(back, 'uRevealGlow', 0.6 * (1 - seg(t, 1.9, 2.4)));
    set(r.particles.points, 'uGain', outCubic(seg(t, 1.0, 2.6)));

    // axes fire to the screen edges
    const axisR = t < 1.85 ? 0 : 0.2 + 10 * outExpo(seg(t, 1.85, 2.25));
    // ── 3 CIRCUIT NETWORK: main circuitry builds outward from the core ──
    // near-linear growth so the build reads clearly all the way to the edges
    const buildR = t < 2.1 ? 0 : 0.2 + 9.6 * seg(t, 2.1, 3.3) ** 1.1;
    const glow = 1 - seg(t, 3.2, 3.6);
    for (const m of [main, soft]) {
      set(m, 'uAxisReveal', axisR);
      set(m, 'uRevealR', buildR);
      set(m, 'uRevealGlow', glow);
    }
    set(soft, 'uGain', seg(t, 2.6, 3.3));
    set(r.board.mesh, 'uRevealR', buildR - 0.1);

    // energy rushes inward along every trace (3.0–4.3), then eases to normal
    for (const m of [main, back]) {
      const u = U(m).uSignalDensity;
      const normal = u.value as number; // value set by the component this frame
      u.value = t < 3.0 ? 0 : t < 4.3 ? 1 : 1 + (normal - 1) * seg(t, 4.3, 5.0);
    }

    // ── 4 MECHANICAL ASSEMBLY ──
    set(r.core.disc, 'uGain', outCubic(seg(t, 3.0, 3.5)));
    set(r.core.markers.mesh, 'uGain', seg(t, 3.4, 3.8));
    set(r.core.cross, 'uGain', seg(t, 3.3, 3.7));
    for (const p of this.plans) {
      const k = seg(t, p.start, p.start + p.dur);
      p.mesh.position.z = p.baseZ + p.fromZ * (1 - outBack(k, 0.9));
      const lockFlash = 1.3 * decay(t, p.start + p.dur, 9);
      set(p.mesh, 'uGain', k <= 0 ? 0 : clamp01(k * 4) + lockFlash);
      set(p.mesh, 'uReveal', outCubic(seg(t, p.start, p.start + p.dur * 0.9)));
      // arrive spinning, settle into the ring's own rotation
      const spin = p.spin * (1 - outCubic(k));
      p.mesh.rotation.z += spin - p.appliedSpin;
      p.appliedSpin = spin;
    }
    // targeting brackets slam in
    const slam = seg(t, 3.85, 4.1);
    set(r.core.targeting.mesh, 'uGain', (t < 3.85 ? 0 : 1) + decay(t, 4.1, 8));
    r.core.targeting.mesh.scale.multiplyScalar(1 + 1.6 * (1 - outExpo(slam)));
    for (const f of r.rings.fields) set(f.field.mesh, 'uGain', seg(t, 4.0, 4.4));

    // ── 5 ENERGY IGNITION ──
    const energyK = inOutCubic(seg(t, 4.15, 4.75));
    set(r.energy.ring, 'uReveal', energyK);
    set(r.energy.ring, 'uGain', (t < 4.15 ? 0 : 1) + 0.9 * bump(t, 4.8, 0.15));
    const dashed = r.rings.named.get('dashed')!;
    set(dashed, 'uReveal', seg(t, 4.3, 4.95));
    set(dashed, 'uGain', t < 4.3 ? 0 : 1);
    r.orbit.radiusScale = t < 4.6 ? 0 : outBack(seg(t, 4.6, 5.05), 1.4);
    set(r.orbit.field.mesh, 'uGain', (t < 4.6 ? 0 : 1) + 1.4 * decay(t, 4.6, 6));
    r.lighting.bloom.strength += 1.1 * bump(t, 4.8, 0.2) + 0.5 * bump(t, 0.45, 0.12);

    // ── 6 ONLINE ──
    if (prevT < 5.0 && t >= 5.0) this.breathReset = true;
    this.breathGain = seg(t, 5.0, 5.6);
    const online = seg(t, 5.0, 5.6);
    set(r.signals.heads, 'uGain', online);
    set(r.signals.flashes, 'uGain', online);
    set(r.scanning.radar, 'uGain', online);
    set(r.scanning.calib, 'uGain', online);
  }

  // Reduced motion: a calm 1 s fade-in of the finished interface.
  private applyReduced(t: number) {
    const k = seg(t, 0, 1);
    const g = this.rig.lighting.grade.uniforms.uExposure;
    g.value = (g.value as number) * k;
  }

  /** Jump to the finished interface and hand over to the live system. */
  private finish() {
    const r = this.rig;
    r.scene.traverse((o: Object3D) => {
      const m = (o as Mesh).material as ShaderMaterial | undefined;
      const u = m?.uniforms;
      if (!u) return;
      if (u.uGain) u.uGain.value = 1;
      if (u.uReveal) u.uReveal.value = 1;
      if (u.uRevealR) u.uRevealR.value = 1000;
      if (u.uAxisReveal) u.uAxisReveal.value = 1000;
      if (u.uRevealGlow) u.uRevealGlow.value = 0;
    });
    for (const p of this.plans) {
      p.mesh.position.z = p.baseZ;
      p.mesh.rotation.z -= p.appliedSpin;
      p.appliedSpin = 0;
    }
    r.camera.position.z = r.cameraDistance;
    r.orbit.radiusScale = 1;
    this.breathGain = 1;
    r.scene.remove(this.shock);
    this.shock.geometry.dispose();
    this.shock.material.dispose();
    this.done = true;
    this.onPhase?.('done');
  }
}
