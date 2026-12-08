'use strict';
// QR text → what the phone page should do. Pure: the page loads it as a script,
// tests import it and read globalThis.JarvisScan. Only JARVIS pairing links are accepted.
(() => {
  const CODE = /[#&]t=([A-Za-z0-9_-]{8,128})$/;
  const TUNNEL = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com\/?#t=[A-Za-z0-9_-]{8,128}$/i;
  const TUNNEL_ORIGIN = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i;

  /** The PC address carried in a hosted-page link (#u=…&t=…), or null. */
  function tunnelFrom(hash) {
    let u;
    try { u = new URLSearchParams(String(hash || '').replace(/^#/, '')).get('u'); } catch { return null; }
    return u && TUNNEL_ORIGIN.test(u) ? u.toLowerCase() : null;
  }

  /**
   * @param {string} text what the camera read
   * @param {string} origin location.origin of this page
   * @param {string} [path] location.pathname of this page ('/' when the tunnel serves it)
   * @returns {{code: string, base?: string} | {go: string} | null}
   *   pair here (base: the PC address when this page is hosted elsewhere), open another JARVIS address, or not ours
   */
  function parseScan(text, origin, path = '/') {
    const s = String(text || '').trim();
    if (s.length > 400) return null;
    let u;
    try { u = new URL(s); } catch { return null; }
    const m = CODE.exec(u.hash);
    if (!m) return null;
    const here = u.origin === origin && (u.pathname === path || (path === '/' && u.pathname === ''));
    const base = tunnelFrom(u.hash);
    // a plain #t= link only works on the page the tunnel serves; the hosted page needs the PC address too
    const tunnelPage = TUNNEL_ORIGIN.test(origin) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
    if (here) return base ? { code: m[1], base } : (tunnelPage && /^#t=/.test(u.hash) ? { code: m[1] } : null);
    if (TUNNEL.test(s)) return { go: `${u.origin}/#t=${m[1]}` }; // the tunnel address changed since this tab opened
    return null;
  }

  globalThis.JarvisScan = { parseScan, tunnelFrom };
})();
