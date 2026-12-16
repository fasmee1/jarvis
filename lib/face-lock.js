'use strict';
// Face lock at launch: who may open JARVIS. Runs in the main process, so the page can only
// hand over face vectors or a PIN and never decides by itself.
// Stored in one file encrypted with the operating system (Electron safeStorage → Windows DPAPI):
// the face vectors (no pictures) and a salted hash of the PIN.
// This keeps other people from casually using JARVIS. It is not a defence against someone who
// controls the Windows account: they can delete the file or change the app.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DIM = 128; // SFace vector length
const MATCH = 0.45; // cosine; OpenCV's reference threshold for SFace is 0.363, this is stricter
const MATCH_FLOOR = 0.3; // no single frame may look like somebody else
const SAME_PERSON = 0.363; // every enrolment frame against the first (frontal) one
const MIN_PROBES = 5;
const MAX_FACE_FAILS = 5; // then only the PIN works until the next launch
const MAX_PIN_FAILS = 5; // then a wait that doubles with every further miss
const PIN_WAIT_MS = 30000;
const PIN_WAIT_MAX_MS = 15 * 60000;

const PIN_RE = /^\d{6}$/;

/** Unit vector, or an error for anything that is not a usable face vector. */
function unit(x) {
  if (!Array.isArray(x) || x.length !== DIM || !x.every((n) => typeof n === 'number' && Number.isFinite(n))) throw new Error('ข้อมูลใบหน้าไม่ถูกต้อง');
  const len = Math.hypot(...x);
  if (!(len > 1e-6)) throw new Error('ข้อมูลใบหน้าไม่ถูกต้อง');
  return x.map((n) => n / len);
}

const dot = (a, b) => a.reduce((s, n, i) => s + n * b[i], 0);

function vectors(list, min, max) {
  if (!Array.isArray(list) || list.length < min || list.length > max) throw new Error('จำนวนข้อมูลใบหน้าไม่ถูกต้อง');
  return list.map(unit);
}

/** Do these frames show the enrolled person? Both sides are unit vectors. */
function matches(probes, templates) {
  const scores = probes.map((p) => Math.max(...templates.map((t) => dot(p, t)))).sort((a, b) => a - b);
  return scores[0] >= MATCH_FLOOR && scores[Math.floor((scores.length - 1) / 2)] >= MATCH;
}

const hashPin = (pin, salt) => crypto.scryptSync(pin, Buffer.from(salt, 'hex'), 32).toString('hex');

class FaceLock {
  /** o: { dir, safeStorage, now? } */
  constructor({ dir, safeStorage, now = Date.now }) {
    this.file = path.join(dir, 'face-lock.bin');
    this.ss = safeStorage;
    this.now = now;
    this.faceFails = 0;
    this.unreadable = false;
    this.rec = this._read();
    this.locked = !!(this.rec && this.rec.enabled);
  }

  _read() {
    if (!fs.existsSync(this.file)) return null;
    try {
      const r = JSON.parse(this.ss.decryptString(fs.readFileSync(this.file)));
      vectors(r.templates, 1, 60);
      if (typeof r.pinHash !== 'string' || typeof r.salt !== 'string') throw new Error('bad record');
      return r;
    } catch {
      this.unreadable = true; // damaged, or from another Windows account: register again
      return null;
    }
  }

  _write(rec) {
    if (!this.ss || !this.ss.isEncryptionAvailable()) throw new Error('Windows ยังเข้ารหัสที่เก็บข้อมูลไม่ได้ จึงไม่บันทึกใบหน้า');
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.tmp', this.ss.encryptString(JSON.stringify(rec)), { mode: 0o600 });
    fs.renameSync(this.file + '.tmp', this.file);
    this.rec = rec;
    this.unreadable = false;
  }

  status() {
    return {
      locked: this.locked,
      enrolled: !!this.rec,
      enabled: !!(this.rec && this.rec.enabled),
      unreadable: this.unreadable,
      pinOnly: this.faceFails >= MAX_FACE_FAILS,
      waitMs: this._waitMs(),
    };
  }

  _waitMs() {
    return this.rec ? Math.max(0, (this.rec.pinUntil || 0) - this.now()) : 0;
  }

  /** Checks the PIN and counts misses on disk, so a restart does not reset the wait. */
  checkPin(pin) {
    if (!this.rec) return { ok: false, error: 'ยังไม่ได้ลงทะเบียนใบหน้า' };
    const waitMs = this._waitMs();
    if (waitMs) return { ok: false, waitMs, error: `ใส่รหัสผิดหลายครั้ง รออีก ${Math.ceil(waitMs / 1000)} วินาที` };
    const right = PIN_RE.test(pin) && crypto.timingSafeEqual(Buffer.from(hashPin(pin, this.rec.salt), 'hex'), Buffer.from(this.rec.pinHash, 'hex'));
    if (right) {
      if (this.rec.pinFails) this._write({ ...this.rec, pinFails: 0, pinUntil: 0 });
      return { ok: true };
    }
    const pinFails = (this.rec.pinFails || 0) + 1;
    const wait = pinFails < MAX_PIN_FAILS ? 0 : Math.min(PIN_WAIT_MAX_MS, PIN_WAIT_MS * 2 ** (pinFails - MAX_PIN_FAILS));
    this._write({ ...this.rec, pinFails, pinUntil: wait ? this.now() + wait : 0 });
    return { ok: false, waitMs: wait, error: wait ? `รหัสไม่ถูกต้อง รออีก ${Math.ceil(wait / 1000)} วินาที` : 'รหัสไม่ถูกต้อง' };
  }

  unlockPin(pin) {
    const r = this.checkPin(pin);
    if (r.ok) this.locked = false;
    return r;
  }

  unlockFace(probes) {
    if (!this.rec) return { ok: false, error: 'ยังไม่ได้ลงทะเบียนใบหน้า' };
    if (this.faceFails >= MAX_FACE_FAILS) return { ok: false, pinOnly: true, error: 'สแกนไม่ผ่านหลายครั้ง ใช้รหัส PIN แทน' };
    if (matches(vectors(probes, MIN_PROBES, 30), this.rec.templates)) {
      this.faceFails = 0;
      this.locked = false;
      return { ok: true };
    }
    this.faceFails++;
    const pinOnly = this.faceFails >= MAX_FACE_FAILS;
    return { ok: false, pinOnly, error: pinOnly ? 'สแกนไม่ผ่านหลายครั้ง ใช้รหัส PIN แทน' : 'ใบหน้าไม่ตรงกับที่ลงทะเบียนไว้' };
  }

  /** Register (or replace) the face and PIN. Replacing needs the current PIN. */
  enrol({ templates, pin, currentPin }) {
    if (this.rec) {
      const r = this.checkPin(currentPin);
      if (!r.ok) return r;
    }
    if (!PIN_RE.test(pin)) return { ok: false, error: 'รหัส PIN ต้องเป็นตัวเลข 6 หลัก' };
    const t = vectors(templates, 6, 60);
    if (t.some((x) => dot(x, t[0]) < SAME_PERSON)) return { ok: false, error: 'ภาพใบหน้าแต่ละมุมไม่ตรงกัน ลองใหม่ในที่สว่างกว่านี้' };
    const salt = crypto.randomBytes(16).toString('hex');
    this._write({ v: 1, enabled: true, templates: t, salt, pinHash: hashPin(pin, salt), pinFails: 0, pinUntil: 0 });
    this.faceFails = 0;
    return { ok: true };
  }

  setEnabled(enabled, pin) {
    const r = this.checkPin(pin);
    if (r.ok) this._write({ ...this.rec, enabled });
    return r;
  }

  remove(pin) {
    const r = this.checkPin(pin);
    if (!r.ok) return r;
    fs.rmSync(this.file, { force: true });
    this.rec = null;
    return r;
  }
}

// The only channels that answer while JARVIS is locked (main.js handle()).
const LOCKED_CHANNELS = new Set(['face:status', 'face:model', 'face:unlock', 'face:unlock-pin', 'window:control']);

module.exports = { FaceLock, LOCKED_CHANNELS, MATCH, DIM };
