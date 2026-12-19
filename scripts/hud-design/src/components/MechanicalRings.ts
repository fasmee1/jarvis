import { Group } from 'three';
import { createRing, type RingMesh, type RingOptions, type RingTune } from '../core/materials';
import { hueColor } from '../core/palette';
import { IndicatorField, type Indicator } from './DigitalIndicators';
import { HOLD_EXPAND } from '../../../../renderer/ui/orb-loop.js';
import type { FrameContext, Updatable } from '../systems/AnimationManager';

/** Fraction of radius the outer dashed ring grows/shrinks while breathing. */
export const BREATH_AMPLITUDE = 0.06;

type Spec = RingOptions & { spin: number; key?: string; pop?: boolean; tune?: RingTune };

/** How strongly each loop curve (0..1, resting about 0.3) brightens the rings that follow it. */
const TUNE_GAIN: Record<RingTune, number> = { tick: 2.0, data: 1.8, far: 1.2 };
const TUNE_REST = 0.3;

/**
 * LAYER 2 — mechanical ring assembly (inside the energy ring)
 * LAYER 4 — outer calibration ring (precision ticks, broken segments)
 * LAYER 5 — outer scanning ring (dashed, travelling pulses)
 *
 * Every ring is its own mesh with its own angular speed; the circle centres
 * never move, so the composition stays perfectly aligned.
 */
export class MechanicalRings implements Updatable {
  readonly group = new Group();
  readonly rings: RingMesh[] = [];
  readonly named = new Map<string, RingMesh>();
  readonly fields: { field: IndicatorField; group: Group; spin: number }[] = [];
  private outerScanPhase = 0;
  /** Voice level for the block ring and ticks: rises fast, falls a little slower. */
  private voice = 0;
  /** The orbiting markers: dashes under them fade out, and the dashed ring moves with them. */
  private markers: { angle: number; reach: number } | null = null;

  constructor() {
    const cyan = hueColor('cyan');
    const bright = hueColor('bright');
    const white = hueColor('white');
    const teal = hueColor('teal');

    const layer2: Spec[] = [
      // precision ticks just outside the inner disc
      { inner: 0.79, outer: 0.89, color: white, intensity: 0.75, segments: 120, duty: 0.22, arcs: 4, arcDuty: 0.86, arcPhase: 0.06, spin: -0.07, z: 0.4, pop: true },
      { inner: 0.8, outer: 0.84, color: cyan, intensity: 0.6, segments: 24, duty: 0.08, spin: -0.07, z: 0.4, pop: true },
      { inner: 0.935, outer: 0.946, color: cyan, intensity: 0.75, spin: 0.04, segments: 3, duty: 0.9, z: 0.38, pop: true },
      { inner: 1.01, outer: 1.02, color: teal, intensity: 2.2, segments: 6, duty: 0.92, spin: -0.03, z: 0.36, pop: true },
      { inner: 1.06, outer: 1.1, color: cyan, intensity: 0.35, segments: 72, duty: 0.5, segVar: 1, spin: 0.09, z: 0.36, key: 'blocks', pop: true, tune: 'tick' },
      { inner: 0.95, outer: 1.15, color: teal, intensity: 0.55, profile: 1, spin: 0, z: 0.34, key: 'innerGlow', pop: true },
    ];

    const layer4: Spec[] = [
      { inner: 1.37, outer: 1.53, color: white, intensity: 0.95, segments: 180, duty: 0.32, arcs: 5, arcDuty: 0.4, arcPhase: 0.1, spin: 0.05, z: 0.18, key: 'calA', pop: true, tune: 'tick' },
      { inner: 1.39, outer: 1.46, color: bright, intensity: 0.7, segments: 180, duty: 0.3, arcs: 7, arcDuty: 0.22, arcPhase: 0.5, spin: -0.08, z: 0.18, key: 'calB', pop: true, tune: 'tick' },
      { inner: 1.355, outer: 1.363, color: cyan, intensity: 0.55, spin: 0.0, z: 0.17, pop: true },
      { inner: 1.58, outer: 1.592, color: cyan, intensity: 0.65, segments: 3, duty: 0.78, spin: -0.04, z: 0.16, travel: 0.8, travelSpeed: 0.12, travelCount: 3, travelLen: 14 },
      { inner: 1.65, outer: 1.665, color: white, intensity: 0.5, segments: 64, duty: 0.12, arcs: 3, arcDuty: 0.3, spin: 0.11, z: 0.15, segFlicker: 2, tune: 'data' },
    ];

    const layer5: Spec[] = [
      { inner: 1.6, outer: 2.42, color: teal, intensity: 0.65, profile: 1, spin: 0, z: -0.05, pad: 0.1, key: 'band', tune: 'data' },
      { inner: 1.98, outer: 2.06, color: cyan, color2: white, intensity: 1.05, segments: 20, duty: 0.56, segVar: 0.5, segFlicker: 1.2, travel: 0.9, travelSpeed: 0.07, travelCount: 2, travelLen: 9, spin: -0.035, z: 0.05, key: 'dashed' },
      { inner: 2.11, outer: 2.116, color: cyan, intensity: 0.35, spin: 0, z: 0.04 },
      { inner: 2.2, outer: 2.24, color: cyan, color2: white, intensity: 0.0, sweep: 0, sweepLen: 4, spin: 0, z: 0.04, key: 'outerScan' },
      { inner: 2.42, outer: 2.43, color: cyan, intensity: 0.4, segments: 2, duty: 0.92, spin: 0.02, z: 0.02 },
      { inner: 2.74, outer: 2.745, color: cyan, intensity: 0.22, segments: 8, duty: 0.6, spin: -0.012, z: -0.1, tune: 'data' },
      { inner: 3.28, outer: 3.3, color: cyan, intensity: 0.35, segments: 260, duty: 0.22, arcs: 6, arcDuty: 0.55, spin: 0.008, z: -0.2, tune: 'far' },
    ];

    for (const s of [...layer2, ...layer4, ...layer5]) {
      const ring = createRing(s);
      ring.userData.spin = s.spin;
      ring.userData.pop = s.pop;
      ring.userData.tune = s.tune;
      ring.userData.base = s.intensity ?? 1;
      ring.renderOrder = s.key === 'band' ? 1 : s.key === 'innerGlow' ? 31 : 35;
      this.rings.push(ring);
      if (s.key) this.named.set(s.key, ring);
      this.group.add(ring);
    }

    // red signal dots riding the outer ring (Layer 5) and tiny cyan indicators
    // riding the calibration ring (Layer 4)
    const red = hueColor('red');
    const outerDots: Indicator[] = [];
    [0.62, 0.9, 2.2, 2.52, 3.75, 4.05, 5.35, 5.6].forEach((a, i) => {
      outerDots.push({ x: Math.cos(a) * 2.43, y: Math.sin(a) * 2.43, w: 0.075, h: 0.075, color: red, shape: 'dot', intensity: 1.5, blink: i % 2 ? 1 : 3 });
    });
    [0.3, 1.9, 3.4, 4.9].forEach((a) => {
      outerDots.push({ x: Math.cos(a) * 2.02, y: Math.sin(a) * 2.02, w: 0.05, h: 0.05, color: red, shape: 'rect', rot: a, intensity: 1.4, blink: 2 });
    });
    this.addField(outerDots, 0.02, 0.06);

    const calib: Indicator[] = [];
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2 + 0.2;
      calib.push({ x: Math.cos(a) * 1.62, y: Math.sin(a) * 1.62, w: 0.03, h: 0.03, rot: a, color: k % 3 === 0 ? red : bright, shape: 'rect', intensity: 1.3, blink: 2 });
    }
    this.addField(calib, -0.04, 0.17);
  }

  /** Dashes of the outer ring disappear wherever these markers are. */
  linkMarkers(markers: { angle: number; reach: number }) {
    this.markers = markers;
  }

  private addField(items: Indicator[], spin: number, z: number) {
    const group = new Group();
    const field = new IndicatorField(items, { renderOrder: 37 });
    group.add(field.mesh);
    group.position.z = z;
    this.group.add(group);
    this.fields.push({ field, group, spin });
  }

  update({ dt, params, audio, loop }: FrameContext) {
    const rot = params.rotation;
    for (const r of this.rings) r.rotation.z += dt * r.userData.spin * rot;
    for (const f of this.fields) f.group.rotation.z += dt * f.spin * rot;

    // PROCESSING: outer rings perform a scanning sweep
    this.outerScanPhase += dt * (1.2 + params.activity);
    const os = this.named.get('outerScan')!;
    os.material.uniforms.uSweep.value = params.outerScan * 1.6;
    os.material.uniforms.uSweepAngle.value = this.outerScanPhase;

    const dashed = this.named.get('dashed')!;
    if (this.markers) {
      // The dashed ring turns WITH the markers (same direction, same speed), so
      // the same four dashes stay hidden and each marker sits centred on its gap.
      const u = dashed.material.uniforms;
      const n = u.uSegments.value as number;
      const duty = u.uDuty.value as number;
      // local angle of a dash centre (dash #n/2 sits just past angle 0)
      const dashCentre = ((Math.floor(n / 2) + duty / 2) / n - 0.5) * Math.PI * 2;
      dashed.rotation.z = this.markers.angle - dashCentre;
      u.uHide.value = 1;
      u.uHideAngle.value = dashCentre;
    }
    // LISTENING / SPEAKING, as on the HUD style: the block ring fills with the loudness (mode 1)
    // and the fine ticks light up with it, same length (mode 2). Idle, both look as before.
    const level = Math.min(1, audio.level * params.audioReactivity);
    this.voice += (level - this.voice) * (1 - Math.exp(-dt * (level > this.voice ? 20 : 7)));
    for (const [key, mode] of [['blocks', 1], ['calA', 2], ['calB', 2]] as const) {
      const ring = this.named.get(key)!;
      const u = ring.material.uniforms;
      u.uMode.value = mode;
      u.uTalk.value = params.waveform;
      u.uVoice.value = this.voice;
      u.uTurn.value = ring.rotation.z;
    }

    // the orb's outer dashed ring moves in and out on the markers' beat
    dashed.scale.setScalar(1 + BREATH_AMPLITUDE * (this.markers?.reach ?? 0) + HOLD_EXPAND * 0.75 * params.hold + audio.level * params.audioReactivity * 0.03);
    dashed.material.uniforms.uTravel.value = 0.9 + params.outerScan * 1.2 + params.activity * 0.4;

    // the reference loop (listening / speaking): the tick / calibration rings follow the energy ring's size, and the
    // data and far rings brighten and fade with the measured curves; w fades it out in the busy looks
    const band = this.named.get('band')!;
    const bandBase = 0.65 + params.coreBoost * 0.3;
    if (!loop) {
      band.material.uniforms.uIntensity.value = bandBase;
      return;
    }
    const k = 1 + (loop.ring - 1) * loop.w;
    const curve: Record<RingTune, number> = { tick: loop.tick, data: loop.data, far: loop.far };
    for (const r of this.rings) {
      const d = r.userData;
      if (d.pop) r.scale.setScalar(k);
      if (!d.tune) continue;
      const base = r === band ? bandBase : (d.base ?? 1);
      r.material.uniforms.uIntensity.value = base * Math.max(0.25, 1 + loop.w * TUNE_GAIN[d.tune] * (curve[d.tune] - TUNE_REST));
    }
    dashed.material.uniforms.uTravel.value *= Math.max(0.25, 1 + loop.w * TUNE_GAIN.far * (loop.far - TUNE_REST));
  }

  dispose() {
    for (const r of this.rings) {
      r.geometry.dispose();
      r.material.dispose();
    }
    for (const f of this.fields) f.field.dispose();
  }
}

