import { BufferGeometry, Color, Float32BufferAttribute } from 'three';
import { mulberry32 } from '../core/coords';
import { PALETTE } from '../core/palette';

export interface ParticleBand {
  count: number;
  color: string;
  /** world-size range */
  size: [number, number];
  /** 0 soft dot, 1 digital square */
  shape: 0 | 1;
  brightness: [number, number];
  speed: [number, number];
  z: [number, number];
  /** optional: concentrate around the core (0 = uniform, 1 = strongly central) */
  central?: number;
}

/** Controlled-randomness particle population, built once into a single buffer. */
export const PARTICLE_BANDS: ParticleBand[] = [
  { count: 520, color: PALETTE.cyan, size: [0.012, 0.028], shape: 0, brightness: [0.1, 0.4], speed: [0.3, 1], z: [-4, 1.5] },
  { count: 110, color: PALETTE.brightCyan, size: [0.022, 0.045], shape: 0, brightness: [0.3, 0.8], speed: [0.4, 1.2], z: [-2, 2], central: 0.6 },
  { count: 90, color: PALETTE.white, size: [0.016, 0.03], shape: 1, brightness: [0.25, 0.7], speed: [0.2, 0.6], z: [-1, 1], central: 0.8 },
  { count: 110, color: PALETTE.red, size: [0.02, 0.06], shape: 0, brightness: [0.4, 1.2], speed: [0.3, 0.9], z: [-3, 1.5] },
  { count: 40, color: PALETTE.red, size: [0.018, 0.03], shape: 1, brightness: [0.6, 1.3], speed: [0.2, 0.5], z: [-0.5, 0.5] },
  { count: 26, color: PALETTE.red, size: [0.12, 0.28], shape: 0, brightness: [0.12, 0.35], speed: [0.1, 0.3], z: [-5, -1] },
];

export function buildParticleGeometry(bands: PARTICLE_BANDS_T, halfW: number, halfH: number, seed = 7) {
  const rand = mulberry32(seed);
  const total = bands.reduce((s, b) => s + b.count, 0);
  const pos = new Float32Array(total * 3);
  const size = new Float32Array(total);
  const col = new Float32Array(total * 3);
  const params = new Float32Array(total * 4);
  const c = new Color();
  let i = 0;
  const lerp = (r: [number, number]) => r[0] + (r[1] - r[0]) * rand();

  for (const b of bands) {
    c.set(b.color);
    for (let n = 0; n < b.count; n++, i++) {
      let x = (rand() * 2 - 1) * halfW;
      let y = (rand() * 2 - 1) * halfH;
      if (b.central && rand() < b.central) {
        const a = rand() * Math.PI * 2;
        const r = 1.4 + Math.pow(rand(), 1.6) * 3.2;
        x = Math.cos(a) * r;
        y = Math.sin(a) * r * 0.9;
      }
      pos.set([x, y, lerp(b.z)], i * 3);
      size[i] = lerp(b.size);
      const br = lerp(b.brightness);
      col.set([c.r * br, c.g * br, c.b * br], i * 3);
      params.set([rand(), lerp(b.speed), b.shape, rand()], i * 4);
    }
  }

  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('aSize', new Float32BufferAttribute(size, 1));
  g.setAttribute('aColor', new Float32BufferAttribute(col, 3));
  g.setAttribute('aParams', new Float32BufferAttribute(params, 4));
  return g;
}

type PARTICLE_BANDS_T = ParticleBand[];
