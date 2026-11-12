'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { pickModel, SONNET } = require('../lib/model-router');

test('web / Google tasks use haiku', () => {
  assert.strictEqual(pickModel('ช่วยดูอีเมลล่าสุดหน่อย'), 'haiku');
  assert.strictEqual(pickModel('หาเที่ยวบินหาดใหญ่ไปเชียงใหม่'), 'haiku');
});
test('code tasks use Sonnet 5.5', () => {
  assert.strictEqual(pickModel('แก้บั๊กในฟังก์ชันนี้'), SONNET);
  assert.strictEqual(pickModel('ทำต่อเลย', { codingMode: true }), SONNET);
});
test('planning: interview uses sonnet, scope document and tech choice use opus', () => {
  assert.strictEqual(pickModel('ช่วยออกแบบระบบจองห้อง'), 'opus');
  assert.strictEqual(pickModel('ต่อเลย', { planningMode: true, codingMode: true }), SONNET);
  assert.strictEqual(pickModel('ทำเอกสารขอบเขตเลย', { planningMode: true }), 'opus');
});
test('a long conversation keeps its model (a switch drops the prompt cache)', () => {
  assert.strictEqual(pickModel('แก้บั๊กในฟังก์ชันนี้', { ctxTokens: 50000 }), null);
  assert.strictEqual(pickModel('แก้บั๊กในฟังก์ชันนี้', { ctxTokens: 5000 }), SONNET);
});
test('generic words no longer switch the model', () => {
  assert.strictEqual(pickModel('เขียนข้อความอวยพรวันเกิดให้หน่อย'), null);
  assert.strictEqual(pickModel('นัดเพื่อนกินข้าว'), null);
});
test('code words beat web words; chat and slash keep the current model', () => {
  assert.strictEqual(pickModel('แก้โค้ดหน้าเว็บ'), SONNET);
  assert.strictEqual(pickModel('สวัสดี'), null);
  assert.strictEqual(pickModel('/code-review'), null);
});

test('auto pick applies only while no model is chosen', () => {
  const os = require('node:os'), fs = require('node:fs'), path = require('node:path');
  const { JarvisCore } = require('../lib/jarvis-core');
  const { SettingsStore } = require('../lib/settings');
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-router-'));
  const mk = (model) => {
    const settings = new SettingsStore(tmp());
    settings.update({ model });
    return new JarvisCore({ settings, tempDir: tmp(), ui: () => {}, appRoot: tmp(), logDir: tmp() });
  };
  const auto = mk('');
  auto._routeModel('แก้บั๊กในฟังก์ชันนี้');
  assert.strictEqual(auto.effectiveModel(), SONNET);
  for (const m of ['claude-fable-5-1', 'opus', 'haiku']) {
    const core = mk(m);
    core._routeModel('แก้บั๊กในฟังก์ชันนี้');
    assert.strictEqual(core.autoModel, '', `${m}: no auto pick`);
    assert.strictEqual(core.effectiveModel(), m, `${m}: kept`);
  }
});
