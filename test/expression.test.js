'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { FaceTagFilter, stripFaceTags, EXPRESSIONS } = require('../lib/expression');

test('face tags: cut from the stream, even when split across deltas', () => {
  const seen = [];
  const f = new FaceTagFilter((n) => seen.push(n));
  const parts = ['สวัสดีครับ [', '[fa', 'ce:hap', 'py]', '] ยินดีมากครับ [[face:nod]]ได้เลย'];
  const out = parts.map((p) => f.push(p)).join('') + f.end();
  assert.equal(out, 'สวัสดีครับ  ยินดีมากครับ ได้เลย');
  assert.deepEqual(seen, ['happy', 'nod']);
});

test('face tags: unknown names are hidden but ignored; ordinary brackets pass through', () => {
  const seen = [];
  const f = new FaceTagFilter((n) => seen.push(n));
  assert.equal(f.push('[[face:angry]]โอเค [1] และ a[i]'), 'โอเค [1] และ a[i]');
  assert.equal(f.push('ท้ายข้อความ ['), 'ท้ายข้อความ ');
  assert.equal(f.end(), '['); // never became a tag: given back
  assert.deepEqual(seen, []);
});

test('face tags: stripFaceTags cleans finished text', () => {
  assert.equal(stripFaceTags('[[face:happy]]ได้ครับ [[ Face : wink ]]'), 'ได้ครับ ');
  assert.ok(EXPRESSIONS.includes('thinking'));
});

test('face driver: a feeling eases in and back out; blinking and gestures stay small', async () => {
  const { FaceDriver, FACES, envelope } = await import('../renderer/ui/face.js');
  assert.equal(envelope(-1, 1), 0);
  assert.equal(envelope(0.5, 1), 1);
  assert.equal(envelope(10, 1), 0);
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const d = new FaceDriver(rand);
  assert.equal(d.express('nope'), false);
  assert.equal(d.express('happy'), true);
  let peak = 0;
  for (let i = 0; i < 60; i++) peak = Math.max(peak, d.step(1 / 60).smile);
  assert.ok(peak > 0.6, 'happy smiles: ' + peak);
  let blinked = 0;
  let maxYaw = 0;
  for (let i = 0; i < 60 * 12; i++) {
    const p = d.step(1 / 60);
    blinked = Math.max(blinked, Math.min(p.lidL, p.lidR));
    maxYaw = Math.max(maxYaw, Math.abs(p.yaw));
  }
  assert.ok(blinked > 0.8, 'blinks: ' + blinked);
  assert.ok(maxYaw < 0.15, 'glances stay small: ' + maxYaw);
  // mask off: no automatic gestures, everything rests
  let p = null;
  for (let i = 0; i < 120; i++) p = d.step(1 / 60, false);
  for (const k of ['lidL', 'lidR', 'smile', 'pitch', 'yaw', 'roll', 'burst']) assert.ok(Math.abs(p[k]) < 0.02, k + ' rests: ' + p[k]);
  for (const name of Object.keys(FACES)) assert.ok(EXPRESSIONS.includes(name), name + ' is a known tag');
  assert.equal(Object.keys(FACES).length, EXPRESSIONS.length);
});

test('face driver: questions tilt the head', async () => {
  const { FaceDriver } = await import('../renderer/ui/face.js');
  const d = new FaceDriver(() => 0.99);
  d.cue('ให้ผมเปิดเพลงไหมครับ');
  let roll = 0;
  for (let i = 0; i < 40; i++) roll = Math.min(roll, d.step(1 / 60, false).roll);
  assert.ok(roll < -0.04, 'tilts: ' + roll);
});

test('mask eyes: lids sit on the eye rims, the chin has none', async () => {
  const m = await import('../renderer/ui/mask-shape.js');
  const up = m.eyeWeights(0.38, 0.17 + 0.24 + 0.01);
  assert.ok(up.lid > 0.1 && up.side === 1, 'upper lid of the right eye: ' + JSON.stringify(up));
  const lo = m.eyeWeights(-0.38, 0.17 + 0.01 + 0.08 - 0.01); // just under the lower rim
  assert.ok(lo.lid < 0 && lo.side === -1, 'lower lid of the left eye: ' + JSON.stringify(lo));
  assert.ok(m.eyeWeights(-0.38, 0.17 + 0.24 + 0.17).brow > 0.8, 'brow above the eye');
  const chin = m.eyeWeights(0, -1.1);
  assert.equal(chin.lid, 0);
  assert.equal(chin.brow, 0);
});

test('wait talk: 5 s and 15 s lines while thinking, an apology before a late answer, silence on a fast one', async () => {
  const { WaitTalk, WAIT_LINES, SORRY } = await import('../renderer/ui/wait-talk.js');
  const pending = new Map();
  let id = 0;
  const timers = { set: (fn, ms) => { pending.set(++id, { fn, ms }); return id; }, clear: (i) => pending.delete(i) };
  const fire = (ms) => { for (const [i, p] of [...pending]) if (p.ms <= ms) { pending.delete(i); p.fn(); } };
  const said = [];
  const w = new WaitTalk({ say: (t) => said.push(t), timers });
  // fast answer: nothing extra
  w.start();
  assert.equal(w.answer(), '');
  fire(20000);
  assert.deepEqual(said, []);
  // slow answer
  w.start();
  fire(5000);
  assert.deepEqual(said, [WAIT_LINES[0].text]);
  fire(15000);
  assert.deepEqual(said, [WAIT_LINES[0].text, WAIT_LINES[1].text]);
  assert.equal(w.answer(), SORRY);
  assert.equal(w.answer(), '', 'only once');
  // stopped: no lines later
  said.length = 0;
  w.start();
  w.stop();
  fire(20000);
  assert.deepEqual(said, []);
});

test('shape tags: library words and emoji ride along; junk is dropped; split tags still work', () => {
  const { shapeName } = require('../lib/expression');
  const faces = [];
  const shapes = [];
  const f = new FaceTagFilter((n) => faces.push(n), (n) => shapes.push(n));
  const out = ['นี่คือ [[sha', 'pe:pencil]]ดินสอ [[shape:🚗]]รถ [[shape:<script>]]x [[face:happy]]'].map((p) => f.push(p)).join('') + f.end();
  assert.equal(out, 'นี่คือ ดินสอ รถ x ');
  assert.deepEqual(shapes, ['pencil', '🚗']);
  assert.deepEqual(faces, ['happy']);
  assert.equal(shapeName('Light-Bulb'), 'light-bulb');
  assert.equal(shapeName('a b'), null);
  assert.equal(shapeName('🚀'), '🚀');
  assert.equal(stripFaceTags('ดู [[shape:rocket]]จรวด'), 'ดู จรวด');
});

test('shapes: library words map to emoji; dots fill the drawing, more on its outline', async () => {
  const { glyphFor, samplePoints } = await import('../renderer/ui/shapes.js');
  assert.equal(glyphFor('pencil'), '✏️');
  assert.equal(glyphFor('AI'), 'AI');
  assert.equal(glyphFor('unknownthing'), null);
  assert.equal(glyphFor('🚗'), '🚗');
  // a 20x20 white square in a 40x40 picture
  const w = 40;
  const px = new Uint8ClampedArray(w * w * 4);
  for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) px.set([255, 255, 255, 255], (y * w + x) * 4);
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pts = samplePoints(px, w, w, 4000, rand);
  let edge = 0;
  for (let i = 0; i < 4000; i++) {
    const x = pts[i * 3];
    const y = pts[i * 3 + 1];
    assert.ok(Math.abs(x) <= 0.96 && Math.abs(y) <= 0.96, 'inside the box');
    if (Math.max(Math.abs(x), Math.abs(y)) > 0.85) edge++;
  }
  // the outer ring is ~28% of the area; the outline weighting puts clearly more dots there
  assert.ok(edge / 4000 > 0.35, 'outline gets extra dots: ' + (edge / 4000).toFixed(2));
});

test('shapes: every picture gets a ring and a haze around it', async () => {
  const { shapeTargets, RING_R } = await import('../renderer/ui/shapes.js');
  const w = 40;
  const px = new Uint8ClampedArray(w * w * 4);
  for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) px.set([255, 255, 255, 255], (y * w + x) * 4);
  const n = 5000;
  const t = shapeTargets(px, w, w, n);
  const count = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const k = t[i * 4 + 3];
    count[k]++;
    if (k === 1) assert.ok(Math.abs(Math.hypot(t[i * 4], t[i * 4 + 1]) - RING_R) < 0.02, 'on the ring');
  }
  assert.ok(count[1] > n * 0.1 && count[2] > n * 0.08 && count[0] > n * 0.6, JSON.stringify(count));
  // kinds are mixed over the indices, not in one block
  let firstTenthRing = 0;
  for (let i = 0; i < n / 10; i++) if (t[i * 4 + 3] === 1) firstTenthRing++;
  assert.ok(firstTenthRing < n / 10 * 0.5);
});
