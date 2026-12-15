'use strict';
// The main process calls window.__overlay(state, text) (webContents.executeJavaScript); there is no IPC here.
// state: 'off' | 'work' | 'wait' | 'done'.
(function () {
  const root = document.getElementById('root');
  const text = document.getElementById('text');
  const frame = document.getElementById('frame');
  const ptr = document.getElementById('ptr');
  const cap = document.getElementById('cap');
  const captext = document.getElementById('captext');
  window.__overlay = function (state, label, opts) {
    const ok = state === 'work' || state === 'wait' || state === 'done' ? state : 'off';
    root.setAttribute('data-state', ok);
    text.textContent = ok === 'off' ? '' : String(label || '').slice(0, 80);
    const o = opts || {};
    const said = String(o.caption || '').slice(0, 800);
    captext.textContent = said;
    cap.hidden = !said;
    // the frame sits where the Chrome window is; the window itself covers the whole screen
    const f = o.frame;
    if (f && f.w > 0 && f.h > 0) {
      frame.style.left = f.x + 'px';
      frame.style.top = f.y + 'px';
      frame.style.width = f.w + 'px';
      frame.style.height = f.h + 'px';
    }
    root.setAttribute('data-chip', o.chip === 'center' ? 'center' : 'right');
    const p = o.ptr;
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
      ptr.hidden = false;
      ptr.style.transform = 'translate(' + p.x + 'px, ' + p.y + 'px)';
      ptr.classList.remove('tap');
      void ptr.offsetWidth; // restart the click ripple
      ptr.classList.add('tap');
    } else {
      ptr.hidden = true;
    }
    return true;
  };
})();
