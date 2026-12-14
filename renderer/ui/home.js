// Home instrument controller: scales the 1920×1080 stage to the window,
// runs the render loop and turns real app signals into visuals.

import './ease.js';
import { W, H, CORE, pickLayout, setLayoutStyle } from './layout.js';
import { HudReactor, normState } from './hud-reactor.js';
import { HudBackdrop } from './hud-backdrop.js';
import { Grid } from './grid.js';
import { Core } from './core.js';
import { Cards } from './cards.js';
import { Ticks } from './ticks.js';
import { Docking } from './docking.js';
import { ParticleCore } from './particle-core.js';
import { Bento, dotFor, BENTO_POINTS } from './bento.js';
import { STYLES } from './style-mode.js';
import { designHidden } from './design-state.js';
import { normQuality, frameStep, nextDue } from './frame-rate.js';

const $ = (id) => document.getElementById(id);
const R_VIS = 306; // reactor visual radius at scale 1 (stage px), as in ui/stage-viewer.js

// Under a minute: "12.3s"; longer: "m:ss" / "h:mm:ss" so a long standby never grows a huge number.
export function formatElapsed(ms) {
  const s = Math.max(0, ms) / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const t = Math.floor(s);
  const p = (n) => String(n).padStart(2, '0');
  const m = Math.floor(t / 60) % 60;
  const h = Math.floor(t / 3600);
  return h ? `${h}:${p(m)}:${p(t % 60)}` : `${m}:${p(t % 60)}`;
}

const normStyle = (s) => (STYLES.includes(s) ? s : 'calm');

/** One handle for the reactors (calm canvas + holographic HUD / HUD svg / bento particle sphere): state goes to all, drawing only to the active one. */
class CoreSwitch {
  constructor(calm, hud, bento) {
    this.calm = calm;
    this.hud = hud;
    this.bento = bento; // bento layer: owns the sphere canvas and where the sphere sits
    this.particles = null; // bento style: ui/particle-core.js, created on use
    this.active = calm;
    this.holo = null; // calm style: the holographic HUD (vendor/hud-design.min.js), loaded on first use
    this.introPending = true; // the first design core holds its boot intro for ui/boot.js
    this.designEl = document.getElementById('design-bg');
    // the orb's copy above popups while it sits in the bottom-left badge (see placeOrb)
    this.badgeCanvas = document.createElement('canvas');
    this.badgeCanvas.className = 'design-badge';
    this.badgeCanvas.setAttribute('aria-hidden', 'true');
    calm.canvas.before(this.badgeCanvas);
    // whichever way the boot went (short path, other style), the HUD is live from here on
    addEventListener('app:ready', () => {
      this.introPending = false;
      if (this.holo && !this.holo.introDone) this.holo.skipIntro();
    }, { once: true });
    this.last = { state: 'STANDBY', scale: 1, reduced: false, balanced: false, covered: false, fps: 60 };
    for (const m of ['setState', 'setSignals', 'pulseActivity', 'wake', 'setFollow', 'setNodes', 'flashNode', 'holdNode', 'setHover', 'setDocked', 'resize']) {
      this[m] = (...a) => {
        this.calm[m](...a);
        this.hud[m](...a);
        if (this.holo && this.holo[m]) this.holo[m](...a);
        if (this.particles && this.particles[m]) this.particles[m](...a);
      };
    }
    const setState = this.setState;
    this.setState = (s) => { this.last.state = s; setState(s); };
    const resize = this.resize;
    this.resize = (k) => { this.last.scale = k; resize(k); };
  }

  get quality() { return this.calm.quality; }
  set quality(q) { this.calm.quality = q; this.hud.setQuality(q); if (this.holo) this.holo.setQuality(q); if (this.particles) this.particles.setQuality(q); }
  get mini() { return this.calm.mini; }
  set mini(v) { this.calm.mini = v; }
  frame(now, dt) {
    if (this.particles && this.active === this.particles) {
      const o = this.bento.tick(dt, this.last.reduced);
      if (o) {
        this.particles.place(o.x, o.y, o.r);
        this.particles.dotPx = dotFor(o.r); // smaller dots on the small (docked) sphere
      }
      this.particles.resize();
    }
    this.active.frame(now, dt); // the design core runs its own animation loop
  }
  /** Bento: ms until the mask is whole (the voice waits for it); 0 for the other reactors. */
  /** Show a feeling on the particle mask (bento only). */
  express(name) { if (this.particles && this.active === this.particles) this.particles.express(name); }
  /** A sentence starts being spoken: small automatic gestures on the mask. */
  cue(text) { if (this.particles && this.active === this.particles) this.particles.cue(text); }
  /** Turn the particles into a picture for a few seconds (bento only). */
  showShape(name) { if (this.particles && this.active === this.particles) this.particles.showShape(name); }
  /** Calm: the holographic orb follows the reactor (popups shrink it to the bottom-left badge). */
  placeOrb(p) {
    this.last.place = p;
    this.badgeCanvas.parentElement.classList.toggle('orb-badge', !!(p && this.holo));
    if (this.holo) this.holo.placeOrb(p);
  }
  speakLead() { return this.particles && this.active === this.particles ? this.particles.intend() : 0; }
  beginBoot(order) { return this.calm.beginBoot(order); }
  endBoot() { this.calm.endBoot(); }
  setReduced(on) { this.last.reduced = !!on; this.calm.setReduced(on); this.hud.setReduced(on); if (this.holo) this.holo.setReduced(on); if (this.particles) this.particles.setReduced(on); }
  setBalanced(on) { this.last.balanced = !!on; if (this.holo) this.holo.setBalanced(on); this._syncPause(); }
  setFps(fps) { this.last.fps = fps === 30 ? 30 : 60; if (this.holo) this.holo.setFps(this.last.fps); }
  /** A full-screen page (settings, diagnostics, …) is over the home screen. */
  setCovered(on) { this.last.covered = !!on; this._syncPause(); }
  _syncPause() {
    if (this.holo) this.holo.setPaused(designHidden(this.last.balanced, this.last.covered, this.holo.introDone));
  }
  setStyle(style) { this.calm.setStyle(style); }
  use(style) {
    this.active = style === 'hud' ? this.hud : this.calm;
    this.hud.setActive(style === 'hud');
    this.calm.canvas.hidden = style !== 'calm';
    if (style === 'calm') this._holoOn();
    else this._holoOff();
    this.bento.setActive(style === 'bento');
    if (style === 'bento') this._particlesOn();
    else this._particlesOff();
  }

  /** Bento: the particle sphere; without WebGL the layout still shows. */
  _particlesOn() {
    if (!this.particles) {
      try {
        this.particles = new ParticleCore(document.getElementById('bento-orb'), { quality: this.calm.quality, reduced: this.last.reduced, points: BENTO_POINTS, dotPx: dotFor(400), mask: true, rain: true });
      } catch (err) {
        console.warn('[particles] WebGL unavailable:', err && err.message);
        this.active = { frame() {} };
        return;
      }
      this.particles.onLost = () => { this._particlesOff(); this.active = { frame() {} }; };
      this.particles.setState(this.last.state);
    }
    this.active = this.particles;
  }

  _particlesOff() {
    if (!this.particles) return;
    const p = this.particles;
    this.particles = null;
    try { p.dispose(); } catch { /* already gone */ }
    // a lost context cannot be reopened on the same element
    const old = document.getElementById('bento-orb');
    old.replaceWith(old.cloneNode(false));
  }

  /** Load the full-screen holographic HUD (vendor/hud-design.min.js); without WebGL the 2D calm reactor stays. */
  _holoOn() {
    if (this.holo || this._loading) return this._ready || Promise.resolve(null);
    this._loading = true;
    this._ready = import('./vendor/hud-design.min.js').then(({ createDesignCore }) => {
      this._loading = false;
      if (this.active !== this.calm || this.holo) return this.holo;
      try {
        this.holo = createDesignCore(this.designEl, { quality: this.calm.quality, reduced: this.last.reduced, balanced: this.last.balanced, fps: this.last.fps, intro: this.introPending });
      } catch (err) {
        console.warn('[design] WebGL unavailable, keeping the 2D reactor:', err && err.message);
        return null;
      }
      this.introPending = false;
      this.holo.onLost = () => this._holoOff();
      this.holo.setState(this.last.state);
      this.holo.setMirror(this.badgeCanvas);
      this._syncPause();
      this.placeOrb(this.last.place || null);
      this.calm.setHolo(true);
      document.getElementById('home').classList.add('design-on');
      return this.holo;
    }).catch((err) => {
      this._loading = false;
      console.warn('[design] failed to load:', err && err.message);
      return null;
    });
    return this._ready;
  }

  /** The design core once it runs (null without WebGL or in another style). */
  designReady() {
    return this.active === this.calm ? this._holoOn() : Promise.resolve(null);
  }

  /** Free the GPU resources (another style, or the context was lost). */
  _holoOff() {
    this.introPending = false;
    this.calm.setHolo(false);
    document.getElementById('home').classList.remove('design-on');
    this.badgeCanvas.parentElement.classList.remove('orb-badge');
    this._ready = null;
    if (!this.holo) return;
    const h = this.holo;
    this.holo = null;
    try { h.dispose(); } catch { /* already gone */ }
  }
}

export class Home {
  constructor({ onOpen, onCoreClick }) {
    this.root = $('home');
    this.stage = $('stage');
    this.grid = new Grid($('grid-bg'), $('grid-fx'));
    this.calmCore = new Core($('core'));
    this.hud = new HudReactor($('core-wrap'));
    this.bento = new Bento();
    this.core = new CoreSwitch(this.calmCore, this.hud, this.bento);
    this.backdrop = new HudBackdrop();
    this.ticks = new Ticks($('core-wrap'), $('core'));
    this.cards = new Cards({ container: $('cards'), leaders: $('leaders'), framing: $('framing'), core: this.core, tip: $('card-tip'), onOpen, onClose: (id) => this.docking && this.docking.close(id) });
    this.state = 'STANDBY';
    this.stateAt = performance.now();
    this.visible = true;
    this.quality = 'high';
    this.signals = { mic: null, tts: null };
    this.bandsProvider = null;
    this.speaking = false;
    this.layoutName = '';
    $('core-hit').addEventListener('click', () => onCoreClick());
    addEventListener('resize', () => this.resize());
    this._idle();
    this._applyStyle(normStyle(document.documentElement.dataset.style || 'hud'), true);
    this.resize();
    this.docking = new Docking(this);
    this.docking._sync();
    this._clock();
    this._last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  setQuality(q) {
    this.quality = normQuality(q);
    document.documentElement.dataset.quality = this.quality; // hud.css drops the costly glows by this
    const draw = this.quality === 'low' ? 'low' : 'high'; // the reactors only know two levels
    this.core.quality = draw;
    this.grid.quality = draw;
  }

  /** 'hud' | 'calm' | 'bento' (ui/style-mode.js): the reactor and the background redraw in the new look. */
  setStyle(style) {
    const next = normStyle(style);
    if (next === this.style) return;
    this._applyStyle(next, false);
  }

  _applyStyle(style, init) {
    this.style = style;
    setLayoutStyle(style);
    this.core.use(style);
    this.core.setStyle(style);
    this.grid.setStyle(style);
    this.backdrop.setActive(style === 'hud');
    // calm and bento: one card at a time, the dock state is per session
    this.cards.nodeAt = null; // no satellites: calm cards open from the open-all button and by voice
    if (this.docking) this.docking.setOrbital(style !== 'hud'); // bento: one card at a time, no satellites
    this.hud.onParallax = (px, py) => {
      this.backdrop.parallax(px, py);
      for (const c of this.cards.cards.values()) c.el.style.translate = `${(-px * (c.def.depth || 0) * 3).toFixed(2)}px ${(-py * (c.def.depth || 0) * 3).toFixed(2)}px`;
    };
    if (init) return;
    this.layoutName = ''; // rebuild the cards for the new composition
    this.resize();
    this._replay();
  }

  /** Reduced motion: the reactor holds still instead of breathing / orbiting. */
  setReduced(on) {
    this.core.setReduced(on);
  }

  /** Settings: draw the holographic scene at 30 or 60 frames per second. */
  setFps(fps) {
    this.core.setFps(fps);
  }

  /** Motion "balanced": the holographic background moves only while thinking. */
  setBalanced(on) {
    this.core.setBalanced(on);
  }

  /**
   * The voice is about to start (tts.js beforeRun). Bento, on screen: the orb starts turning into
   * the mask now and the first word waits this many ms for it. Anything else: 0 (no wait).
   */
  speakLead() {
    if (this.style !== 'bento' || !this.visible || this.paused) return 0;
    return this.core.speakLead();
  }

  /** A feeling Claude picked ([[face:...]]) on the bento mask. */
  express(name) { if (this.style === 'bento') this.core.express(name); }

  /** A sentence starts being spoken: blink-free small gestures (nod, tilt on a question). */
  cue(text) { if (this.style === 'bento') this.core.cue(text); }

  /** A picture Claude picked ([[shape:...]]) on the bento particles. */
  showShape(name) { if (this.style === 'bento') this.core.showShape(name); }

  setVisible(v) {
    this.visible = v;
    this.core.setCovered(!v);
  }

  /** Minimized / hidden: stop drawing the reactor (the Floating Orb shows the state). */
  setPaused(p) {
    this.paused = !!p;
  }

  resize() {
    const scale = Math.min(innerWidth / W, innerHeight / H);
    // snap the stage origin so the window grid and the stage grid coincide
    const ox = Math.round((innerWidth - W * scale) / 2);
    const oy = Math.round((innerHeight - H * scale) / 2 + (this.style === 'hud' ? 12.3 * scale : 0)); // HUD: core centre sits at 481/940 like the reference
    this.t = { scale, ox, oy };
    this.stage.style.transform = `translate(${ox}px, ${oy}px) scale(${scale})`;
    this.grid.resize(this.t);
    this.core.resize(scale);
    if (this.cards) this._placeOrb();
    const layout = pickLayout(innerWidth, innerHeight);
    if (layout.name !== this.layoutName) {
      this.layoutName = layout.name;
      this.cards.build(layout);
      this._replay();
    }
  }

  /** Write the reactor group's transform (camera mode moves/scales it as one piece). */
  applyReactor() {
    const R = this.cards.reactor;
    const wrap = $('core-wrap');
    if (R.x === 0 && R.y === 0 && R.s === 1 && R.r === 0) wrap.style.transform = '';
    else wrap.style.transform = `translate(${R.x}px, ${R.y}px) rotate(${R.r}deg) scale(${R.s})`;
    this._placeOrb();
  }

  /** Where the reactor is in window px, for the calm style's WebGL orb (null = home position). */
  _placeOrb() {
    const R = this.cards.reactor;
    const t = this.t;
    if (!t || (R.x === 0 && R.y === 0 && R.s === 1)) { this.core.placeOrb(null); return; }
    // half = half the 720 px core box, so the copy fills the box the reactor (and this canvas) scales with
    this.core.placeOrb({ cx: t.ox + (CORE.x + R.x) * t.scale, cy: t.oy + (CORE.y + R.y) * t.scale, s: R.s, r: R_VIS * R.s * t.scale, half: 360 * R.s * t.scale });
  }

  _replay() {
    // re-apply cached values after a rebuild
    const c = this.cache || {};
    if (c.reply) this.cards.setReply(c.reply.text, c.reply.prog);
    this.cards.setLatency(c.latency || []);
    this.cards.setStep(c.step || null);
    this.cards.setTokens(c.tokens ?? null);
    if (c.usage) this.cards.setUsage(c.usage);
    this.cards.setMic(null, {});
    this.cards.setTts(null, { engine: c.engine || 'none' });
  }

  // ---------- inputs from the app (real data only) ----------

  /** view: optional { label, tone: 'tert' } — hands-free shows its own status text. */
  setState(st, sub, view = null) {
    if (st !== this.state) {
      this.state = st;
      this.stateAt = performance.now();
      this.core.setState(st);
    }
    this._label = { st, sub, view };
    if (this.booting) return; // boot sequence owns the label until Ready
    this.applyLabel();
  }

  /** Write the current state into the core readout. */
  applyLabel() {
    const { st, sub, view } = this._label || { st: this.state, sub: '' };
    const lab = $('state-label');
    lab.textContent = view && view.label != null ? view.label : st.replace(/_/g, ' ');
    lab.className = `state-label${st === 'ERROR' ? ' err' : st === 'AWAITING_APPROVAL' ? ' att' : ''}${view && view.tone ? ' ' + view.tone : ''}`;
    $('state-sub').textContent = sub || '';
  }

  /** rms: real mic RMS (0..1) or null when the mic is closed */
  mic(rms, { listening }) {
    this.signals.mic = rms;
    const db = rms == null ? null : rms > 0 ? 20 * Math.log10(rms) : -90;
    this.cards.setMic(db, { listening, active: rms != null });
  }

  /** level: real output envelope 0..1, or null when not measurable */
  tts(level, { speaking, engine }) {
    this.speaking = speaking;
    this.signals.tts = level;
    (this.cache ||= {}).engine = engine;
    this.cards.setTts(level == null ? null : Math.min(100, level * 100), { speaking, engine });
    this.cards.pushWave(level);
  }

  delta() {
    this.core.pulseActivity();
  }

  reply(text, prog) {
    (this.cache ||= {}).reply = { text, prog };
    this.cards.setReply(text, prog || {});
    if (prog && prog.total) this.core.setSignals({ progress: prog.spoken / prog.total });
  }

  latency(hist) {
    (this.cache ||= {}).latency = hist;
    this.cards.setLatency(hist);
  }

  step(s) {
    (this.cache ||= {}).step = s;
    this.cards.setStep(s);
  }

  tokens(n) {
    (this.cache ||= {}).tokens = n;
    if (!this.cache.usage) this.cards.setTokens(n); // real limits, once known, take the card
  }

  /** Real Claude Code usage (lib/usage): weekly % + reset on the Tokens card. */
  usage(snap) {
    if (!snap || !snap.limits) return;
    (this.cache ||= {}).usage = snap;
    this.cards.setUsage(snap);
  }

  // ---------- hands-free ----------
  /** Wake word heard: the reactor reacts once. */
  hfWake() {
    this.core.wake();
  }

  /** Follow-up countdown arc (ms) or null to hide. */
  hfFollow(ms) {
    this.core.setFollow(ms);
  }

  /** "● REC" in amber — only while a command is being recorded. */
  hfRec(on) {
    $('hf-rec').hidden = !on;
  }

  /**
   * One-line live transcript under the status text (≤ 60 characters,
   * ellipsized from the left). Secondary while speaking, primary when final;
   * an empty text fades the line out.
   */
  hfTranscript(text, final) {
    const el = $('hf-transcript');
    clearTimeout(this._trTimer);
    if (!text) {
      el.classList.add('fade');
      this._trTimer = setTimeout(() => { el.textContent = ''; }, 400);
      return;
    }
    const t = text.replace(/\s+/g, ' ').trim();
    // never start the cut on a Thai vowel / tone mark (U+0E31, U+0E34–0E3A, U+0E47–0E4E): it would render on a dotted circle
    el.textContent = t.length > 60 ? '…' + t.slice(-59).replace(/^[ัิ-ฺ็-๎]+/, '') : t;
    el.classList.remove('fade');
    el.classList.toggle('final', !!final);
  }

  /** Small "● CAM" indicator in the core readout while the camera is live. */
  setCamera(on) {
    $('core-cam').hidden = !on;
  }

  // ---------- loop ----------

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const due = nextDue(now, this._due || 0, frameStep(this.quality, this.state, this.speaking));
    if (due == null) return;
    this._due = due;
    const dt = Math.min(0.1, (now - this._last) / 1000);
    this._last = now;
    if (!this.visible || this.paused) return;

    // feed real levels into the core
    const st = this.state;
    let level = 0;
    let bands = null;
    if ((st === 'LISTENING' || st === 'FOLLOW_UP') && this.signals.mic != null) {
      level = Math.min(1, this.signals.mic * 7);
      bands = this.bandsProvider && this.bandsProvider('mic');
    } else if (this.speaking && this.signals.tts != null) {
      level = this.signals.tts;
      bands = this.bandsProvider && this.bandsProvider('tts');
    }
    this.core.setSignals({ level, bands });
    this.core.frame(now, dt);
    // calm: one card at a time without satellites (the holographic HUD has no orbits); not in camera mode
    const orbital = this.style === 'calm' && !(this.docking && this.docking.camMode);
    if (orbital !== this._orbital) {
      this._orbital = orbital;
      this.root.classList.toggle('orbital', orbital);
    }
    this.cards.layoutLeaders();
    this.cards.frame(now, { speaking: this.speaking });

    const el = now - this.stateAt;
    if (!this._lastEl || now - this._lastEl > 100) {
      this._lastEl = now;
      $('core-elapsed').textContent = formatElapsed(el);
      if (this.style === 'hud') this.cards.setElapsed(el, normState(this.state) !== 'STANDBY');
    }
  }

  _clock() {
    const cap = $('caption-tr');
    const tick = () => {
      const d = new Date();
      const p = (n) => String(n).padStart(2, '0');
      cap.textContent = `MEE JARVIS · SYS v1.0 · ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    };
    tick();
    setInterval(tick, 1000);
  }

  _idle() {
    const hb = $('hamburger');
    let timer = null;
    const wake = () => {
      hb.classList.remove('idle');
      clearTimeout(timer);
      timer = setTimeout(() => hb.classList.add('idle'), 4000);
    };
    for (const ev of ['mousemove', 'keydown', 'mousedown', 'wheel', 'touchstart']) addEventListener(ev, wake, { passive: true });
    wake();
  }
}
