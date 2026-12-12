import { BufferGeometry, Color, Float32BufferAttribute, Uint32BufferAttribute } from 'three';
import type { V2 } from './coords';

/** A polyline in world space rendered as a mitred, anti-aliased ribbon. */
export interface RibbonPath {
  pts: V2[];
  /** Full width in world units. */
  width: number;
  color: Color;
  intensity: number;
  /** 0..1 likelihood that this path carries travelling signals. */
  signal: number;
  /** Signal speed in world units / s (sign = direction along the path). */
  speed: number;
  seed: number;
  z: number;
  closed?: boolean;
}

/**
 * Builds ONE BufferGeometry for many polylines (one draw call for the whole
 * circuit layer). Per-vertex attributes carry everything the shader needs to
 * animate signals without touching the CPU each frame:
 *   aOffset  miter vector × half width     aSide  −1 / +1 across the ribbon
 *   aHalfW   half width (min-pixel clamp)  aDist  distance along the path
 *   aColor   base color                    aParams (intensity, seed, speed, signal)
 */
export function buildRibbonGeometry(paths: RibbonPath[]): BufferGeometry {
  let vCount = 0;
  let iCount = 0;
  for (const p of paths) {
    const n = p.pts.length + (p.closed ? 1 : 0);
    vCount += n * 2;
    iCount += (n - 1) * 6;
  }

  const position = new Float32Array(vCount * 3);
  const offset = new Float32Array(vCount * 2);
  const side = new Float32Array(vCount);
  const halfW = new Float32Array(vCount);
  const dist = new Float32Array(vCount);
  const col = new Float32Array(vCount * 3);
  const params = new Float32Array(vCount * 4);
  const index = new Uint32Array(iCount);

  let v = 0;
  let ii = 0;
  for (const path of paths) {
    const pts = path.closed ? [...path.pts, path.pts[0]] : path.pts;
    const n = pts.length;
    const hw = path.width / 2;
    let acc = 0;
    const base = v;

    for (let i = 0; i < n; i++) {
      const p = pts[i];
      if (i > 0) acc += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);

      // segment normals around this vertex
      const prev = i > 0 ? pts[i - 1] : path.closed ? pts[n - 2] : null;
      const next = i < n - 1 ? pts[i + 1] : path.closed ? pts[1] : null;
      const nPrev = prev ? segNormal(prev, p) : null;
      const nNext = next ? segNormal(p, next) : null;

      let mx: number;
      let my: number;
      let scale = 1;
      if (nPrev && nNext) {
        mx = nPrev[0] + nNext[0];
        my = nPrev[1] + nNext[1];
        const l = Math.hypot(mx, my);
        if (l < 1e-4) {
          mx = nNext[0];
          my = nNext[1];
        } else {
          mx /= l;
          my /= l;
          scale = 1 / Math.max(mx * nNext[0] + my * nNext[1], 0.35);
        }
      } else {
        const nn = (nPrev ?? nNext)!;
        mx = nn[0];
        my = nn[1];
      }

      for (let s = 0; s < 2; s++) {
        position[v * 3] = p[0];
        position[v * 3 + 1] = p[1];
        position[v * 3 + 2] = path.z;
        offset[v * 2] = mx * scale * hw;
        offset[v * 2 + 1] = my * scale * hw;
        side[v] = s === 0 ? -1 : 1;
        halfW[v] = hw;
        dist[v] = acc;
        col[v * 3] = path.color.r;
        col[v * 3 + 1] = path.color.g;
        col[v * 3 + 2] = path.color.b;
        params[v * 4] = path.intensity;
        params[v * 4 + 1] = path.seed;
        params[v * 4 + 2] = path.speed;
        params[v * 4 + 3] = path.signal;
        v++;
      }
    }

    for (let i = 0; i < n - 1; i++) {
      const a = base + i * 2;
      index[ii++] = a;
      index[ii++] = a + 1;
      index[ii++] = a + 2;
      index[ii++] = a + 1;
      index[ii++] = a + 3;
      index[ii++] = a + 2;
    }
  }

  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('aOffset', new Float32BufferAttribute(offset, 2));
  g.setAttribute('aSide', new Float32BufferAttribute(side, 1));
  g.setAttribute('aHalfW', new Float32BufferAttribute(halfW, 1));
  g.setAttribute('aDist', new Float32BufferAttribute(dist, 1));
  g.setAttribute('aColor', new Float32BufferAttribute(col, 3));
  g.setAttribute('aParams', new Float32BufferAttribute(params, 4));
  g.setIndex(new Uint32BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return g;
}

function segNormal(a: V2, b: V2): V2 {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = Math.hypot(dx, dy) || 1;
  return [-dy / l, dx / l];
}

/** Arc-length table for sampling positions along a polyline (CPU side). */
export interface SampledPath {
  pts: V2[];
  cum: number[];
  length: number;
}

export function samplePath(pts: V2[]): SampledPath {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  return { pts, cum, length: cum[cum.length - 1] };
}

/** Returns segment index; writes the point at distance s into `out`. */
export function pointAt(sp: SampledPath, s: number, out: V2): number {
  const { pts, cum } = sp;
  if (s <= 0) {
    out[0] = pts[0][0];
    out[1] = pts[0][1];
    return 0;
  }
  for (let i = 1; i < pts.length; i++) {
    if (s <= cum[i]) {
      const seg = cum[i] - cum[i - 1] || 1;
      const t = (s - cum[i - 1]) / seg;
      out[0] = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t;
      out[1] = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
      return i - 1;
    }
  }
  const last = pts[pts.length - 1];
  out[0] = last[0];
  out[1] = last[1];
  return pts.length - 2;
}
