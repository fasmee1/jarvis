'use strict';

const test = require('node:test');
const assert = require('node:assert');

const tick = (ms) => new Promise((r) => setTimeout(r, ms));

test('speech queued after stop() plays even while the old audio is still being made', async () => {
  const pending = new Map(); // text → resolve of its synthesis call
  globalThis.window = {
    jarvis: { invoke: (_channel, p) => new Promise((resolve) => pending.set(p.text, resolve)) },
  };
  const { Speaker } = await import('../renderer/tts.js');
  const speaker = new Speaker({});
  speaker.engine = 'winrt';
  speaker._decode = async () => ({ duration: 1 });
  const played = [];
  speaker._schedule = (item) => played.push(item.text);

  speaker.enqueue('old');
  speaker.flush();
  await tick(10); // the pump is now waiting for "old"
  speaker.stop(); // barge-in
  speaker.enqueue('new');
  speaker.flush();
  await tick(10);
  pending.get('new')({ ok: true });
  await tick(100);

  assert.deepStrictEqual(played, ['new']);
  pending.get('old')({ ok: true }); // late result of the stopped run
  await tick(100);
  assert.deepStrictEqual(played, ['new']);
  delete globalThis.window;
});
