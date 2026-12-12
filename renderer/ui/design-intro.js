// Calm style boot intro: the holographic HUD's own cinematic boot (≈7 s, with its own
// synthesized score) in vendor/hud-design.min.js. It assembles the real HUD, so its last
// frame is the live home screen. Click / key / the user starting to talk skips it.
// Without WebGL the home screen simply fades in.

import { startupChecks } from './startup-checks.js';

const $ = (id) => document.getElementById(id);
const CAPTION_MS = 2600; // the "online" caption stays this long after the intro

/** The quiet "MEE JARVIS · SYSTEM ONLINE" line; failed startup checks show their real reason under it. */
function showCaption() {
  const el = $('design-caption');
  if (!el) return;
  const line = el.querySelector('.dc-checks');
  const fails = () => startupChecks.list().filter((c) => c.state === 'fail');
  const paint = () => { line.textContent = fails().map((c) => `${c.label}: ${c.text}`).join(' · '); };
  paint();
  const off = startupChecks.on(paint);
  el.classList.add('is-visible');
  setTimeout(() => {
    off();
    // a failure stays readable a little longer
    setTimeout(() => el.classList.remove('is-visible'), fails().length ? 4000 : 0);
  }, CAPTION_MS);
}

/**
 * @param {object} o
 * @param {object} o.home       ui/home.js Home
 * @param {object} o.sfx        renderer/sfx.js
 * @param {HTMLElement} o.overlay boot overlay (hidden here)
 * @param {Function} o.ready    emits app:ready + resolves the caller
 * @param {Function} o.greetIn  schedules the optional voice greeting
 * @param {Function} o.chimeOnly plain ready chime + greeting (skip / fallback path)
 */
export async function playDesignIntro({ home, sfx, overlay, ready, greetIn, chimeOnly }) {
  const body = document.body;
  overlay.hidden = true;
  body.classList.add('design-intro');
  home.booting = true;
  $('state-label').textContent = '';

  const core = await home.core.designReady().catch(() => null);
  let done = false;
  let greeted = false;
  let watch = 0;
  let wasSkipped = false;

  const online = () => {
    if (greeted) return;
    greeted = true;
    body.classList.remove('design-intro'); // the chrome fades in (calm.css)
    showCaption();
    home.booting = false;
    home.applyLabel();
    greetIn(450);
  };

  const finish = (skipped) => {
    if (done) return;
    done = true;
    clearInterval(watch);
    removeEventListener('keydown', skip, true);
    removeEventListener('mousedown', skip, true);
    if (core) core.onIntroPhase = null;
    body.classList.remove('booting', 'design-intro');
    home.booting = false;
    home.applyLabel();
    if (!greeted) {
      greeted = true;
      if (skipped) setTimeout(chimeOnly, 200);
      else greetIn(450);
    }
    ready();
  };

  function skip(e) {
    // once "online" the screen is usable: keys and clicks (e.g. Tab → chat) must not be swallowed
    if (done || greeted) return;
    if (e) { e.preventDefault(); e.stopPropagation(); }
    wasSkipped = true;
    sfx.quiet && sfx.quiet(400); // no click blip for the skip itself
    if (core) core.skipIntro(); // → phase 'done' → finish
    else finish(true);
  }

  if (!core) { // no WebGL: a short fade, the 2D reactor stays
    $('home').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' })
      .finished.then(() => finish(true), () => finish(true));
    return;
  }

  core.onIntroPhase = (phase) => {
    if (phase === 'online') online();
  };
  addEventListener('keydown', skip, true);
  addEventListener('mousedown', skip, true);
  // the user starts talking: the intro gets out of the way at once
  watch = setInterval(() => {
    if (home.state === 'LISTENING' || home.state === 'FOLLOW_UP') skip();
  }, 100);

  const sound = !!(sfx.enabled && !sfx.bootMuted && !sfx.failed);
  await core.playIntro({ sound, volume: Number.isFinite(sfx.volume) ? sfx.volume : 0.6 });
  finish(wasSkipped);
}
