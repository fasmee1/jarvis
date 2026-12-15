'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { PcAgent, parseKeys } = require('../lib/pc/agent');
const G = require('../lib/orb/geometry');

/** A fake desktop: 1920x1080 screen, screenshots 1280x720, records every call. */
function fakeDriver() {
  const d = { calls: [], cursor: { x: 500, y: 500 } };
  d.call = async (req) => {
    d.calls.push(req);
    if (req.op === 'shot') return { ok: true, image: 'AAAA', w: 1280, h: 720, left: 0, top: 0, width: 1920, height: 1080, cx: d.cursor.x, cy: d.cursor.y };
    if (req.op === 'cursor') return { ok: true, x: d.cursor.x, y: d.cursor.y };
    if (req.x !== undefined) d.cursor = { x: req.x2 ?? req.x, y: req.y2 ?? req.y };
    return { ok: true, cx: d.cursor.x, cy: d.cursor.y };
  };
  return d;
}

test('pc keys: names and combinations become key codes; lock / security keys are refused', () => {
  assert.deepStrictEqual(parseKeys('ctrl+c'), [0x11, 0x43]);
  assert.deepStrictEqual(parseKeys('Alt+F4'), [0x12, 0x73]);
  assert.deepStrictEqual(parseKeys('enter'), [0x0d]);
  assert.deepStrictEqual(parseKeys('win+d'), [0x5b, 0x44]);
  assert.strictEqual(parseKeys('ctrl+banana'), null);
  assert.strictEqual(parseKeys(''), null);
  assert.deepStrictEqual(parseKeys('ctrl+alt+delete'), { blocked: true });
  assert.deepStrictEqual(parseKeys('win+l'), { blocked: true });
});

test('pc agent: looks first, maps screenshot points to the screen, sends a screenshot back after acting', async () => {
  const d = fakeDriver();
  let started = 0;
  let stopped = 0;
  const a = new PcAgent({ driver: d, settle: 0, onStart: () => started++, onStop: () => stopped++ });
  const no = await a.call({ op: 'do', action: 'click', x: 10, y: 10 });
  assert.strictEqual(no.ok, false, 'must look first');
  const look = await a.call({ op: 'look' });
  assert.strictEqual(look.ok, true);
  assert.strictEqual(look.image, 'AAAA');
  assert.strictEqual(started, 1, 'the JARVIS window steps aside');
  const r = await a.call({ op: 'do', action: 'double_click', x: 640, y: 360 });
  assert.strictEqual(r.ok, true);
  assert.ok(r.image, 'a fresh screenshot comes back');
  const click = d.calls.find((c) => c.op === 'click');
  assert.deepStrictEqual([click.x, click.y, click.count, click.button], [960, 540, 2, 'left']);
  // off-screen points are clamped
  await a.call({ op: 'do', action: 'move', x: 99999, y: -5 });
  const mv = d.calls.filter((c) => c.op === 'move').pop();
  assert.deepStrictEqual([mv.x, mv.y], [1919, 0]);
  const t = await a.call({ op: 'do', action: 'type', text: 'สวัสดี' });
  assert.strictEqual(t.ok, true);
  assert.strictEqual(d.calls.find((c) => c.op === 'type').text, 'สวัสดี');
  const k = await a.call({ op: 'do', action: 'key', key: 'ctrl+alt+delete' });
  assert.strictEqual(k.ok, false);
  assert.strictEqual(d.calls.some((c) => c.op === 'keys'), false, 'a blocked key is never sent');
  await a.call({ op: 'done' });
  assert.strictEqual(stopped, 1, 'JARVIS comes back');
});

test('pc agent: the frame is asked for on look and on keyboard-only actions', async () => {
  let steps = 0;
  const a = new PcAgent({ driver: fakeDriver(), settle: 0, onStep: () => steps++ });
  await a.call({ op: 'look' });
  await a.call({ op: 'do', action: 'key', key: 'enter' });
  await a.call({ op: 'do', action: 'type', text: 'a' });
  assert.strictEqual(steps, 3);
});

test('pc agent: the user moving the mouse stops control for the rest of the task', async () => {
  const d = fakeDriver();
  let stopped = 0;
  const a = new PcAgent({ driver: d, settle: 0, onStop: () => stopped++ });
  await a.call({ op: 'look' });
  await a.call({ op: 'do', action: 'click', x: 100, y: 100 });
  d.cursor = { x: d.cursor.x + 300, y: d.cursor.y }; // the user grabs the mouse
  const r = await a.call({ op: 'do', action: 'click', x: 200, y: 200 });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.stopped, true);
  assert.strictEqual(stopped, 1);
  const clicks = d.calls.filter((c) => c.op === 'click').length;
  const again = await a.call({ op: 'look' });
  assert.strictEqual(again.ok, false, 'stays stopped');
  assert.strictEqual(d.calls.filter((c) => c.op === 'click').length, clicks, 'nothing more was clicked');
});

test('pc agent, own pointer: the user moving the mouse does not stop it, the mouse is given back, halt() stops it', async () => {
  const d = fakeDriver();
  const acts = [];
  let stopped = 0;
  const a = new PcAgent({ driver: d, settle: 0, ownPointer: () => true, onAct: (p) => acts.push(p), onStop: () => stopped++ });
  await a.call({ op: 'look' });
  d.cursor = { x: 1500, y: 900 }; // the user keeps using their mouse
  const r = await a.call({ op: 'do', action: 'click', x: 640, y: 360 });
  assert.strictEqual(r.ok, true);
  const click = d.calls.find((c) => c.op === 'click');
  assert.deepStrictEqual([click.x, click.y, click.restore], [960, 540, true], 'clicks at the point and restores the mouse');
  assert.deepStrictEqual(acts.map((p) => [p.x, p.y, p.action]), [[960, 540, 'click']], 'the JARVIS pointer is drawn there');
  assert.strictEqual(d.calls.some((c) => c.op === 'cursor'), false, 'no takeover check');
  d.cursor = { x: 10, y: 10 };
  assert.strictEqual((await a.call({ op: 'do', action: 'scroll', direction: 'down' })).ok, true);
  assert.strictEqual(d.calls.find((c) => c.op === 'scroll').restore, true);

  a.halt();
  assert.strictEqual(stopped, 1);
  const after = await a.call({ op: 'do', action: 'click', x: 1, y: 1 });
  assert.strictEqual(after.stopped, true);
  assert.match(after.error, /กดปุ่มสั่งหยุด/);
  assert.strictEqual(d.calls.filter((c) => c.op === 'click').length, 1, 'nothing more was clicked');
});

test('orb parks bottom-left for computer control', () => {
  const wa = { x: 0, y: 0, width: 1920, height: 1040 };
  const left = G.defaultPos(wa, 120, 'left');
  const right = G.defaultPos(wa, 120);
  assert.strictEqual(left.x, G.EDGE);
  assert.strictEqual(left.y, right.y);
  assert.ok(right.x > 1700);
});

test('core: pc_do needs a plan approved this turn; look without a plan is refused too', async () => {
  const { JarvisCore } = require('../lib/jarvis-core');
  const calls = [];
  const core = Object.create(JarvisCore.prototype);
  Object.assign(core, {
    pcTools: async (req) => { calls.push(req.op); return { ok: true }; },
    pcPlan: null,
    turnNo: 3,
    isPlan: () => false,
    audit: { write() {} },
    session: null,
  });
  const r1 = await core._onPcRequest({ op: 'do', action: 'click' });
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.needPlan, true);
  core.pcPlan = { turn: 2, acts: 0 }; // last turn's plan does not count
  assert.strictEqual((await core._onPcRequest({ op: 'look' })).ok, false);
  core.pcPlan = { turn: 3, acts: 0 };
  assert.strictEqual((await core._onPcRequest({ op: 'do', action: 'click' })).ok, true);
  assert.strictEqual(core.pcPlan.acts, 1);
  assert.strictEqual((await core._onPcRequest({ op: 'done' })).ok, true);
  core.isPlan = () => true;
  assert.strictEqual((await core._onPcRequest({ op: 'do', action: 'click' })).ok, false, 'never in plan mode');
  assert.deepStrictEqual(calls, ['do', 'done']);
});

test('binary rain: 12 dots per digit, both digits use the same dots, columns fill the screen', async () => {
  const { rainTargets } = await import('../renderer/ui/particle-core.js');
  const { a, b, cols, slots } = rainTargets(50000, () => 0.5);
  assert.ok(cols >= 40 && cols <= 140, 'columns ' + cols);
  assert.ok(slots * cols * 12 >= 50000 - 12, 'every dot has a cell');
  for (let i = 0; i < 50000; i += 997) {
    assert.ok(a[i * 4] >= 0 && a[i * 4] < cols);
    for (let k = 0; k < 4; k++) assert.ok(b[i * 4 + k] >= 0 && b[i * 4 + k] <= 4);
  }
});
