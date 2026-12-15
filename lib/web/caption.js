'use strict';
// JARVIS's reply shown large at the bottom of the screen while (and just after) it controls the computer,
// because the orb and its bubble are hidden then. Pure logic: `view` is { caption(text) }.

const NO_REPLY_MS = 60000; // control ended but no finished reply ever came
const readMs = (text) => Math.max(6000, Math.min(20000, 3000 + text.length * 70));

class ReplyCaption {
  /** o: { view, onClear?(), timers? } (onClear: the caption is gone for good) */
  constructor(o) {
    this.o = o;
    this.t = o.timers || { setTimeout, clearTimeout };
    this.active = false;
    this.controlling = false;
    this.text = '';
    this.done = false;
    this.timer = null;
  }

  /** Computer control starts. */
  start() {
    this.t.clearTimeout(this.timer);
    this.active = true;
    this.controlling = true;
    this.done = false;
  }

  /** Computer control ended; the final reply usually arrives after this. */
  stop() {
    if (!this.active) return;
    this.controlling = false;
    if (!this.done) this._clearIn(NO_REPLY_MS);
  }

  /** What the main window reports about the turn: { transcript?, reply?, replyDone? } */
  update(p) {
    if (!this.active) return;
    if (typeof p.transcript === 'string') { // the user said something new: the old reply goes
      if (!this.controlling) { this.clear(); return; }
      this.text = '';
      this.done = false;
      this.o.view.caption('');
    }
    if (typeof p.reply === 'string') {
      this.text = p.reply.trim();
      this.o.view.caption(this.text);
    }
    if (typeof p.replyDone === 'boolean') {
      this.done = p.replyDone && !!this.text;
      if (this.done) this._clearIn(readMs(this.text));
    }
  }

  clear() {
    this.t.clearTimeout(this.timer);
    if (!this.active) return;
    this.active = false;
    this.controlling = false;
    this.text = '';
    this.done = false;
    this.o.view.caption('');
    if (this.o.onClear) this.o.onClear();
  }

  _clearIn(ms) {
    this.t.clearTimeout(this.timer);
    this.timer = this.t.setTimeout(() => {
      if (!this.controlling) { this.clear(); return; }
      this.text = ''; // still working: take the text away, keep listening for the next one
      this.o.view.caption('');
    }, ms);
  }
}

module.exports = { ReplyCaption, NO_REPLY_MS };
