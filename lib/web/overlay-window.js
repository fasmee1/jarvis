'use strict';
// The overlay as an Electron window: transparent, click-through, never focused, always on top.
// It is a separate window laid over Chrome, so nothing is added to the web page.

const { BrowserWindow, screen } = require('electron');

class OverlayWindow {
  /** o.url: the overlay page · o.chipPos?(): 'right' (top-right corner of the screen) or 'center' (top centre) */
  constructor(o) {
    this.o = o;
    this.win = null;
    this.ready = false;
    this.pending = null; // [state, text] to apply once the page has loaded
    this.frame = null; // the frame rectangle inside the window
    this.ptr = null; // JARVIS's own pointer, screen DIPs { x, y } or null
    this.cap = ''; // JARVIS's reply shown at the bottom (lib/web/caption.js)
  }

  alive() {
    return !!this.win && !this.win.isDestroyed();
  }

  _create(bounds) {
    const win = new BrowserWindow({
      ...this._rect(bounds),
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      focusable: false,
      title: 'JARVIS overlay',
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
    });
    this.win = win;
    this.ready = false;
    win.setAlwaysOnTop(true, 'floating');
    win.setIgnoreMouseEvents(true);
    win.setContentProtection(true); // not in screenshots: Claude's own screen captures must not show the frame
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('render-process-gone', () => { try { win.destroy(); } catch { /* gone */ } });
    win.webContents.once('did-finish-load', () => {
      this.ready = true;
      if (this.pending) this._apply(this.pending[0], this.pending[1]);
      else if (this.cap) this._apply('off', '');
    });
    win.on('closed', () => { if (this.win === win) { this.win = null; this.ready = false; } });
    win.loadURL(this.o.url);
  }

  /** The window covers the whole work area of the screen the frame is on; the page draws the frame inside it. */
  _rect(b) {
    const wa = screen.getDisplayNearestPoint({ x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }).workArea;
    const x1 = Math.max(b.left, wa.x);
    const y1 = Math.max(b.top, wa.y);
    const x2 = Math.min(b.left + b.width, wa.x + wa.width);
    const y2 = Math.min(b.top + b.height, wa.y + wa.height);
    this.frame = { x: Math.round(x1 - wa.x), y: Math.round(y1 - wa.y), w: Math.max(40, Math.round(x2 - x1)), h: Math.max(40, Math.round(y2 - y1)) };
    return { x: wa.x, y: wa.y, width: wa.width, height: wa.height };
  }

  _cursorArea() {
    const w = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    return { left: w.x, top: w.y, width: w.width, height: w.height };
  }

  /** Windows can drop the always-on-top flag, and then the frame is "visible" behind the browser: put it back. */
  _keepOnTop() {
    if (!this.win.isAlwaysOnTop()) this.win.setAlwaysOnTop(true, 'floating');
  }

  show(bounds) {
    if (!this.alive()) this._create(bounds);
    else this.win.setBounds(this._rect(bounds));
    if (!this.win.isVisible()) this.win.showInactive();
    this._keepOnTop();
  }

  setBounds(bounds) {
    if (this.alive()) this.win.setBounds(this._rect(bounds));
  }

  setState(state, text) {
    this.pending = [state, text];
    if (this.alive()) this._keepOnTop(); // runs on every poll, so a flag lost while working comes back too
    if (this.alive() && this.ready) this._apply(state, text);
  }

  /** JARVIS's own pointer at a screen point (DIPs), or null to hide it. */
  pointer(p) {
    this.ptr = p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: Math.round(p.x), y: Math.round(p.y) } : null;
    if (this.alive() && this.ready && this.pending) this._apply(this.pending[0], this.pending[1]);
  }

  /** JARVIS's reply text, or '' to remove it. It may outlive the frame, or show without one. */
  caption(text) {
    this.cap = String(text || '');
    if (this.cap) {
      if (!this.alive()) this._create(this._cursorArea());
      if (!this.win.isVisible()) this.win.showInactive();
      this._keepOnTop();
    }
    if (!this.alive()) return;
    if (this.ready) this._apply(...(this.pending || ['off', '']));
    if (!this.cap && !this.pending) this.win.hide();
  }

  _apply(state, text) {
    // the pointer is relative to the window (it covers the work area)
    let ptr = null;
    if (this.ptr) {
      const b = this.win.getBounds();
      ptr = { x: this.ptr.x - b.x, y: this.ptr.y - b.y };
    }
    // every value is JSON-encoded; the text comes from lib/web/overlay.js, never from page content
    this.win.webContents.executeJavaScript(`window.__overlay(${JSON.stringify(String(state))}, ${JSON.stringify(String(text || ''))}, ${JSON.stringify({ frame: this.frame, chip: this.o.chipPos ? this.o.chipPos() : 'right', ptr, caption: this.cap })})`).catch(() => {});
  }

  hide() {
    this.pending = null;
    this.ptr = null;
    if (!this.alive()) return;
    if (!this.cap) this.win.hide();
    else if (this.ready) this._apply('off', '');
  }

  destroy() {
    if (this.alive()) this.win.destroy();
  }
}

module.exports = { OverlayWindow };
