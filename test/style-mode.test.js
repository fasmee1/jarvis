'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

function setup({ stored = {}, osReduce = false } = {}) {
  const store = { ...stored };
  global.document = { documentElement: { dataset: {} } };
  global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  global.matchMedia = () => ({ matches: osReduce, addEventListener() {} });
  return store;
}

test('style mode: defaults, persistence and validation', async () => {
  const store = setup();
  const m = await import(`../renderer/ui/style-mode.js?a=${Math.random()}`);
  assert.equal(m.getStyle(), 'hud');
  assert.equal(m.getMotion(), 'auto');
  m.setStyle('calm');
  assert.equal(document.documentElement.dataset.style, 'calm');
  assert.equal(store['jarvis.style'], 'calm');
  m.setStyle('neon'); // unknown values are ignored
  assert.equal(m.getStyle(), 'calm');
  m.setMotion('bogus');
  assert.equal(m.getMotion(), 'auto');
});

test('style mode: motion preference overrides the OS setting', async () => {
  setup({ osReduce: true });
  const m = await import(`../renderer/ui/style-mode.js?b=${Math.random()}`);
  assert.equal(m.motionReduced(), true); // auto follows the OS
  m.setMotion('full');
  assert.equal(m.motionReduced(), false);
  m.setMotion('reduced');
  assert.equal(m.motionReduced(), true);
});

test('style mode: subscribers get the current state at once and on change', async () => {
  setup();
  const m = await import(`../renderer/ui/style-mode.js?c=${Math.random()}`);
  const seen = [];
  const off = m.onStyleChange((s) => seen.push(`${s.style}/${s.reduced}`));
  m.setStyle('calm');
  m.setMotion('reduced');
  off();
  m.setStyle('hud');
  assert.deepEqual(seen, ['hud/false', 'calm/false', 'calm/true']);
});

test('style mode: balanced motion keeps the background still unless thinking', async () => {
  setup({ osReduce: true });
  const m = await import(`../renderer/ui/style-mode.js?d=${Math.random()}`);
  const { boardMotion } = await import('../renderer/ui/design-state.js');
  m.setMotion('balanced');
  assert.equal(m.motionBalanced(), true);
  assert.equal(m.motionReduced(), false);
  for (const s of ['IDLE', 'LISTENING', 'SPEAKING', 'ERROR']) assert.equal(boardMotion(true, s).live, 0, s);
  for (const s of ['THINKING', 'PROCESSING']) assert.deepEqual(boardMotion(true, s), { live: 1, light: 0.5 }, s);
  assert.deepEqual(boardMotion(false, 'IDLE'), { live: 1, light: 1 });
  assert.deepEqual(boardMotion(true, 'IDLE', false), { live: 1, light: 1 }); // boot intro plays in full
});

test('style mode: the lighter drawing applies to balanced motion only', async () => {
  const { designFrameStep, balancedQuality } = await import('../renderer/ui/design-state.js');
  for (const s of ['IDLE', 'LISTENING', 'THINKING', 'SPEAKING', 'PROCESSING', 'ERROR']) assert.equal(designFrameStep(false, s), 0, s);
  assert.equal(designFrameStep(true, 'IDLE'), 1000 / 30);
  for (const s of ['LISTENING', 'THINKING', 'SPEAKING', 'PROCESSING']) assert.equal(designFrameStep(true, s), 1000 / 60, s);
  assert.equal(designFrameStep(true, 'IDLE', false), 0); // boot intro plays in full
  assert.equal(designFrameStep(true, 'IDLE', true, true), 1000 / 60); // the orb is moving (chat popup)
  const high = { name: 'high', maxPixelRatio: 1.5, msaa: 4, bloomScale: 1 };
  assert.equal(balancedQuality(high, false), high);
  assert.deepEqual(balancedQuality(high, true), { ...high, msaa: 0, glow: false, chroma: 0, grain: 0, exposure: 1.4 });
});

test('style mode: the design stops behind a full-screen page in balanced motion only', async () => {
  const { designHidden } = await import('../renderer/ui/design-state.js');
  assert.equal(designHidden(true, true), true);
  assert.equal(designHidden(true, false), false);
  assert.equal(designHidden(false, true), false);
  assert.equal(designHidden(true, true, false), false); // never freeze the boot intro
});

test('style mode: the board is softened in balanced motion only', async () => {
  const { boardBlur } = await import('../renderer/ui/design-state.js');
  assert.equal(boardBlur(true), 1);
  assert.equal(boardBlur(false), 0);
  assert.equal(boardBlur(true, false), 0); // boot intro stays sharp
});

test('style mode: the 30 fps setting limits full and balanced motion, a moving orb keeps 60', async () => {
  const { designFrameStep } = await import('../renderer/ui/design-state.js');
  for (const balanced of [true, false]) {
    for (const s of ['IDLE', 'LISTENING', 'THINKING', 'SPEAKING']) assert.equal(designFrameStep(balanced, s, true, false, 30), 1000 / 30, s);
    assert.equal(designFrameStep(balanced, 'IDLE', true, true, 30), 1000 / 60);
    assert.equal(designFrameStep(balanced, 'IDLE', false, false, 30), 0); // boot intro plays in full
  }
  assert.equal(designFrameStep(false, 'THINKING', true, false, 60), 0);
});
