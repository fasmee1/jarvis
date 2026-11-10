'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { OverlayController, overlayText } = require('../lib/web/overlay');
const { speedProfile, LEVELS, DEFAULT_LEVEL } = require('../lib/web/speed');
const { PageReader } = require('../lib/web/page-reader');
const { defaults, sanitize } = require('../lib/settings');

/** A manual clock: timers only fire when the test advances time. */
function clock() {
  let now = 0;
  let id = 0;
  const timers = new Map();
  return {
    timers: {
      setTimeout: (fn, ms) => { timers.set(++id, { fn, at: now + ms, every: 0 }); return id; },
      clearTimeout: (i) => { timers.delete(i); },
      setInterval: (fn, ms) => { timers.set(++id, { fn, at: now + ms, every: ms }); return id; },
      clearInterval: (i) => { timers.delete(i); },
    },
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        const [i, t] = due;
        now = t.at;
        if (t.every) t.at += t.every; else timers.delete(i);
        t.fn();
        await new Promise((r) => setImmediate(r));
      }
      now = end;
    },
    count: () => timers.size,
  };
}

function setup(bounds = { left: 10, top: 20, width: 800, height: 600, state: 'normal' }, enabled = true) {
  const c = clock();
  const calls = [];
  const view = {
    show: (b) => calls.push(['show', b.left, b.top, b.width, b.height]),
    setBounds: (b) => calls.push(['bounds', b.left, b.top, b.width, b.height]),
    setState: (s, t) => calls.push(['state', s, t]),
    hide: () => calls.push(['hide']),
  };
  const ref = { bounds };
  const ctl = new OverlayController({ view, getBounds: async () => ref.bounds, enabled: () => enabled, idleMs: 1000, doneMs: 300, pollMs: 100, timers: c.timers });
  return { c, calls, ref, ctl };
}

test('overlay: a web action shows the blue frame over the Chrome window, and it goes away by itself', async () => {
  const { c, calls, ctl } = setup();
  await ctl.begin('กำลังกรอกข้อมูล');
  assert.deepStrictEqual(calls[0], ['show', 10, 20, 800, 600]);
  assert.deepStrictEqual(calls[1], ['state', 'work', 'กำลังกรอกข้อมูล']);
  await c.advance(1000); // idle: the task is over
  assert.strictEqual(ctl.state, 'done');
  assert.deepStrictEqual(calls.at(-1), ['state', 'done', 'เสร็จแล้ว']);
  await c.advance(300);
  assert.strictEqual(ctl.state, 'off');
  assert.deepStrictEqual(calls.at(-1), ['hide']);
  assert.strictEqual(c.count(), 0); // no timer is left running
});

test('overlay: touch() keeps the frame up while actions keep coming', async () => {
  const { c, ctl } = setup();
  await ctl.begin('กำลังเปิดเว็บ');
  await c.advance(800);
  ctl.touch();
  await c.advance(800);
  assert.strictEqual(ctl.state, 'work');
  await c.advance(300);
  assert.strictEqual(ctl.state, 'done');
});

test('overlay: waiting for the user is amber and has no idle timeout; the next action turns it blue again', async () => {
  const { c, calls, ctl } = setup();
  await ctl.begin('กำลังกดปุ่ม');
  await ctl.waiting('รอคุณอนุมัติ');
  assert.deepStrictEqual(calls.at(-1), ['state', 'wait', 'รอคุณอนุมัติ']);
  await c.advance(60000);
  assert.strictEqual(ctl.state, 'wait');
  await ctl.begin('กำลังอ่านหน้านี้');
  assert.strictEqual(ctl.state, 'work');
});

test('overlay: follows the Chrome window when it moves, hides while it is minimized', async () => {
  const { c, calls, ref, ctl } = setup();
  await ctl.begin('x');
  ref.bounds = { left: 50, top: 60, width: 700, height: 500, state: 'normal' };
  await c.advance(100);
  assert.ok(calls.some((x) => x[0] === 'bounds' && x[1] === 50 && x[3] === 700));
  ref.bounds = { left: 50, top: 60, width: 700, height: 500, state: 'minimized' };
  await c.advance(100);
  assert.deepStrictEqual(calls.at(-1), ['hide']);
  ref.bounds = { left: 5, top: 5, width: 900, height: 700, state: 'normal' };
  await c.advance(100);
  assert.deepStrictEqual(calls.filter((x) => x[0] === 'show').at(-1), ['show', 5, 5, 900, 700]);
  ref.bounds = null; // Chrome is gone
  await c.advance(100);
  assert.deepStrictEqual(calls.at(-1), ['hide']);
});

test('overlay: off in settings means nothing is shown; the label never carries page content', async () => {
  const { calls, ctl } = setup(undefined, false);
  await ctl.begin('x');
  assert.deepStrictEqual(calls, []);
  assert.strictEqual(overlayText({ op: 'do', action: 'type', text: 'รหัสลับ', ref: 'p3' }), 'กำลังกรอกข้อมูล');
  assert.strictEqual(overlayText({ op: 'open', url: 'https://x.com/?token=1' }), 'กำลังเปิดเว็บ');
  assert.ok(!overlayText({ op: 'do', action: 'click', ref: 'p9' }).includes('p9'));
  assert.strictEqual(overlayText({ op: 'login' }), 'รอคุณเข้าสู่ระบบ');
});

test('speed: five steps, faster each time; a bad value gives the default', () => {
  assert.strictEqual(LEVELS.length, 5);
  for (let i = 1; i < 5; i++) {
    const a = LEVELS[i - 1];
    const b = LEVELS[i];
    assert.ok(b.factor < a.factor && b.keyGapMs < a.keyGapMs && b.observeQuiet < a.observeQuiet && b.scrollMs < a.scrollMs && b.pollFactor < a.pollFactor);
  }
  assert.strictEqual(speedProfile(undefined).level, DEFAULT_LEVEL);
  assert.strictEqual(speedProfile(9).level, DEFAULT_LEVEL);
  assert.strictEqual(speedProfile('4').level, 4);
  assert.strictEqual(speedProfile(5).keySteps, 1); // fastest: the whole text at once
});

test('speed: typing while watched takes about the same time as the step says', async () => {
  const typed = [];
  const b = { insertText: async (_id, t) => { typed.push(t); return true; } };
  const text = 'สวัสดีครับ ขอนัดประชุมวันพุธ';
  const timeFor = async (level) => {
    typed.length = 0;
    const r = new PageReader({ browser: b, send: () => {}, show: true, speed: () => level });
    const t0 = Date.now();
    await r._keys({ id: 't' }, text);
    assert.strictEqual(typed.join(''), text); // nothing lost at any speed
    return { ms: Date.now() - t0, chunks: typed.length };
  };
  const slow = await timeFor(1);
  const fast = await timeFor(5);
  assert.strictEqual(fast.chunks, 1);
  assert.ok(fast.ms < slow.ms);
});

test('settings: webSpeed 1-5 and webOverlay have defaults and are validated', () => {
  const d = defaults();
  assert.strictEqual(d.webSpeed, 3);
  assert.strictEqual(d.webOverlay, true);
  assert.strictEqual(sanitize({ webSpeed: 5 }).ok, true);
  assert.strictEqual(sanitize({ webSpeed: 9 }).ok, false);
  assert.strictEqual(sanitize({ webSpeed: 0 }).ok, false);
  assert.strictEqual(sanitize({ webOverlay: 'yes' }).ok, false);
});

test('framedWebCall: only work in real Chrome is framed (the embedded viewer and other tools are not)', async () => {
  const { framedWebCall } = require('../lib/web/overlay');
  const seen = [];
  const overlay = { begin: (t) => seen.push(['begin', t]), waiting: (t) => seen.push(['wait', t]), touch: () => seen.push(['touch']) };
  let inChrome = false;
  let result = { ok: true };
  const router = { usingChrome: () => inChrome, handle: async () => result };
  const call = framedWebCall(router, () => overlay);
  await call({ op: 'open', url: 'https://a.com/' }); // embedded viewer
  await call({ op: 'look' });
  assert.deepStrictEqual(seen, []);
  await call({ op: 'open', url: 'https://a.com/', chrome: true });
  assert.deepStrictEqual(seen.splice(0), [['begin', 'กำลังเปิดเว็บ'], ['touch']]);
  inChrome = true; // after web_open chrome:true the router stays on Chrome
  await call({ op: 'do', action: 'click', ref: 'p1' });
  assert.deepStrictEqual(seen.splice(0), [['begin', 'กำลังกดปุ่ม'], ['touch']]);
  result = { ok: true, needLogin: true };
  await call({ op: 'look' });
  assert.deepStrictEqual(seen.splice(0), [['begin', 'กำลังอ่านหน้านี้'], ['wait', 'รอคุณเข้าสู่ระบบ']]);
  await call({ op: 'login' });
  assert.deepStrictEqual(seen.splice(0), [['wait', 'รอคุณเข้าสู่ระบบ']]);
  const none = framedWebCall(router, () => null); // overlay not created yet: the call still works
  assert.deepStrictEqual(await none({ op: 'look' }), result);
});

test('desktop control: PowerShell mouse / keyboard calls and Chrome-extension tools frame the screen until the turn ends', async () => {
  const { desktopControlText, trackDesktopControl } = require('../lib/web/overlay');
  assert.strictEqual(desktopControlText('PowerShell', { command: 'Add-Type ... SetCursorPos(10,20)' }), 'กำลังควบคุมหน้าจอ');
  assert.strictEqual(desktopControlText('PowerShell', { command: 'Get-Process chrome | Where-Object { $_.MainWindowTitle }' }), 'กำลังควบคุมหน้าจอ');
  assert.strictEqual(desktopControlText('mcp__claude-in-chrome__navigate', {}), 'กำลังควบคุม Chrome');
  assert.strictEqual(desktopControlText('PowerShell', { command: 'npm test' }), ''); // ordinary commands do not frame anything
  assert.strictEqual(desktopControlText('Read', { file_path: 'a' }), '');

  const { c, calls, ctl } = setup();
  const sources = [];
  const real = ctl.o.getBounds;
  ctl.o.getBounds = async (s) => { sources.push(s); return real(s); };
  trackDesktopControl(ctl, 'activity', { kind: 'tool-use', name: 'Read', input: {} });
  assert.strictEqual(ctl.state, 'off');
  trackDesktopControl(ctl, 'activity', { kind: 'tool-use', name: 'PowerShell', input: { command: '[W]::SetCursorPos(1,1)' } });
  await new Promise((r) => setImmediate(r)); // let the first bounds read finish
  assert.strictEqual(ctl.state, 'work');
  assert.strictEqual(ctl.source, 'desktop');
  assert.ok(sources.includes('desktop'));
  assert.deepStrictEqual(calls[0].slice(0, 1), ['show']);
  await c.advance(5000); // a long think between calls does not drop the frame
  assert.strictEqual(ctl.state, 'work');
  trackDesktopControl(ctl, 'state', { state: 'AWAITING_APPROVAL' });
  assert.strictEqual(ctl.state, 'wait');
  trackDesktopControl(ctl, 'state', { state: 'THINKING' });
  assert.strictEqual(ctl.state, 'work');
  trackDesktopControl(ctl, 'state', { state: 'STANDBY' }); // the turn is over
  assert.strictEqual(ctl.state, 'done');
  await c.advance(300);
  assert.strictEqual(ctl.state, 'off');
  trackDesktopControl(null, 'state', { state: 'STANDBY' }); // no overlay yet: nothing breaks
});

test('overlay: onStart fires once when the frame goes up, onStop once when it comes down', async () => {
  const c = clock();
  const events = [];
  const view = { show() {}, setBounds() {}, setState() {}, hide: () => events.push('hide') };
  const ctl = new OverlayController({
    view, getBounds: async () => ({ left: 0, top: 0, width: 800, height: 600, state: 'normal' }), idleMs: 1000, doneMs: 300, pollMs: 100, timers: c.timers,
    onStart: () => events.push('start'), onStop: () => events.push('stop'),
  });
  await ctl.begin('a');
  await ctl.begin('b'); // already up: no second start
  await ctl.waiting('c');
  await ctl.resume('d');
  assert.deepStrictEqual(events, ['start']);
  await c.advance(1000);
  await c.advance(300);
  assert.deepStrictEqual(events, ['start', 'hide', 'stop']);
  ctl.stop(); // already off: no second stop
  assert.deepStrictEqual(events.filter((e) => e === 'stop').length, 1);
  await ctl.begin('e'); // a new run starts again
  assert.deepStrictEqual(events.filter((e) => e === 'start').length, 2);
  ctl.stop();
});
