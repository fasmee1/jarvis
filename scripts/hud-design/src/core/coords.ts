/**
 * Coordinate system.
 *
 * The composition is authored in "reference pixels" (the 1695×928 blueprint),
 * then converted to world units: 1 world unit = 100 reference px, origin at
 * the centre of the holographic core (836, 478), +Y up.
 *
 * Nothing from the reference image is loaded at runtime — these are only
 * measurements used to place real geometry.
 */
export type V2 = [number, number];

export const REF = { w: 1695, h: 928, cx: 836, cy: 478, unit: 0.01 } as const;

/** World-space size of the reference frame. */
export const FRAME = {
  w: REF.w * REF.unit,
  h: REF.h * REF.unit,
  halfW: (REF.w * REF.unit) / 2,
  halfH: (REF.h * REF.unit) / 2,
} as const;

export const px = (x: number, y: number): V2 => [(x - REF.cx) * REF.unit, (REF.cy - y) * REF.unit];
export const pxLen = (l: number) => l * REF.unit;

export type Mirror = 'xy' | 'x' | 'y' | 'none';

/** Mirror flags for each copy produced by a mirror mode: [flipX, flipY]. */
export function mirrorCopies(m: Mirror): Array<[boolean, boolean]> {
  switch (m) {
    case 'xy':
      return [
        [false, false],
        [true, false],
        [false, true],
        [true, true],
      ];
    case 'x':
      return [
        [false, false],
        [true, false],
      ];
    case 'y':
      return [
        [false, false],
        [false, true],
      ];
    default:
      return [[false, false]];
  }
}

/** Mirror a reference-pixel point around the core's vertical / horizontal axis. */
export const mirrorPx = (p: V2, fx: boolean, fy: boolean): V2 => [
  fx ? 2 * REF.cx - p[0] : p[0],
  fy ? 2 * REF.cy - p[1] : p[1],
];

/** Deterministic PRNG so the procedural detail is identical on every load. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
