// Face lock screens: the scan at launch (faceGate) and registration from Settings (enrolFace).
// One <dialog> for both: it is modal, so nothing behind it can be reached by mouse or keyboard.
// Frames stay in this page; the main process compares the face vectors and checks the PIN.

import { ScanFlow, EnrolFlow } from './logic.js';
import { sfx, setSfxEnabled } from '../sfx.js';
import { motionReduced } from '../ui/style-mode.js';

const FRAME_MS = 45;
const WIDTH = 640; // size of the copy used for detection
const IDLE_MS = 60000; // nobody in view for this long: the camera goes off
const PIN_LEN = 6;
const TICKS = 120;

const SCAN_STEPS = [['ค้นหา', 'LOCATE'], ['อ่านใบหน้า', 'MAP'], ['กะพริบตา', 'LIVENESS'], ['ยืนยันตัวตน', 'VERIFY']];
const ENROL_STEPS = [['มองตรง', 'FRONT'], ['หันซ้าย', 'LEFT'], ['หันขวา', 'RIGHT'], ['ตั้งรหัส PIN', 'BACKUP']];
const CAM_ERR = { NotAllowedError: 'ไม่ได้รับอนุญาตให้ใช้กล้อง', NotReadableError: 'กล้องถูกโปรแกรมอื่นใช้อยู่', NotFoundError: 'ไม่พบกล้อง' };

const h = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function openCamera(deviceId) {
  const open = (id) => navigator.mediaDevices.getUserMedia({ video: { deviceId: id ? { exact: id } : undefined, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  try {
    return await open(deviceId);
  } catch (err) {
    if (!deviceId || err.name === 'NotAllowedError') throw err;
    return open(''); // the chosen camera is unplugged: use any other
  }
}

class FaceScreen {
  /** o: { api, deviceId, steps, title, pinButton, canCancel } */
  constructor(o) {
    this.o = o;
    this.step = 0;
    this.progress = 0;
    this.shown = 0; // progress as drawn, follows `progress`
    this.mood = ''; // '' | 'ok' | 'bad'
    this.points = null;
    this.pin = '';
    this._build();
  }

  _build() {
    const d = this.dlg = h('dialog', 'fl');
    d.setAttribute('aria-label', this.o.title);
    const head = h('header', 'fl-head');
    head.append(h('b', '', 'J.A.R.V.I.S'), h('span', '', this.o.title));
    const win = h('div', 'fl-win');
    const btn = (text, label, fn) => {
      const b = h('button', 'fl-ico', text);
      b.type = 'button';
      b.setAttribute('aria-label', label);
      b.title = label;
      b.onclick = fn;
      win.append(b);
    };
    if (this.o.canCancel) btn('✕', 'ยกเลิก', () => this.cancel());
    else {
      btn('–', 'ย่อหน้าต่าง', () => this.o.api.invoke('window:control', 'minimize'));
      btn('✕', 'ปิด JARVIS', () => this.o.api.invoke('window:control', 'close'));
    }

    const stage = h('div', 'fl-stage');
    this.video = h('video', 'fl-video');
    this.video.muted = true;
    this.video.playsInline = true;
    this.canvas = h('canvas', 'fl-canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    stage.append(this.video, this.canvas, this._buildPin());

    this.label = h('div', 'fl-state', 'INITIALIZING');
    this.hintEl = h('p', 'fl-hint', 'กำลังเตรียมกล้อง');
    this.hintEl.setAttribute('aria-live', 'polite');
    const rail = h('ol', 'fl-steps');
    this.stepEls = this.o.steps.map(([th, en], i) => {
      const li = h('li');
      li.append(h('i', '', String(i + 1)), h('b', '', th), h('span', '', en));
      rail.append(li);
      return li;
    });
    this.swap = h('button', 'fl-swap');
    this.swap.type = 'button';
    this.swap.hidden = !this.o.pinButton;
    d.append(head, win, stage, this.label, this.hintEl, rail, this.swap);

    d.addEventListener('cancel', (e) => e.preventDefault());
    d.addEventListener('close', () => { if (!this.closed) d.showModal(); }); // Esc may not dismiss the lock
    // keys stay here: nothing behind the screen may react to them
    this.onKey = (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        if (this.o.canCancel) this.cancel();
      } else if (!this.pinBox.hidden && (/^\d$/.test(e.key) || e.key === 'Backspace')) {
        e.preventDefault();
        this.key(e.key);
      }
    };
    addEventListener('keydown', this.onKey, true);
    document.body.append(d);
    d.tabIndex = -1;
    d.showModal();
    d.focus(); // not the close button, which showModal() picks
    this.setStep(0);
    const css = getComputedStyle(d);
    this.colors = { line: css.color, bad: css.getPropertyValue('--error').trim() || '#FF5C6C' };
    const probe = h('i', 'fl-probe'); // --fl is a var() chain: read it as a resolved colour
    d.append(probe);
    this.colors.line = getComputedStyle(probe).color;
    probe.remove();
    this._draw = this._draw.bind(this);
    this.raf = requestAnimationFrame(this._draw);
  }

  _buildPin() {
    this.pinBox = h('div', 'fl-pin');
    this.cells = Array.from({ length: PIN_LEN }, () => h('i'));
    this.pinTitle = h('div', 'fl-pin-title');
    const cells = h('div', 'fl-cells');
    cells.append(...this.cells);
    const pad = h('div', 'fl-pad');
    for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫']) {
      const b = h('button', k ? '' : 'none', k);
      b.type = 'button';
      if (k === '⌫') b.setAttribute('aria-label', 'ลบ');
      b.disabled = !k;
      b.tabIndex = -1; // digits are typed on the keyboard
      b.onclick = () => this.key(k === '⌫' ? 'Backspace' : k);
      pad.append(b);
    }
    this.pinBox.append(this.pinTitle, cells, pad);
    this.pinBox.hidden = true;
    return this.pinBox;
  }

  say(label, hint) {
    if (label && this.label.textContent !== label) this.label.textContent = label;
    if (hint !== undefined && this.hintEl.textContent !== hint) this.hintEl.textContent = hint;
  }

  setStep(i) {
    if (i > this.step) sfx.click();
    this.step = i;
    this.stepEls.forEach((li, n) => {
      li.className = n < i ? 'done' : n === i ? 'now' : '';
      li.firstChild.textContent = n < i ? '✓' : String(n + 1);
    });
  }

  setMood(m) {
    this.mood = m;
    this.dlg.dataset.mood = m;
  }

  /** Load the models once. */
  async _startWorker() {
    const { api } = this.o;
    const landmarker = new Uint8Array(await api.invoke('face:model', 'landmarker'));
    const sface = new Uint8Array(await api.invoke('face:model', 'sface'));
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module', name: 'face-lock' });
    try {
      await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('ตัวอ่านใบหน้าเริ่มทำงานช้าเกินไป')), 30000);
        worker.onmessage = ({ data }) => { clearTimeout(t); if (data.type === 'ready') resolve(); else reject(new Error(data.message)); };
        worker.onerror = (e) => { clearTimeout(t); reject(new Error(e.message || 'ตัวอ่านใบหน้าเริ่มไม่ได้')); };
        worker.postMessage({ type: 'init', landmarker, sface });
      });
    } catch (err) {
      worker.terminate();
      throw err;
    }
    if (this.closed) worker.terminate();
    this.worker = worker;
  }

  /** Camera + models; `wanted()` false by the time it opens = give it straight back. Throws with a Thai message. */
  async startCamera(wanted = () => true) {
    if (!this.worker) {
      this.starting = this.starting || this._startWorker().finally(() => { this.starting = null; });
      await this.starting;
    }
    if (this.closed || !wanted()) return false;
    const stream = await openCamera(this.o.deviceId).catch((err) => { throw new Error(CAM_ERR[err.name] || 'เปิดกล้องไม่ได้'); });
    if (this.closed || !wanted()) {
      stream.getTracks().forEach((t) => t.stop());
      return false;
    }
    this.stopCamera();
    this.stream = stream;
    this.video.srcObject = stream;
    await this.video.play().catch(() => {});
    this.dlg.classList.add('live');
    sfx.lensFocus();
    return true;
  }

  stopCamera() {
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.points = null;
    this.dlg.classList.remove('live');
  }

  /** One analysed frame, or null once the camera has been stopped. */
  async frame(vector) {
    const v = this.video;
    const { stream } = this;
    const gap = FRAME_MS - (performance.now() - (this.lastFrame || 0));
    if (gap > 0) await wait(gap);
    while (stream && this.stream === stream && v.readyState < 2) {
      if (!stream.active) throw new Error('กล้องหยุดทำงาน');
      await wait(30);
    }
    if (!stream || this.stream !== stream) return null;
    if (!stream.active) throw new Error('กล้องหยุดทำงาน');
    this.lastFrame = performance.now();
    const s = Math.min(1, WIDTH / v.videoWidth);
    const bitmap = await createImageBitmap(v, { resizeWidth: Math.round(v.videoWidth * s), resizeHeight: Math.round(v.videoHeight * s), resizeQuality: 'medium' });
    const r = await new Promise((resolve, reject) => {
      this.worker.onmessage = ({ data }) => (data.type === 'error' ? reject(new Error(data.message)) : resolve(data));
      this.worker.postMessage({ type: 'frame', bitmap, t: this.lastFrame, vector }, [bitmap]);
    });
    if (this.stream !== stream) return null;
    this.points = r.points;
    this.size = r;
    return r;
  }

  // ---------- PIN ----------
  showPin(title, onPin) {
    this.stopCamera();
    this.pinTitle.textContent = title;
    this.onPin = onPin;
    this.pinBox.hidden = false;
    this._cells('');
  }

  hidePin() {
    this.pinBox.hidden = true;
    this._cells('');
  }

  _cells(pin) {
    this.pin = pin;
    this.cells.forEach((c, i) => { c.className = i < pin.length ? 'on' : ''; });
  }

  key(k) {
    if (this.pinBusy) return;
    if (k === 'Backspace') {
      this._cells(this.pin.slice(0, -1));
      return;
    }
    sfx.hover();
    this.setMood('');
    this._cells(this.pin + k);
    if (this.pin.length < PIN_LEN) return;
    const { pin } = this;
    this.pinBusy = true;
    setTimeout(async () => { // the last dot is seen before the answer
      try {
        await this.onPin(pin);
      } catch (err) {
        this.say('', err.message);
      } finally {
        this.pinBusy = false;
        if (!this.closed) this._cells('');
      }
    }, 140);
  }

  // ---------- drawing ----------
  _draw(ts) {
    if (this.closed) return;
    this.raf = requestAnimationFrame(this._draw);
    const c = this.canvas;
    const size = c.clientWidth;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (!size) return;
    if (c.width !== Math.round(size * dpr)) c.width = c.height = Math.round(size * dpr);
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size, size);
    const m = size / 2;
    const r = size * 0.37; // edge of the camera circle (.fl-video)
    const t = motionReduced() ? 0 : ts / 1000;
    this.shown += (this.progress - this.shown) * 0.12;
    g.strokeStyle = g.fillStyle = this.mood === 'bad' ? this.colors.bad : this.colors.line;

    const arc = (rad, from, len, w, alpha) => {
      g.globalAlpha = alpha;
      g.lineWidth = w;
      g.beginPath();
      g.arc(m, m, rad, from, from + len);
      g.stroke();
    };
    arc(r + 1, 0, Math.PI * 2, 1, 0.4);
    // tick ring = progress, clockwise from the top
    for (let i = 0; i < TICKS; i++) {
      const on = (i + 0.5) / TICKS < this.shown;
      const a = (i / TICKS) * Math.PI * 2 - Math.PI / 2;
      const long = i % 10 === 0 ? 5 : 0;
      g.globalAlpha = on ? 0.95 : 0.2;
      g.lineWidth = on ? 2 : 1;
      g.beginPath();
      g.moveTo(m + Math.cos(a) * (r + 14), m + Math.sin(a) * (r + 14));
      g.lineTo(m + Math.cos(a) * (r + 24 + long), m + Math.sin(a) * (r + 24 + long));
      g.stroke();
    }
    // slow arcs turning against each other
    for (let k = 0; k < 3; k++) arc(r + 38, t * 0.5 + (k * Math.PI * 2) / 3, 0.9, 1.5, 0.55);
    for (let k = 0; k < 2; k++) arc(r + 46, -t * 0.3 + k * Math.PI, 1.5, 1, 0.3);

    if (this.stream) this._face(g, m, r, t);
    g.globalAlpha = 1;
  }

  /** Face points (mirrored like the video) and the scan line, inside the circle. */
  _face(g, m, r, t) {
    g.save();
    g.beginPath();
    g.arc(m, m, r, 0, Math.PI * 2);
    g.clip();
    if (this.points) {
      const s = (2 * r) / Math.min(this.size.width, this.size.height); // object-fit: cover
      const w = this.size.width * s;
      const hgt = this.size.height * s;
      g.globalAlpha = this.mood ? 1 : 0.85;
      for (let i = 0; i < this.points.length; i += 2) {
        g.fillRect(m + w / 2 - this.points[i] * w - 0.9, m - hgt / 2 + this.points[i + 1] * hgt - 0.9, 1.8, 1.8);
      }
    }
    if (!this.mood && t) {
      const y = m + Math.sin(t * 1.7) * r * 0.9;
      const glow = g.createLinearGradient(0, y - 26, 0, y + 26);
      glow.addColorStop(0, 'transparent');
      glow.addColorStop(0.5, this.colors.line);
      glow.addColorStop(1, 'transparent');
      g.globalAlpha = 0.16;
      g.fillStyle = glow;
      g.fillRect(m - r, y - 26, r * 2, 52);
      g.globalAlpha = 0.8;
      g.fillStyle = this.colors.line;
      g.fillRect(m - r, y, r * 2, 1);
    }
    g.restore();
  }

  cancel() {
    this.close();
  }

  async close({ ok = false } = {}) {
    if (this.closed || this.closing) return;
    this.closing = true;
    this.stopCamera();
    if (ok) {
      this.dlg.classList.add('out');
      await wait(motionReduced() ? 150 : 650);
    }
    this.closed = true;
    cancelAnimationFrame(this.raf);
    removeEventListener('keydown', this.onKey, true);
    if (this.worker) this.worker.terminate();
    this.dlg.remove();
    if (this.onClosed) this.onClosed();
  }
}

/** Resolves with the lock status once JARVIS may be used: at once when the lock is off, else after the face or the PIN. */
export async function faceGate(api) {
  const st = await api.invoke('face:status');
  if (!st.locked) return st;
  setSfxEnabled(st.sfx);
  const scr = new FaceScreen({ api, deviceId: st.cameraDeviceId, steps: SCAN_STEPS, title: 'IDENTITY CHECK', pinButton: true });
  let run = 0; // a newer scan or the PIN pad ends the older scan loop
  let { pinOnly } = st;

  return new Promise((resolve) => {
    const granted = async () => {
      run++;
      scr.swap.hidden = true;
      scr.progress = 1;
      scr.setStep(SCAN_STEPS.length);
      scr.setMood('ok');
      scr.say('ACCESS GRANTED', 'ยินดีต้อนรับกลับครับ');
      sfx.done();
      await wait(700);
      await scr.close({ ok: true });
      resolve(st);
    };

    const denied = (why) => {
      sfx.error();
      scr.setMood('bad');
      scr.say('ACCESS DENIED', why);
    };

    const pin = (why = '') => {
      run++;
      scr.setMood('');
      scr.progress = 0;
      scr.setStep(0);
      scr.say('PIN REQUIRED', why || 'พิมพ์รหัส 6 หลัก');
      scr.showPin('รหัสสำรอง', async (code) => {
        const r = await api.invoke('face:unlock-pin', code);
        if (r.ok) await granted();
        else denied(r.error);
      });
      scr.swap.textContent = 'สแกนใบหน้า';
      scr.swap.hidden = pinOnly || !st.ready;
      scr.swap.onclick = scan;
    };

    const loop = async (live) => {
      const flow = new ScanFlow();
      let seen = performance.now();
      while (live()) {
        const f = await scr.frame(flow.wantVector);
        if (!f || !live()) return;
        const hint = flow.feed(f);
        scr.progress = flow.progress;
        const step = { find: 0, read: 1, blink: 2, verify: 3, done: 3 }[flow.phase];
        if (step !== scr.step) scr.setStep(step);
        scr.say(['SCANNING', 'MAPPING FACE', 'BLINK TO CONFIRM', 'VERIFYING'][step], hint || 'กำลังตรวจสอบ');
        if (f.count) seen = performance.now();
        else if (performance.now() - seen > IDLE_MS) {
          scr.stopCamera();
          scr.say('PAUSED', 'ไม่เห็นใครหน้ากล้อง จึงปิดกล้องไว้ก่อน');
          scr.swap.textContent = 'สแกนอีกครั้ง';
          scr.swap.onclick = scan;
          return;
        }
        if (flow.phase !== 'done') continue;
        const r = await api.invoke('face:unlock', { vectors: flow.probes });
        if (r.ok) return granted(); // even if the PIN pad was opened meanwhile: the lock is open now
        if (!live()) return;
        pinOnly = !!r.pinOnly;
        denied(r.error);
        await wait(1800);
        if (!live()) return;
        if (pinOnly) return pin(r.error);
        scr.setMood('');
        flow.reset();
      }
    };

    const scan = async () => {
      const me = ++run;
      const live = () => me === run;
      scr.hidePin();
      scr.setMood('');
      scr.swap.hidden = false;
      scr.swap.textContent = 'ใช้รหัส PIN';
      scr.swap.onclick = () => pin();
      scr.say('INITIALIZING', 'กำลังเตรียมกล้อง');
      try {
        if (await scr.startCamera(live)) await loop(live);
      } catch (err) {
        if (live()) pin(`${err.message} ใช้รหัส PIN แทนได้`);
      }
    };

    if (pinOnly || !st.ready) pin(st.ready ? '' : 'ไม่พบไฟล์อ่านใบหน้า ใช้รหัส PIN แทน');
    else scan();
  });
}

/** Register the face and a PIN. Resolves { ok, error? }; a cancel gives { ok: false }. */
export function enrolFace(api, { deviceId = '', currentPin = '' } = {}) {
  const scr = new FaceScreen({ api, deviceId, steps: ENROL_STEPS, title: 'FACE REGISTRATION', canCancel: true });
  return new Promise((resolve) => {
    let result = { ok: false };
    scr.onClosed = () => resolve(result);
    const fail = (error) => {
      result = { ok: false, error };
      scr.close();
    };

    const save = async (vectors, pin) => {
      const r = await api.invoke('face:enrol', { vectors, pin, currentPin }).catch((err) => ({ ok: false, error: err.message }));
      if (!r.ok) return fail(r.error);
      result = r;
      scr.setStep(ENROL_STEPS.length);
      scr.setMood('ok');
      scr.say('REGISTERED', 'ลงทะเบียนเรียบร้อยแล้วครับ');
      sfx.done();
      await wait(900);
      return scr.close({ ok: true });
    };

    const askPin = (vectors) => {
      scr.setStep(3);
      scr.progress = 1;
      scr.say('BACKUP PIN', 'ตั้งรหัสตัวเลข 6 หลัก ไว้ใช้ตอนสแกนไม่ได้');
      scr.showPin('ตั้งรหัส PIN', (first) => {
        scr.say('BACKUP PIN', 'พิมพ์รหัสเดิมอีกครั้ง');
        scr.showPin('ยืนยันรหัส PIN', (second) => {
          if (second === first) return save(vectors, first);
          sfx.error();
          askPin(vectors);
          scr.setMood('bad');
          return scr.say('', 'รหัสสองครั้งไม่ตรงกัน ตั้งใหม่อีกครั้ง');
        });
      });
    };

    (async () => {
      try {
        if (!await scr.startCamera()) return;
        const flow = new EnrolFlow();
        while (!flow.done) {
          const f = await scr.frame(flow.wantVector);
          if (!f) return;
          const hint = flow.feed(f);
          scr.progress = flow.progress;
          if (flow.pose !== scr.step && !flow.done) scr.setStep(flow.pose);
          scr.say('CAPTURING', hint);
        }
        askPin(flow.vectors);
      } catch (err) {
        if (!scr.closed) fail(err.message);
      }
    })();
  });
}
