'use strict';
const test = require('node:test');
const assert = require('node:assert');

test('orbLoop: the ring starts small, pops open on the next frame, then settles (as in the clip)', async () => {
  const { orbLoop, LOOP_FPS } = await import('../renderer/ui/orb-loop.js');
  const f = (n) => orbLoop(n / LOOP_FPS);
  assert.ok(f(0).ring < 0.82, 'frame 0 is the small ring');
  assert.ok(f(1).ring > 1.0, 'frame 1 has popped open');
  assert.ok(f(1).ring > f(31).ring + 0.15, 'it then shrinks back by about frame 31');
});

test('orbLoop: wraps every LOOP_SECONDS and keeps every curve in range', async () => {
  const { orbLoop, LOOP_SECONDS, LOOP_FRAMES } = await import('../renderer/ui/orb-loop.js');
  assert.ok(Math.abs(LOOP_SECONDS - LOOP_FRAMES / 30) < 1e-9);
  for (let i = 0; i < 2000; i++) {
    const t = i * 0.0173;
    const a = orbLoop(t);
    const b = orbLoop(t + LOOP_SECONDS);
    for (const k of ['ring', 'tick', 'data', 'far']) {
      assert.ok(Number.isFinite(a[k]), `${k} finite at ${t}`);
      assert.ok(Math.abs(a[k] - b[k]) < 1e-9, `${k} repeats after one loop`);
    }
    for (const k of ['tick', 'data', 'far']) assert.ok(a[k] >= 0 && a[k] <= 1, `${k} in 0..1`);
    assert.ok(a.ring > 0.7 && a.ring < 1.2, 'ring size stays near its average');
  }
});

test('orbLoop: negative or broken time never breaks the lookup', async () => {
  const { orbLoop } = await import('../renderer/ui/orb-loop.js');
  for (const t of [-5.3, -0.0001, NaN, Infinity, undefined]) {
    const a = orbLoop(t);
    for (const k of ['ring', 'tick', 'data', 'far']) assert.ok(Number.isFinite(a[k]), `${k} for ${t}`);
  }
});

test('orbLoop: the ring size averages to 1, so idle keeps the original layout on average', async () => {
  const { orbLoop, LOOP_FRAMES, LOOP_FPS } = await import('../renderer/ui/orb-loop.js');
  let sum = 0;
  for (let i = 0; i < LOOP_FRAMES; i++) sum += orbLoop(i / LOOP_FPS).ring;
  assert.ok(Math.abs(sum / LOOP_FRAMES - 1) < 0.005);
});

test('markerAngle: idle steps 45° a beat; listening hops between the four corners; speaking stands still', async () => {
  const { markerAngle } = await import('../renderer/ui/orb-loop.js');
  const eighth = Math.PI / 4;
  const mod = (a, m) => ((a % m) + m) % m;
  const near = (a, b) => Math.abs(mod(a - b + Math.PI, 2 * Math.PI) - Math.PI) < 1e-9;
  // idle: halfway through beat n the step is done (it takes the first 22 %), so the angle is (n + 1) × 45°
  for (let n = 0; n < 16; n++) assert.ok(near(markerAngle(n + 0.5, 0, 0), (n + 1) * eighth), `idle beat ${n}`);
  // listening: at rest every needle set sits on a corner (45° + k·90°), one 90° step per beat
  const corners = [];
  for (let n = 0; n < 8; n++) {
    const a = markerAngle(n + 0.5, 1, 0);
    assert.ok(near(mod(a - eighth, Math.PI / 2), 0) || near(mod(a - eighth, Math.PI / 2), Math.PI / 2), `corner at beat ${n}`);
    corners.push(mod(a, 2 * Math.PI));
  }
  assert.ok(near(corners[0], corners[4]), 'four beats make one round');
  assert.ok(!near(corners[0], corners[1]), 'each beat moves on to the next corner');
  // speaking: no matter the beat, they stay on the same corner
  for (let b = 0; b < 12; b += 0.37) assert.ok(near(markerAngle(b, 1, 1), eighth), `held at ${b}`);
  assert.ok(Number.isFinite(markerAngle(NaN, 1, 0.5)));
});
