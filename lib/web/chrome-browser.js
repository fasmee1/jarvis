'use strict';
// Real Chrome for web tasks that need an account (Google refuses sign-in in embedded browsers).
// It offers the parts of WebBrowser that PageReader and WebAgent use, so one set of rules covers both.
//
//   • a separate profile: the user's own Chrome and its logins are never touched
//   • controlled over a private pipe (--remote-debugging-pipe), so no other program can connect
//   • Google also refuses sign-in while Chrome is controlled: signIn() lets go of Chrome and opens it
//     normally, the user signs in there and closes the window, and control starts again on the next page
//
// No Electron imports. Passwords never pass through here.

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const SIGN_IN_URL = 'https://accounts.google.com/ServiceLogin?hl=th&continue=https%3A%2F%2Fmyaccount.google.com%2F';
// --hide-crash-restore-bubble: after an abrupt close Chrome would show "Restore pages?" over the page
const FLAGS = ['--no-first-run', '--no-default-browser-check', '--hide-crash-restore-bubble'];
const SEND_TIMEOUT_MS = 30000;
const WORLD = 'jarvis';
const BLANK = /^(about:blank|chrome:\/\/(new-tab-page|newtab))/;
const VK = { Enter: 13, Tab: 9, Escape: 27, Space: 32, PageUp: 33, PageDown: 34, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Where Chrome is installed on this machine, or '' if it is not. */
function findChrome(env = process.env, exists = fs.existsSync) {
  const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean);
  return roots.map((r) => path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe')).find((p) => exists(p)) || '';
}

class ChromeBrowser {
  /** o: { profile: dir, checkPublicUrl(url), prompt(p) → {allow}, onShow?(), exe?, spawn? } */
  constructor(o) {
    this.o = o;
    this.spawn = o.spawn || spawn;
    this.tabs = new Map(); // targetId → { id, session, frameId, world, ready, st, wc }
    this.active = null;
    this.proc = null;
    this.starting = null;
    this.manual = null; // Chrome opened normally for the user to sign in
    this.seq = 0;
    this.pending = new Map();
    this.buf = '';
    this.onSettled = null; // PageReader sets these; nothing is summarized here
    this.onClosed = null;
  }

  tab(id) {
    return this.tabs.get(id) || null;
  }

  prompt(p) {
    return this.o.prompt(p);
  }

  _exe() {
    const exe = this.o.exe || findChrome();
    if (!exe) throw new Error('ไม่พบ Google Chrome ในเครื่อง');
    return exe;
  }

  _start() {
    if (this.proc) return Promise.resolve();
    if (this.manual) return Promise.reject(new Error('หน้าต่าง Chrome สำหรับเข้าสู่ระบบยังเปิดอยู่ ให้ผู้ใช้เข้าสู่ระบบแล้วปิดหน้าต่างนั้นก่อน'));
    if (!this.starting) this.starting = this._launch().finally(() => { this.starting = null; });
    return this.starting;
  }

  async _launch() {
    const p = this.spawn(this._exe(), ['--remote-debugging-pipe', `--user-data-dir=${this.o.profile}`, ...FLAGS], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
    this.proc = p;
    this.buf = '';
    p.on('error', () => this._gone(p));
    p.on('exit', () => this._gone(p));
    p.stdio[3].on('error', () => this._gone(p));
    p.stdio[4].setEncoding('utf8');
    p.stdio[4].on('data', (d) => this._data(d));
    await this.send('Target.setDiscoverTargets', { discover: true });
    await sleep(150); // the tab Chrome opened by itself is reported right after
  }

  _gone(p) {
    if (this.proc !== p) return;
    this.proc = null;
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(new Error('Chrome ปิดไปแล้ว หรือโปรไฟล์นี้ถูกเปิดอยู่ในหน้าต่างอื่น'));
    }
    this.pending.clear();
    for (const id of [...this.tabs.keys()]) this._drop(id);
    this.active = null;
  }

  _data(d) {
    this.buf += d;
    let i;
    while ((i = this.buf.indexOf('\0')) >= 0) {
      const line = this.buf.slice(0, i);
      this.buf = this.buf.slice(i + 1);
      let m;
      try { m = JSON.parse(line); } catch { continue; }
      if (m.id && this.pending.has(m.id)) {
        const w = this.pending.get(m.id);
        this.pending.delete(m.id);
        clearTimeout(w.timer);
        if (m.error) w.reject(new Error(m.error.message || 'Chrome ทำคำสั่งนี้ไม่ได้'));
        else w.resolve(m.result || {});
      } else if (m.method) {
        this._event(m);
      }
    }
  }

  send(method, params = {}, sessionId) {
    if (!this.proc) return Promise.reject(new Error('Chrome ยังไม่ได้เปิด'));
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Chrome ไม่ตอบ'));
      }, SEND_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      this.proc.stdio[3].write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
    });
  }

  _event({ method, params: p = {}, sessionId }) {
    if (method === 'Target.targetCreated') return this._track(p.targetInfo);
    if (method === 'Target.targetDestroyed') return this._drop(p.targetId);
    if (method === 'Target.targetInfoChanged') {
      const t = this.tab(p.targetInfo && p.targetInfo.targetId);
      if (t) Object.assign(t.st, { url: p.targetInfo.url, title: p.targetInfo.title });
      return undefined;
    }
    const t = [...this.tabs.values()].find((x) => x.session === sessionId);
    if (!t) return undefined;
    const main = !t.frameId || p.frameId === t.frameId;
    if (method === 'Page.frameStartedLoading' && main) t.st.loading = true;
    else if (method === 'Page.frameStoppedLoading' && main) t.st.loading = false;
    else if (method === 'Page.navigatedWithinDocument' && main) t.st.url = p.url;
    else if (method === 'Page.frameNavigated' && !p.frame.parentId) {
      t.frameId = p.frame.id;
      t.world = null; // a new document: our isolated world went with the old one
      t.st.url = p.frame.url;
    }
    return undefined;
  }

  _track(info) {
    if (!info || info.type !== 'page' || /^devtools:/.test(info.url || '') || this.tabs.has(info.targetId)) return this.tab(info && info.targetId);
    const t = { id: info.targetId, session: '', frameId: '', world: null, st: { url: info.url || '', title: info.title || '', loading: false, error: null } };
    t.wc = { getURL: () => t.st.url };
    this.tabs.set(t.id, t);
    if (info.openerId) this.active = t.id; // a link that opened a new tab: that is the page to work on
    t.ready = (async () => {
      const a = await this.send('Target.attachToTarget', { targetId: t.id, flatten: true });
      t.session = a.sessionId;
      await this.send('Page.enable', {}, t.session);
      const tree = await this.send('Page.getFrameTree', {}, t.session);
      t.frameId = tree.frameTree.frame.id;
    })();
    t.ready.catch(() => {}); // whoever needs the tab awaits it and sees the error
    return t;
  }

  _drop(id) {
    if (!this.tabs.delete(id)) return;
    if (this.active === id) this.active = null;
    if (this.onClosed) this.onClosed(id);
  }

  async _go(t, url) {
    t.st.loading = true;
    t.st.error = null;
    const r = await this.send('Page.navigate', { url }, t.session);
    if (r.errorText) {
      t.st.loading = false;
      t.st.error = { text: r.errorText };
    }
  }

  /** Same shape as WebBrowser.open: the address is checked, a blank tab is reused. */
  async open({ url }) {
    let target;
    try {
      target = (await this.o.checkPublicUrl(url)).toString();
      await this._start();
      let t = [...this.tabs.values()].find((x) => BLANK.test(x.st.url));
      if (!t) {
        const r = await this.send('Target.createTarget', { url: 'about:blank' });
        t = this._track({ targetId: r.targetId, type: 'page', url: 'about:blank' });
      }
      await t.ready;
      await this._go(t, target);
      this.active = t.id;
      await this.send('Page.bringToFront', {}, t.session);
      if (this.o.onShow) this.o.onShow();
      return { ok: true, tabId: t.id, url: target };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  async navJarvis(id, url) {
    const t = this.tab(id);
    if (!t) return { ok: false, error: 'ไม่พบแท็บ' };
    try {
      const target = (await this.o.checkPublicUrl(url)).toString();
      await t.ready;
      await this._go(t, target);
      return { ok: true, url: target };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  close(id) {
    if (this.tab(id)) this.send('Target.closeTarget', { targetId: id }).catch(() => {});
  }

  async _world(t) {
    if (t.world) return t.world;
    await t.ready;
    const r = await this.send('Page.createIsolatedWorld', { frameId: t.frameId, worldName: WORLD }, t.session);
    t.world = r.executionContextId;
    return t.world;
  }

  /** Run code in our isolated world (shares the DOM, not the page's JS). */
  async run(id, code, { userGesture = false } = {}) {
    const t = this.tab(id);
    if (!t) return undefined;
    const go = async () => this.send('Runtime.evaluate', { expression: code, contextId: await this._world(t), awaitPromise: true, returnByValue: true, userGesture }, t.session);
    let r;
    try {
      r = await go();
    } catch (err) {
      if (!/context/i.test(err.message)) throw err;
      t.world = null; // the page moved on just now
      r = await go();
    }
    if (r.exceptionDetails) throw new Error('อ่านหน้าเว็บไม่ได้');
    return r.result ? r.result.value : undefined;
  }

  /** Real mouse input at page coordinates: move there, and click if asked. */
  async mouse(id, x, y, click = false) {
    const t = this.tab(id);
    if (!t) return false;
    const at = { x, y };
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at }, t.session);
    if (click) {
      await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at, button: 'left', buttons: 1, clickCount: 1 }, t.session);
      await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, button: 'left', clickCount: 1 }, t.session);
    }
    return true;
  }

  /** One real key press. key is one of KEYS in act-risk.js. */
  async key(id, key) {
    const t = this.tab(id);
    if (!t) return false;
    const text = { Enter: '\r', Space: ' ' }[key];
    const base = { key: key === 'Space' ? ' ' : key, code: key, windowsVirtualKeyCode: VK[key] };
    await this.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...base, ...(text ? { text } : {}) }, t.session);
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base }, t.session);
    return true;
  }

  /** Type into the focused field the way a keyboard does. */
  async insertText(id, text) {
    const t = this.tab(id);
    if (!t) return false;
    await this.send('Input.insertText', { text }, t.session);
    return true;
  }

  /** Where the Chrome window is on screen (for the overlay), or null: { left, top, width, height, state }. */
  async windowBounds() {
    if (!this.proc) return null;
    const t = this.tab(this.active) || [...this.tabs.values()][0];
    if (!t) return null;
    const r = await this.send('Browser.getWindowForTarget', { targetId: t.id });
    const b = r && r.bounds;
    if (!b || !Number.isFinite(b.width)) return null;
    return { left: b.left || 0, top: b.top || 0, width: b.width, height: b.height, state: b.windowState || 'normal' };
  }

  /** Close the controlled Chrome cleanly, so the profile is saved. */
  async stop() {
    const p = this.proc;
    if (!p) return;
    const gone = new Promise((r) => p.once('exit', r));
    this.send('Browser.close').catch(() => {});
    await Promise.race([gone, sleep(3000)]);
    if (this.proc === p) {
      p.kill();
      this._gone(p);
    }
  }

  /** Let go of Chrome and open it normally on Google's sign-in page, where the user signs in by hand. */
  async signIn() {
    if (this.manual) return { ok: true, note: 'หน้าต่างเข้าสู่ระบบเปิดอยู่แล้ว ให้ผู้ใช้เข้าสู่ระบบแล้วปิดหน้าต่างนั้น' };
    try {
      await this.stop();
      const p = this.spawn(this._exe(), [`--user-data-dir=${this.o.profile}`, ...FLAGS, SIGN_IN_URL], { stdio: 'ignore' });
      this.manual = p;
      const done = () => { if (this.manual === p) this.manual = null; };
      p.on('exit', done);
      p.on('error', done);
      if (this.o.onShow) this.o.onShow();
      return { ok: true, note: 'เปิด Chrome แบบปกติแล้ว ให้ผู้ใช้เข้าสู่ระบบเองแล้วปิดหน้าต่าง รอผู้ใช้บอกว่าเสร็จ แล้วค่อย web_open ต่อ' };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }
}

module.exports = { ChromeBrowser, findChrome, SIGN_IN_URL };
