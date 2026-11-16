// The smiling mask the particle sphere turns into while JARVIS speaks (ui/particle-core.js).
// Pure geometry, no DOM: every sphere point gets one target on the mask, chosen close to where
// it already is, so the particles visibly travel a short way instead of cross-fading.
//
// Mask space: x right, y up, z toward the viewer, in sphere radii. The face spans about
// y −1.25 (chin) … +1.0 (top of the forehead) and x ±0.93 (round, full cheeks).

const C_Y = -0.08; // centre the disc → mask map radiates from

/** Half width of the mask at height y (0 outside). A round, chubby face: full crown, cheeks that bulge
 * out below the eyes, a wide rounded jaw and a soft, broad chin. */
export function halfWidth(y) {
  if (y > 1.0 || y < -1.25) return 0;
  if (y > 0.25) { const u = (y - 0.25) / 0.75; return 0.88 * Math.pow(Math.max(0, 1 - Math.pow(u, 2.2)), 0.5); } // rounded crown
  if (y > -0.2) return 0.88 + 0.05 * smoothCheek((0.25 - y) / 0.45); // cheeks fill out downward
  const u = (y + 1.25) / 1.05; // 0 at the chin … 1 at the cheeks
  const jaw = Math.pow(Math.max(0, 1 - Math.pow(1 - u, 2.0)), 0.64); // full, round jaw line
  const chin = 0.27 * Math.sqrt(Math.max(0, 1 - Math.pow(1 - u, 8))); // a broad, soft chin
  return Math.max(0.93 * jaw, chin * Math.sqrt(Math.min(1, u * 9)));
}

function smoothCheek(t) {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
}

export function insideFace(x, y) {
  return Math.abs(x) < halfWidth(y);
}

// ---- openings: two arched eyes and one wide smile, each the band between two curves ----
const EYES = [-1, 1].map((s) => ({ cx: 0.38 * s, cy: 0.17, w: 0.28, s }));
/** Eye band at t ∈ [-1, 1] (t = 0 middle): upper and lower edge. The outer end sits lower, like the reference. */
function eyeBand(e, x) {
  const t = (x - e.cx) / e.w;
  if (Math.abs(t) >= 1) return null;
  const a = 1 - t * t;
  const tilt = -0.05 * t * e.s; // outer end down
  return { top: e.cy + 0.24 * a + tilt, bot: e.cy + 0.01 + 0.08 * Math.pow(a, 1.6) + tilt };
}

// The resting mouth is relaxed: lips almost together, corners only slightly up. The grin, the frown and
// the open jaw are all made by moving the dots (particle-core.js), so nothing is locked into a smile.
export const MOUTH = { cx: 0, cy: -0.42, w: 0.44, curve: 0.06 };
/** Mouth slit at x: a gentle curve. `open` (0..1) drops the lower lip. */
export function mouthBand(x, open = 0) {
  const t = (x - MOUTH.cx) / MOUTH.w;
  if (Math.abs(t) >= 1) return null;
  const a = 1 - t * t;
  const top = MOUTH.cy + MOUTH.curve * t * t + 0.012 * a;
  const bot = MOUTH.cy + MOUTH.curve * t * t - 0.045 * Math.sqrt(a) - 0.2 * open * a;
  return { top, bot };
}

/** Which opening (if any) holds (x, y): { band, kind } or null. */
function holeAt(x, y) {
  for (const e of EYES) {
    const b = eyeBand(e, x);
    if (b && y < b.top && y > b.bot) return { b, kind: 'eye' };
  }
  const m = mouthBand(x);
  if (m && y < m.top && y > m.bot) return { b: m, kind: 'mouth' };
  return null;
}

/**
 * How much a face point follows the mouth when it opens: 1 = moves with the lower jaw, < 0 = upper lip
 * (moves up a little), 0 = still. Fades to 0 toward the face's sides and above the mouth corners, so the
 * outline stretches instead of tearing. Pure, for tests.
 */
export function jawWeight(x, y) {
  const hw = halfWidth(y) || 0.001;
  const s = Math.min(1, Math.abs(x) / hw);
  const lat = (1 - s * s) * (1 - s * s); // 0 at the face's edge
  const mb = mouthBand(x);
  if (mb && y >= mb.top - 0.001) return y - mb.top < 0.18 ? -lat * (1 - (y - mb.top) / 0.18) : 0;
  const line = mb ? mb.bot : MOUTH.cy + MOUTH.curve; // below the lower lip, or below the corners' height
  if (y > line) return 0;
  const ramp = mb ? 1 : Math.min(1, (line - y) / 0.2); // beside the mouth: blend in gradually
  const k = Math.min(1, (line - y) / 0.45); // the lower the point, the more the whole jaw moves as one
  return (lat + (1 - lat) * k) * ramp;
}

/**
 * How a face point follows the eyelids and brow (expressions, blinking). Pure, for tests.
 *   lid > 0: upper lid (moves down to close), < 0: lower lid; its size is the eye's opening height there,
 *   so a lid moved by `lid` meets the other one. brow (0..1): the brow band above the eye. side: -1 left, 1 right.
 */
export function eyeWeights(x, y) {
  for (const e of EYES) {
    const t = (x - e.cx) / e.w;
    if (Math.abs(t) >= 1.25) continue;
    const tc = Math.max(-0.97, Math.min(0.97, t));
    const b = eyeBand(e, e.cx + tc * e.w);
    const h = b.top - b.bot;
    const fall = Math.abs(t) < 1 ? 1 : 1 - (Math.abs(t) - 1) / 0.25;
    let lid = 0;
    let brow = 0;
    if (y >= b.top - 0.001) {
      const d = y - b.top;
      if (d < 0.1) lid = h * (1 - d / 0.1) * fall;
      brow = Math.exp(-((d - 0.17) ** 2) / 0.01) * Math.max(0, 1 - Math.abs(t) / 1.4);
    } else if (y <= b.bot + 0.001) {
      const d = b.bot - y;
      if (d < 0.07) lid = -h * (1 - d / 0.07) * fall;
    }
    return { lid, brow, side: e.s };
  }
  return { lid: 0, brow: 0, side: 0 };
}

/** Depth of the face surface: a full dome, round cheeks pushed forward, the brow slightly forward. */
export function faceZ(x, y) {
  const w = halfWidth(y) || 0.01;
  const u = Math.min(1, Math.abs(x) / w);
  let z = 0.46 * Math.sqrt(Math.max(0, 1 - u * u * 0.8));
  z += 0.08 * Math.exp(-((Math.abs(x) - 0.45) ** 2 / 0.06 + (y + 0.28) ** 2 / 0.08)); // chubby cheeks
  z += 0.04 * Math.exp(-(x * x + (y - 0.62) ** 2) / 0.12); // forehead
  return z;
}

/** Ray from the centre at angle phi: distance to the silhouette (bisection on insideFace). */
function silhouetteR(phi) {
  const dx = Math.cos(phi);
  const dy = Math.sin(phi);
  let lo = 0;
  let hi = 2;
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    if (insideFace(dx * m, C_Y + dy * m)) lo = m;
    else hi = m;
  }
  return lo;
}

/**
 * Mask targets for sphere points (as seen from the front, after the sphere's resting tilt).
 * @param {Float32Array} view  n*3 sphere points in view space (z toward the viewer)
 * @param {() => number} rand
 * @returns {{ mask: Float32Array, mouth: Float32Array, eye: Float32Array }}
 *   mask: n*3 targets; mouth: n*2 = [jaw, near] — jaw > 0 follows the lower jaw down when the mouth
 *   opens (< 0: upper lip, moves up a little); near (0..1) = how close to the mouth (its width changes).
 *   eye: n*3 = [lid, brow, side] — see eyeWeights.
 */
export function maskTargets(view, rand = Math.random) {
  const n = view.length / 3;
  const mask = new Float32Array(n * 3);
  const mouth = new Float32Array(n * 2);
  const eye = new Float32Array(n * 3);
  const BINS = 720;
  const R = new Float32Array(BINS);
  for (let i = 0; i < BINS; i++) R[i] = silhouetteR((i / BINS) * Math.PI * 2);
  for (let i = 0; i < n; i++) {
    const vx = view[i * 3];
    const vy = view[i * 3 + 1];
    const vz = view[i * 3 + 2];
    // ~1% become loose dust floating around the mask (never on the face, so the openings stay dark)
    if (rand() < 0.01) {
      let dx = 0;
      let dy = 0;
      do {
        dx = (rand() * 2 - 1) * 1.5;
        dy = (rand() * 2 - 1) * 1.4;
      } while (insideFace(dx * 0.92, dy * 0.92));
      mask[i * 3] = dx;
      mask[i * 3 + 1] = dy;
      mask[i * 3 + 2] = rand() * 0.8 - 0.6;
      continue;
    }
    // disc → mask: keep the direction, scale the radius to the silhouette in that direction
    const rho = Math.min(1, Math.hypot(vx, vy));
    const phi = Math.atan2(vy, vx);
    const bin = ((Math.round((phi / (Math.PI * 2)) * BINS) % BINS) + BINS) % BINS;
    let x = Math.cos(phi) * rho * R[bin];
    let y = C_Y + Math.sin(phi) * rho * R[bin];
    // points that land in an opening go to its nearest edge (bright rims, like the reference)
    const h = holeAt(x, y);
    if (h) {
      const up = h.b.top - y < y - h.b.bot;
      const j = 0.004 + rand() * 0.02;
      y = up ? h.b.top + j : h.b.bot - j;
    }
    let z = faceZ(x, y);
    // the back half of the sphere becomes the inside of the shell, a little behind
    if (vz < 0) z -= 0.05 + rand() * 0.04;
    z += (rand() - 0.5) * 0.02;
    mask[i * 3] = x;
    mask[i * 3 + 1] = y;
    mask[i * 3 + 2] = z;
    // mouth weights
    const dm = Math.hypot(x / (MOUTH.w * 1.6), (y - MOUTH.cy) / 0.3);
    mouth[i * 2] = jawWeight(x, y);
    mouth[i * 2 + 1] = Math.exp(-dm * dm * 2);
    const w = eyeWeights(x, y);
    eye[i * 3] = w.lid;
    eye[i * 3 + 1] = w.brow;
    eye[i * 3 + 2] = w.side;
  }
  return { mask, mouth, eye };
}
