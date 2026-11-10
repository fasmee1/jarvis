'use strict';
// The main process calls window.__overlay(state, text) (webContents.executeJavaScript); there is no IPC here.
// state: 'off' | 'work' | 'wait' | 'done'.
(function () {
  const root = document.getElementById('root');
  const text = document.getElementById('text');
  const frame = document.getElementById('frame');
  window.__overlay = function (state, label, opts) {
    const ok = state === 'work' || state === 'wait' || state === 'done' ? state : 'off';
    root.setAttribute('data-state', ok);
    text.textContent = ok === 'off' ? '' : String(label || '').slice(0, 80);
    const o = opts || {};
    // the frame sits where the Chrome window is; the window itself covers the whole screen
    const f = o.frame;
    if (f && f.w > 0 && f.h > 0) {
      frame.style.left = f.x + 'px';
      frame.style.top = f.y + 'px';
      frame.style.width = f.w + 'px';
      frame.style.height = f.h + 'px';
    }
    root.setAttribute('data-chip', o.chip === 'center' ? 'center' : 'right');
    return true;
  };
})();
