'use strict';
// What Claude's computer tools (mcp__jarvis__pc_look / pc_do / pc_done) do on the user's desktop.
// The core gates every call (a plan the user approved this turn, an action cap, never in plan mode);
// this module maps screenshot coordinates to the screen and parses key names. Two pointer modes:
// - own pointer (ownPointer() true): JARVIS clicks at the point and puts the user's mouse straight back,
//   so the user's hand on the mouse never stops it; a JARVIS pointer is drawn on screen (onAct) and
//   halt() (a hotkey) stops it.
// - shared pointer: JARVIS moves the real cursor and stops as soon as the user moves the mouse.
// No Electron imports: tests use a fake driver.

const MAX_W = 1280; // screenshot width sent to Claude
const TAKEOVER_PX = 40; // the pointer moved this far without us: the user took over
const TEXT_MAX = 2000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TOOK_OVER = 'ผู้ใช้ขยับเมาส์เอง หยุดควบคุมคอมพิวเตอร์แล้ว ห้ามทำต่อ ให้บอกผู้ใช้ว่าหยุดแล้วและถามว่าจะให้ทำอะไรต่อ';
const HALTED = 'ผู้ใช้กดปุ่มสั่งหยุด หยุดควบคุมคอมพิวเตอร์แล้ว ห้ามทำต่อ ให้บอกผู้ใช้ว่าหยุดแล้วและถามว่าจะให้ทำอะไรต่อ';

const VK = {
  enter: 0x0d, return: 0x0d, tab: 0x09, esc: 0x1b, escape: 0x1b, space: 0x20, backspace: 0x08, delete: 0x2e, del: 0x2e, insert: 0x2d,
  up: 0x26, down: 0x28, left: 0x25, right: 0x27, arrowup: 0x26, arrowdown: 0x28, arrowleft: 0x25, arrowright: 0x27,
  home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22,
  ctrl: 0x11, control: 0x11, shift: 0x10, alt: 0x12, win: 0x5b, windows: 0x5b, meta: 0x5b,
  capslock: 0x14, printscreen: 0x2c, menu: 0x5d,
};
// combinations that are never sent: they lock, sign out or reach the security screen
const BLOCKED = [['ctrl', 'alt', 'delete'], ['win', 'l']];

/** "ctrl+shift+s" → virtual-key codes, or null for an unknown key. Pure, for tests. */
function parseKeys(spec) {
  const parts = String(spec || '').toLowerCase().split('+').map((s) => s.trim()).filter(Boolean);
  if (!parts.length || parts.length > 4) return null;
  const vks = [];
  for (const p of parts) {
    let vk = VK[p];
    if (vk === undefined && /^[a-z]$/.test(p)) vk = p.toUpperCase().charCodeAt(0);
    if (vk === undefined && /^[0-9]$/.test(p)) vk = 0x30 + Number(p);
    if (vk === undefined && /^f([1-9]|1[0-2])$/.test(p)) vk = 0x6f + Number(p.slice(1));
    if (vk === undefined) return null;
    vks.push(vk);
  }
  const names = parts.map((p) => (VK[p] === 0x5b ? 'win' : VK[p] === 0x11 ? 'ctrl' : VK[p] === 0x2e ? 'delete' : p));
  if (BLOCKED.some((b) => b.every((k) => names.includes(k)) && names.length === b.length)) return { blocked: true };
  return vks;
}

class PcAgent {
  /** o: { driver: { call(req) }, onStart?(), onStop?(), ownPointer?(): bool, onAct?({x, y, action}), onStep?(), settle?: ms after an action } */
  constructor(o) {
    this.d = o.driver;
    this.onStart = o.onStart || (() => {});
    this.onStop = o.onStop || (() => {});
    this.ownPointer = o.ownPointer || (() => false);
    this.onAct = o.onAct || (() => {});
    this.onStep = o.onStep || (() => {});
    this.settle = o.settle ?? 450;
    this.active = false;
    this.view = null; // last screenshot geometry { left, top, width, height, w, h }
    this.last = null; // where we left the pointer { x, y } (screen pixels)
    this.tookOver = false;
    this.stopError = TOOK_OVER;
  }

  /** Screen point for a screenshot point (clamped to the screen). Pure, for tests. */
  toScreen(x, y) {
    const v = this.view;
    const sx = v.width / v.w;
    const sy = v.height / v.h;
    return {
      x: Math.round(v.left + Math.min(v.w - 1, Math.max(0, Number(x))) * sx),
      y: Math.round(v.top + Math.min(v.h - 1, Math.max(0, Number(y))) * sy),
    };
  }

  async _shot(note) {
    const r = await this.d.call({ op: 'shot', maxW: MAX_W });
    if (!r.ok) return { ok: false, error: r.error || 'ถ่ายภาพหน้าจอไม่สำเร็จ' };
    this.view = { left: r.left, top: r.top, width: r.width, height: r.height, w: r.w, h: r.h };
    this.last = { x: r.cx, y: r.cy };
    return {
      ok: true,
      image: r.image,
      mimeType: 'image/jpeg',
      width: r.w,
      height: r.h,
      note: note || `ภาพหน้าจอ ${r.w}x${r.h} พิกัด x,y ใน pc_do ใช้ตามภาพนี้ (มุมซ้ายบน = 0,0)`,
    };
  }

  /** The user moved the mouse since our last action: stop for the rest of this task. */
  async _userMoved() {
    if (!this.last) return false;
    const r = await this.d.call({ op: 'cursor' });
    if (!r.ok) return false;
    return Math.hypot(r.x - this.last.x, r.y - this.last.y) > TAKEOVER_PX;
  }

  _begin() {
    if (this.active) return;
    this.active = true;
    this.tookOver = false;
    this.stopError = TOOK_OVER;
    this.onStart();
  }

  /** The user pressed the stop key: nothing more for the rest of this task. */
  halt() {
    if (!this.active) return { ok: true };
    this.tookOver = true;
    this.stopError = HALTED;
    return this.end();
  }

  /** End of control (pc_done, the end of the turn, or the user took over): JARVIS comes back. */
  end() {
    if (!this.active) return { ok: true };
    this.active = false;
    this.last = null;
    this.view = null; // the next task looks at the screen first
    this.onStop();
    return { ok: true };
  }

  async call(req) {
    const op = req.op;
    if (op === 'done') return this.end();
    if (this.tookOver) return { ok: false, stopped: true, error: this.stopError };
    if (op === 'look') {
      this._begin();
      this.onStep(); // the frame goes up on every look and action, not only on mouse ones
      await sleep(this.active && !this.view ? 500 : 0); // let the JARVIS window get out of the way first
      return this._shot();
    }
    if (op !== 'do') return { ok: false, error: 'ไม่รู้จักคำสั่งนี้' };
    if (!this.view) return { ok: false, error: 'ยังไม่ได้ดูหน้าจอ ให้เรียก pc_look ก่อน' };
    this._begin();
    const own = !!this.ownPointer();
    if (!own && await this._userMoved()) {
      this.tookOver = true;
      this.end();
      return { ok: false, stopped: true, error: TOOK_OVER };
    }
    this.onStep();
    const a = String(req.action || '');
    // own pointer: the driver acts at the point and puts the user's mouse back (restore)
    const at = (p) => {
      try { this.onAct({ ...p, action: a }); } catch { /* drawing is best effort */ }
      return { ...p, restore: own };
    };
    let r;
    if (a === 'click' || a === 'double_click' || a === 'right_click' || a === 'move') {
      const p = at(this.toScreen(req.x, req.y));
      if (a === 'move') r = await this.d.call({ op: 'move', ...p });
      else r = await this.d.call({ op: 'click', ...p, button: a === 'right_click' ? 'right' : 'left', count: a === 'double_click' ? 2 : 1 });
    } else if (a === 'drag') {
      const p = at(this.toScreen(req.x, req.y));
      const q = this.toScreen(req.x2, req.y2);
      r = await this.d.call({ op: 'drag', ...p, x2: q.x, y2: q.y });
    } else if (a === 'scroll') {
      const p = at(this.toScreen(req.x ?? this.view.w / 2, req.y ?? this.view.h / 2));
      const n = Math.max(1, Math.min(15, Math.round(Number(req.amount) || 3)));
      r = await this.d.call({ op: 'scroll', ...p, clicks: req.direction === 'up' ? n : -n });
    } else if (a === 'type') {
      const text = String(req.text || '');
      if (!text) return { ok: false, error: 'ไม่มีข้อความให้พิมพ์' };
      if (text.length > TEXT_MAX) return { ok: false, error: `ข้อความยาวเกิน ${TEXT_MAX} ตัวอักษร ให้แบ่งพิมพ์` };
      r = await this.d.call({ op: 'type', text });
    } else if (a === 'key') {
      const vks = parseKeys(req.key);
      if (!vks) return { ok: false, error: 'ไม่รู้จักปุ่มนี้ ใช้เช่น enter, esc, tab, ctrl+c, alt+tab, win, f5' };
      if (vks.blocked) return { ok: false, error: 'ปุ่มนี้ (ล็อกเครื่อง / หน้าจอความปลอดภัย) JARVIS ไม่กดให้ ให้ผู้ใช้กดเอง' };
      r = await this.d.call({ op: 'keys', vks });
    } else if (a === 'wait') {
      await sleep(Math.max(100, Math.min(5000, Number(req.ms) || 1000)));
      r = { ok: true };
    } else {
      return { ok: false, error: 'action ต้องเป็น click, double_click, right_click, move, drag, scroll, type, key หรือ wait' };
    }
    if (!r.ok) return { ok: false, error: r.error || 'ทำไม่สำเร็จ' };
    if (Number.isFinite(r.cx) && !own) this.last = { x: r.cx, y: r.cy };
    await sleep(this.settle); // let the screen update
    return this._shot(`ทำ ${a} แล้ว นี่คือหน้าจอหลังทำ ตรวจว่าได้ผลตามต้องการก่อนทำขั้นต่อไป`);
  }
}

module.exports = { PcAgent, parseKeys, MAX_W, TAKEOVER_PX };
