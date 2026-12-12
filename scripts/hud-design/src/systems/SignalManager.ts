import type { Color } from 'three';
import type { V2 } from '../core/coords';
import { pointAt, samplePath, type SampledPath } from '../core/ribbon';

export interface SignalPathDef {
  pts: V2[];
  color: Color;
  weight: number;
  z: number;
}

interface Signal {
  path: number;
  s: number;
  speed: number;
  seg: number;
  alive: boolean;
}

export interface Flash {
  x: number;
  y: number;
  z: number;
  age: number;
  color: Color;
}

/**
 * Moves discrete light packets along predefined circuit paths (CPU side, a
 * few hundred points at most) and emits node flashes whenever a packet
 * passes a path vertex — the "nodes illuminate when signals pass" effect.
 */
export class SignalManager {
  readonly paths: (SampledPath & SignalPathDef)[];
  readonly signals: Signal[];
  readonly flashes: Flash[] = [];
  private cumWeight: number[] = [];
  private totalWeight = 0;
  private tmp: V2 = [0, 0];

  constructor(defs: SignalPathDef[], readonly maxSignals: number, readonly maxFlashes = 64) {
    this.paths = defs.filter((d) => d.weight > 0).map((d) => ({ ...d, ...samplePath(d.pts) }));
    for (const p of this.paths) {
      this.totalWeight += p.weight * Math.sqrt(p.length);
      this.cumWeight.push(this.totalWeight);
    }
    this.signals = Array.from({ length: maxSignals }, () => ({ path: 0, s: 0, speed: 1, seg: 0, alive: false }));
  }

  private pickPath() {
    const r = Math.random() * this.totalWeight;
    let lo = 0;
    let hi = this.cumWeight.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.cumWeight[mid] < r) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** +1 packets travel along the authored direction (into the core), −1 outward. */
  private dir = 1;

  private spawn(sig: Signal) {
    sig.path = this.pickPath();
    const path = this.paths[sig.path];
    sig.s = this.dir > 0 ? 0 : path.length;
    sig.seg = this.dir > 0 ? 0 : path.pts.length - 2;
    sig.speed = 0.9 + Math.random() * 1.6;
    sig.alive = true;
  }

  /**
   * @param flowDir +1 inward … −1 outward. When its sign changes all packets
   *                are cleared (they are invisible at that moment — see fade).
   */
  update(dt: number, speedMul: number, density: number, flowDir = 1) {
    const dir = flowDir >= 0 ? 1 : -1;
    if (dir !== this.dir) {
      this.dir = dir;
      for (const sig of this.signals) sig.alive = false;
    }

    const target = Math.round(this.maxSignals * Math.min(1, density));
    let alive = 0;
    for (const s of this.signals) if (s.alive) alive++;

    for (const sig of this.signals) {
      if (!sig.alive) {
        if (alive < target && Math.random() < dt * 3) {
          this.spawn(sig);
          alive++;
        }
        continue;
      }
      const path = this.paths[sig.path];
      sig.s += sig.speed * speedMul * dt * this.dir;
      const done = this.dir > 0 ? sig.s >= path.length : sig.s <= 0;
      if (done) {
        this.flash(this.dir > 0 ? path.pts[path.pts.length - 1] : path.pts[0], path);
        sig.alive = false;
        alive--;
        continue;
      }
      const seg = pointAt(path, sig.s, this.tmp);
      if (seg !== sig.seg) {
        // the vertex just crossed: start of the new segment going forward,
        // start of the old segment going backward
        this.flash(path.pts[this.dir > 0 ? seg : sig.seg], path);
        sig.seg = seg;
      }
    }

    for (let i = this.flashes.length - 1; i >= 0; i--) {
      this.flashes[i].age += dt;
      if (this.flashes[i].age > 0.9) this.flashes.splice(i, 1);
    }
  }

  /** True when a trail point `back` units behind the head is still on the path. */
  trailOnPath(sig: Signal, back: number) {
    const s = sig.s - back * this.dir;
    return s >= 0 && s <= this.paths[sig.path].length;
  }

  private flash(p: V2, path: SignalPathDef) {
    if (this.flashes.length >= this.maxFlashes) this.flashes.shift();
    this.flashes.push({ x: p[0], y: p[1], z: path.z + 0.01, age: 0, color: path.color });
  }

  /** Position of a signal `back` world units behind its head. */
  sample(sig: Signal, back: number, out: V2) {
    const path = this.paths[sig.path];
    pointAt(path, sig.s - back * this.dir, out);
    return path;
  }
}
