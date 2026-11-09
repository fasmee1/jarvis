'use strict';
// Google sign-in the way Google allows for desktop apps: the user approves in their normal browser
// (OAuth 2.0 + PKCE, answer comes back to a one-shot server on 127.0.0.1). JARVIS never sees a password.
// No Electron imports: the browser opener, fetch and the token store are passed in (unit-tested).

const http = require('http');
const crypto = require('crypto');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

// the least that does the job: events (read + add), mail read-only, Drive names / links read-only
const SCOPES = {
  calendar: 'https://www.googleapis.com/auth/calendar.events',
  mail: 'https://www.googleapis.com/auth/gmail.readonly',
  drive: 'https://www.googleapis.com/auth/drive.metadata.readonly',
};
const SCOPE_NAMES = { [SCOPES.calendar]: 'ปฏิทิน (ดู/เพิ่มนัด)', [SCOPES.mail]: 'อีเมล (อ่านอย่างเดียว)', [SCOPES.drive]: 'ไดรฟ์ (ดูชื่อไฟล์)' };

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function pkcePair() {
  const verifier = b64url(crypto.randomBytes(48));
  return { verifier, challenge: b64url(crypto.createHash('sha256').update(verifier).digest()) };
}

function buildAuthUrl({ clientId, redirectUri, scopes, state, challenge }) {
  const u = new URL(AUTH_URL);
  u.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: scopes.join(' '),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    access_type: 'offline', // a refresh token, so it stays connected
    prompt: 'consent',
    hl: 'th',
  }).toString();
  return u.toString();
}

/** What the user must be told when the Google Cloud setup is not ready. */
function validateClient(json) {
  const c = json && (json.installed || json.web);
  if (!c || typeof c.client_id !== 'string' || !/\.apps\.googleusercontent\.com$/.test(c.client_id)) {
    return { ok: false, error: 'ไฟล์นี้ไม่ใช่ไฟล์รหัสแอปจาก Google (ต้องมี client_id ที่ลงท้าย .apps.googleusercontent.com)' };
  }
  if (!json.installed) return { ok: false, error: 'ต้องสร้างรหัสแอปชนิด “แอปบนเดสก์ท็อป (Desktop app)” ไฟล์นี้เป็นชนิดเว็บ' };
  return { ok: true, clientId: c.client_id, clientSecret: typeof c.client_secret === 'string' ? c.client_secret : '' };
}

class GoogleAuth {
  /**
   * o: { store: TokenStore, openExternal(url), fetch?, scopes?: string[], timeoutMs?, now? }
   */
  constructor(o) {
    this.store = o.store;
    this.openExternal = o.openExternal;
    this.fetch = o.fetch || globalThis.fetch;
    this.scopes = o.scopes || Object.values(SCOPES);
    this.timeoutMs = o.timeoutMs || 180000;
    this.now = o.now || (() => Date.now());
    this.access = null; // { token, exp } kept in memory only
    this._refreshing = null;
    this._connecting = false;
  }

  client() {
    const c = this.store.read('client');
    return c && c.clientId ? c : null;
  }

  setClient(json) {
    const v = validateClient(json);
    if (!v.ok) return v;
    if (!this.store.available()) return { ok: false, error: 'Windows ยังเข้ารหัสที่เก็บข้อมูลไม่ได้ จึงไม่บันทึกรหัสแอป' };
    this.store.write('client', { clientId: v.clientId, clientSecret: v.clientSecret });
    return { ok: true };
  }

  status() {
    const token = this.store.read('token');
    return {
      ok: true,
      encryption: this.store.available(),
      configured: !!this.client(),
      connected: !!(token && token.refresh_token),
      scopes: token && token.scope ? String(token.scope).split(' ').map((s) => SCOPE_NAMES[s]).filter(Boolean) : [],
    };
  }

  async _post(url, params) {
    const res = await this.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() });
    let body = {};
    try { body = await res.json(); } catch { /* empty body */ }
    return { ok: res.ok, status: res.status, body };
  }

  /** Open the browser, wait for the user's answer, keep the refresh token. */
  async connect() {
    if (!this.store.available()) return { ok: false, error: 'Windows ยังเข้ารหัสที่เก็บข้อมูลไม่ได้ จึงไม่เชื่อมต่อ (ไม่เก็บกุญแจแบบไม่เข้ารหัส)' };
    const client = this.client();
    if (!client) return { ok: false, error: 'ยังไม่ได้เลือกไฟล์รหัสแอปจาก Google' };
    if (this._connecting) return { ok: false, error: 'กำลังรอคุณกดอนุญาตอยู่ในเบราว์เซอร์' };
    this._connecting = true;
    const { verifier, challenge } = pkcePair();
    const state = b64url(crypto.randomBytes(16));
    const server = http.createServer();
    try {
      await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
      const redirectUri = `http://127.0.0.1:${server.address().port}`;
      const answer = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('หมดเวลารอการอนุญาต (3 นาที) ลองกดเชื่อมต่อใหม่')), this.timeoutMs);
        server.on('request', (req, res) => {
          const u = new URL(req.url, redirectUri);
          const page = (ok, msg) => {
            res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(`<!doctype html><meta charset="utf-8"><title>JARVIS</title><body style="font:20px sans-serif;text-align:center;margin-top:20vh"><h2>${msg}</h2><p>ปิดหน้านี้แล้วกลับไปที่ JARVIS ได้เลย</p>`);
          };
          if (u.pathname !== '/') { res.writeHead(404); res.end(); return; }
          if (u.searchParams.get('state') !== state) { page(false, 'คำขอนี้ไม่ตรงกับที่ JARVIS ส่งไป จึงไม่รับ'); return; } // someone else's request: ignored, keep waiting
          clearTimeout(timer);
          const err = u.searchParams.get('error');
          const code = u.searchParams.get('code');
          if (err || !code) { page(false, 'ไม่ได้รับอนุญาต'); reject(new Error(err === 'access_denied' ? 'คุณไม่ได้กดอนุญาต' : `Google ตอบกลับว่า ${err || 'ไม่มีรหัส'}`)); return; }
          page(true, 'เชื่อมต่อ Google สำเร็จแล้ว');
          resolve({ code, redirectUri });
        });
      });
      answer.catch(() => {}); // a late rejection must not crash if openExternal throws first
      await this.openExternal(buildAuthUrl({ clientId: client.clientId, redirectUri, scopes: this.scopes, state, challenge }));
      const { code } = await answer;
      const r = await this._post(TOKEN_URL, {
        code,
        client_id: client.clientId,
        ...(client.clientSecret ? { client_secret: client.clientSecret } : {}),
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        code_verifier: verifier,
      });
      if (!r.ok || !r.body.refresh_token) {
        return { ok: false, error: r.ok ? 'Google ไม่ส่งกุญแจต่ออายุมา ลองกดเชื่อมต่อใหม่' : `Google ไม่รับคำขอ (${r.body.error_description || r.body.error || r.status})` };
      }
      this.store.write('token', { refresh_token: r.body.refresh_token, scope: r.body.scope || '', connectedAt: this.now() });
      this.access = r.body.access_token ? { token: r.body.access_token, exp: this.now() + (Number(r.body.expires_in) || 3600) * 1000 } : null;
      return { ok: true, ...this.status() };
    } catch (err) {
      return { ok: false, error: err.message };
    } finally {
      this._connecting = false;
      server.close();
    }
  }

  /** A valid access token (refreshed when needed). Throws with .code 'NOT_CONNECTED' | 'EXPIRED'. */
  async accessToken() {
    if (this.access && this.access.exp > this.now() + 60000) return this.access.token;
    if (!this._refreshing) this._refreshing = this._refresh().finally(() => { this._refreshing = null; });
    return this._refreshing;
  }

  async _refresh() {
    const token = this.store.read('token');
    const client = this.client();
    if (!token || !token.refresh_token || !client) throw Object.assign(new Error('ยังไม่ได้เชื่อมต่อ Google (ไปที่ ตั้งค่า → Google แล้วกดเชื่อมต่อ)'), { code: 'NOT_CONNECTED' });
    const r = await this._post(TOKEN_URL, {
      client_id: client.clientId,
      ...(client.clientSecret ? { client_secret: client.clientSecret } : {}),
      refresh_token: token.refresh_token,
      grant_type: 'refresh_token',
    });
    if (!r.ok) {
      if (r.body && r.body.error === 'invalid_grant') {
        // revoked, or Google's 7-day limit for apps in test mode
        this.store.remove('token');
        this.access = null;
        throw Object.assign(new Error('การอนุญาต Google หมดอายุ (โหมดทดสอบของ Google ให้อยู่ 7 วัน) กดเชื่อมต่อใหม่ที่ ตั้งค่า → Google'), { code: 'EXPIRED' });
      }
      throw new Error(`ต่ออายุกุญแจ Google ไม่สำเร็จ (${(r.body && (r.body.error_description || r.body.error)) || r.status})`);
    }
    this.access = { token: r.body.access_token, exp: this.now() + (Number(r.body.expires_in) || 3600) * 1000 };
    return this.access.token;
  }

  forgetAccessToken() {
    this.access = null;
  }

  /** Revoke at Google (best effort) and forget everything stored. */
  async disconnect() {
    const token = this.store.read('token');
    if (token && token.refresh_token) {
      try { await this._post(REVOKE_URL, { token: token.refresh_token }); } catch { /* offline: still forget it here */ }
    }
    this.store.remove('token');
    this.access = null;
    return { ok: true, ...this.status() };
  }
}

module.exports = { GoogleAuth, SCOPES, pkcePair, buildAuthUrl, validateClient, AUTH_URL, TOKEN_URL, REVOKE_URL };
