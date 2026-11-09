'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { pickModel } = require('../lib/model-router');

test('web / Google tasks use haiku', () => {
  assert.strictEqual(pickModel('ช่วยดูอีเมลล่าสุดหน่อย'), 'haiku');
  assert.strictEqual(pickModel('หาเที่ยวบินหาดใหญ่ไปเชียงใหม่'), 'haiku');
});
test('code tasks use sonnet', () => {
  assert.strictEqual(pickModel('แก้บั๊กในฟังก์ชันนี้'), 'sonnet');
  assert.strictEqual(pickModel('ทำต่อเลย', { codingMode: true }), 'sonnet');
});
test('planning: interview uses sonnet, scope document and tech choice use opus', () => {
  assert.strictEqual(pickModel('ช่วยออกแบบระบบจองห้อง'), 'opus');
  assert.strictEqual(pickModel('ต่อเลย', { planningMode: true, codingMode: true }), 'sonnet');
  assert.strictEqual(pickModel('ทำเอกสารขอบเขตเลย', { planningMode: true }), 'opus');
});
test('a long conversation keeps its model (a switch drops the prompt cache)', () => {
  assert.strictEqual(pickModel('แก้บั๊กในฟังก์ชันนี้', { ctxTokens: 50000 }), null);
  assert.strictEqual(pickModel('แก้บั๊กในฟังก์ชันนี้', { ctxTokens: 5000 }), 'sonnet');
});
test('generic words no longer switch the model', () => {
  assert.strictEqual(pickModel('เขียนข้อความอวยพรวันเกิดให้หน่อย'), null);
  assert.strictEqual(pickModel('นัดเพื่อนกินข้าว'), null);
});
test('code words beat web words; chat and slash keep the current model', () => {
  assert.strictEqual(pickModel('แก้โค้ดหน้าเว็บ'), 'sonnet');
  assert.strictEqual(pickModel('สวัสดี'), null);
  assert.strictEqual(pickModel('/code-review'), null);
});
