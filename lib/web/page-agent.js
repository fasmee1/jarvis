// Web Viewer page agent. Injected by main into OUR isolated world of a web page
// (executeJavaScriptInIsolatedWorld): it shares the DOM with the page but not the
// page's JavaScript, so neither can call the other. Needs Readability and
// window.__jvText (page-text.js) loaded first in the same world.
//
// window.__jv:
//   settle(quietMs, maxMs) → Promise: resolves once the DOM stops changing (SPAs)
//   extract({ from: 'top' | 'scroll' }) → plain JSON describing the page
//   highlight(ref) · scroll(dir) · findLink(text) · clickButton(ref) · pauseMedia()
//   observe() · describe(ref) · setText(ref, text) · choose(ref, option)   (act on numbered controls)
//   point(ref) · clicks() · focusField(ref) · valueOf(ref) · focusInfo()   (for real mouse and keyboard input from main)
//   bringIn(ref) · moveCursor(x, y) · pressCursor()   (let the user watch: a drawn arrow, not their own mouse)
// Nothing here acts on the page unless main asks. Main checks the rules first (lib/web/act-risk.js):
// no secret fields, and risky buttons only after an on-screen confirmation.
(function () {
  'use strict';
  if (window.__jv && window.__jv.v === 5) return;
  const T = window.__jvText;
  const BLOCK = 'p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,dd,dt,figcaption,td,th,caption,summary';
  const CHROME = 'nav,footer,aside,[role=navigation],[role=contentinfo],[role=banner],[role=complementary],[aria-hidden=true],script,style,noscript,template,svg,button,select,textarea,dialog:not([open])';
  const MAX_PASSAGES = 1500;
  const nodes = new Map(); // ref → element (live DOM)
  let seq = 0;
  let clicks = 0; // real (trusted) clicks seen, so main can tell if its mouse click arrived
  const countClick = (e) => { if (e.isTrusted) clicks++; };
  window.addEventListener('click', countClick, true);

  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const meta = (sel) => {
    const e = document.querySelector(sel);
    return e ? norm(e.getAttribute('content') || '') : '';
  };

  function visible(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
  }

  const refs = new WeakMap(); // element → ref (stable across extractions)
  function refFor(el) {
    let k = refs.get(el);
    if (!k) {
      k = `p${++seq}`;
      refs.set(el, k);
      nodes.set(k, el);
    }
    return k;
  }

  // ---------- settle ----------
  function settle(quietMs = 800, maxMs = 8000) {
    return new Promise((resolve) => {
      const t0 = Date.now();
      let timer = 0;
      let big = 0;
      const done = (why) => { obs.disconnect(); clearTimeout(timer); clearTimeout(cap); resolve({ ms: Date.now() - t0, why, mutations: big }); };
      const obs = new MutationObserver((list) => {
        // only content changes count (new elements / text), not attribute churn
        let major = false;
        for (const m of list) {
          if (m.type === 'characterData') major = true;
          else for (const n of m.addedNodes) if (n.nodeType === 1 || (n.nodeType === 3 && n.textContent.trim().length > 20)) { major = true; break; }
          if (major) break;
        }
        if (!major) return;
        big++;
        clearTimeout(timer);
        timer = setTimeout(() => done('quiet'), quietMs);
      });
      obs.observe(document.documentElement || document, { childList: true, subtree: true, characterData: true });
      timer = setTimeout(() => done('quiet'), quietMs);
      const cap = setTimeout(() => done('max'), maxMs);
    });
  }

  // ---------- passages ----------
  function blockPassages() {
    const out = [];
    for (const el of document.querySelectorAll(BLOCK)) {
      if (out.length >= MAX_PASSAGES) break;
      if (el.closest(CHROME)) continue;
      const tag = el.tagName.toLowerCase();
      // a list item / cell that wraps paragraphs: the inner blocks are taken instead
      if ((tag === 'li' || tag === 'td' || tag === 'th' || tag === 'dd' || tag === 'blockquote') && el.querySelector('p,li,h1,h2,h3,h4,h5,h6,pre')) continue;
      const text = norm(el.innerText);
      if (!text) continue;
      const heading = /^h[1-6]$/.test(tag);
      if (!heading && text.length < 25 && !/^(td|th|dd|dt)$/.test(tag)) continue;
      if (!visible(el)) continue;
      out.push({ el, tag, text: text.slice(0, 2500), heading });
    }
    return out;
  }

  /** Sites built only from <div>s: group visible text by its nearest block-level element. */
  function divPassages() {
    const out = [];
    const seen = new Set();
    const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode()) && out.length < MAX_PASSAGES) {
      if (n.textContent.trim().length < 2) continue;
      let el = n.parentElement;
      while (el && el !== document.body && /^(inline|contents)/.test(getComputedStyle(el).display)) el = el.parentElement;
      if (!el || el === document.body || seen.has(el) || el.closest(CHROME)) continue;
      seen.add(el);
      const text = norm(el.innerText);
      if (text.length < 25 || text.length > 3000 || !visible(el)) continue;
      out.push({ el, tag: el.tagName.toLowerCase(), text, heading: false });
    }
    return out;
  }

  function readability() {
    try {
      if (typeof Readability !== 'function') return null;
      const a = new Readability(document.cloneNode(true), { charThreshold: 400 }).parse();
      return a && a.textContent && a.textContent.length > 400 ? a : null;
    } catch {
      return null;
    }
  }

  function jsonLd() {
    const out = { author: '', published: '' };
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      let data;
      try { data = JSON.parse(s.textContent); } catch { continue; }
      const list = Array.isArray(data) ? data : data && data['@graph'] ? data['@graph'] : [data];
      for (const d of list) {
        if (!d || typeof d !== 'object') continue;
        if (!out.published && typeof d.datePublished === 'string') out.published = d.datePublished;
        if (!out.author && d.author) {
          const a = Array.isArray(d.author) ? d.author[0] : d.author;
          out.author = typeof a === 'string' ? a : a && typeof a.name === 'string' ? a.name : '';
        }
      }
    }
    return out;
  }

  function tables(max = 5) {
    const out = [];
    for (const t of document.querySelectorAll('table')) {
      if (out.length >= max) break;
      if (t.closest(CHROME) || t.querySelector('table') || !visible(t)) continue;
      const rows = [...t.rows].slice(0, 31).map((r) => [...r.cells].slice(0, 10).map((c) => norm(c.innerText).slice(0, 120)));
      if (rows.length < 2 || Math.max(...rows.map((r) => r.length)) < 2) continue;
      let columns = [];
      const head = t.tHead && t.tHead.rows[0];
      if (head) {
        columns = [...head.cells].slice(0, 10).map((c) => norm(c.innerText).slice(0, 80));
        rows.shift();
      } else if (t.rows[0] && [...t.rows[0].cells].every((c) => c.tagName === 'TH')) {
        columns = rows.shift();
      }
      const body = rows.filter((r) => r.some(Boolean)).slice(0, 30);
      if (!body.length) continue;
      let caption = t.caption ? norm(t.caption.innerText) : '';
      if (!caption) {
        let p = t.previousElementSibling;
        for (let i = 0; p && i < 3 && !caption; i++, p = p.previousElementSibling) if (/^H[1-6]$/.test(p.tagName)) caption = norm(p.innerText);
      }
      out.push({ ref: refFor(t), caption: caption.slice(0, 120), columns, rows: body });
    }
    return out;
  }

  function images(article) {
    const out = [];
    const add = (u) => {
      try {
        const x = new URL(u, location.href);
        if (x.protocol === 'https:' && !out.includes(x.href)) out.push(x.href);
      } catch { /* bad url */ }
    };
    const og = meta('meta[property="og:image"]') || meta('meta[name="twitter:image"]');
    if (og) add(og);
    for (const img of document.querySelectorAll('article img, main img, img')) {
      if (out.length >= 5) break;
      if (img.naturalWidth >= 300 && img.naturalHeight >= 160 && visible(img) && !img.closest(CHROME)) add(img.currentSrc || img.src);
    }
    if (article && article.image) add(article.image);
    return out.slice(0, 5);
  }

  function extract(opts = {}) {
    const art = readability();
    let list = blockPassages();
    if (list.reduce((n, p) => n + p.text.length, 0) < 400) list = list.concat(divPassages());
    // article pages: keep only passages Readability saw in the main content
    let mode = 'page';
    if (art && art.content) {
      const doc = new DOMParser().parseFromString(art.content, 'text/html');
      const keys = new Set([...doc.querySelectorAll(BLOCK)].map((e) => T.textKey(e.textContent)).filter(Boolean));
      const main = list.filter((p) => keys.has(T.textKey(p.text)));
      const covered = main.reduce((n, p) => n + p.text.length, 0);
      if (covered > Math.min(1500, art.textContent.length * 0.4)) {
        list = main;
        mode = 'article';
      }
    }
    if (opts.from === 'scroll') {
      list = list.filter((p) => p.el.getBoundingClientRect().bottom > 40);
    }
    // sections: passages under their nearest heading
    let section = '';
    const passages = [];
    const headings = [];
    for (const p of list) {
      if (p.heading) {
        section = p.text.slice(0, 160);
        if (headings.length < 40) headings.push({ level: Number(p.tag[1]), text: section, ref: refFor(p.el) });
      }
      passages.push({ id: refFor(p.el), tag: p.tag, text: p.text, section });
    }
    const ld = jsonLd();
    const timeEl = document.querySelector('time[datetime]');
    const contentChars = passages.filter((p) => !/^h[1-6]$/.test(p.tag)).reduce((n, p) => n + p.text.length, 0);
    const bodyText = norm(document.body ? document.body.innerText : '').slice(0, 3000);
    const captchaFrame = !!document.querySelector('iframe[src*="recaptcha"],iframe[src*="hcaptcha"],iframe[src*="challenges.cloudflare.com"],#challenge-form,#cf-challenge-running,.cf-turnstile,[data-sitekey]');
    const hasPassword = [...document.querySelectorAll('input[type=password]')].some(visible);
    const scrollEl = document.scrollingElement || document.documentElement;
    return {
      url: location.href,
      title: norm(meta('meta[property="og:title"]') || document.title || (art && art.title) || '').slice(0, 300),
      description: (meta('meta[name="description"]') || meta('meta[property="og:description"]') || (art && art.excerpt) || '').slice(0, 600),
      siteName: (meta('meta[property="og:site_name"]') || (art && art.siteName) || location.hostname.replace(/^www\./, '')).slice(0, 120),
      og: { type: meta('meta[property="og:type"]'), image: meta('meta[property="og:image"]') },
      canonical: (document.querySelector('link[rel=canonical]') || {}).href || '',
      lang: (document.documentElement.lang || (art && art.lang) || '').slice(0, 20),
      author: norm(meta('meta[name="author"]') || meta('meta[property="article:author"]') || ld.author || (art && art.byline) || '').slice(0, 120),
      published: (meta('meta[property="article:published_time"]') || ld.published || (timeEl && timeEl.getAttribute('datetime')) || (art && art.publishedTime) || '').slice(0, 40),
      mode,
      passages,
      headings,
      tables: tables(),
      facts: T.findFacts(passages),
      images: images(art),
      contentChars,
      blockSignals: { title: document.title, text: bodyText, hasPassword, captchaFrame, contentChars },
      scroll: { y: scrollEl.scrollTop, h: scrollEl.scrollHeight, view: innerHeight },
    };
  }

  // ---------- highlight / scroll ----------
  // Set on the element itself: a page's security rules can refuse a <style> tag, and frames have their own styles.
  const GLOW = { outline: '3px solid #2f6bff', 'outline-offset': '3px', 'background-color': 'rgba(47,107,255,.18)', 'box-shadow': '0 0 0 6px rgba(47,107,255,.35)' };

  function highlight(ref, still) {
    const el = nodes.get(ref);
    if (!el || !el.isConnected) return false;
    if (!still) el.scrollIntoView({ block: 'center', behavior: pace < 0.3 ? 'auto' : 'smooth' });
    const s = el.style;
    if (!el.__jvOld) el.__jvOld = Object.keys(GLOW).map((k) => [k, s.getPropertyValue(k), s.getPropertyPriority(k)]);
    for (const k of Object.keys(GLOW)) s.setProperty(k, GLOW[k], 'important');
    clearTimeout(el.__jvT);
    el.__jvT = setTimeout(() => {
      for (const [k, v, p] of el.__jvOld) { if (v) s.setProperty(k, v, p); else s.removeProperty(k); }
      el.__jvOld = null;
    }, 2600);
    return true;
  }

  /** The element that actually scrolls (the window, or the biggest inner scroller). */
  function scroller() {
    const se = document.scrollingElement || document.documentElement;
    if (se.scrollHeight > se.clientHeight + 40) return se;
    let best = null;
    for (const el of document.querySelectorAll('main,div,section,article')) {
      if (el.scrollHeight <= el.clientHeight + 40 || el.clientHeight < innerHeight * 0.4) continue;
      const oy = getComputedStyle(el).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && (!best || el.clientHeight * el.clientWidth > best.clientHeight * best.clientWidth)) best = el;
    }
    return best || se;
  }

  function scroll(dir) {
    const el = scroller();
    if (dir === 'top') el.scrollTo({ top: 0, behavior: 'smooth' });
    else el.scrollBy({ top: (dir === 'up' ? -1 : 1) * el.clientHeight * 0.8, behavior: 'smooth' });
    return true;
  }

  // ---------- links (navigation only) ----------
  const key = (s) => norm(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

  function findLink(query) {
    const q = key(query);
    if (!q) return { kind: 'none' };
    const score = (label) => {
      const k = key(label);
      if (!k) return 0;
      if (k === q) return 3;
      if (k.startsWith(q) || q.startsWith(k)) return 2;
      if (k.includes(q)) return 1;
      return 0;
    };
    let best = null;
    for (const a of document.querySelectorAll('a[href]')) {
      const label = norm(a.innerText || a.getAttribute('aria-label') || a.title || '');
      const s = score(label);
      if (!s || !visible(a)) continue;
      let href = '';
      try { href = new URL(a.getAttribute('href'), location.href).href; } catch { continue; }
      if (!/^https?:/i.test(href)) continue;
      if (!best || s > best.s) best = { s, href, label };
      if (s === 3) break;
    }
    if (best) return { kind: 'link', href: best.href, label: best.label.slice(0, 120) };
    for (const b of document.querySelectorAll('button,[role=button],input[type=submit],input[type=button]')) {
      const label = norm(b.innerText || b.value || b.getAttribute('aria-label') || b.title || '');
      if (score(label) && visible(b)) return { kind: 'button', ref: refFor(b), label: label.slice(0, 120) };
    }
    return { kind: 'none' };
  }

  /** Only after the user confirmed it on screen. */
  function clickButton(ref) {
    const el = nodes.get(ref);
    if (!el || !el.isConnected) return false;
    el.scrollIntoView({ block: 'center' });
    el.click();
    return true;
  }

  function pauseMedia() {
    document.querySelectorAll('video,audio').forEach((m) => { try { m.pause(); } catch { /* ignore */ } });
    return true;
  }

  // ---------- act: look at controls, type, choose ----------
  // This side only reports facts and does what main asks for one numbered control.
  // Main decides what is allowed (secret fields, risky buttons) before calling these.
  const CONTROLS = 'a[href],button,summary,[onclick],[role=button],[role=link],[role=checkbox],[role=switch],[role=radio],[role=tab],[role=menuitem],[role=option],[role=combobox],input:not([type=hidden]),textarea,select,[contenteditable=""],[contenteditable="true"]';
  const SECRET_AC = /^(cc-|current-password|new-password|one-time-code)/i;

  /** This page and the same-site frames inside it. Other sites' frames (payment boxes) stay out of reach. */
  function docs() {
    const out = [document];
    for (let i = 0; i < out.length && out.length < 12; i++) {
      for (const f of out[i].querySelectorAll('iframe,frame')) {
        try {
          const d = f.contentDocument;
          if (d && d.documentElement && visible(f)) out.push(d);
        } catch { /* another site's frame */ }
      }
    }
    return out;
  }

  function labelOf(el) {
    let t = el.getAttribute('aria-label') || '';
    if (!t) {
      const by = el.getAttribute('aria-labelledby');
      if (by) t = by.split(/\s+/).map((id) => { const n = el.ownerDocument.getElementById(id); return n ? n.innerText : ''; }).join(' ');
    }
    if (!t && el.labels && el.labels[0]) t = el.labels[0].innerText;
    const tag = el.tagName.toLowerCase();
    if (!t && (tag === 'button' || tag === 'a' || tag === 'summary' || el.hasAttribute('role') || el.hasAttribute('onclick'))) t = el.innerText;
    if (!t && tag === 'input') t = el.getAttribute('placeholder') || el.value || '';
    if (!t) t = el.getAttribute('placeholder') || el.title || el.getAttribute('name') || '';
    return norm(t).slice(0, 120);
  }

  function infoOf(el) {
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    const role = (el.getAttribute('role') || '').toLowerCase();
    let kind = 'button';
    if (tag === 'a') kind = 'link';
    else if (tag === 'select') kind = 'select';
    else if (tag === 'textarea' || el.isContentEditable) kind = 'input';
    else if (tag === 'input') kind = type === 'file' ? 'file' : type === 'checkbox' || type === 'radio' ? type : /^(submit|button|image|reset)$/.test(type) ? 'button' : 'input';
    else if (role === 'checkbox' || role === 'switch') kind = 'checkbox';
    else if (role === 'radio') kind = 'radio';
    const form = el.form || el.closest('form');
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    const secret = type === 'password' || SECRET_AC.test(ac);
    const info = {
      ref: refFor(el),
      kind,
      type,
      label: labelOf(el) || (kind === 'file' ? 'แนบไฟล์' : ''),
      multiline: tag === 'textarea' || el.isContentEditable,
      name: el.getAttribute('name') || '',
      autocomplete: ac,
      isSubmit: !!form && (tag === 'button' ? (el.type || 'submit') === 'submit' : tag === 'input' && (type === 'submit' || type === 'image')),
      formHasSecret: !!(form && form.querySelector('input[type=password],input[autocomplete^="cc-"],input[autocomplete="one-time-code"]')),
      formHasCard: !!(form && form.querySelector('input[autocomplete^="cc-"]')),
      formFields: form ? form.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]):not([type=reset]),textarea,select').length : 0,
      formHasTextarea: !!(form && form.querySelector('textarea')),
      disabled: !!el.disabled || el.getAttribute('aria-disabled') === 'true' || !!el.readOnly,
    };
    if (kind === 'input' && !secret && el.value) info.value = String(el.value).slice(0, 80);
    if (kind === 'checkbox' || kind === 'radio') info.checked = typeof el.checked === 'boolean' ? el.checked : el.getAttribute('aria-checked') === 'true';
    if (kind === 'select') info.options = Array.from(el.options).slice(0, 30).map((o) => norm(o.text).slice(0, 60));
    if (kind === 'link') { try { info.host = new URL(el.getAttribute('href'), location.href).host; } catch { /* no host */ } }
    return info;
  }

  /** The controls on screen, numbered. Links are capped so a long page doesn't drown the form. */
  function observe() {
    const out = [];
    let links = 0;
    for (const doc of docs()) {
      for (const el of doc.querySelectorAll(CONTROLS)) {
        if (out.length >= 60) break;
        // a file box is often hidden behind a styled button
        if (!visible(el) && !(el.tagName === 'INPUT' && el.type === 'file')) continue;
        const info = infoOf(el);
        if (!info.label && info.kind !== 'input' && info.kind !== 'select') continue;
        if (info.kind === 'link' && ++links > 15) continue;
        out.push(info);
      }
    }
    return { url: location.href, title: document.title.slice(0, 200), controls: out };
  }

  function describe(ref) {
    const el = nodes.get(ref);
    return el && el.isConnected ? infoOf(el) : null;
  }

  function setText(ref, text) {
    const el = nodes.get(ref);
    if (!el || !el.isConnected) return { ok: false, reason: 'gone' };
    const tag = el.tagName.toLowerCase();
    if (el.disabled || el.readOnly) return { ok: false, reason: 'disabled' };
    highlight(ref);
    el.focus();
    if (el.isContentEditable) {
      document.execCommand('selectAll', false);
      document.execCommand('insertText', false, text);
      return { ok: true };
    }
    if (tag !== 'input' && tag !== 'textarea') return { ok: false, reason: 'not-text' };
    // the native setter, so frameworks that track the value (React) see the change
    const proto = tag === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const set = Object.getOwnPropertyDescriptor(proto, 'value').set;
    set.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true };
  }

  function choose(ref, wanted) {
    const el = nodes.get(ref);
    if (!el || !el.isConnected || el.tagName.toLowerCase() !== 'select') return { ok: false, reason: 'not-select' };
    if (el.disabled) return { ok: false, reason: 'disabled' };
    const q = key(wanted);
    if (!q) return { ok: false, reason: 'empty' };
    const opts = Array.from(el.options);
    const hit = opts.find((o) => key(o.value) === q || key(o.text) === q) || opts.find((o) => key(o.text).includes(q));
    if (!hit) return { ok: false, reason: 'no-option' };
    highlight(ref);
    el.value = hit.value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true, chosen: norm(hit.text).slice(0, 60) };
  }

  // ---------- real input: main moves the mouse and types, this side says where ----------

  /**
   * Where a real mouse click on this control should land, in page coordinates.
   * reason 'covered': something else is on top, so a real click would hit that instead.
   * reason 'near': a neighbour drawn over it (a styled checkbox); main clicks it directly.
   */
  function point(ref) {
    const el = nodes.get(ref);
    if (!el || !el.isConnected) return { ok: false, reason: 'gone' };
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = el.getClientRects()[0] || el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const doc = el.ownerDocument;
    const win = doc.defaultView;
    const hit = doc.elementFromPoint(cx, cy);
    const label = hit && hit.closest('label');
    if (!hit || !(hit === el || el.contains(hit) || (label && label.control === el))) {
      const up = hit && hit.parentElement;
      if (up && up !== doc.body && up !== doc.documentElement && up.contains(el)) return { ok: false, reason: 'near' };
      return { ok: false, reason: 'covered', by: hit ? (labelOf(hit) || norm(hit.innerText)).slice(0, 60) : '' };
    }
    let x = cx;
    let y = cy;
    for (let w = win; w !== window && w.frameElement; w = w.parent) {
      const f = w.frameElement;
      const fr = f.getBoundingClientRect();
      x += fr.left + f.clientLeft;
      y += fr.top + f.clientTop;
    }
    win.addEventListener('click', countClick, true); // adding it twice is harmless
    return { ok: true, x, y, clicks };
  }

  // ---------- show the work: a drawn arrow the user can follow ----------
  let arrow = null;
  let arrowAt = null;
  let arrowTimer = 0;

  function arrowEl() {
    if (arrow && arrow.isConnected) return arrow;
    const box = document.createElement('div');
    const tip = document.createElement('div');
    box.setAttribute('aria-hidden', 'true');
    box.setAttribute('data-jv-cursor', '');
    const set = (el, props) => { for (const k of Object.keys(props)) el.style.setProperty(k, props[k], 'important'); };
    set(box, { position: 'fixed', left: '0', top: '0', width: '26px', height: '26px', 'z-index': '2147483647', 'pointer-events': 'none', filter: 'drop-shadow(0 1px 3px rgba(0,0,0,.7))' });
    set(tip, { width: '100%', height: '100%', background: '#2f6bff', 'clip-path': 'polygon(0 0,0 100%,28% 76%,46% 100%,60% 92%,44% 70%,76% 70%)', 'transform-origin': '0 0', transition: 'transform 90ms ease-out' });
    box.append(tip);
    document.documentElement.append(box);
    arrow = box;
    arrowAt = null;
    return box;
  }

  /** Glide the arrow to a point; resolves when it arrives. It goes away by itself when the work pauses. */
  // animation pace, set by the caller (1 = the original, smaller = faster)
  let pace = 1;
  function setSpeed(f) { const n = Number(f); pace = n > 0 && n <= 1 ? n : 1; return true; }

  function moveCursor(x, y) {
    const box = arrowEl();
    const from = arrowAt || { x: innerWidth / 2, y: innerHeight / 2 };
    box.style.setProperty('transition', 'none', 'important');
    box.style.setProperty('transform', `translate(${from.x}px,${from.y}px)`, 'important');
    void box.offsetWidth;
    const ms = Math.max(30, Math.round(Math.max(180, Math.min(650, Math.hypot(x - from.x, y - from.y) * 0.9)) * pace));
    box.style.setProperty('transition', `transform ${ms}ms cubic-bezier(.3,.7,.2,1)`, 'important');
    box.style.setProperty('transform', `translate(${x}px,${y}px)`, 'important');
    arrowAt = { x, y };
    clearTimeout(arrowTimer);
    arrowTimer = setTimeout(() => { box.remove(); arrow = null; }, 6000);
    return new Promise((r) => setTimeout(() => r(true), ms + 30));
  }

  /** The arrow dips, as a press. */
  function pressCursor() {
    const tip = arrow && arrow.firstChild;
    if (!tip) return true;
    tip.style.setProperty('transform', 'scale(.78)', 'important');
    return new Promise((r) => setTimeout(() => { tip.style.removeProperty('transform'); r(true); }, Math.max(20, Math.round(110 * pace))));
  }

  /** A control off screen: scroll to it gently instead of jumping. */
  function bringIn(ref) {
    const el = nodes.get(ref);
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    const view = el.ownerDocument.defaultView;
    if (r.top >= 40 && r.bottom <= view.innerHeight - 40) return true;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return new Promise((done) => setTimeout(() => done(true), Math.max(60, Math.round(550 * pace))));
  }

  const fieldValue = (el) => (el.isContentEditable ? el.innerText : String(el.value == null ? '' : el.value));

  /** Put the cursor in a field with its old text selected, ready for typing. */
  function focusField(ref) {
    const el = nodes.get(ref);
    if (!el || !el.isConnected || el.disabled || el.readOnly) return { ok: false };
    highlight(ref, true);
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    el.focus();
    const doc = el.ownerDocument;
    if (doc.activeElement !== el) return { ok: false };
    if (el.isContentEditable) doc.execCommand('selectAll', false);
    else if (typeof el.select === 'function') el.select();
    return { ok: true, before: fieldValue(el) };
  }

  /** What a field holds now, to check the typing. Never a password. */
  function valueOf(ref) {
    const el = nodes.get(ref);
    if (!el || !el.isConnected || el.type === 'password') return '';
    return fieldValue(el);
  }

  /** Facts about the focused control, so main can tell what Enter or Space would do there. */
  function focusInfo() {
    let el = document.activeElement;
    while (el && /^I?FRAME$/.test(el.tagName)) {
      let d = null;
      try { d = el.contentDocument; } catch { /* another site's frame */ }
      if (!d) return { kind: 'frame', label: 'กรอบในหน้าเว็บ' };
      el = d.activeElement;
    }
    if (!el || el === el.ownerDocument.body || el === el.ownerDocument.documentElement) return null;
    const info = infoOf(el);
    const form = el.form || el.closest('form');
    const sub = form && form.querySelector('button:not([type=button]):not([type=reset]),input[type=submit],input[type=image]');
    const role = (el.getAttribute('role') || '').toLowerCase();
    return {
      ...info,
      inForm: !!form,
      submitLabel: sub ? labelOf(sub) : '',
      search: info.type === 'search' || role === 'searchbox' || role === 'combobox' || /search|ค้นหา/i.test(info.label),
    };
  }

  window.__jv = { v: 5, settle, extract, highlight, scroll, findLink, clickButton, pauseMedia, observe, describe, setText, choose, point, clicks: () => clicks, focusField, valueOf, focusInfo, bringIn, moveCursor, pressCursor, setSpeed };
})();
