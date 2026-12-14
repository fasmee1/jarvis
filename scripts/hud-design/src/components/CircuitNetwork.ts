import { Group, Mesh, type BufferGeometry, type ShaderMaterial } from 'three';
import vert from '../shaders/circuit.vert?raw';
import frag from '../shaders/circuit.frag?raw';
import { holoMaterial } from '../core/materials';
import { buildRibbonGeometry, type RibbonPath } from '../core/ribbon';
import { shared } from '../core/sharedUniforms';
import { mirrorCopies, mirrorPx, mulberry32, px, pxLen, type V2 } from '../core/coords';
import { hueColor } from '../core/palette';
import { PATHS, type PathDef } from '../data/layout';
import type { FrameContext, Updatable } from '../systems/AnimationManager';
import type { SignalPathDef } from '../systems/SignalManager';

function circuitMaterial(opacity: number, soft = 0) {
  return holoMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms: {
      uWorldPerPx: shared.uWorldPerPx,
      uSignalTime: shared.uSignalTime,
      uTime: shared.uBoardTime,
      uStill: shared.uStill,
      uAlert: shared.uAlert,
      uRed: shared.uRed,
      uSignalDensity: { value: 0.4 },
      uScanX: { value: -20 },
      uScanStrength: { value: 0 },
      uWaveR: { value: 0 },
      uWave: { value: 0 },
      uOpacity: { value: opacity },
      uSoft: { value: soft },
      uFlowDir: { value: 1 },
    },
  });
}

/** Expand authored px paths (with mirroring) into world-space ribbon paths. */
function expandPaths(defs: PathDef[], seed: number) {
  const rand = mulberry32(seed);
  const hard: RibbonPath[] = [];
  const soft: RibbonPath[] = [];
  for (const d of defs) {
    for (const [fx, fy] of mirrorCopies(d.m)) {
      const pts = d.pts.map((p) => {
        const m = mirrorPx(p, fx, fy);
        return px(m[0], m[1]);
      });
      const path: RibbonPath = {
        pts,
        width: pxLen(d.w) * (d.hue === 'red' && !d.soft ? 1.3 : 1),
        color: hueColor(d.hue),
        intensity: d.hue === 'red' ? d.i * 1.15 : d.i,
        signal: d.sig ?? 0,
        speed: (d.spd ?? 1) * (0.8 + rand() * 0.6),
        seed: rand() * 100,
        z: d.z ?? 0,
        closed: d.closed,
      };
      (d.soft ? soft : hard).push(path);
    }
  }
  return { hard, soft };
}

/**
 * Procedural background circuitry: dim Manhattan traces with 45° bevels that
 * give the board its density and a parallax layer behind the main network.
 */
function generateBackgroundPaths(seed: number): RibbonPath[] {
  const rand = mulberry32(seed);
  const out: RibbonPath[] = [];
  const dirs: V2[] = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  const quad: RibbonPath[] = [];
  let guard = 0;
  while (quad.length < 46 && guard++ < 1000) {
    // top-left quadrant in world units
    const x = -0.4 - rand() * 8.4;
    const y = 0.25 + rand() * 4.6;
    if (Math.hypot(x / 1.1, y) < 2.6) continue;
    const pts: V2[] = [[x, y]];
    let d = dirs[Math.floor(rand() * 4)];
    let cx = x;
    let cy = y;
    const segs = 2 + Math.floor(rand() * 4);
    for (let s = 0; s < segs; s++) {
      const len = 0.25 + rand() * 1.3;
      cx += d[0] * len;
      cy += d[1] * len;
      pts.push([cx, cy]);
      if (rand() < 0.5) {
        // 45° bevel into a perpendicular direction
        const nd: V2 = rand() < 0.5 ? [d[1], -d[0]] : [-d[1], d[0]];
        const b = 0.08 + rand() * 0.14;
        cx += (d[0] + nd[0]) * b;
        cy += (d[1] + nd[1]) * b;
        pts.push([cx, cy]);
        d = nd;
      } else {
        d = rand() < 0.5 ? [d[1], -d[0]] : [-d[1], d[0]];
      }
    }
    const red = rand() < 0.16;
    quad.push({
      pts,
      width: pxLen(red ? 1.6 : 1.3 + rand()),
      color: hueColor(red ? 'deepRed' : 'cyan'),
      intensity: red ? 0.45 : 0.05 + rand() * 0.08,
      signal: rand() < 0.35 ? 0.6 : 0,
      speed: 0.6 + rand(),
      seed: rand() * 100,
      z: -1.2,
    });
  }
  // mirror quadrant into four for balanced density
  for (const p of quad) {
    for (const [fx, fy] of mirrorCopies('xy')) {
      out.push({
        ...p,
        pts: p.pts.map(([x, y]) => [fx ? -x : x, fy ? -y : y] as V2),
        seed: p.seed + (fx ? 17 : 0) + (fy ? 31 : 0),
      });
    }
  }
  return out;
}

export class CircuitNetwork implements Updatable {
  readonly group = new Group();
  readonly main: Mesh<BufferGeometry, ShaderMaterial>;
  readonly soft: Mesh<BufferGeometry, ShaderMaterial>;
  readonly back: Mesh<BufferGeometry, ShaderMaterial>;
  readonly signalPaths: SignalPathDef[] = [];
  private scanX = -10;
  private waveR = 0;
  /** Motion "balanced": no left → right scan line. */
  noScan = false;

  /** World x of the sweeping scan line. */
  get scanPosition() {
    return this.noScan ? -100 : this.scanX;
  }

  /** World radius of the wave expanding from the core. */
  get waveRadius() {
    return this.waveR;
  }

  constructor() {
    const { hard, soft } = expandPaths(PATHS, 11);
    const bg = generateBackgroundPaths(23);

    this.main = new Mesh(buildRibbonGeometry(hard), circuitMaterial(1));
    this.main.renderOrder = 10;
    this.soft = new Mesh(buildRibbonGeometry(soft), circuitMaterial(1, 1));
    this.soft.renderOrder = 9;
    this.back = new Mesh(buildRibbonGeometry(bg), circuitMaterial(1));
    this.back.renderOrder = -5;
    for (const m of [this.main, this.soft, this.back]) {
      m.frustumCulled = false;
      this.group.add(m);
    }

    for (const p of hard) {
      if (p.signal > 0) this.signalPaths.push({ pts: p.pts, color: p.color, weight: p.signal, z: p.z + 0.02 });
    }
  }

  update({ dt, params, board }: FrameContext) {
    // scan line crosses the board left → right, pauses off-screen
    this.scanX += dt * 2.2 * params.scanSpeed * board.live;
    if (this.scanX > 14) this.scanX = -14;
    // sequential illumination wave expanding from the core
    this.waveR += dt * 3.2 * board.live;
    if (this.waveR > 10) this.waveR = 0.8;

    for (const m of [this.main, this.soft, this.back]) {
      const u = m.material.uniforms;
      u.uSignalDensity.value = params.signalDensity * board.light;
      u.uScanX.value = this.scanPosition;
      u.uScanStrength.value = this.noScan ? 0 : params.scanStrength * board.live;
      u.uWaveR.value = this.waveR;
      // balanced thinking lights the expanding wave too, so there is a bright stroke to see
      // … and gently: a sharp stroke stands out enough without a bright light
      u.uWave.value = Math.max(params.wave * board.live, shared.uThick.value) * (this.noScan ? 0.35 : 1);
      u.uFlowDir.value = params.flowDir;
    }
    this.back.material.uniforms.uScanStrength.value = this.noScan ? 0 : params.scanStrength * 0.4 * board.live;
  }

  dispose() {
    for (const m of [this.main, this.soft, this.back]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
