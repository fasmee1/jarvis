'use strict';
// JARVIS Remote: the phone page. Pairs with the one-time code from the QR (#t=…), then
// talks to lib/remote/server.js. All text from the PC is shown with textContent only.
(() => {
  const $ = (id) => document.getElementById(id);
  const KEY = 'jarvis-remote-key';
  const STATES = {
    STANDBY: 'พร้อม', IDLE: 'พร้อม', THINKING: 'กำลังคิด…', STREAMING: 'กำลังตอบ…',
    TOOL_RUNNING: 'กำลังทำงานบนคอม…', AWAITING_APPROVAL: 'รอคุณอนุมัติ',
  };
  const BUSY = new Set(['THINKING', 'STREAMING', 'TOOL_RUNNING', 'AWAITING_APPROVAL']);

  const BASE_KEY = 'jarvis-remote-base';
  // Served through the tunnel: the API is on this same address. Hosted on a fixed address (GitHub Pages,
  // installed as an app): the API is on the PC's tunnel, whose address comes with each QR (#u=…).
  const hosted = !/\.trycloudflare\.com$/i.test(location.hostname) && !['127.0.0.1', 'localhost'].includes(location.hostname);
  let base = hosted ? (localStorage.getItem(BASE_KEY) || '') : '';
  const pc = (path) => base + path;

  let key = sessionStorage.getItem(KEY);
  let state = 'STANDBY';
  let aiMsg = null; // the reply bubble being written
  let typing = null;
  let shots = []; // data URLs waiting to be sent
  let voiceOn = true;
  let streamAbort = null;

  // ---------- helpers ----------
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  let toastTimer = 0;
  function toast(text) {
    const t = $('toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
  }
  async function api(path, body, { raw = false } = {}) {
    const headers = { Authorization: `Bearer ${key}` };
    let payload;
    if (raw) { headers['Content-Type'] = 'application/octet-stream'; payload = body; } else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const r = await fetch(pc(path), { method: 'POST', headers, body: payload });
    const j = await r.json().catch(() => ({ ok: false, error: 'การเชื่อมต่อขัดข้อง' }));
    if (r.status === 401) unpaired(j.error);
    return j;
  }

  // ---------- pairing ----------
  function unpaired(msg) {
    key = null;
    sessionStorage.removeItem(KEY);
    if (streamAbort) streamAbort.abort();
    $('app').hidden = true;
    $('pair').hidden = false;
    if (msg) $('pairMsg').textContent = msg;
    if (!orb.core || orb.canvas.id !== 'pairHolo') { orbOff(); orbOn('pairHolo'); } // a used canvas cannot take a new context
  }

  async function pairFromHash() {
    const m = /[#&]t=([A-Za-z0-9_-]+)/.exec(location.hash);
    if (!m) return;
    const tunnel = hosted && window.JarvisScan ? JarvisScan.tunnelFrom(location.hash) : null;
    history.replaceState(null, '', location.pathname); // the code is single use; keep it out of history
    if (hosted) {
      if (!tunnel) { $('pairMsg').textContent = 'QR นี้ไม่มีที่อยู่ของคอม ให้สร้าง QR ใหม่บนคอม'; return; }
      base = tunnel;
      localStorage.setItem(BASE_KEY, base);
    }
    try {
      const r = await fetch(pc('/api/pair'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: m[1] }) });
      const j = await r.json();
      if (j.ok) { key = j.key; sessionStorage.setItem(KEY, key); } else $('pairMsg').textContent = j.error || 'QR นี้ใช้ไม่ได้แล้ว';
    } catch { $('pairMsg').textContent = 'ติดต่อคอมไม่ได้ ตรวจว่า JARVIS ยังเปิดอยู่'; }
  }

  // ---------- live events: long polling (the tunnel holds back streamed replies) ----------
  async function stream() {
    let wait = 1000;
    let after = -1; // -1: send everything (hello) first
    while (key) {
      streamAbort = new AbortController();
      const cut = setTimeout(() => streamAbort.abort(), 40000); // the PC answers within 25 s
      try {
        const r = await fetch(pc(`/api/poll?after=${after}`), { headers: { Authorization: `Bearer ${key}` }, signal: streamAbort.signal, cache: 'no-store' });
        clearTimeout(cut);
        if (r.status === 401) { unpaired('หมดเวลาเชื่อมต่อ ให้สแกน QR ใหม่จากคอม'); return; }
        if (!r.ok) throw new Error('poll');
        const j = await r.json();
        $('conn').hidden = true;
        wait = 1000;
        if (j.hello) onEvent(j.hello);
        for (const ev of j.events || []) { try { onEvent(ev); } catch { /* skip a bad event */ } }
        after = j.seq;
        continue;
      } catch { clearTimeout(cut); /* network drop: retry below */ }
      if (!key) return;
      $('conn').hidden = false;
      await new Promise((res) => setTimeout(res, wait));
      wait = Math.min(wait * 2, 15000);
    }
  }

  // ---------- feed ----------
  const feed = $('feed');
  const nearBottom = () => feed.scrollHeight - feed.scrollTop - feed.clientHeight < 120;
  function add(node, { force = false } = {}) {
    const stick = force || nearBottom();
    const empty = feed.querySelector('.empty');
    if (empty) empty.remove();
    if (typing && node !== typing) feed.insertBefore(node, typing); else feed.appendChild(node);
    if (stick) feed.scrollTop = feed.scrollHeight;
    return node;
  }
  function showEmpty() {
    if (feed.children.length) return;
    const e = el('div', 'empty');
    e.append(el('div', 'dia'), el('div', null, 'พิมพ์ พูด หรือถ่ายภาพ เพื่อสั่งงาน JARVIS บนคอม'));
    feed.appendChild(e);
  }
  function setTyping(on) {
    if (on && !typing) { typing = el('div', 'msg ai typing'); typing.append(el('i'), el('i'), el('i')); add(typing); }
    if (!on && typing) { typing.remove(); typing = null; }
  }

  function onEvent(ev, replay = false) {
    switch (ev.t) {
      case 'hello':
        feed.textContent = '';
        aiMsg = null;
        typing = null;
        voiceOn = ev.voice !== false;
        $('voiceBtn').classList.toggle('off', !voiceOn);
        for (const h of ev.history || []) onEvent(h, true);
        for (const a of ev.approvals || []) if (a && !document.querySelector(`[data-ask="${CSS.escape(a.id)}"]`)) onEvent(a, true);
        setState(ev.state);
        showEmpty();
        feed.scrollTop = feed.scrollHeight;
        break;
      case 'state': setState(ev.state); break;
      case 'user': {
        const m = el('div', 'msg me', ev.text || '');
        if (ev.images) m.append(el('span', 'tag', `แนบภาพ ${ev.images} ภาพ`));
        add(m, { force: !replay });
        aiMsg = null;
        break;
      }
      case 'turn-start': aiMsg = null; break;
      case 'text':
        if (!aiMsg) aiMsg = add(el('div', 'msg ai', ''));
        aiMsg.textContent += ev.text;
        if (nearBottom()) feed.scrollTop = feed.scrollHeight;
        break;
      case 'block': {
        const c = el('div', 'card');
        if (ev.title) c.append(el('div', 't', ev.title));
        c.append(el('div', null, ev.text || '(ดูรายละเอียดบนจอคอม)'));
        add(c);
        aiMsg = null;
        break;
      }
      case 'turn-end': aiMsg = null; setTyping(false); break;
      case 'notice': add(el('div', `notice ${ev.level || ''}`, ev.text)); break;
      case 'approval': addApproval(ev); break;
      case 'approval-close': {
        const c = document.querySelector(`[data-ask="${CSS.escape(String(ev.id))}"]`);
        if (c) c.classList.add('done');
        break;
      }
      case 'audio': if (!replay) audioQueue(ev.id); break;
      case 'tts-stop': stopAudio(); break;
      default: break;
    }
  }

  function setState(s) {
    state = s || 'STANDBY';
    $('stateText').textContent = STATES[state] || state;
    const busy = BUSY.has(state);
    const d = $('topDia');
    d.classList.toggle('busy', busy && state !== 'AWAITING_APPROVAL');
    d.classList.toggle('ask', state === 'AWAITING_APPROVAL');
    $('stopBtn').hidden = !busy;
    setTyping(state === 'THINKING' || state === 'TOOL_RUNNING');
    orbSync();
  }

  // ---------- calm style orb: the PC's 3D core (/holo-core.js), driven only by real state ----------
  const orb = { core: null, canvas: null, ro: null, raf: 0, last: 0, rec: false, speak: false, gen: 0 };
  const orbState = () => (orb.rec ? 'LISTENING' : orb.speak ? 'SPEAKING' : state); // PC states map straight onto the core
  function orbSync() { if (orb.core) orb.core.setState(orbState()); }
  function orbLevel(v) { if (orb.core) orb.core.setSignals({ level: v }); }
  function orbLoop(t) {
    orb.raf = 0;
    if (!orb.core || document.hidden) return;
    const dt = Math.min(0.1, Math.max(0, (t - (orb.last || t)) / 1000));
    orb.last = t;
    orb.core.frame(t / 1000, dt, 1);
    orb.raf = requestAnimationFrame(orbLoop);
  }
  function orbRun() { if (orb.core && !orb.raf && !document.hidden) { orb.last = 0; orb.raf = requestAnimationFrame(orbLoop); } }
  let fitTimer = 0;
  function orbFit() {
    // re-size the drawing buffer once the size settles (the dock animation would re-allocate every frame)
    clearTimeout(fitTimer);
    fitTimer = setTimeout(() => { const w = orb.canvas && orb.canvas.clientWidth; if (orb.core && w) orb.core.resize(w / 1200); }, 150);
  }
  function orbOff() {
    orb.gen++; // a load still in flight is dropped
    document.documentElement.classList.remove('holo-on');
    if (orb.ro) orb.ro.disconnect();
    orb.ro = null;
    cancelAnimationFrame(orb.raf);
    orb.raf = 0;
    const c = orb.core;
    orb.core = null;
    try { if (c) c.dispose(); } catch { /* already gone */ }
  }
  /** id: the canvas to draw on (#pairHolo before pairing, #holo in the chat). */
  function orbOn(id) {
    if (!window.WebGLRenderingContext) return; // no WebGL: the diamond stays
    const gen = ++orb.gen;
    import('./holo-core.js').then(({ createHoloCore }) => {
      if (gen !== orb.gen || orb.core) return;
      const canvas = $(id);
      const quality = (navigator.hardwareConcurrency || 4) <= 4 ? 'low' : 'high';
      try {
        orb.core = createHoloCore(canvas, { quality, reduced: matchMedia('(prefers-reduced-motion: reduce)').matches });
      } catch { return; }
      orb.core.onLost = orbOff;
      document.documentElement.classList.add('holo-on');
      orb.canvas = canvas;
      orb.ro = new ResizeObserver(orbFit);
      orb.ro.observe(canvas);
      orbFit();
      orbSync();
      orbRun();
    }).catch(() => {});
  }
  document.addEventListener('visibilitychange', orbRun);
  // the orb docks small once the chat has something in it
  const dock = () => $('app').classList.toggle('compact', !!feed.querySelector(':scope > :not(.empty)'));
  new MutationObserver(dock).observe(feed, { childList: true });

  // ---------- approvals and questions ----------
  function addApproval(ev) {
    const c = el('div', 'ask');
    c.dataset.ask = ev.id;
    if (ev.questions && ev.questions.length) {
      c.append(el('div', 't', 'JARVIS มีคำถาม'));
      const answers = ev.questions.map(() => ({ picked: [], text: '' }));
      ev.questions.forEach((q, qi) => {
        c.append(el('div', 'q', q.question));
        const opts = el('div', 'opts');
        q.options.forEach((o) => {
          const b = el('button', 'opt', o.label);
          if (o.description) b.append(el('small', null, o.description));
          b.onclick = () => {
            const a = answers[qi];
            if (q.multiSelect) {
              const i = a.picked.indexOf(o.label);
              if (i >= 0) a.picked.splice(i, 1); else a.picked.push(o.label);
            } else {
              a.picked = [o.label];
              opts.querySelectorAll('.opt').forEach((x) => x.classList.remove('on'));
            }
            b.classList.toggle('on', a.picked.includes(o.label));
          };
          opts.append(b);
        });
        c.append(opts);
        const other = el('input');
        other.placeholder = 'หรือพิมพ์คำตอบเอง';
        other.oninput = () => { answers[qi].text = other.value; };
        c.append(other);
      });
      const send = el('button', 'btn ok send-ans', 'ส่งคำตอบ');
      send.onclick = () => respond(c, ev.id, 'once', answers);
      c.append(send);
    } else {
      c.append(el('div', 't', 'รออนุมัติ'));
      c.append(el('p', null, `${ev.tool || ''}: ${ev.summary || ''}`));
      if (ev.reason) c.append(el('p', 'why', ev.reason));
      const row = el('div', 'row three');
      const yes = el('button', 'btn ok', 'อนุมัติ');
      const always = el('button', 'btn', 'อนุมัติเสมอ');
      const no = el('button', 'btn no', 'ไม่อนุมัติ');
      yes.onclick = () => respond(c, ev.id, 'once');
      always.onclick = () => respond(c, ev.id, 'always');
      no.onclick = () => respond(c, ev.id, 'deny');
      row.append(yes, always, no);
      c.append(row);
    }
    add(c, { force: true });
    if ('vibrate' in navigator) navigator.vibrate(120);
  }

  async function respond(card, id, decision, answers) {
    card.classList.add('done');
    const r = await api('/api/approve', { id, decision, answers }).catch(() => ({ ok: false }));
    if (!r.ok) { card.classList.remove('done'); toast(r.error || 'ส่งคำตอบไม่สำเร็จ'); }
  }

  // ---------- spoken replies ----------
  const player = new Audio();
  const queue = [];
  let playing = false;
  let unlocked = false;
  function unlockAudio() {
    if (unlocked) return;
    unlocked = true;
    // a tiny silent clip played inside a tap lets later replies play on their own
    const silent = new Blob([new Uint8Array([82, 73, 70, 70, 36, 0, 0, 0, 87, 65, 86, 69, 102, 109, 116, 32, 16, 0, 0, 0, 1, 0, 1, 0, 64, 31, 0, 0, 128, 62, 0, 0, 2, 0, 16, 0, 100, 97, 116, 97, 0, 0, 0, 0])], { type: 'audio/wav' });
    player.src = URL.createObjectURL(silent);
    player.play().catch(() => {});
  }
  document.addEventListener('pointerdown', unlockAudio, { capture: true });

  function audioQueue(id) {
    if (!voiceOn) return;
    queue.push(fetch(pc(`/api/audio/${encodeURIComponent(id)}`), { headers: { Authorization: `Bearer ${key}` } }).then((r) => (r.ok ? r.blob() : null)).catch(() => null));
    if (!playing) playNext();
  }
  async function playNext() {
    const next = queue.shift();
    if (!next) { playing = false; $('topDia').classList.remove('speak'); orb.speak = false; orbSync(); return; }
    playing = true;
    const blob = await next;
    if (!blob || !playing) { playNext(); return; }
    const url = URL.createObjectURL(blob);
    player.src = url;
    $('topDia').classList.add('speak');
    orb.speak = true;
    orbSync();
    player.onended = player.onerror = () => { URL.revokeObjectURL(url); playNext(); };
    player.play().catch(() => { URL.revokeObjectURL(url); toast('แตะหน้าจอหนึ่งครั้งเพื่อเปิดเสียง'); playNext(); });
  }
  function stopAudio() {
    queue.length = 0;
    playing = false;
    player.pause();
    $('topDia').classList.remove('speak');
    orb.speak = false;
    orbSync();
  }

  // ---------- sending ----------
  const input = $('input');
  const micBtn = $('micBtn');
  function refreshMic() {
    if (micBtn.dataset.mode === 'rec' || micBtn.dataset.mode === 'wait') return;
    micBtn.dataset.mode = input.value.trim() || shots.length ? 'send' : 'mic';
  }
  function grow() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 140) + 'px';
  }
  input.addEventListener('input', () => { grow(); refreshMic(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); send(); }
  });

  async function send(text = input.value) {
    text = text.trim();
    if (!text && !shots.length) return;
    const images = shots.slice();
    input.value = '';
    shots = [];
    renderShots();
    grow();
    refreshMic();
    const r = await api('/api/send', { text, images }).catch(() => ({ ok: false, error: 'ส่งไม่สำเร็จ ตรวจอินเทอร์เน็ต' }));
    if (!r.ok) {
      toast(r.error || 'ส่งไม่สำเร็จ');
      if (!input.value) input.value = text;
      if (!shots.length) { shots = images; renderShots(); }
      grow();
      refreshMic();
    }
  }

  // ---------- camera ----------
  $('camBtn').onclick = () => {
    if (shots.length >= 4) { toast('แนบภาพได้ไม่เกิน 4 ภาพ'); return; }
    $('camInput').click();
  };
  $('camInput').onchange = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      shots.push(await shrink(f));
      renderShots();
      refreshMic();
      input.focus();
    } catch { toast('อ่านภาพไม่ได้'); }
  };
  async function shrink(file) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const s = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s);
    c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return c.toDataURL('image/jpeg', 0.82);
  }
  function renderShots() {
    const box = $('shots');
    box.textContent = '';
    box.hidden = !shots.length;
    shots.forEach((src, i) => {
      const s = el('div', 'shot');
      const img = el('img');
      img.src = src;
      img.alt = `ภาพที่ ${i + 1}`;
      const x = el('button', null, '×');
      x.setAttribute('aria-label', 'ลบภาพ');
      x.onclick = () => { shots.splice(i, 1); renderShots(); refreshMic(); };
      s.append(img, x);
      box.append(s);
    });
  }

  // ---------- voice: record here, transcribe on the PC (same speech engine as the HUD) ----------
  let rec = null;
  async function startRec() {
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch { toast('ใช้ไมค์ไม่ได้ ตรวจสิทธิ์ไมค์ของเบราว์เซอร์'); return; }
    stopAudio();
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    const node = ctx.createScriptProcessor(4096, 1, 1);
    const chunks = [];
    node.onaudioprocess = (e) => {
      const d = new Float32Array(e.inputBuffer.getChannelData(0));
      chunks.push(d);
      let sum = 0;
      for (let i = 0; i < d.length; i++) sum += d[i] * d[i];
      orbLevel(Math.min(1, Math.sqrt(sum / d.length) * 6)); // the real mic level makes the orb breathe
    };
    src.connect(node);
    node.connect(ctx.destination);
    rec = { stream, ctx, node, chunks, started: Date.now() };
    rec.timer = setTimeout(stopRec, 60000); // one minute at most
    micBtn.dataset.mode = 'rec';
    $('topDia').classList.add('listen');
    orb.rec = true;
    orbSync();
  }
  async function stopRec() {
    if (!rec) return;
    const r = rec;
    rec = null;
    clearTimeout(r.timer);
    r.node.disconnect();
    r.stream.getTracks().forEach((t) => t.stop());
    const rate = r.ctx.sampleRate;
    r.ctx.close();
    $('topDia').classList.remove('listen');
    orb.rec = false;
    orbLevel(0);
    orbSync();
    micBtn.dataset.mode = 'wait';
    try {
      const pcm = toPcm16k(r.chunks, rate);
      if (pcm.byteLength < 16000) { toast('สั้นเกินไป กดค้างแล้วพูด หรือแตะแล้วพูดจนจบค่อยแตะอีกครั้ง'); return; }
      const j = await api('/api/stt', pcm.buffer, { raw: true });
      if (!j.ok) { toast(j.error || 'ฟังไม่ออก ลองใหม่อีกครั้ง'); return; }
      const text = (j.text || '').trim();
      if (!text) { toast('ไม่ได้ยินเสียงพูด'); return; }
      micBtn.dataset.mode = 'mic';
      await send(input.value ? `${input.value} ${text}` : text);
    } catch { toast('ส่งเสียงไม่สำเร็จ'); } finally {
      micBtn.dataset.mode = 'mic';
      refreshMic();
    }
  }
  function toPcm16k(chunks, rate) {
    const len = chunks.reduce((n, c) => n + c.length, 0);
    const all = new Float32Array(len);
    let o = 0;
    for (const c of chunks) { all.set(c, o); o += c.length; }
    const ratio = rate / 16000;
    const out = new Int16Array(Math.floor(len / ratio));
    for (let i = 0; i < out.length; i++) {
      // average the source samples that fall into this output sample (simple low-pass)
      const a = Math.floor(i * ratio);
      const b = Math.min(len, Math.floor((i + 1) * ratio));
      let sum = 0;
      for (let j = a; j < b; j++) sum += all[j];
      const v = Math.max(-1, Math.min(1, sum / Math.max(1, b - a)));
      out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    return out;
  }
  micBtn.onclick = () => {
    const mode = micBtn.dataset.mode;
    if (mode === 'send') send();
    else if (mode === 'mic') startRec();
    else if (mode === 'rec') stopRec();
  };

  // ---------- top bar ----------
  $('stopBtn').onclick = () => { stopAudio(); api('/api/stop', {}); };
  $('voiceBtn').onclick = async () => {
    voiceOn = !voiceOn;
    $('voiceBtn').classList.toggle('off', !voiceOn);
    if (!voiceOn) stopAudio();
    toast(voiceOn ? 'เปิดเสียงตอบกลับ' : 'ปิดเสียงตอบกลับ');
    await api('/api/voice', { on: voiceOn });
  };
  $('menuBtn').onclick = (e) => { e.stopPropagation(); $('menu').hidden = !$('menu').hidden; };
  document.addEventListener('click', () => { $('menu').hidden = true; });
  $('clearBtn').onclick = () => { feed.textContent = ''; aiMsg = null; typing = null; showEmpty(); setState(state); };
  $('disconnectBtn').onclick = async () => {
    await api('/api/disconnect', {}).catch(() => {});
    unpaired('ตัดการเชื่อมต่อแล้ว สแกน QR ใหม่จากคอมเมื่อต้องการใช้อีกครั้ง');
  };

  // ---------- QR scanner on the pairing screen ----------
  // BarcodeDetector where the browser has it (Android Chrome), else jsQR (iPhone), loaded on first use.
  const scan = { stream: null, timer: 0, bad: '' };
  function loadJsQR() {
    if (window.jsQR) return Promise.resolve(window.jsQR);
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = './jsqr.js';
      s.onload = () => (window.jsQR ? resolve(window.jsQR) : reject(new Error('no jsQR')));
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  async function makeReader() {
    if ('BarcodeDetector' in window) {
      try {
        if ((await BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
          const d = new BarcodeDetector({ formats: ['qr_code'] });
          return async (v) => { const r = await d.detect(v); return r[0] && r[0].rawValue; };
        }
      } catch { /* fall back to jsQR */ }
    }
    const jsQR = await loadJsQR();
    const c = document.createElement('canvas');
    const g = c.getContext('2d', { willReadFrequently: true });
    return async (v) => {
      const k = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight)); // smaller frame, faster read
      c.width = Math.round(v.videoWidth * k);
      c.height = Math.round(v.videoHeight * k);
      g.drawImage(v, 0, 0, c.width, c.height);
      const r = jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' });
      return r && r.data;
    };
  }
  async function openScanner() {
    if (scan.stream) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('เบราว์เซอร์นี้เปิดกล้องไม่ได้ ใช้แอปกล้องของมือถือสแกนแทน'); return; }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    } catch { toast('ใช้กล้องไม่ได้ ตรวจสิทธิ์กล้องของเบราว์เซอร์'); return; }
    let read;
    try { read = await makeReader(); } catch {
      stream.getTracks().forEach((t) => t.stop());
      toast('โหลดตัวอ่าน QR ไม่สำเร็จ ลองใหม่อีกครั้ง');
      return;
    }
    scan.stream = stream;
    scan.bad = '';
    const v = $('scanVideo');
    v.srcObject = stream;
    $('scanHint').textContent = 'เล็งกล้องไปที่ QR บนจอคอม';
    $('scanner').hidden = false;
    v.play().catch(() => {});
    const tick = async () => {
      if (scan.stream !== stream) return;
      if (v.readyState >= 2 && v.videoWidth) {
        let text = null;
        try { text = await read(v); } catch { /* try the next frame */ }
        if (scan.stream !== stream) return;
        if (text && useScan(text)) return;
      }
      scan.timer = setTimeout(tick, 180);
    };
    tick();
  }
  function closeScanner() {
    clearTimeout(scan.timer);
    if (scan.stream) scan.stream.getTracks().forEach((t) => t.stop());
    scan.stream = null;
    $('scanVideo').srcObject = null;
    $('scanner').hidden = true;
  }
  function useScan(text) {
    const r = window.JarvisScan && JarvisScan.parseScan(text, location.origin, location.pathname);
    if (!r) {
      if (text !== scan.bad) { scan.bad = text; $('scanHint').textContent = 'QR นี้ไม่ใช่ของ JARVIS เล็งไปที่ QR บนจอคอมอีกครั้ง'; }
      return false;
    }
    closeScanner();
    if (navigator.vibrate) navigator.vibrate(60);
    $('pairMsg').textContent = 'กำลังเชื่อมต่อ…';
    if (r.go) location.href = r.go; // the PC opened a new address since this page loaded
    else if (r.base) location.hash = `u=${encodeURIComponent(r.base)}&t=${r.code}`; // hashchange reloads and pairs
    else location.hash = `t=${r.code}`;
    return true;
  }
  $('scanBtn').onclick = openScanner;
  $('scanClose').onclick = closeScanner;
  document.addEventListener('visibilitychange', () => { if (document.hidden) closeScanner(); }); // never leave the camera on

  // the installed app may open an old address whose PC side is gone (the page came from the phone's copy)
  async function checkAlive() {
    let r = null;
    if (hosted && !base) { $('pairMsg').textContent = 'กด “เชื่อมมือถือ” บน JARVIS ที่คอม แล้วกดปุ่มด้านล่างเพื่อสแกน QR'; return; }
    try { r = await fetch(pc('/api/alive'), { cache: 'no-store' }); } catch { /* no answer */ }
    if (!r || r.status >= 500) $('pairMsg').textContent = 'ที่อยู่เดิมปิดไปแล้ว กด “เชื่อมมือถือ” บน JARVIS ที่คอม แล้วกดปุ่มด้านล่างเพื่อสแกน QR ใหม่';
  }

  // ---------- start ----------
  addEventListener('hashchange', () => { if (/[#&]t=/.test(location.hash)) location.reload(); }); // a new QR scanned into an open tab
  (async () => {
    await pairFromHash();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
    if (!key) { $('pair').hidden = false; orbOn('pairHolo'); checkAlive(); return; }
    $('pair').hidden = true;
    $('app').hidden = false;
    micBtn.dataset.mode = 'mic';
    showEmpty();
    orbOn('holo');
    stream();
  })();
})();
