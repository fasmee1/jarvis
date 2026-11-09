'use strict';
// Is the JARVIS browser signed in to Google? Pure helpers (no Electron, unit-tested).
// Only the cookie NAMES and expiry are looked at; no cookie value ever leaves this function.

// Google's session cookies: present (and not expired) only while an account is signed in.
const SESSION = new Set(['SID', 'SAPISID', '__Secure-1PSID', '__Secure-3PSID', '__Secure-1PAPISID', '__Secure-3PAPISID']);

/** @param {{name?, value?, expirationDate?}[]} cookies as returned by Electron's session.cookies.get */
function isGoogleSignedIn(cookies, now = Date.now() / 1000) {
  return (Array.isArray(cookies) ? cookies : []).some((c) => c && SESSION.has(c.name) && c.value && (!c.expirationDate || c.expirationDate > now));
}

/** The sign-in page, which sends the user on to `next` (a Google search page) once they are in. */
function signInUrl(next) {
  const n = String(next || '');
  const safe = /^https:\/\/www\.google\.com\/search\?/.test(n) ? n : 'https://www.google.com/';
  return `https://accounts.google.com/ServiceLogin?hl=th&continue=${encodeURIComponent(safe)}`;
}

module.exports = { isGoogleSignedIn, signInUrl };
