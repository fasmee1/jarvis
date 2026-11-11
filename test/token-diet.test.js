'use strict';
// Token diet: the system prompt and tool list carry only what every conversation needs.
const test = require('node:test');
const assert = require('node:assert');
const { buildSystemPrompt, blockGroupsFor, BLOCK_EXTRA, BLOCK_GROUPS } = require('../lib/prompt');
const { PROTOCOL_DOC } = require('../lib/blocks/schemas');

test('system prompt: core blocks only, the rest is sent on demand', () => {
  const p = buildSystemPrompt();
  for (const k of ['jarvis-steps', 'jarvis-result', 'jarvis-reminder', 'jarvis-memory']) assert.ok(p.includes(k), k);
  for (const k of ['"nodes"', '"query"', 'jarvis-arduino  plain']) assert.ok(!p.includes(k), k);
  assert.ok(p.includes('sent to you in the user\'s message')); // tells the model the rest arrives as a prefix
  assert.ok(p.length < 8000);
  for (const g of BLOCK_GROUPS) assert.ok(PROTOCOL_DOC.includes(BLOCK_EXTRA[g]), g); // nothing lost
});

test('block groups: matched on the words of the message', () => {
  assert.deepStrictEqual(blockGroupsFor('วาดวงจรไฟ LED ให้หน่อย'), ['diagram']);
  assert.ok(blockGroupsFor('เขียนโค้ด arduino ให้หน่อย').includes('code'));
  assert.deepStrictEqual(blockGroupsFor('ขอดูโมเดล 3D รถสปอร์ต'), ['three_d']);
  assert.deepStrictEqual(blockGroupsFor('สวัสดี วันนี้เป็นไงบ้าง'), []);
  assert.deepStrictEqual(blockGroupsFor('ขอข่าววันนี้'), []);
});
