'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');

// a stand-in for Electron: just the window calls the overlay makes
class FakeWindow {
  constructor() {
    this.top = false;
    this.visible = false;
    this.webContents = { on() {}, once() {}, setWindowOpenHandler() {}, executeJavaScript: async () => true };
  }
  isDestroyed() { return false; }
  isVisible() { return this.visible; }
  showInactive() { this.visible = true; }
  hide() { this.visible = false; }
  isAlwaysOnTop() { return this.top; }
  setAlwaysOnTop(on) { this.top = on; }
  setIgnoreMouseEvents() {}
  setContentProtection() {}
  setBounds() {}
  on() {}
  loadURL() {}
}
const display = { workArea: { x: 0, y: 0, width: 1872, height: 1080 } };
const electron = { BrowserWindow: FakeWindow, screen: { getDisplayNearestPoint: () => display, getCursorScreenPoint: () => ({ x: 5, y: 5 }) } };
const load = Module._load;
Module._load = function (id, ...rest) { return id === 'electron' ? electron : load.call(this, id, ...rest); };
const { OverlayWindow } = require('../lib/web/overlay-window');
Module._load = load;

const B = { left: 0, top: 0, width: 1872, height: 1080 };

test('overlay window: a lost always-on-top flag comes back when the frame is shown again', () => {
  const v = new OverlayWindow({ url: 'x' });
  v.show(B);
  v.hide();
  v.win.top = false; // Windows dropped it
  v.show(B);
  assert.strictEqual(v.win.visible, true);
  assert.strictEqual(v.win.top, true);
});

test('overlay window: a flag lost while working comes back on the next state update', () => {
  const v = new OverlayWindow({ url: 'x' });
  v.show(B);
  v.win.top = false;
  v.setState('work', 'กำลังทำงาน');
  assert.strictEqual(v.win.top, true);
});

test('overlay window: the reply caption is raised too', () => {
  const v = new OverlayWindow({ url: 'x' });
  v.show(B);
  v.win.top = false;
  v.caption('สวัสดี');
  assert.strictEqual(v.win.top, true);
});
