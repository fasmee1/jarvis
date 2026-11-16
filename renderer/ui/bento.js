// Bento style, home screen: nothing but the particle sphere on black (click it to speak).
// While the chat window is open the sphere glides to the bottom-left corner and shrinks.
// The menu and the pages get their bento tiles from ui/bento.css alone.

const $ = (id) => document.getElementById(id);

/**
 * Where the sphere sits for a viewport. Centred at ~52% of the short side (capped), or,
 * with `docked`, small in the bottom-left corner. Pure, for tests.
 */
export function orbPlace(w, h, docked = false) {
  if (docked) {
    const r = Math.max(40, Math.min(Math.min(w, h) * 0.07, 76));
    const m = 28; // margin from the window edges
    return { x: m + r, y: h - m - r, r };
  }
  const r = Math.max(60, Math.min(Math.min(w, h) * 0.52, 660));
  return { x: w / 2, y: h / 2, r };
}

/** Dots in the sphere (also used by the Floating Orb). */
export const BENTO_POINTS = 50000;

/** Dot size for a sphere radius: 1.2 px on a small sphere up to 2.3 px on a big one. Pure, for tests. */
export function dotFor(r) {
  const t = Math.max(0, Math.min(1, (r - 76) / 300));
  return 1.2 + 1.1 * t;
}

export class Bento {
  constructor() {
    this.root = $('bento');
    this.stage = this.root.querySelector('.bt-stage');
    this.active = false;
    this.ready = false; // entrance waits for the boot (app:ready)
    this.docked = false; // chat open: the sphere waits in the bottom-left corner
    this.target = null; // { x, y, r } css px: where the sphere is going
    this.orb = null; // { x, y, r } css px: where the sphere is now (eased toward target)
    this.root.addEventListener('click', (e) => {
      if (!e.target.closest('[data-go="talk-voice"]')) return;
      e.preventDefault();
      $('core-hit').click(); // the same path as the other styles' core button
    });
    const cv = $('cv');
    if (cv) {
      const sync = () => this.setDocked(!cv.hidden);
      new MutationObserver(sync).observe(cv, { attributes: true, attributeFilter: ['hidden'] });
      sync();
    }
    addEventListener('resize', () => { if (this.active) this.place(true); });
    addEventListener('app:ready', () => { this.ready = true; this.play(); });
  }

  setActive(on) {
    on = !!on;
    if (on === this.active) return;
    this.active = on;
    this.root.hidden = !on;
    this.root.classList.remove('play');
    if (on) {
      this.place(true);
      this.play();
    }
  }

  setDocked(on) {
    on = !!on;
    if (on === this.docked) return;
    this.docked = on;
    this.root.classList.toggle('docked', on);
    if (this.active) this.place(false);
  }

  /** The sphere fades in once per activation after the boot (CSS). */
  play() {
    if (!this.active || !this.ready) return;
    this.root.classList.remove('play');
    void this.root.offsetWidth;
    this.root.classList.add('play');
  }

  /** New target for the sphere; `jump` places it there at once (first show, window resize). */
  place(jump) {
    this.target = orbPlace(this.root.clientWidth || innerWidth, this.root.clientHeight || innerHeight, this.docked);
    if (jump || !this.orb) {
      this.orb = { ...this.target };
      this._stage();
    }
  }

  /** Called every frame: eases the sphere toward its target (instant with reduced motion). */
  tick(dt, reduced) {
    if (!this.target) return this.orb;
    const o = this.orb;
    const t = this.target;
    const k = reduced ? 1 : 1 - Math.exp(-dt * 6);
    let moved = false;
    for (const key of ['x', 'y', 'r']) {
      const d = t[key] - o[key];
      if (Math.abs(d) < 0.3) { if (d) { o[key] = t[key]; moved = true; } continue; }
      o[key] += d * k;
      moved = true;
    }
    if (moved) this._stage();
    return o;
  }

  /** The click target follows the sphere. */
  _stage() {
    const o = this.orb;
    const s = this.stage.style;
    s.left = `${o.x.toFixed(1)}px`;
    s.top = `${o.y.toFixed(1)}px`;
    s.width = s.height = `${Math.round(o.r * 2)}px`;
  }
}
