'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

test('bento style is a valid, persisted style', async () => {
  const store = {};
  global.document = { documentElement: { dataset: {} } };
  global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  global.matchMedia = () => ({ matches: false, addEventListener() {} });
  const m = await import(`../renderer/ui/style-mode.js?b=${Math.random()}`);
  assert.deepEqual(m.STYLES, ['hud', 'calm', 'bento']);
  m.setStyle('bento');
  assert.equal(m.getStyle(), 'bento');
  assert.equal(store['jarvis.style'], 'bento');
  m.setStyle('gallery'); // unknown styles are ignored
  assert.equal(m.getStyle(), 'bento');
});

test('bento home: the sphere is centred and sized from the short side', async () => {
  const b = await import('../renderer/ui/bento.js');
  assert.deepEqual(b.orbPlace(1920, 1080), { x: 960, y: 540, r: 561.6 });
  assert.equal(b.orbPlace(4000, 3000).r, 660); // capped
  assert.equal(b.orbPlace(150, 100).r, 60); // never vanishes
  // chat open: small, bottom-left
  const d = b.orbPlace(1920, 1080, true);
  assert.ok(Math.abs(d.r - 75.6) < 1e-9 && Math.abs(d.x - 103.6) < 1e-9 && Math.abs(d.y - 976.4) < 1e-9, JSON.stringify(d));
  assert.equal(b.orbPlace(600, 400, true).r, 40);
  // dots shrink with the sphere
  assert.equal(b.BENTO_POINTS, 50000);
  assert.equal(b.dotFor(60), 1.2);
  assert.ok(Math.abs(b.dotFor(410) - 2.3) < 1e-9);
});

test('particle sphere: points, unit shell, state looks, density gain', async () => {
  const p = await import('../renderer/ui/particle-core.js');
  assert.deepEqual(p.POINTS, { high: 90000, low: 50000 });
  const { pos, seed } = p.spherePoints(2000);
  assert.equal(pos.length, 6000);
  assert.equal(seed.length, 2000);
  for (let i = 0; i < 2000; i++) {
    const r = Math.hypot(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    assert.ok(r > 0.92 && r <= 1.0001, `radius ${r}`);
  }
  assert.equal(p.lookOf('STANDBY'), 'STANDBY');
  assert.equal(p.lookOf('FOLLOW_UP'), 'LISTENING');
  assert.equal(p.lookOf('SPEAKING'), 'SPEAKING');
  assert.equal(p.lookOf('AWAITING_APPROVAL'), 'ATTENTION');
  assert.equal(p.lookOf('ERROR'), 'ERROR');
  assert.equal(p.lookOf('TOOL_USE'), 'THINKING');
  assert.equal(p.gainFor(350, 90000, 0.45), 0.45); // big sphere hits the cap
  const small = p.gainFor(37, 50000, 0.45);
  assert.ok(small >= 0.05 && small < 0.1, `small orb gain ${small}`);
});

test('particle mask: every sphere point gets a target on the face, none in the eyes or mouth', async () => {
  const p = await import('../renderer/ui/particle-core.js');
  const m = await import('../renderer/ui/mask-shape.js');
  const { pos } = p.spherePoints(6000);
  const { mask, mouth } = m.maskTargets(p.restingView(pos));
  assert.equal(mask.length, 18000);
  assert.equal(mouth.length, 12000);
  let onFace = 0;
  let inHole = 0;
  for (let i = 0; i < 6000; i++) {
    const x = mask[i * 3];
    const y = mask[i * 3 + 1];
    if (!m.insideFace(x, y)) continue;
    onFace++;
    const mb = m.mouthBand(x);
    if (mb && y < mb.top - 1e-6 && y > mb.bot + 1e-6) inHole++;
  }
  assert.ok(onFace > 6000 * 0.95, 'most points land on the face: ' + onFace);
  assert.equal(inHole, 0, 'no point sits inside the mouth');
  // the chin follows the jaw, the forehead does not
  let chinJaw = 0;
  let browJaw = 0;
  for (let i = 0; i < 6000; i++) {
    const y = mask[i * 3 + 1];
    if (y < -0.9 && Math.abs(mask[i * 3]) < 0.2) chinJaw = Math.max(chinJaw, mouth[i * 2]);
    if (y > 0.6) browJaw = Math.max(browJaw, Math.abs(mouth[i * 2]));
  }
  assert.ok(chinJaw > 0.7, 'chin moves with the jaw');
  assert.equal(browJaw, 0);
});

test('particle mask: morph timing', async () => {
  const p = await import('../renderer/ui/particle-core.js');
  let m = 0;
  for (let i = 0; i < 30; i++) m = p.morphStep(m, 1, 1 / 60);
  assert.ok(Math.abs(m - 0.5 / p.MORPH_SEC) < 1e-9, 'linear over MORPH_SEC');
  assert.equal(p.morphStep(0.4, 0, 2, false), 0);
  assert.equal(p.morphStep(0, 1, 0.01, true), 1); // reduced motion: no animation
});

test('mouth: spring settles without overshoot', async () => {
  const { spring } = await import('../renderer/ui/mouth.js');
  let x = 0;
  let v = 0;
  let peak = 0;
  for (let i = 0; i < 60; i++) { [x, v] = spring(x, v, 1, 30, 1 / 60); peak = Math.max(peak, x); }
  assert.ok(x > 0.99 && peak <= 1.0001, 'settles at 1, peak ' + peak);
});

test('mouth: talks like a person — closes between syllables, each syllable its own shape', async () => {
  const { MouthModel, REST } = await import('../renderer/ui/mouth.js');
  const bands = (lo, mid, hi) => Array.from({ length: 32 }, (_, i) => (i <= 2 ? lo : i <= 7 ? mid : i >= 12 ? hi : 0.1));
  // four syllables, 200 ms each: "aa", "ii", "uu", "s" — each rises to a peak and dips between
  const syl = [bands(0.9, 0.3, 0.05), bands(0.35, 0.85, 0.1), bands(0.8, 0.05, 0.02), bands(0.1, 0.15, 0.8)];
  const m = new MouthModel();
  const dt = 1 / 60;
  const seen = [];
  for (let rep = 0; rep < 3; rep++) {
    syl.forEach((b, si) => {
      const peak = { open: -9, wide: -9, round: -9, minOpen: 9 };
      for (let i = 0; i < 12; i++) {
        const env = Math.sin((i / 12) * Math.PI) * 0.45; // syllable envelope: dip → peak → dip
        const q = m.step(env, b, dt, true);
        peak.open = Math.max(peak.open, q.open);
        peak.minOpen = Math.min(peak.minOpen, q.open);
        peak.wide = Math.max(peak.wide, q.wide);
        peak.round = Math.max(peak.round, q.round);
      }
      if (rep === 2) seen[si] = peak;
    });
  }
  const [aa, ii, uu, ss] = seen;
  // opens on the vowel and comes back toward closed in the dips (not just up and down from a fixed smile)
  assert.ok(aa.open > 0.5, 'aa opens: ' + aa.open);
  assert.ok(aa.minOpen < 0, 'lips close between syllables: ' + aa.minOpen);
  assert.ok(aa.open > ii.open, 'aa opens wider than ii');
  assert.ok(ii.wide > 0.3 && ii.wide > aa.wide, 'ii spreads: ' + ii.wide);
  assert.ok(uu.round > 0.3 && uu.round > ii.round, 'uu rounds: ' + uu.round);
  assert.ok(ss.open < aa.open * 0.6, 's keeps the teeth together: ' + ss.open);
  // the end of speech: back to the resting smile
  let q = null;
  for (let i = 0; i < 90; i++) q = m.step(0, null, dt, false);
  for (const k of Object.keys(REST)) assert.ok(Math.abs(q[k] - REST[k]) < 0.02, k + ' rests: ' + q[k]);
});

test('mouth: varies with any voice level (relative to its own peak)', async () => {
  const { MouthModel } = await import('../renderer/ui/mouth.js');
  for (const loud of [0.15, 0.9]) {
    const m = new MouthModel();
    let hi = -9;
    let lo = 9;
    for (let i = 0; i < 240; i++) {
      const env = loud * (0.5 + 0.5 * Math.sin(i * 0.35));
      const q = m.step(env, null, 1 / 60, true);
      if (i > 60) { hi = Math.max(hi, q.open); lo = Math.min(lo, q.open); }
    }
    assert.ok(hi - lo > 1, 'level ' + loud + ': open range ' + (hi - lo).toFixed(2));
  }
});
