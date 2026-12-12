import { Group } from 'three';
import { createRing, type RingMesh } from '../core/materials';
import { hueColor } from '../core/palette';
import type { FrameContext, Updatable } from '../systems/AnimationManager';

/**
 * Scanning effects inside the core: radar sweep over the dark surface and a
 * thin targeting sweep on the calibration band. (The horizontal board scan is
 * driven through the circuit shader — it lights the real traces it crosses.)
 */
export class ScanningSystem implements Updatable {
  readonly group = new Group();
  readonly radar: RingMesh;
  readonly calib: RingMesh;
  private angle = 0;
  private angle2 = Math.PI;

  constructor() {
    this.radar = createRing({
      inner: 0.11,
      outer: 0.73,
      color: hueColor('cyan'),
      color2: hueColor('bright'),
      intensity: 0,
      sweep: 0.5,
      sweepLen: 7,
      z: 0.33,
    });
    this.radar.renderOrder = 32;

    this.calib = createRing({
      inner: 1.36,
      outer: 1.56,
      color: hueColor('cyan'),
      color2: hueColor('white'),
      intensity: 0,
      sweep: 0.25,
      sweepLen: 18,
      z: 0.19,
    });
    this.calib.renderOrder = 33;

    this.group.add(this.radar, this.calib);
  }

  update({ dt, params }: FrameContext) {
    const speed = 0.9 + params.activity * 2.2;
    this.angle += dt * speed;
    this.angle2 += dt * speed * 0.55;
    this.radar.material.uniforms.uSweepAngle.value = this.angle;
    this.radar.material.uniforms.uSweep.value = params.sweep * 0.55;
    this.calib.material.uniforms.uSweepAngle.value = this.angle2;
    this.calib.material.uniforms.uSweep.value = 0.2 + params.activity * 0.5;
  }

  dispose() {
    for (const r of [this.radar, this.calib]) {
      r.geometry.dispose();
      r.material.dispose();
    }
  }
}
