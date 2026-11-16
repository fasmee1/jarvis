// How the particle mask's mouth moves while JARVIS speaks (ui/particle-core.js draws it).
// Pure, no DOM. Driven only by the real voice: the output envelope and 32 FFT bands (~375 Hz each).
//
// A person's mouth does not just open and close: between syllables the lips nearly meet, each
// syllable opens in its own shape, and the shapes blend into each other. So the model reads the
// voice relative to itself (recent peak, the voice's own average spectrum), which keeps the
// movement varied for any voice, loud or soft, high or low:
//   envelope near its recent peak → open; in the dips between syllables → lips close
//   more low energy than usual (F1) → the jaw opens wider ("aa")
//   brighter than usual (F2 of i / e) → lips spread, corners out
//   darker than usual → lips round, corners in, the opening taller ("uu", "oo")
//   hiss above the voice's usual (s, ch) → teeth together: a narrow, wide slit
// Silence (end of speech) returns the resting smile.

export const REST = { open: 0, wide: 0, round: 0, lift: 1, asym: 0 };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const avg = (b, i, j) => {
  let s = 0;
  for (let k = i; k <= j; k++) s += b[k] || 0;
  return s / (j - i + 1);
};

/** Critically damped spring toward target (no overshoot, no jitter); w = speed. Returns [x, v]. */
export function spring(x, v, target, w, dt) {
  const steps = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    v += (w * w * (target - x) - 2 * w * v) * h;
    x += v * h;
  }
  return [x, v];
}

// spring speeds: the jaw drops fast and closes a little slower (it has weight); the lip shape blends
// between syllables (co-articulation), the smile slowest
const SPEED = { open: 36, wide: 14, round: 13, lift: 7, asym: 3 };
const OPEN_CLOSE = 30; // jaw speed while closing
const CLOSED = -0.45; // lips meet between syllables (not pressed shut on every dip)

export class MouthModel {
  constructor() {
    this.pose = { ...REST };
    this.vel = { open: 0, wide: 0, round: 0, lift: 0, asym: 0 };
    this.peak = 0.05; // recent envelope peak (decays)
    this.mean = null; // the voice's own average spectrum features
    this.t = 0;
    this.env = 0; // envelope with a short release, so tiny flutters do not snap the lips
    this.syl = 0; // syllables seen so far
    this.inSyl = false;
    this.vary = 1; // each syllable opens a little more or less, like real speech
  }

  reset() {
    this.peak = 0.05;
    this.mean = null;
    this.env = 0;
    this.inSyl = false;
    this.vary = 1;
  }

  /** The pose the mouth heads for right now. speaking=false → the resting smile. */
  target(level, bands, dt, speaking) {
    if (!speaking) return { ...REST };
    this.t += dt;
    const raw = Math.max(0, level || 0);
    // fast attack, ~12 ms release: ignores sample-to-sample flutter without lagging the voice
    this.env = raw > this.env ? raw : this.env + (raw - this.env) * (1 - Math.exp(-dt / 0.012));
    const e = this.env;
    this.peak = Math.max(e, this.peak * Math.exp(-dt * 1.2), 0.05);
    const rel = e / this.peak; // 0 in the dips, 1 at the syllable peak
    // a new syllable starts when the envelope climbs out of a dip: give it its own size
    if (!this.inSyl && rel > 0.55) {
      this.inSyl = true;
      this.syl++;
      this.vary = 0.92 + 0.08 * Math.sin(this.syl * 2.39) + 0.04 * Math.sin(this.syl * 5.1);
    } else if (this.inSyl && rel < 0.3) this.inSyl = false;
    // between syllables the lips nearly meet; at the vowel the mouth opens (soft top, no flapping)
    const o = smooth(0.12, 0.85, rel);
    let open = e < 0.02 ? CLOSED : CLOSED + (1 - CLOSED) * 1.25 * o * (1 - 0.2 * o) * this.vary;
    let wide = 0;
    let round = 0;
    let lift = 0.85;
    let hiss = 0;
    if (bands && bands.length >= 27) {
      const low = avg(bands, 0, 2);
      const mid = avg(bands, 5, 7);
      const fric = avg(bands, 12, 26);
      const tot = low + mid + fric + 1e-4;
      const f = { lowness: low / tot, spread: mid / (low + mid + 1e-4), fr: fric / tot };
      if (e > 0.03) {
        if (!this.mean) this.mean = { ...f };
        const k = 1 - Math.exp(-dt / 1.5); // the voice's own average over ~1.5 s
        for (const key of Object.keys(f)) this.mean[key] += (f[key] - this.mean[key]) * k;
      }
      const m = this.mean || f;
      const dSpread = f.spread - m.spread;
      const dLow = f.lowness - m.lowness;
      const dFr = f.fr - m.fr;
      if (open > 0) open *= clamp(1 + dLow * 4, 0.55, 1.35); // "aa" opens wider than "ii"
      wide = clamp(dSpread * 7, -1, 1);
      round = clamp(-dSpread * 7, 0, 1);
      if (dFr > 0.06 && e > 0.03) { // hiss: teeth together
        const s = smooth(0.06, 0.2, dFr);
        hiss = s;
        open = open * (1 - s) + -0.35 * s;
        wide = Math.max(wide, 0.7 * s);
        round *= 1 - s;
      }
      lift = 0.95 + 0.2 * wide - 0.35 * round;
    } else if (open > 0) {
      // no spectrum: shape still varies with how the syllable rises and falls
      open *= 0.9;
    }
    // a slight, slow asymmetry: real mouths are never perfectly mirrored
    const asym = 0.3 * Math.sin(this.t * 0.9) * Math.sin(this.t * 0.37 + 1.3);
    return { open: clamp(open, CLOSED, 1.1), wide, round, lift: clamp(lift, 0.45, 1.15), asym, hiss };
  }

  /** Advance one frame; returns the smoothed pose. */
  step(level, bands, dt, speaking) {
    const goal = this.target(level, bands, dt, speaking);
    if (!speaking) this.reset();
    for (const k of Object.keys(SPEED)) {
      // closing: the jaw has weight, but consonants like s / ch snap the teeth together
      const w = k === 'open' && goal.open < this.pose.open ? OPEN_CLOSE + 22 * (goal.hiss || 0) : SPEED[k];
      [this.pose[k], this.vel[k]] = spring(this.pose[k], this.vel[k], goal[k], w, dt);
    }
    return this.pose;
  }
}
