'use strict';
// Order: Gemini (if enabled, keyed and under its daily cap) → Edge neural voices
// (online) → Windows OneCore voices. After a failure Edge is skipped for a
// short cooldown so every segment of a reply doesn't wait on a dead connection
// (Gemini keeps its own cooldown).

const { EdgeTts } = require('./edge');

const COOLDOWN_MS = 60000;
const EDGE_TRY_MS = 4500; // per attempt (was 15 s)
const EDGE_HEDGE_MS = 1800; // start a second try when the first has not answered by then
const EDGE_LAST_MS = 10000; // last try, used when there is no local Thai voice to fall back to
const MAX_PARALLEL = 3; // the renderer synthesizes segments concurrently

class HybridTts {
  constructor({ edge, fallback, gemini = null }) {
    this.edge = edge;
    this.fallback = fallback;
    this.gemini = gemini;
    this.geminiTail = Promise.resolve(); // Gemini requests run one at a time (tight free-tier rate)
    this.edgeDownUntil = 0;
    this.active = 0;
    this.waiting = [];
  }

  async voices() {
    let local = [];
    try { local = await this.fallback.voices(); } catch { /* not windows */ }
    return [...(await this.edge.voices()), ...local];
  }

  async _slot(fn) {
    if (this.active >= MAX_PARALLEL) await new Promise((r) => this.waiting.push(r));
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      const next = this.waiting.shift();
      if (next) next();
    }
  }

  /** First success of up to two Edge tries (the second starts if the first is slow or has failed). */
  _hedged(text, opts) {
    const once = () => this._slot(() => this.edge.synthesize(text, { ...opts, timeoutMs: EDGE_TRY_MS }));
    return new Promise((resolve, reject) => {
      let failed = 0;
      let started = 1;
      const fail = () => {
        if (++failed >= 2) return reject(new Error('Edge TTS failed'));
        if (started < 2) start(); // the first one failed fast: try again at once
      };
      const start = () => {
        started++;
        once().then(resolve, fail);
      };
      once().then(resolve, fail);
      setTimeout(() => { if (started < 2) start(); }, EDGE_HEDGE_MS);
    });
  }

  /** @returns {Promise<Buffer>} MP3 (Edge) or WAV (fallback) bytes */
  async synthesize(text, opts = {}) {
    // An explicitly chosen Windows voice is respected; otherwise Gemini goes first.
    if (this.gemini && (!opts.voice || EdgeTts.isEdgeVoice(opts.voice)) && this.gemini.available()) {
      const run = this.geminiTail.then(() => (this.gemini.available() ? this.gemini.synthesize(text, opts) : null));
      this.geminiTail = run.catch(() => {});
      try {
        const wav = await run;
        if (wav) return wav;
      } catch { /* the provider set its own cooldown; fall through to Edge */ }
    }
    if (EdgeTts.isEdgeVoice(opts.voice)) {
      if (Date.now() >= this.edgeDownUntil) {
        // Edge is online and sometimes hangs (about 1 in 4 connections): start a second try if the first
        // has not answered after EDGE_HEDGE_MS and take whichever finishes first. A hang then costs ~2 s
        // instead of the robotic Windows voice for a minute.
        try {
          return await this._hedged(text, opts);
        } catch {
          this.edgeDownUntil = Date.now() + COOLDOWN_MS;
        }
      }
      // mark the bytes so callers can tell this is the local Windows voice (per call, not shared state)
      let local;
      try {
        local = await this.fallback.synthesize(text, { ...opts, voice: '' });
      } catch {
        // No local Thai voice on this PC: skipping Edge for the cooldown would mean a silent minute,
        // so keep asking Edge, with a longer timeout.
        const mp3 = await this._slot(() => this.edge.synthesize(text, { ...opts, timeoutMs: EDGE_LAST_MS }));
        this.edgeDownUntil = 0;
        return mp3;
      }
      return Object.assign(local, { local: true });
    }
    return this.fallback.synthesize(text, opts);
  }

  dispose() {
    this.edge.dispose();
    this.fallback.dispose();
  }
}

module.exports = { HybridTts };
