'use strict';
// Hands-free mode: voice-command parser and the conversation state machine
// (fake engine, fake timers). The wake models themselves are checked by
// scripts/wake-training/eval.mjs against real audio.
const test = require('node:test');
const assert = require('node:assert');
const { sanitize, defaults } = require('../lib/settings');
const { trayIconPng } = require('../lib/tray-icon');

const load = async () => ({
  cmd: await import('../renderer/handsfree/commands.js'),
  ctl: await import('../renderer/handsfree/controller.js'),
});

test('wake phrase is stripped from the front of a transcript', async () => {
  const { cmd } = await load();
  assert.strictEqual(cmd.stripWake('จาร์วิส เปิดไฟห้องนอน'), 'เปิดไฟห้องนอน');
  assert.strictEqual(cmd.stripWake('เฮ้ จาร์วิส, ช่วยสรุปให้หน่อย'), 'ช่วยสรุปให้หน่อย');
  assert.strictEqual(cmd.stripWake('Hey Jarvis what time is it'), 'what time is it');
  assert.strictEqual(cmd.stripWake('จาวิสครับ หยุด'), 'หยุด');
  assert.strictEqual(cmd.stripWake('ช่วยเรียกจาร์วิสหน่อย'), 'ช่วยเรียกจาร์วิสหน่อย'); // only at the front
  // whisper spellings of the wake word
  assert.strictEqual(cmd.stripWake('จ้าวบิส เปิดกล้อง'), 'เปิดกล้อง');
  assert.strictEqual(cmd.stripWake('ชาร์วิสครับ ช่วยหน่อย'), 'ช่วยหน่อย');
  assert.strictEqual(cmd.stripWake('จาวิดเปิดกล้อง'), 'เปิดกล้อง');
  assert.strictEqual(cmd.stripWake('ชาววิสาหกิจชุมชน'), 'ชาววิสาหกิจชุมชน'); // not a wake word
  assert.ok(cmd.isWakeOnly('จ้าวบิส'));
  assert.ok(cmd.isWakeOnly('Hey Jarvis.'));
  assert.ok(!cmd.isWakeOnly('จาร์วิส เปิดไฟ'));
});

test('built-in voice commands match whole short utterances only', async () => {
  const { cmd } = await load();
  const p = (t) => cmd.parseCommand(t);
  assert.deepStrictEqual(p('หยุด'), { action: 'stop' });
  assert.deepStrictEqual(p('หยุดครับ'), { action: 'stop' });
  assert.deepStrictEqual(p('Stop.'), { action: 'stop' });
  assert.deepStrictEqual(p('จาร์วิส หยุด'), { action: 'stop' });
  assert.deepStrictEqual(p('พอแล้ว'), { action: 'done' });
  assert.deepStrictEqual(p("That's all"), { action: 'done' });
  assert.deepStrictEqual(p('ขอบคุณครับ'), { action: 'done' });
  assert.deepStrictEqual(p('เปิดกล้อง'), { action: 'camera-on' });
  assert.deepStrictEqual(p('ปิดกล้องครับ'), { action: 'camera-off' });
  assert.deepStrictEqual(p('ปิดการ์ดไมค์'), { action: 'card-close', card: 'mic' });
  assert.deepStrictEqual(p('ปิดการ์ด Latency'), { action: 'card-close', card: 'latency' });
  assert.deepStrictEqual(p('เปิดการ์ด คำตอบล่าสุด'), { action: 'card-open', card: 'reply' });
  assert.deepStrictEqual(p('เปิดการ์ดกล้อง'), { action: 'card-open', card: 'camera' });
  assert.deepStrictEqual(p('ปิดกัดมาย'), { action: 'card-close', card: 'mic' }); // whisper: ปิดการ์ดไมค์
  assert.deepStrictEqual(p('บิดกัดมาย'), { action: 'card-close', card: 'mic' });
  assert.deepStrictEqual(p('เปิดกาดไมค์'), { action: 'card-open', card: 'mic' });
  assert.deepStrictEqual(p('ปิดการ์ดโทเค็น'), { action: 'card-close', card: 'tokens' });
  assert.deepStrictEqual(p('ปิ๊ดกล้อง'), { action: 'camera-off' });
  assert.deepStrictEqual(p('ปิดโหมดแฮนด์ฟรี'), { action: 'handsfree-off' });
  assert.deepStrictEqual(p('ปิดแฮนด์ฟรี'), { action: 'handsfree-off' });
  // longer requests go to Claude
  assert.strictEqual(p('หยุดทำงานแล้วสรุปให้หน่อย'), null);
  assert.strictEqual(p('เปิดกล้องแล้วดูว่าวงจรถูกไหม'), null);
  assert.strictEqual(p('ปิดการ์ดจอคอมยังไง'), null);
  assert.strictEqual(p('เขียนโค้ดไฟกระพริบ'), null);
});

test('silence / whisper hallucinations count as nothing said', async () => {
  const { cmd } = await load();
  assert.ok(cmd.isCorrection('จาร์วิส ไม่ใช่ ฉันบอกให้เปิดเพลง'));
  assert.ok(cmd.isCorrection('พูดใหม่'));
  assert.ok(!cmd.isCorrection('เปิดเพลงให้หน่อย'));
  assert.ok(cmd.isNoise(''));
  assert.ok(cmd.isNoise('จาร์วิส'));
  assert.ok(cmd.isNoise('ขอบคุณที่รับชม'));
  assert.ok(cmd.isNoise('[เพลง]'.replace(/[[\]]/g, '')));
  assert.ok(!cmd.isNoise('เปิดไฟ'));
});

// ---------- state machine ----------
function fakeTimers() {
  let now = 0;
  let id = 0;
  const q = new Map();
  return {
    now: () => now,
    setTimeout(fn, ms) { q.set(++id, { fn, at: now + ms }); return id; },
    clearTimeout(i) { q.delete(i); },
    setInterval(fn, ms) { q.set(++id, { fn, at: now + ms, every: ms }); return id; },
    clearInterval(i) { q.delete(i); },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        let next = null;
        for (const [k, t] of q) if (t.at <= end && (!next || t.at < next[1].at)) next = [k, t];
        if (!next) break;
        now = next[1].at;
        if (next[1].every) next[1].at += next[1].every;
        else q.delete(next[0]);
        next[1].fn();
      }
      now = end;
    },
  };
}

function rig(over = {}) {
  const log = [];
  const engine = {
    modes: [],
    async load() { log.push('load'); },
    async start() { log.push('start'); },
    stop() { log.push('stop'); },
    setMode(m) { this.modes.push(m); },
    configure() {},
    startCommand() { log.push('startCommand'); },
    stopCommand() { log.push('stopCommand'); },
    async snapshot() { return null; },
    get mode() { return this.modes[this.modes.length - 1]; },
  };
  const timers = fakeTimers();
  const sent = [];
  const locals = [];
  const events = [];
  const sounds = [];
  const states = [];
  let transcript = { ok: true, text: 'จาร์วิส เปิดไฟห้องนอน' };
  const deps = {
    engine,
    timers,
    transcribe: async () => transcript,
    send: async (t) => { sent.push(t); return true; },
    local: (c) => locals.push(c),
    stopSpeaking: (ms) => log.push(`stopSpeaking:${ms}`),
    abortTurn: () => log.push('abortTurn'),
    sfx: Object.fromEntries(['wakeChime', 'captureBlip', 'cancelBlip', 'hfOn', 'hfOff'].map((k) => [k, () => sounds.push(k)])),
    ui: { state: (s) => states.push(s), transcript: () => {}, rec: () => {}, follow: () => {}, error: (c) => log.push(`error:${c}`), log: () => {} },
    settings: () => ({ sensitivity: 'medium', bargeVoice: true, liveTranscript: false, deviceId: '' }),
    ...over,
  };
  return { deps, engine, timers, sent, locals, events, sounds, states, log, setTranscript: (t) => { transcript = t; } };
}

const tick = () => new Promise((r) => setImmediate(r));

async function started(over) {
  const { ctl } = await load();
  const r = rig(over);
  const hf = new ctl.HandsFree(r.deps);
  for (const n of ['wake:detected', 'command:start', 'command:end', 'assistant:speaking', 'followup:timeout']) hf.on(n, () => r.events.push(n));
  await hf.enable();
  return { ...r, hf, ST: ctl.ST };
}

test('wake → command → Claude → speaking → follow-up → back to wake listening', async () => {
  const r = await started();
  const { hf, ST } = r;
  assert.strictEqual(hf.state, ST.WAKE_LISTENING);
  assert.strictEqual(r.engine.mode, 'wake');
  assert.deepStrictEqual(r.sounds, ['hfOn']);

  hf.onEngine({ type: 'wake', score: 0.97, source: 'custom' });
  assert.strictEqual(hf.state, ST.WAKE_DETECTED);
  assert.ok(r.sounds.includes('wakeChime'));
  r.timers.advance(300);
  assert.strictEqual(hf.state, ST.COMMAND_LISTENING);

  hf.onEngine({ type: 'speech-start', from: 'wake' });
  hf.onEngine({ type: 'end', reason: 'silence', hadSpeech: true, pcm: new ArrayBuffer(32000), ms: 2000 });
  await tick();
  assert.deepStrictEqual(r.sent, ['เปิดไฟห้องนอน'], 'wake word stripped before sending');
  assert.ok(r.sounds.includes('captureBlip'));
  assert.strictEqual(hf.state, ST.PROCESSING);

  // the turn has not started yet: no follow-up
  hf.assistant({ speaking: false, busy: false });
  assert.strictEqual(hf.state, ST.PROCESSING);
  hf.assistant({ speaking: false, busy: true });
  assert.strictEqual(hf.state, ST.PROCESSING);
  assert.strictEqual(r.engine.mode, 'wake', 'wake word can interrupt while Claude works');
  hf.assistant({ speaking: true, busy: true });
  assert.strictEqual(hf.state, ST.SPEAKING);
  assert.strictEqual(r.engine.mode, 'speaking');
  hf.assistant({ speaking: false, busy: false });
  assert.strictEqual(hf.state, ST.FOLLOW_UP);
  assert.strictEqual(r.engine.mode, 'follow');

  hf.onEngine({ type: 'follow-timeout' });
  assert.strictEqual(hf.state, ST.WAKE_LISTENING);
  assert.deepStrictEqual(r.events, ['wake:detected', 'command:start', 'command:end', 'assistant:speaking', 'followup:timeout']);
});

test('no speech after the wake word: quiet cancel + false-trigger count', async () => {
  const r = await started();
  r.hf.onEngine({ type: 'wake', score: 0.6, source: 'base' });
  r.timers.advance(300);
  r.hf.onEngine({ type: 'end', reason: 'no-speech', hadSpeech: false, pcm: new ArrayBuffer(0), ms: 4000 });
  await tick();
  assert.strictEqual(r.hf.state, r.ST.WAKE_LISTENING);
  assert.ok(r.sounds.includes('cancelBlip'));
  assert.strictEqual(r.hf.stats.falseTriggers, 1);
  assert.strictEqual(r.sent.length, 0);
});

test('follow-up speech starts a command without the wake word', async () => {
  const r = await started();
  r.hf.onEngine({ type: 'wake', score: 0.9 });
  r.hf.onEngine({ type: 'end', reason: 'silence', hadSpeech: true, pcm: new ArrayBuffer(32000) });
  await tick();
  r.hf.assistant({ speaking: true, busy: true });
  r.hf.assistant({ speaking: false, busy: false });
  assert.strictEqual(r.hf.state, r.ST.FOLLOW_UP);
  r.hf.onEngine({ type: 'speech-start', from: 'follow' });
  assert.strictEqual(r.hf.state, r.ST.COMMAND_LISTENING);
  assert.strictEqual(r.sounds.filter((s) => s === 'wakeChime').length, 1, 'no chime in follow-up');
});

test('barge-in: the wake word over the reply fades the voice out and listens', async () => {
  const r = await started();
  r.hf.onEngine({ type: 'wake', score: 0.9 });
  r.hf.onEngine({ type: 'end', reason: 'silence', hadSpeech: true, pcm: new ArrayBuffer(32000) });
  await tick();
  r.hf.assistant({ speaking: true, busy: true });
  assert.strictEqual(r.hf.state, r.ST.SPEAKING);
  r.hf.onEngine({ type: 'wake', score: 0.99 });
  assert.ok(r.log.includes('stopSpeaking:150'));
  assert.ok(r.log.includes('abortTurn'));
  assert.strictEqual(r.hf.state, r.ST.WAKE_DETECTED);
  // clear speech over the reply also interrupts
  r.hf.onEngine({ type: 'end', reason: 'silence', hadSpeech: true, pcm: new ArrayBuffer(32000) });
  await tick();
  r.hf.assistant({ speaking: true, busy: true });
  r.hf.onEngine({ type: 'barge-voice' });
  assert.strictEqual(r.hf.state, r.ST.COMMAND_LISTENING);
});

test('local commands run without Claude', async () => {
  const r = await started();
  const say = async (text) => {
    r.setTranscript({ ok: true, text });
    r.hf.onEngine({ type: 'wake', score: 0.9 });
    r.hf.onEngine({ type: 'end', reason: 'silence', hadSpeech: true, pcm: new ArrayBuffer(32000) });
    await tick();
  };
  await say('ปิดกล้อง');
  assert.deepStrictEqual(r.locals.pop(), { action: 'camera-off' });
  assert.strictEqual(r.hf.state, r.ST.FOLLOW_UP);
  r.hf.onEngine({ type: 'follow-timeout' });
  await say('พอแล้ว');
  assert.strictEqual(r.hf.state, r.ST.WAKE_LISTENING);
  await say('ปิดการ์ด ไมค์');
  assert.deepStrictEqual(r.locals.pop(), { action: 'card-close', card: 'mic' });
  r.hf.onEngine({ type: 'follow-timeout' });
  await say('ปิดโหมดแฮนด์ฟรี');
  assert.strictEqual(r.hf.state, r.ST.IDLE);
  assert.ok(r.sounds.includes('hfOff'));
  assert.strictEqual(r.sent.length, 0);
});

test('JARVIS talking again during the follow-up window closes the window', async () => {
  const r = await started();
  r.hf.onEngine({ type: 'wake', score: 0.9 });
  r.hf.onEngine({ type: 'end', reason: 'silence', hadSpeech: true, pcm: new ArrayBuffer(32000) });
  await tick();
  r.hf.assistant({ speaking: true, busy: true });
  r.hf.assistant({ speaking: false, busy: false });
  assert.strictEqual(r.hf.state, r.ST.FOLLOW_UP);
  r.hf.assistant({ speaking: false, busy: true }); // queued message started
  assert.strictEqual(r.hf.state, r.ST.PROCESSING);
  assert.strictEqual(r.engine.mode, 'wake');
});

test('TTS while waiting for the wake word uses the strict speaking threshold', async () => {
  const r = await started();
  r.hf.assistant({ speaking: true, busy: false }); // e.g. a typed message being read out
  assert.strictEqual(r.hf.state, r.ST.WAKE_LISTENING);
  assert.strictEqual(r.engine.mode, 'speaking');
  r.hf.assistant({ speaking: false, busy: false });
  assert.strictEqual(r.engine.mode, 'wake');
});

test('mic unplugged pauses, and listening resumes when it returns; background pause', async () => {
  const r = await started();
  r.hf.onEngine({ type: 'mic-lost' });
  assert.strictEqual(r.hf.state, r.ST.PAUSED);
  assert.ok(r.log.includes('error:MIC_LOST'));
  r.hf.onEngine({ type: 'mic-back' });
  assert.strictEqual(r.hf.state, r.ST.WAKE_LISTENING);
  await r.hf.pause('background');
  assert.strictEqual(r.hf.state, r.ST.PAUSED);
  assert.ok(r.log.includes('stop'));
  await r.hf.resume('background');
  assert.strictEqual(r.hf.state, r.ST.WAKE_LISTENING);
});

test('wake / unlock: overlapping resumes open the mic once; a pause during the start wins', async () => {
  const r = await started();
  let starts = 0;
  const pending = [];
  const release = () => pending.splice(0).forEach((res) => res());
  r.engine.start = () => { starts++; r.log.push('start'); return new Promise((res) => pending.push(res)); };
  await r.hf.pause('sleep');
  const a = r.hf.resume('sleep');
  const b = r.hf.resume('background'); // window shown while the mic is still opening
  release();
  await a; await b;
  assert.strictEqual(starts, 1);
  assert.strictEqual(r.hf.state, r.ST.WAKE_LISTENING);

  // screen locks while the mic is opening: stay paused, mic closed
  await r.hf.pause('lock');
  const c = r.hf.resume('lock');
  await tick();
  r.hf.pause('lock');
  release();
  await c;
  assert.strictEqual(r.hf.state, r.ST.PAUSED);
  assert.strictEqual(r.log[r.log.length - 1], 'stop');
  r.engine.start = async () => { r.log.push('start'); };
  await r.hf.resume('lock');
  assert.strictEqual(r.hf.state, r.ST.WAKE_LISTENING);
});

test('after sleep a busy mic is retried instead of switching hands-free off', async () => {
  const r = await started();
  await r.hf.pause('sleep');
  let fails = 2;
  r.engine.start = async () => {
    r.log.push('start');
    if (fails-- > 0) throw Object.assign(new Error('Could not start audio source'), { code: 'MIC_ERROR' });
  };
  await r.hf.resume('sleep');
  assert.strictEqual(r.hf.state, r.ST.PAUSED); // waiting to retry, still on
  assert.ok(r.hf.active);
  for (let i = 0; i < 10 && r.hf.state !== r.ST.WAKE_LISTENING; i++) { r.timers.advance(3000); await tick(); }
  assert.strictEqual(r.hf.state, r.ST.WAKE_LISTENING);

  // a mic that never comes back gives up with the error, as before
  await r.hf.pause('sleep');
  r.engine.start = async () => { throw Object.assign(new Error('busy'), { code: 'MIC_ERROR' }); };
  await r.hf.resume('sleep');
  for (let i = 0; i < 30 && r.hf.active; i++) { r.timers.advance(5000); await tick(); }
  assert.strictEqual(r.hf.state, r.ST.IDLE);
  assert.ok(r.log.includes('error:MIC_ERROR'));
});

test('wake engine failure leaves hands-free off with an error (push-to-talk still works)', async () => {
  const { ctl } = await load();
  const r = rig();
  r.deps.engine.load = async () => { throw Object.assign(new Error('wasm'), { code: 'ENGINE_FAILED' }); };
  const hf = new ctl.HandsFree(r.deps);
  assert.strictEqual(await hf.enable(), false);
  assert.strictEqual(hf.state, ctl.ST.IDLE);
  assert.ok(r.log.includes('error:ENGINE_FAILED'));
});

test('hands-free settings: auto-start by default but needs consent, validated', () => {
  const d = defaults();
  assert.strictEqual(d.handsFreeConsent, false);
  assert.strictEqual(d.handsFreeAutoStart, true);
  assert.strictEqual(d.saveVoiceHistory, false);
  assert.strictEqual(d.handsFreeSensitivity, 'medium');
  assert.ok(sanitize({ handsFreeSensitivity: 'high', handsFreeBackground: 'tray' }).ok);
  assert.ok(!sanitize({ handsFreeSensitivity: 'max' }).ok);
  assert.strictEqual(d.handsFreeEndSilence, 'normal');
  assert.ok(sanitize({ handsFreeEndSilence: 'fast' }).ok);
  assert.ok(!sanitize({ handsFreeEndSilence: 'instant' }).ok);
  assert.ok(!sanitize({ handsFreeBackground: 'always' }).ok);
});

test('hands-free auto-start: an old saved "off" is migrated once, a later "off" is kept', () => {
  const fs = require('fs');
  const path = require('path');
  const { SettingsStore } = require('../lib/settings');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'jarvis-hf-'));
  try {
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ handsFreeAutoStart: false, permModeVersion: 2 }));
    const store = new SettingsStore(dir);
    assert.strictEqual(store.get().handsFreeAutoStart, true);
    store.update({ handsFreeAutoStart: false });
    assert.strictEqual(new SettingsStore(dir).get().handsFreeAutoStart, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('voice barge-in: an old saved "on" is migrated once, a later "on" is kept', () => {
  const fs = require('fs');
  const path = require('path');
  const { SettingsStore } = require('../lib/settings');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'jarvis-hf-'));
  try {
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ handsFreeBargeVoice: true, handsFreeAutoVersion: 1, permModeVersion: 2 }));
    const store = new SettingsStore(dir);
    assert.strictEqual(store.get().handsFreeBargeVoice, false);
    store.update({ handsFreeBargeVoice: true });
    assert.strictEqual(new SettingsStore(dir).get().handsFreeBargeVoice, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('tray icon is a valid PNG', () => {
  const png = trayIconPng(32, { live: true });
  assert.deepStrictEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.strictEqual(png.readUInt32BE(16), 32);
});

test('Thai-head detection is double-checked by local whisper; a look-alike word is rejected quietly', async () => {
  const transcribe = async (pcm, o) => (o.verify ? { ok: true, text: 'ด้าวิส' } : { ok: true, text: 'เปิดไฟ' });
  const r = await started({ transcribe, settings: () => ({ sensitivity: 'medium', verifyWake: true }) });
  r.hf.onEngine({ type: 'wake', score: 0.9, source: 'custom', wakePcm: new ArrayBuffer(100) });
  r.hf.onEngine({ type: 'end', reason: 'silence', hadSpeech: true, pcm: new ArrayBuffer(32000) });
  await tick(); await tick();
  assert.strictEqual(r.hf.state, r.ST.WAKE_LISTENING);
  assert.strictEqual(r.sent.length, 0);
  assert.strictEqual(r.hf.stats.rejected, 1);
  assert.ok(r.sounds.includes('cancelBlip'));
});

test('a confirmed Thai-head detection goes ahead', async () => {
  const transcribe = async (pcm, o) => (o.verify ? { ok: true, text: 'เจ้าบิส' } : { ok: true, text: 'เปิดไฟ' });
  const r = await started({ transcribe, send: async (t) => { r2.push(t); return true; }, settings: () => ({ sensitivity: 'medium', verifyWake: true }) });
  r.hf.onEngine({ type: 'wake', score: 0.9, source: 'custom', wakePcm: new ArrayBuffer(100) });
  r.hf.onEngine({ type: 'end', reason: 'silence', hadSpeech: true, pcm: new ArrayBuffer(32000) });
  await tick(); await tick(); await tick();
  assert.deepStrictEqual(r2, ['เปิดไฟ']);
});
const r2 = [];

test('"ดูนี่" (and how STT writes it) asks JARVIS to look at the screen', async () => {
  const { cmd } = await load();
  for (const t of ['ดูนี่', 'โดนี่', 'ดูนี้หน่อย', 'จาร์วิส ดูนี่สิ ผิดตรงไหน', 'ช่วยดูอันนี้ให้หน่อย', 'ดูหน้าจอให้หน่อย', 'ดู จอ', 'look at this']) {
    assert.ok(cmd.wantsScreenLook(t), t);
  }
  for (const t of ['เปิดเพลง', 'ดูหนังเรื่องอะไรดี', 'อันนี้ราคาเท่าไหร่', 'โดนัท', 'ตรงนี้']) {
    assert.ok(!cmd.wantsScreenLook(t), t);
  }
});

test('screen watching voice commands and window targets', async () => {
  const { cmd } = await load();
  const watch = (t) => cmd.parseCommand(t);
  assert.deepStrictEqual(watch('ดูหน้าจอต่อเนื่อง'), { action: 'screen-watch', op: 'start' });
  assert.deepStrictEqual(watch('จาร์วิส เฝ้าดูหน้าจอ'), { action: 'screen-watch', op: 'start' });
  assert.deepStrictEqual(watch('หยุดดูหน้าจอ'), { action: 'screen-watch', op: 'stop' });
  assert.deepStrictEqual(watch('เฝ้าดูหน้าต่าง เทอร์มินัล'), { action: 'screen-watch', op: 'start', windowHint: 'terminal' });
  assert.deepStrictEqual(watch('ดูหน้าต่าง chrome ต่อเนื่อง'), { action: 'screen-watch', op: 'start', windowHint: 'browser' });
  // a bare "ดูหน้าจอ" / "ดูนี่" is the one-shot look, not a watch
  assert.strictEqual(watch('ดูหน้าจอ'), null);
  assert.strictEqual(watch('ดูนี่'), null);
  assert.strictEqual(watch('ปิดหน้าจอ'), null);
  // a request that names a window
  assert.strictEqual(cmd.screenTarget('ช่วยดู error ในหน้าต่าง terminal นี้'), 'terminal');
  assert.strictEqual(cmd.screenTarget('ดู error ในหน้าต่าง เทอร์มินัล หน่อย'), 'terminal');
  assert.strictEqual(cmd.screenTarget('ช่วยดูหน้าต่าง Visual Studio Code หน่อย'), 'editor');
  assert.strictEqual(cmd.screenTarget('เปิดหน้าต่างใหม่'), null);
  assert.strictEqual(cmd.screenTarget('ดูหน้าต่างนี้'), null);
});

test('EDIT page voice commands: only while the page is showing', async () => {
  const { parseCommand } = await import('../renderer/handsfree/commands.js');
  const edit = { edit: true };
  const op = (t, ctx = edit) => { const c = parseCommand(t, ctx); return c && c.action === 'edit' ? c.op : null; };
  assert.strictEqual(op('ตัดตรงนี้'), 'split');
  assert.strictEqual(op('ตัดตรงนี้เลยครับ'), 'split');
  assert.strictEqual(op('แบ่งคลิป'), 'split');
  assert.strictEqual(op('ลบคลิป'), 'delete');
  assert.strictEqual(op('ลบช่วงนี้ครับ'), 'delete');
  assert.strictEqual(op('เร็วขึ้น'), 'faster');
  assert.strictEqual(op('ช้าลงหน่อย'), 'slower');
  assert.strictEqual(op('ความเร็วปกติ'), 'normal');
  assert.strictEqual(op('ย้อนกลับ'), 'undo');
  assert.strictEqual(op('ทำซ้ำ'), 'redo');
  assert.strictEqual(op('เล่น'), 'play');
  assert.strictEqual(op('พักคลิป'), 'pause');
  assert.strictEqual(op('กลับไปต้นคลิป'), 'start');
  assert.strictEqual(op('ตัดตรงนี้', {}), null, 'not on other pages');
  assert.strictEqual(op('ตัดคลิปนี้ให้เหลือสามสิบวินาทีแล้วใส่เพลง'), null, 'long requests still go to Claude');
  assert.strictEqual(parseCommand('หยุด', edit).action, 'stop', 'plain stop is unchanged');
});

test('EDIT page voice: effects in, out, sounds, every cut, and taking them off', async () => {
  const { parseCommand } = await import('../renderer/handsfree/commands.js');
  const get = (t, ctx = { edit: true }) => parseCommand(t, ctx);
  const fx = (t) => { const c = get(t); return c && c.action === 'edit' && c.op === 'fx' ? { all: c.all, ...c.change } : null; };
  assert.deepStrictEqual(fx('เอฟเฟกต์ซูม'), { all: false, fx: 'zoom' });
  assert.deepStrictEqual(fx('ใส่เอฟเฟกต์เฟดครับ'), { all: false, fx: 'fade' });
  assert.deepStrictEqual(fx('เอฟเฟคเบลอ'), { all: false, fx: 'blur' }, 'a common spelling');
  assert.deepStrictEqual(fx('ใส่เอฟเฟกต์ตอนออกเฟด'), { all: false, fxOut: 'fade' });
  assert.deepStrictEqual(fx('ตอนออกสไลด์'), { all: false, fxOut: 'slide' });
  assert.deepStrictEqual(fx('เสียงวูช'), { all: false, sfx: 'whoosh' });
  assert.deepStrictEqual(fx('ใส่เสียงติ๊ง'), { all: false, sfx: 'ding' });
  assert.deepStrictEqual(fx('เสียงป๊อปทุกรอยต่อ'), { all: true, sfx: 'pop' });
  assert.deepStrictEqual(fx('ใส่เอฟเฟกต์แฟลชทุกรอยต่อ'), { all: true, fx: 'flash' });
  assert.deepStrictEqual(fx('เอาเอฟเฟกต์ออก'), { all: false, fx: 'none', fxOut: 'none', sfx: 'none' });
  assert.deepStrictEqual(fx('เอาเสียงเอฟเฟกต์ออก'), { all: false, sfx: 'none' });
  assert.strictEqual(fx('ซูม'), null, 'a bare word is not a command');
  assert.strictEqual(get('เอฟเฟกต์ซูม', {}), null, 'not on other pages');
  assert.strictEqual(fx('ใส่เอฟเฟกต์ซูมให้ทุกช่วงแล้วสรุปคลิปให้หน่อย'), null, 'long requests still go to Claude');
});

test('EDIT page voice: add and remove animations, keeping the words the user said', async () => {
  const { parseCommand } = await import('../renderer/handsfree/commands.js');
  const ov = (text, ctx = { edit: true }) => { const c = parseCommand(text, ctx); return c && c.action === 'edit' ? c : null; };
  assert.deepStrictEqual(ov('เพิ่มหัวข้อ ข้อ 1 ห้ามพลาด').overlay, { kind: 'title', text: 'ข้อ 1 ห้ามพลาด' });
  assert.deepStrictEqual(ov('ใส่หัวข้อว่า สอนทำกาแฟเย็นครับ').overlay, { kind: 'title', text: 'สอนทำกาแฟเย็น' });
  assert.deepStrictEqual(ov('เพิ่มอนิเมชั่นหัวข้อ โปรโมชั่นพิเศษ').overlay, { kind: 'title', text: 'โปรโมชั่นพิเศษ' });
  assert.deepStrictEqual(ov('ใส่แอนิเมชันหัวข้อ ราคาเดียว').overlay, { kind: 'title', text: 'ราคาเดียว' });
  assert.deepStrictEqual(ov('ใส่ป้ายชื่อ ฟัซมี').overlay, { kind: 'lower', text: 'ฟัซมี', text2: '' });
  assert.deepStrictEqual(ov('ใส่ป้ายชื่อ ฟัซมี ตำแหน่ง ผู้สร้าง JARVIS').overlay, { kind: 'lower', text: 'ฟัซมี', text2: 'ผู้สร้าง JARVIS' });
  assert.deepStrictEqual(ov('ใส่ตัวเลขนับขึ้น 12500 ผู้ติดตาม').overlay, { kind: 'counter', to: 12500, text: 'ผู้ติดตาม' });
  assert.deepStrictEqual(ov('เพิ่มตัวเลข 1,200,000 ยอดวิว').overlay, { kind: 'counter', to: 1200000, text: 'ยอดวิว' });
  assert.deepStrictEqual(ov('ใส่ตัวเลขนับขึ้น ๕๐๐').overlay, { kind: 'counter', to: 500, text: '' });
  assert.strictEqual(ov('ลบอนิเมชั่น').op, 'overlay-remove');
  assert.strictEqual(ov('ลบอนิเมชั่น').all, false);
  assert.strictEqual(ov('ลบอนิเมชั่นทั้งหมด').all, true);
  assert.strictEqual(ov('เพิ่มหัวข้อ', { edit: true }), null, 'no words, no animation');
  assert.strictEqual(ov('เพิ่มหัวข้อ ข้อ 1', {}), null, 'not on other pages');
  assert.strictEqual(ov('เพิ่มหัวข้อ ข้อ 1').overlay.text.length > 0, true);
});

test('voice: "ปิดเว็บ" and friends close the screen panels when the viewer is open', async () => {
  const { cmd } = await load();
  const ctx = { viewer: true, web: true };
  for (const say of ['ปิดเว็บ', 'ปิดช่องเว็บ', 'ปิดหน้าเว็บ', 'ปิดเว็บทั้งหมด', 'ปิดทุกเว็บ', 'ปิดจอได้', 'ปิดจอ', 'close the web']) {
    const c = cmd.parseCommand(say, ctx);
    assert.deepStrictEqual(c && [c.action, c.op], ['viewer', 'close'], say);
  }
  // "ปิดแท็บ" still closes one tab only, and nothing closes when no viewer is open
  assert.strictEqual(cmd.parseCommand('ปิดแท็บ', ctx).op, 'close-tab');
  assert.strictEqual(cmd.parseCommand('ปิดเว็บ', {}), null);
});
