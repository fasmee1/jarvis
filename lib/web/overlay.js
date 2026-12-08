'use strict';
// Frame + orb over the Chrome window that JARVIS is driving, so the user sees at a glance that
// Claude is working in their browser, and when it waits for them. Pure logic (no Electron): the
// window is a `view` { show(bounds), setBounds(bounds), setState(state, text), hide() } and the
// Chrome window position comes from getBounds() -> { left, top, width, height, state } | null.
// Nothing is ever put into the web page itself.

const IDLE_MS = 6000; // no web action for this long = the task is over for now
const DONE_MS = 1800; // the green "done" frame stays this long
const DESKTOP_IDLE_MS = 30000; // desktop control: the turn end hides the frame; this is only a safety net
const POLL_MS = 500; // follow the Chrome window while it is moved or resized

/** Short Thai label for what a web tool call is doing. Never includes page content. */
function overlayText(req) {
  const r = req || {};
  if (r.op === 'open') return 'กำลังเปิดเว็บ';
  if (r.op === 'look') return 'กำลังอ่านหน้านี้';
  if (r.op === 'login') return 'รอคุณเข้าสู่ระบบ';
  if (r.op === 'do') {
    return ({ type: 'กำลังกรอกข้อมูล', select: 'กำลังเลือกตัวเลือก', click: 'กำลังกดปุ่ม', hover: 'กำลังชี้เมาส์', key: 'กำลังกดปุ่มคีย์บอร์ด', scroll: 'กำลังเลื่อนหน้า' })[r.action] || 'กำลังทำงาน';
  }
  return 'กำลังทำงาน';
}

class OverlayController {
  /** o: { view, getBounds(), enabled?(), onStart?(), onStop?(), idleMs?, doneMs?, pollMs?, timers? } (onStart / onStop: the frame goes up / comes down) */
  constructor(o) {
    this.o = o;
    this.view = o.view;
    this.idleMs = o.idleMs || IDLE_MS;
    this.desktopIdleMs = o.desktopIdleMs || DESKTOP_IDLE_MS;
    this.source = 'chrome'; // 'chrome' = frame the Chrome window · 'desktop' = frame the screen Claude is working on
    this.doneMs = o.doneMs || DONE_MS;
    this.pollMs = o.pollMs || POLL_MS;
    this.t = o.timers || { setTimeout, clearTimeout, setInterval, clearInterval };
    this.state = 'off';
    this.text = '';
    this.bounds = null;
    this.shown = false;
    this.idleTimer = null;
    this.doneTimer = null;
    this.poll = null;
    this.busy = false;
  }

  get enabled() {
    return this.o.enabled ? !!this.o.enabled() : true;
  }

  /** A web action starts: the frame goes blue. */
  begin(text, source = 'chrome') {
    if (!this.enabled) return undefined;
    this.t.clearTimeout(this.doneTimer);
    this._starting();
    this.source = source;
    this.state = 'work'; // a new web action means the user is done waiting
    this.text = text || this.text || 'กำลังทำงาน';
    this._arm();
    return this._refresh(true);
  }

  /** The user has to do something (sign in, approve): amber, and no idle timeout until resume(). */
  waiting(text) {
    if (!this.enabled) return undefined;
    this.t.clearTimeout(this.doneTimer);
    this.t.clearTimeout(this.idleTimer);
    this._starting();
    this.state = 'wait';
    this.text = text || 'รอคุณทำเอง';
    this._startPoll();
    return this._refresh(true);
  }

  /** The user answered: back to blue. */
  resume(text) {
    if (this.state !== 'wait') return undefined;
    this.state = 'work';
    return this.begin(text || 'กำลังทำงาน', this.source);
  }

  /** An action finished: keep the frame up a little longer for the next one. */
  touch() {
    if (this.state === 'work') this._arm();
  }

  /** The task is over: a short green frame, then gone. */
  end() {
    if (this.state === 'off') return;
    this.t.clearTimeout(this.idleTimer);
    this.state = 'done';
    this.text = 'เสร็จแล้ว';
    this.view.setState('done', this.text);
    this.t.clearTimeout(this.doneTimer);
    this.doneTimer = this.t.setTimeout(() => this.stop(), this.doneMs);
  }

  /** JARVIS's own pointer on screen at {x, y} (screen DIPs), or null to hide it. */
  pointer(p) {
    if (this.view.pointer) this.view.pointer(p);
  }

  /** Hide now. */
  stop() {
    this.t.clearTimeout(this.idleTimer);
    this.t.clearTimeout(this.doneTimer);
    if (this.poll) this.t.clearInterval(this.poll);
    this.poll = null;
    const was = this.state !== 'off';
    this.state = 'off';
    this.shown = false;
    this.bounds = null;
    this.view.hide();
    if (was && this.o.onStop) this.o.onStop();
  }

  /** Called while still off: the frame is about to go up. */
  _starting() {
    if (this.state === 'off' && this.o.onStart) this.o.onStart();
  }

  _arm() {
    this.t.clearTimeout(this.idleTimer);
    this.idleTimer = this.t.setTimeout(() => this.end(), this.source === 'desktop' ? this.desktopIdleMs : this.idleMs);
    this._startPoll();
  }

  _startPoll() {
    if (this.poll) return;
    this.poll = this.t.setInterval(() => { this._refresh(false); }, this.pollMs);
  }

  /** Follow the Chrome window; hide while it is minimized or gone. */
  async _refresh(force) {
    if (this.busy && !force) return;
    this.busy = true;
    try {
      let b = null;
      try { b = await this.o.getBounds(this.source); } catch { b = null; }
      if (this.state === 'off') return;
      const visible = !!b && b.state !== 'minimized' && (b.state !== 'fullscreen' || this.source === 'desktop') && b.width > 80 && b.height > 80;
      if (!visible) {
        if (this.shown) { this.view.hide(); this.shown = false; }
        return;
      }
      const same = this.bounds && ['left', 'top', 'width', 'height'].every((k) => this.bounds[k] === b[k]);
      if (!this.shown) {
        this.bounds = b;
        this.view.show(b);
        this.shown = true;
      } else if (!same) {
        this.bounds = b;
        this.view.setBounds(b);
      }
      this.view.setState(this.state, this.text);
    } finally {
      this.busy = false;
    }
  }
}

// Claude can also drive the user's real Chrome (or any app) through PowerShell mouse / keyboard calls or a
// Chrome extension, without JARVIS's web tools. Those calls have no browser of ours to frame, so the
// frame goes around the screen being worked on, from the first such tool call to the end of the turn.
const DESKTOP_CODE = /SetCursorPos|mouse_event|SendKeys|SendInput|keybd_event|SetForegroundWindow|AppActivate|CopyFromScreen|MainWindowHandle|MainWindowTitle|UIAutomation/i;

/** Label when a tool call is Claude controlling the desktop or a browser outside JARVIS's own tools, else ''. */
function desktopControlText(name, input) {
  const n = String(name || '');
  if (n.startsWith('mcp__claude-in-chrome__') || n.startsWith('mcp__computer')) return 'กำลังควบคุม Chrome';
  if (n === 'PowerShell' || n === 'Bash') {
    const cmd = input && typeof input.command === 'string' ? input.command : '';
    if (DESKTOP_CODE.test(cmd)) return 'กำลังควบคุมหน้าจอ';
  }
  return '';
}

/** Feed the core's ui events here: shows the frame while Claude works the desktop, hides it when the turn ends. */
function trackDesktopControl(overlay, channel, p) {
  if (!overlay || !p) return;
  if (channel === 'activity' && !p.parent) {
    if (p.kind === 'tool-use') {
      const text = desktopControlText(p.name, p.input);
      if (text) overlay.begin(text, 'desktop');
    } else if (p.kind === 'tool-result' && overlay.source === 'desktop') {
      overlay.touch();
    }
    return;
  }
  if (channel !== 'state' || overlay.source !== 'desktop' || overlay.state === 'off') return;
  if (p.state === 'STANDBY') overlay.end();
  else if (p.state === 'AWAITING_APPROVAL') overlay.waiting('รอคุณอนุมัติ');
  else if (overlay.state === 'wait') overlay.resume('กำลังทำงาน');
}

/**
 * Wrap the web tool handler: while the call works in real Chrome the frame is up.
 * router: { handle(req), usingChrome() } · getOverlay(): OverlayController | null (it may not exist yet)
 */
function framedWebCall(router, getOverlay) {
  return async (req) => {
    const op = req && req.op;
    const overlay = getOverlay();
    const inChrome = op === 'open' ? !!req.chrome : op === 'login' || router.usingChrome();
    const framed = !!overlay && inChrome && ['open', 'look', 'do', 'login'].includes(op);
    if (framed) {
      if (op === 'login') overlay.waiting(overlayText(req));
      else overlay.begin(overlayText(req));
    }
    const r = await router.handle(req);
    if (framed) {
      if (op === 'login') return r; // already waiting for the user
      if (r && r.needLogin) overlay.waiting('รอคุณเข้าสู่ระบบ');
      else overlay.touch();
    }
    return r;
  };
}

module.exports = { OverlayController, overlayText, framedWebCall, desktopControlText, trackDesktopControl, IDLE_MS, DONE_MS };
