import { Group } from 'three';
import { hueColor } from '../core/palette';
import { IndicatorField, type Indicator } from './DigitalIndicators';
import { BREATH_AMPLITUDE } from './MechanicalRings';
import { HOLD_EXPAND, markerAngle } from '../../../../renderer/ui/orb-loop.js';
import type { FrameContext, Updatable } from '../systems/AnimationManager';

/** Rest radius of the markers (matches the blueprint's top/bottom/left/right needles). */
const BASE_RADIUS = 2.6;
/** Markers travel a bit further than the dashed ring so the breathing reads clearly. */
const RADIUS_SWING = BREATH_AMPLITUDE * 1.7;
/** Beats per second for each rad/s of the state's breath rate (idle: about 3 s a beat; was 0.48, slowed on request). */
const BEAT_RATE = 0.31;

/** 0 → 1 between a and b, eased, flat outside (a servo move). */
function move(f: number, a: number, b: number) {
  const k = Math.min(1, Math.max(0, (f - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

/**
 * The four bright white needles (top, bottom, left, right). They breathe in
 * and out with the outer dashed ring in robot-like beats: turn one step, stop,
 * reach out (aligned), hold, pull back.
 */
export class OrbitMarkers implements Updatable {
  readonly group = new Group();
  readonly field: IndicatorField;
  /** Current orbit angle (radians, world space). */
  angle = 0;
  /** How far out the ring and needles are, -1 (in) .. 1 (out). */
  reach = -1;
  /** Beats since start; the fraction is the position inside the current beat. */
  private beats = 0;
  /** Radius multiplier (the boot intro launches the needles from the centre). */
  radiusScale = 1;
  /** 0..1: open wide and standing still on a corner (speaking). */
  hold = 0;

  constructor() {
    const white = hueColor('white');
    const bright = hueColor('bright');
    const items: Indicator[] = [];
    for (let k = 0; k < 4; k++) {
      // soft halo first so the needle draws on top of it
      items.push({ x: 0, y: 0, w: 0.2, h: 0.8, color: bright, shape: 'bokeh', intensity: 0.18 });
      items.push({ x: 0, y: 0, w: 0.085, h: 0.62, color: white, shape: 'pill', intensity: 1.25 });
    }
    this.field = new IndicatorField(items, { renderOrder: 48 });
    this.group.add(this.field.mesh);
    this.group.position.z = 0.1;
    this.layout(0);
  }

  private layout(breath: number) {
    const r = BASE_RADIUS * (1 + RADIUS_SWING * breath + HOLD_EXPAND * this.hold) * this.radiusScale;
    for (let k = 0; k < 4; k++) {
      const a = this.angle + (k * Math.PI) / 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      const rot = a - Math.PI / 2; // long axis points at the core
      this.field.setTransform(k * 2, x, y, rot);
      this.field.setTransform(k * 2 + 1, x, y, rot);
    }
  }

  update({ dt, params }: FrameContext) {
    if (params.rotation > 0) this.beats += dt * params.breathRate * BEAT_RATE;
    const n = Math.floor(this.beats);
    const f = this.beats - n;
    // always: one 90° step per beat, stopping only on the four diagonal corners (never on the cross);
    // speaking: stand still on a corner and open wide
    this.hold = params.hold;
    this.angle = markerAngle(this.beats, 1, params.hold);
    const beat = (2 * (move(f, 0.3, 0.45) - move(f, 0.82, 0.97)) - 1) * params.breathDepth;
    this.reach = beat + (1 - beat) * params.hold;
    this.layout(this.reach);
    // a touch brighter at full inhale
    this.field.mesh.material.uniforms.uOpacity.value = 0.82 + 0.18 * (this.reach * 0.5 + 0.5);
  }

  dispose() {
    this.field.dispose();
  }
}
