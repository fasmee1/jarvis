'use strict';
// Keeps one hidden PowerShell process running lib/pc/desktop.ps1 and talks to it with JSON lines.
// Requests go over stdin only (never on a command line), one at a time, each with a timeout.

const { spawn, execFile } = require('child_process');
const path = require('path');

const SCRIPT = path.join(__dirname, 'desktop.ps1');
const TIMEOUT_MS = 15000;

class PcDriver {
  constructor({ timeoutMs = TIMEOUT_MS } = {}) {
    this.timeoutMs = timeoutMs;
    this.proc = null;
    this.ready = null;
    this.nextId = 1;
    this.waiting = new Map();
    this.chain = Promise.resolve();
    this.buf = '';
  }

  _start() {
    if (this.proc) return this.ready;
    const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc = proc;
    this.buf = '';
    this.ready = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('ตัวควบคุมคอมพิวเตอร์เริ่มไม่ทัน')), 20000);
      this.waiting.set(0, { resolve: (r) => { clearTimeout(t); resolve(r); }, reject });
    });
    this.ready.catch(() => this.stop());
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (d) => {
      this.buf += d;
      let nl;
      while ((nl = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, nl).trim();
        this.buf = this.buf.slice(nl + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        const w = this.waiting.get(msg.id);
        if (w) { this.waiting.delete(msg.id); w.resolve(msg); }
      }
    });
    let err = '';
    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    proc.on('exit', () => {
      const e = new Error('ตัวควบคุมคอมพิวเตอร์หยุดทำงาน' + (err ? `: ${err.trim().split('\n')[0]}` : ''));
      for (const w of this.waiting.values()) w.reject(e);
      this.waiting.clear();
      if (this.proc === proc) this.proc = null;
    });
    proc.on('error', () => {});
    return this.ready;
  }

  /** One request: { op, ... } → reply object (ok false on failure). Requests run one after another. */
  call(req) {
    const run = async () => {
      await this._start();
      const id = this.nextId++;
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => { this.waiting.delete(id); reject(new Error('ตัวควบคุมคอมพิวเตอร์ไม่ตอบ')); }, this.timeoutMs);
        this.waiting.set(id, { resolve: (r) => { clearTimeout(t); resolve(r); }, reject: (e) => { clearTimeout(t); reject(e); } });
        this.proc.stdin.write(JSON.stringify({ ...req, id }) + '\n');
      });
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => {});
    return p;
  }

  stop() {
    const p = this.proc;
    this.proc = null;
    if (!p) return;
    try { p.stdin.end(); } catch { /* closed */ }
    // kill the whole tree (Windows)
    execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }, () => {});
  }
}

module.exports = { PcDriver };
