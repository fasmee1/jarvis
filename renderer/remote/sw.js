'use strict';
// Phone page service worker: keeps a copy of the page so it still opens after the PC's
// tunnel address is gone (each JARVIS start gets a new trycloudflare address). The kept
// page shows the pairing screen, whose QR scanner leads to the new address.
// Network first, so a live PC always serves fresh files. The API is never touched
// (on GitHub Pages it is on another origin, the PC's tunnel, and skipped below).
const CACHE = 'jarvis-remote-v1';
// paths under the worker's folder: '/' through the tunnel, '/<repo>/' on GitHub Pages
const ROOT = new URL('./', self.location).pathname;
const SHELL = ['', 'remote.js', 'remote.css', 'scan.js', 'icon.svg', 'manifest.json'].map((p) => ROOT + p);
const LAZY = ['jsqr.js', 'holo-core.js', 'icon-192.png', 'icon-512.png'].map((p) => ROOT + p); // kept once loaded

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const page = req.mode === 'navigate';
  const key = page ? ROOT : url.pathname;
  if (!page && !SHELL.includes(key) && !LAZY.includes(key)) return;
  e.respondWith((async () => {
    try {
      const r = await fetch(req);
      if (r.ok) {
        const copy = r.clone();
        caches.open(CACHE).then((c) => c.put(key, copy)).catch(() => {});
        return r;
      }
      if (r.status < 500) return r; // a dead tunnel answers 530 from Cloudflare
    } catch { /* offline or tunnel gone */ }
    return (await caches.match(key)) || Response.error();
  })());
});
