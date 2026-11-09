'use strict';
// Google credentials on disk, encrypted with the operating system (Electron's safeStorage → Windows DPAPI).
// If encryption is not available nothing is written: a token is never stored as plain text.

const fs = require('fs');
const path = require('path');

class TokenStore {
  /** o: { dir, safeStorage: { isEncryptionAvailable(), encryptString(s), decryptString(buf) } } */
  constructor({ dir, safeStorage }) {
    this.dir = dir;
    this.ss = safeStorage;
  }

  available() {
    try { return !!(this.ss && this.ss.isEncryptionAvailable()); } catch { return false; }
  }

  _file(name) {
    if (!/^[a-z-]{1,20}$/.test(name)) throw new Error('bad name');
    return path.join(this.dir, `google-${name}.bin`);
  }

  read(name) {
    if (!this.available()) return null;
    try {
      return JSON.parse(this.ss.decryptString(fs.readFileSync(this._file(name))));
    } catch {
      return null; // missing, or encrypted for another Windows user: treated as "not there"
    }
  }

  write(name, value) {
    if (!this.available()) throw new Error('Windows ยังเข้ารหัสที่เก็บข้อมูลไม่ได้ จึงไม่บันทึกกุญแจไว้ในเครื่อง');
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this._file(name), this.ss.encryptString(JSON.stringify(value)), { mode: 0o600 });
  }

  remove(name) {
    try { fs.unlinkSync(this._file(name)); } catch { /* already gone */ }
  }
}

module.exports = { TokenStore };
