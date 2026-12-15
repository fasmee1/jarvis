'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { ReplyCaption } = require('../lib/web/caption');

function make() {
  const seen = [];
  let cleared = 0;
  let pending = null;
  const c = new ReplyCaption({
    view: { caption: (t) => seen.push(t) },
    onClear: () => { cleared += 1; },
    timers: { setTimeout: (f) => { pending = f; return 1; }, clearTimeout: () => { pending = null; } },
  });
  return { c, seen, fire: () => { const f = pending; pending = null; if (f) f(); }, cleared: () => cleared };
}

test('caption: silent outside computer control', () => {
  const { c, seen } = make();
  c.update({ reply: 'สวัสดีครับ', replyDone: true });
  assert.deepStrictEqual(seen, []);
});

test('caption: the reply that arrives after control ended is shown, then removed', () => {
  const { c, seen, fire, cleared } = make();
  c.start();
  c.stop();
  c.update({ reply: 'เสร็จแล้วครับ' });
  c.update({ replyDone: true });
  assert.deepStrictEqual(seen, ['เสร็จแล้วครับ']);
  fire();
  assert.strictEqual(seen.at(-1), '');
  assert.strictEqual(cleared(), 1);
});

test('caption: a new message after control ended clears it', () => {
  const { c, seen, cleared } = make();
  c.start();
  c.update({ reply: 'กำลังทำครับ' });
  c.stop();
  c.update({ transcript: 'เปิดเว็บ', reply: '', replyDone: false });
  assert.strictEqual(seen.at(-1), '');
  assert.strictEqual(cleared(), 1);
});
