import { BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, Group, Points, type ShaderMaterial } from 'three';
import vert from '../shaders/signal.vert?raw';
import frag from '../shaders/signal.frag?raw';
import { holoMaterial } from '../core/materials';
import { shared } from '../core/sharedUniforms';
import type { V2 } from '../core/coords';
import { SignalManager, type SignalPathDef } from '../systems/SignalManager';
import type { FrameContext, Updatable } from '../systems/AnimationManager';

const TRAIL = 5;

/**
 * Bright light packets travelling along the circuit network (with short
 * trails) and the flashes emitted by nodes as packets pass through them.
 */
export class SignalParticles implements Updatable {
  readonly group = new Group();
  private manager: SignalManager;
  readonly heads: Points<BufferGeometry, ShaderMaterial>;
  readonly flashes: Points<BufferGeometry, ShaderMaterial>;
  private tmp: V2 = [0, 0];
  private white = new Color(1.4, 1.6, 1.6);

  constructor(paths: SignalPathDef[], maxSignals = 140) {
    this.manager = new SignalManager(paths, maxSignals, 80);
    this.heads = this.makePoints(maxSignals * TRAIL);
    this.flashes = this.makePoints(this.manager.maxFlashes);
    this.heads.renderOrder = 26;
    this.flashes.renderOrder = 27;
    this.group.add(this.heads, this.flashes);
  }

  private makePoints(n: number) {
    const g = new BufferGeometry();
    const attrs: [string, number][] = [
      ['position', 3],
      ['aSize', 1],
      ['aColor', 3],
      ['aAlpha', 1],
    ];
    for (const [name, size] of attrs) {
      const a = new Float32BufferAttribute(new Float32Array(n * size), size);
      a.setUsage(DynamicDrawUsage);
      g.setAttribute(name, a);
    }
    const p = new Points(
      g,
      holoMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: { uProjScale: shared.uProjScale } }),
    );
    p.frustumCulled = false;
    return p;
  }

  update({ dt, params, board }: FrameContext) {
    // board held still (balanced motion): the packets are invisible, so skip the work
    const hidden = board.live === 0;
    this.heads.visible = this.flashes.visible = !hidden;
    if (hidden) return;
    const m = this.manager;
    m.update(dt, params.signalSpeed, params.signalDensity * 0.75 * board.light, params.flowDir);
    // fade packets out while the flow direction flips (matches the circuit shader)
    const fade = Math.min(1, Math.abs(params.flowDir) / 0.7) * board.live;

    const hg = this.heads.geometry;
    const pos = hg.getAttribute('position').array as Float32Array;
    const size = hg.getAttribute('aSize').array as Float32Array;
    const col = hg.getAttribute('aColor').array as Float32Array;
    const alpha = hg.getAttribute('aAlpha').array as Float32Array;
    let i = 0;
    for (const sig of m.signals) {
      for (let k = 0; k < TRAIL; k++, i++) {
        if (!sig.alive || !m.trailOnPath(sig, k * 0.035)) {
          alpha[i] = 0;
          continue;
        }
        const path = m.sample(sig, k * 0.035, this.tmp);
        pos[i * 3] = this.tmp[0];
        pos[i * 3 + 1] = this.tmp[1];
        pos[i * 3 + 2] = path.z;
        const fall = 1 - k / TRAIL;
        size[i] = (k === 0 ? 0.075 : 0.05) * (0.5 + 0.5 * fall);
        const c = k === 0 ? this.white : path.color;
        col[i * 3] = c.r * 1.6;
        col[i * 3 + 1] = c.g * 1.6;
        col[i * 3 + 2] = c.b * 1.6;
        alpha[i] = fall * fall * fade;
      }
    }
    for (const n of ['position', 'aSize', 'aColor', 'aAlpha']) hg.getAttribute(n).needsUpdate = true;

    const fg = this.flashes.geometry;
    const fpos = fg.getAttribute('position').array as Float32Array;
    const fsize = fg.getAttribute('aSize').array as Float32Array;
    const fcol = fg.getAttribute('aColor').array as Float32Array;
    const falpha = fg.getAttribute('aAlpha').array as Float32Array;
    falpha.fill(0);
    m.flashes.forEach((f, j) => {
      fpos[j * 3] = f.x;
      fpos[j * 3 + 1] = f.y;
      fpos[j * 3 + 2] = f.z;
      const life = Math.exp(-f.age * 4.5);
      fsize[j] = 0.06 + (1 - life) * 0.1;
      fcol[j * 3] = f.color.r * 2;
      fcol[j * 3 + 1] = f.color.g * 2;
      fcol[j * 3 + 2] = f.color.b * 2;
      falpha[j] = life * board.live;
    });
    for (const n of ['position', 'aSize', 'aColor', 'aAlpha']) fg.getAttribute(n).needsUpdate = true;
  }

  dispose() {
    for (const p of [this.heads, this.flashes]) {
      p.geometry.dispose();
      p.material.dispose();
    }
  }
}
