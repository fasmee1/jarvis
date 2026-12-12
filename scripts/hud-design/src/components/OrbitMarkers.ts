import { Group } from 'three';
import { hueColor } from '../core/palette';
import { IndicatorField, type Indicator } from './DigitalIndicators';
import { BREATH_AMPLITUDE } from './MechanicalRings';
import type { FrameContext, Updatable } from '../systems/AnimationManager';

/** Rest radius of the markers (matches the blueprint's top/bottom/left/right needles). */
const BASE_RADIUS = 2.6;
/** Markers travel a bit further than the dashed ring so the breathing reads clearly. */
const RADIUS_SWING = BREATH_AMPLITUDE * 1.7;
/** Orbit speed (rad/s) before the state's rotation multiplier. */
const ORBIT_SPEED = 0.18;

/**
 * The four bright white needles (top, bottom, left, right). They breathe in
 * and out on the same rhythm as the outer dashed ring and slowly orbit the orb.
 */
export class OrbitMarkers implements Updatable {
  readonly group = new Group();
  readonly field: IndicatorField;
  /** Current orbit angle (radians, world space). */
  angle = 0;
  /** Radius multiplier (the boot intro launches the needles from the centre). */
  radiusScale = 1;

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
    const r = BASE_RADIUS * (1 + RADIUS_SWING * breath) * this.radiusScale;
    for (let k = 0; k < 4; k++) {
      const a = this.angle + (k * Math.PI) / 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      const rot = a - Math.PI / 2; // long axis points at the core
      this.field.setTransform(k * 2, x, y, rot);
      this.field.setTransform(k * 2 + 1, x, y, rot);
    }
  }

  update({ dt, params, breath }: FrameContext) {
    this.angle += dt * ORBIT_SPEED * params.rotation;
    this.layout(breath);
    // a touch brighter at full inhale
    this.field.mesh.material.uniforms.uOpacity.value = 0.82 + 0.18 * (breath * 0.5 + 0.5);
  }

  dispose() {
    this.field.dispose();
  }
}
