'use strict';
// The orb gliding to the screen corner and back (lib/orb/orb-window.js park / unpark), with Electron faked.
const test = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');

const DISPLAY = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1032 } };
const fakeElectron = {
  BrowserWindow: class {},
  Menu: { buildFromTemplate: () => ({ popup() {} }) },
  screen: {
    getAllDisplays: () => [DISPLAY],
    getPrimaryDisplay: () => DISPLAY,
    getDisplayNearestPoint: () => DISPLAY,
    getCursorScreenPoint: () => ({ x: 0, y: 0 }),
  },
};
const realLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === 'electron' ? fakeElectron : realLoad.call(this, request, ...rest);
};
const { OrbWindow } = require('../lib/orb/orb-window');
Module._load = realLoad;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function make(orbPos = { x: 600, y: 300, displayId: 1 }) {
  const saved = [];
  const sent = [];
  const boundsLog = [];
  const settings = {
    get: () => ({ orbEnabled: true, orbSize: 'M', orbPos, orbOnTopFullscreen: false, orbAutoFade: false }),
    update: (p) => saved.push(p),
  };
  const orb = new OrbWindow({ settings, preload: '', url: '', command() {}, openMain() {}, quit() {} });
  orb.win = {
    isDestroyed: () => false,
    isVisible: () => true,
    setBounds: (b) => boundsLog.push(b),
    webContents: { send: (ch, p) => sent.push([ch, p]) },
    setFocusable() {},
    isFocused: () => false,
    blur() {},
    focus() {},
    setIgnoreMouseEvents() {},
  };
  orb.ready = true;
  orb._place();
  return { orb, saved, sent, boundsLog };
}

test('orb park: glides to the bottom-right corner and back, and never saves the temporary spot', async () => {
  const { orb, saved } = make();
  const home = { ...orb.pos };
  assert.ok(orb.park(DISPLAY.workArea));
  await wait(700);
  assert.deepStrictEqual(orb.pos, { x: 1920 - 24 - orb.size, y: 1032 - 24 - orb.size });
  orb.unpark();
  await wait(700);
  assert.deepStrictEqual(orb.pos, home);
  assert.strictEqual(orb.parked, null);
  assert.deepStrictEqual(saved, []); // the position the user chose is still the saved one
});

test('orb park: an open reply bubble keeps its window while the orb glides (it is not cut back to the circle)', async () => {
  const { orb, sent, boundsLog } = make();
  orb.setPanel({ w: 320, h: 140 }); // the reply bubble is open
  const panelBounds = boundsLog.at(-1);
  assert.ok(panelBounds.width > orb.size + 56, 'the window is wider than the orb alone');
  boundsLog.length = 0;
  sent.length = 0;
  orb.park(DISPLAY.workArea);
  await wait(700);
  assert.ok(boundsLog.length > 5);
  const circle = orb.size + 56; // the orb-only window
  assert.ok(boundsLog.every((b) => b.width > circle), 'every step still has room for the bubble');
  assert.ok(sent.some(([ch]) => ch === 'orb:layout'), 'the page is told the new layout while it glides');
  assert.ok(orb.panel, 'the bubble was not closed by the move');
  orb.unpark();
  await wait(700);
  assert.ok(orb.panel);
  assert.ok(boundsLog.at(-1).width > circle);
});

test('orb park: dragging the orb during a park keeps it where the user drops it; the orb off in settings is not used', () => {
  const { orb } = make();
  orb.park(DISPLAY.workArea);
  orb.dragStart();
  assert.strictEqual(orb.parked, null);
  const off = make();
  off.orb.settings.orbEnabled = false;
  off.orb.o.settings.get = () => ({ orbEnabled: false, orbSize: 'M', orbPos: null });
  assert.strictEqual(off.orb.park(DISPLAY.workArea), false);
});
