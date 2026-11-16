// Facial expressions for the particle mask (ui/particle-core.js draws them). Pure, no DOM.
// Two sources: feelings Claude picks ([[face:happy]] tags, lib/expression.js) and small automatic
// gestures that cost no tokens: blinking, glancing aside, a nod at a sentence start, a tilt on questions.
// Every value eases through a critically damped spring, so nothing snaps.

import { spring } from './mouth.js';

// lid: +1 closed .. 0 normal .. -1 wide (left, right); brow: up +; smile: corners up +;
// smirk: one corner up (+ right); oh: round open mouth (surprise); pitch: nod down +, yaw: turn, roll: tilt; swirl: dots drift more; burst: dots spread out; bright: light
const ZERO = { lidL: 0, lidR: 0, brow: 0, smile: 0, smirk: 0, oh: 0, pitch: 0, yaw: 0, roll: 0, swirl: 0, burst: 0, bright: 0 };

export const FACES = {
  happy: { hold: 2.2, lidL: 0.5, lidR: 0.5, brow: 0.3, smile: 0.9, bright: 0.35, bounce: 0.05 },
  thinking: { hold: 2.6, lidL: 0.2, lidR: 0.45, brow: 0.4, smile: -0.55, smirk: 0.7, yaw: 0.14, roll: 0.12, pitch: -0.05, swirl: 1 },
  surprised: { hold: 1.6, lidL: -1, lidR: -1, brow: 1, smile: -0.5, oh: 1, pitch: -0.07, burst: 1, bright: 0.3 },
  nod: { hold: 1.0, smile: 0.25, nod: 0.11 },
  sad: { hold: 2.6, lidL: 0.5, lidR: 0.5, brow: -0.5, smile: -1, pitch: 0.1, bright: -0.3 },
  curious: { hold: 2.0, lidL: -0.45, lidR: 0.1, brow: 0.6, roll: -0.16, yaw: -0.06, smile: -0.3, smirk: -0.6 },
  wink: { hold: 0.55, lidR: 1.1, smile: 0.7, roll: 0.06, bright: 0.15 },
};

const ATTACK = 0.25;
const RELEASE = 0.6;
const SPEED = 11; // spring speed of every face value
const QUESTION = /(\?|ไหม|มั้ย|หรือเปล่า|หรือไม่|ใช่ไหม|เหรอ|หรอ)\s*(ครับ|คะ|ค่ะ|นะ)?\s*$/;

/** 0 → 1 over the attack, 1 while held, → 0 over the release. Pure, for tests. */
export function envelope(t, hold) {
  if (t < 0) return 0;
  if (t < ATTACK) { const k = t / ATTACK; return k * k * (3 - 2 * k); }
  if (t < ATTACK + hold) return 1;
  const k = Math.min(1, (t - ATTACK - hold) / RELEASE);
  return 1 - k * k * (3 - 2 * k);
}

export class FaceDriver {
  constructor(rand = Math.random) {
    this.rand = rand;
    this.p = { ...ZERO };
    this.v = { ...ZERO };
    this.cur = null; // { f, t } the feeling on show
    this.light = null; // an automatic gesture: { f, t }
    this.blinkT = -1; // time into the current blink (-1: none)
    this.nextBlink = 1.5 + rand() * 3;
    this.glance = null;
    this.nextGlance = 3 + rand() * 5;
  }

  /** Show a feeling (one of FACES). Returns false for an unknown name. */
  express(name) {
    const f = FACES[name];
    if (!f) return false;
    this.cur = { f, t: 0 };
    if (name !== 'wink') this.blinkT = -1;
    return true;
  }

  /** A sentence starts being spoken: questions tilt the head a little, other sentences sometimes get a small nod. */
  cue(text) {
    if (this.cur) return;
    const s = String(text || '').trim();
    if (QUESTION.test(s)) this.light = { f: { hold: 1.2, roll: -0.08, brow: 0.35, lidL: -0.15, lidR: -0.15 }, t: 0 };
    else if (this.rand() < 0.4) this.light = { f: { hold: 0.5, nod: 0.045 }, t: 0 };
  }

  /** Advance one frame; active = the mask is on screen (automatic gestures only then). Returns the pose. */
  step(dt, active = true) {
    const goal = { ...ZERO };
    const add = (g, w) => {
      if (!g) return false;
      g.t += dt;
      const e = envelope(g.t, g.f.hold);
      for (const k of Object.keys(ZERO)) if (g.f[k]) goal[k] += g.f[k] * e;
      if (g.f.nod) goal.pitch += g.f.nod * Math.sin(Math.min(g.t, 0.9) / 0.9 * Math.PI * 2) * (g.t < 0.9 ? 1 : 0) * w;
      if (g.f.bounce) goal.pitch -= g.f.bounce * Math.abs(Math.sin(g.t * 7)) * e;
      return g.t < ATTACK + g.f.hold + RELEASE;
    };
    if (!add(this.cur, 1)) this.cur = null;
    if (!add(this.light, 1)) this.light = null;
    if (active) this._auto(dt, goal);
    else { this.blinkT = -1; this.glance = null; }
    for (const k of Object.keys(ZERO)) [this.p[k], this.v[k]] = spring(this.p[k], this.v[k], goal[k], SPEED, dt);
    // a blink is quick and is not smoothed away: the lids close over whatever the eyes are doing
    if (this.blinkT >= 0) {
      const b = Math.sin(Math.min(1, this.blinkT / 0.17) * Math.PI);
      this.p.lidL += (1.05 - this.p.lidL) * b;
      this.p.lidR += (1.05 - this.p.lidR) * b;
    }
    return this.p;
  }

  _auto(dt, goal) {
    // blinking every 2-6 s, now and then twice
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      if (this.blinkT > 0.17) this.blinkT = -1;
    } else if ((this.nextBlink -= dt) <= 0) {
      this.blinkT = 0;
      this.nextBlink = this.rand() < 0.2 ? 0.25 : 2 + this.rand() * 4;
    }
    // glancing aside for a moment, then back
    if (this.glance) {
      this.glance.t += dt;
      const e = envelope(this.glance.t, this.glance.hold);
      goal.yaw += this.glance.yaw * e;
      goal.pitch += this.glance.pitch * e;
      if (this.glance.t > ATTACK + this.glance.hold + RELEASE) this.glance = null;
    } else if ((this.nextGlance -= dt) <= 0 && !this.cur) {
      this.glance = { t: 0, hold: 0.6 + this.rand() * 1.0, yaw: (this.rand() - 0.5) * 0.14, pitch: (this.rand() - 0.5) * 0.06 };
      this.nextGlance = 4 + this.rand() * 6;
    }
  }
}
