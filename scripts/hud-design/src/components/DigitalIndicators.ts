import {
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
} from 'three';
import vert from '../shaders/indicator.vert?raw';
import frag from '../shaders/indicator.frag?raw';
import { holoMaterial } from '../core/materials';
import { shared } from '../core/sharedUniforms';
import { mirrorCopies, mirrorPx, mulberry32, px, pxLen, type V2 } from '../core/coords';
import { hueColor, type Hue } from '../core/palette';
import { INDICATORS, SHAPE_ID, type IndicatorDef, type Shape } from '../data/layout';
import type { FrameContext, Updatable } from '../systems/AnimationManager';

/** One instance in world units. */
export interface Indicator {
  x: number;
  y: number;
  z?: number;
  w: number;
  h: number;
  rot?: number; // radians
  color: Color;
  shape: Shape;
  blink?: number;
  intensity?: number;
  seed?: number;
}

/**
 * Instanced field of small electronic components. All shapes in a field are
 * one draw call; shapes, blinking and alert flashes run on the GPU.
 */
export class IndicatorField implements Updatable {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;

  constructor(items: Indicator[], opts: { stroke?: number; opacity?: number; renderOrder?: number } = {}) {
    const base = new PlaneGeometry(1, 1);
    const g = new InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('uv', base.getAttribute('uv'));

    const n = items.length;
    const pos = new Float32Array(n * 3);
    const scale = new Float32Array(n * 2);
    const rot = new Float32Array(n);
    const col = new Float32Array(n * 3);
    const params = new Float32Array(n * 4);
    const rand = mulberry32(n * 31 + 5);
    items.forEach((it, i) => {
      pos.set([it.x, it.y, it.z ?? 0], i * 3);
      scale.set([it.w, it.h], i * 2);
      rot[i] = it.rot ?? 0;
      col.set([it.color.r, it.color.g, it.color.b], i * 3);
      params.set([SHAPE_ID[it.shape], it.seed ?? rand(), it.blink ?? 0, it.intensity ?? 1], i * 4);
    });
    g.setAttribute('iPos', new InstancedBufferAttribute(pos, 3));
    g.setAttribute('iScale', new InstancedBufferAttribute(scale, 2));
    g.setAttribute('iRot', new InstancedBufferAttribute(rot, 1));
    g.setAttribute('iColor', new InstancedBufferAttribute(col, 3));
    g.setAttribute('iParams', new InstancedBufferAttribute(params, 4));
    g.instanceCount = n;

    const mat = holoMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: {
        uTime: shared.uBoardTime,
        uStill: shared.uStill,
        uWorldPerPx: shared.uWorldPerPx,
        uAlert: shared.uAlert,
        uActivity: shared.uActivity,
        uStroke: { value: opts.stroke ?? 0.018 },
        uOpacity: { value: opts.opacity ?? 1 },
      },
    });
    this.mesh = new Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = opts.renderOrder ?? 20;
  }

  update(_ctx: FrameContext) {}

  /** Move one instance (cheap: for a handful of animated instances). */
  setTransform(i: number, x: number, y: number, rot: number) {
    const g = this.mesh.geometry;
    const pos = g.getAttribute('iPos') as InstancedBufferAttribute;
    const r = g.getAttribute('iRot') as InstancedBufferAttribute;
    pos.setXY(i, x, y);
    r.setX(i, rot);
    pos.needsUpdate = true;
    r.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Converts authored px-space defs (with mirroring) into world instances. */
export function expandIndicatorDefs(defs: IndicatorDef[]): Indicator[] {
  const out: Indicator[] = [];
  const rand = mulberry32(99);
  for (const d of defs) {
    for (const [fx, fy] of mirrorCopies(d.m)) {
      const mp = mirrorPx(d.p, fx, fy);
      const [x, y] = px(mp[0], mp[1]);
      let rot = ((d.rot ?? 0) * Math.PI) / 180;
      if (fx !== fy) rot = -rot;
      out.push({
        x,
        y,
        z: d.z ?? 0.05,
        w: pxLen(d.s[0]) * (fx ? -1 : 1),
        h: pxLen(d.s[1]) * (fy ? -1 : 1),
        rot,
        color: hueColor(d.hue),
        shape: d.shape,
        blink: d.blink ?? 0,
        intensity: d.i ?? 1,
        seed: rand(),
      });
    }
  }
  return out;
}

/**
 * Procedural scatter of tiny digital elements around the core — the dense
 * "electronic dust" of the blueprint. Quadrant-mirrored with per-copy seeds so
 * the overall balance stays symmetric while blinking stays asynchronous.
 */
export function scatterIndicators(seed = 42): Indicator[] {
  const rand = mulberry32(seed);
  const out: Indicator[] = [];
  const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
  const hues: Hue[] = ['white', 'white', 'cyan', 'bright', 'cyan', 'white', 'red'];

  let tries = 0;
  while (out.length < 250 && tries++ < 4000) {
    // author in top-left quadrant (px), radius 205..430 from core
    const a = Math.PI + rand() * (Math.PI / 2); // left/up quadrant in screen coords
    const r = 205 + Math.pow(rand(), 0.8) * 230;
    const p: V2 = [836 + Math.cos(a) * r * 1.15, 478 + Math.sin(a) * r];
    if (Math.abs(p[1] - 478) < 16 || Math.abs(p[0] - 836) < 18) continue;
    const kind = rand();
    const hue = pick(hues);
    let shape: Shape = 'dot';
    let s: V2 = [4, 4];
    let rot = 0;
    if (kind < 0.45) {
      const z = 2.5 + rand() * 2.5;
      s = [z, z];
    } else if (kind < 0.78) {
      shape = 'rect';
      const z = 3 + rand() * 4;
      s = rand() < 0.3 ? [z * 2, z * 0.8] : [z, z];
    } else if (kind < 0.94) {
      shape = 'frame';
      const z = 7 + rand() * 6;
      s = [z, z];
      rot = rand() < 0.45 ? 45 : 0;
    } else {
      shape = 'bracket';
      const z = 8 + rand() * 6;
      s = [z, z];
    }
    for (const [fx, fy] of mirrorCopies('xy')) {
      const mp = mirrorPx(p, fx, fy);
      const [x, y] = px(mp[0], mp[1]);
      let rr = (rot * Math.PI) / 180;
      if (fx !== fy) rr = -rr;
      out.push({
        x,
        y,
        z: 0.08,
        w: pxLen(s[0]) * (fx ? -1 : 1),
        h: pxLen(s[1]) * (fy ? -1 : 1),
        rot: rr,
        color: hueColor(hue),
        shape,
        blink: rand() < 0.45 ? 2 : rand() < 0.3 ? 1 : 0,
        intensity: (hue === 'red' ? 1.1 : 0.55) + rand() * 0.6,
        seed: rand(),
      });
    }
  }

  // sparse components spread over the outer board
  for (let k = 0; k < 90; k++) {
    const x = (rand() * 2 - 1) * 8.4;
    const y = (rand() * 2 - 1) * 4.6;
    if (Math.hypot(x / 1.15, y) < 4.3) continue;
    const red = rand() < 0.3;
    const z = 3 + rand() * 5;
    out.push({
      x,
      y,
      z: 0.02,
      w: pxLen(z),
      h: pxLen(rand() < 0.3 ? z * 2.2 : z),
      color: hueColor(red ? 'red' : rand() < 0.5 ? 'cyan' : 'white'),
      shape: rand() < 0.25 ? 'frame' : 'rect',
      blink: rand() < 0.5 ? 2 : 1,
      intensity: red ? 1.1 : 0.45,
      seed: rand(),
    });
  }
  return out;
}

export function createBoardIndicators() {
  return new IndicatorField([...expandIndicatorDefs(INDICATORS), ...scatterIndicators()], { renderOrder: 22 });
}
