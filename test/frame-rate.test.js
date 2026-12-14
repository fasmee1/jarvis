const test = require('node:test');
const assert = require('node:assert');

const load = () => import('../renderer/ui/frame-rate.js');

// count redraws over one second of display frames
function fps(mod, hz, step) {
  let due = 0, n = 0;
  for (let i = 1; i <= hz; i++) {
    const next = mod.nextDue((i * 1000) / hz, due, step);
    if (next != null) { due = next; n++; }
  }
  return n;
}

test('frame rate per quality and state', async () => {
  const m = await load();
  assert.strictEqual(m.frameStep('high', 'STANDBY', false), 0);
  assert.strictEqual(m.frameStep('low', 'SPEAKING', true), 1000 / 30);
  assert.strictEqual(m.frameStep('balanced', 'STANDBY', false), 1000 / 30);
  assert.strictEqual(m.frameStep('balanced', 'STANDBY', true), 1000 / 60);
  assert.strictEqual(m.frameStep('balanced', 'THINKING', false), 1000 / 60);
  assert.strictEqual(m.normQuality('balanced'), 'balanced');
  assert.strictEqual(m.normQuality('x'), 'high');
});

test('the rate holds on fast monitors', async () => {
  const m = await load();
  for (const hz of [60, 144, 165]) {
    assert.ok(Math.abs(fps(m, hz, 1000 / 30) - 30) <= 1, `30 fps at ${hz} Hz`);
    assert.ok(Math.abs(fps(m, hz, 1000 / 60) - 60) <= 1, `60 fps at ${hz} Hz`);
    assert.strictEqual(fps(m, hz, 0), hz);
  }
});
