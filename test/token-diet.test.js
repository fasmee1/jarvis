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

const fs = require('fs');
const path = require('path');
const os = require('os');
const { SettingsStore } = require('../lib/settings');
const { JarvisCore } = require('../lib/jarvis-core');
const { ECO_PROMPT, ECO_DISALLOWED_TOOLS } = require('../lib/prompt');

const opened = [];
async function coreWith(settings) {
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-eco-'));
  const store = new SettingsStore(tmp());
  if (settings) store.update(settings);
  const core = new JarvisCore({ settings: store, tempDir: tmp(), ui: () => {}, appRoot: path.join(__dirname, '..'), logDir: tmp() });
  core.warm = () => {};
  await core.init();
  opened.push(core);
  return core;
}
const flagValue = (args, flag) => { const i = args.indexOf(flag); return i < 0 ? null : args[i + 1]; };

test('token mode: normal by default, three levels, anything else refused', async () => {
  assert.strictEqual((await coreWith()).settings.get().tokenMode, 'normal');
  const core = await coreWith();
  for (const m of ['medium', 'max', 'normal']) assert.strictEqual(core.settings.update({ tokenMode: m }).ok, true, m);
  assert.strictEqual(core.settings.update({ tokenMode: 'yes' }).ok, false);
  assert.strictEqual(core.settings.update({ tokenMode: true }).ok, false);
});

test('token mode max: short prompt, no JARVIS MCP, no prompt tool, fewer built-in tools', async () => {
  const full = (await coreWith()).argsFor();
  assert.ok(full.includes('--mcp-config') && full.includes('--permission-prompt-tool'));
  assert.strictEqual(flagValue(full, '--disallowedTools'), 'AskUserQuestion');

  const max = (await coreWith({ tokenMode: 'max' })).argsFor();
  assert.ok(!max.includes('--mcp-config'));
  assert.ok(!max.includes('--permission-prompt-tool'));
  assert.ok(max.includes('--settings'), 'the guard hook still applies');
  assert.strictEqual(flagValue(max, '--disallowedTools'), ['AskUserQuestion', ...ECO_DISALLOWED_TOOLS].join(','));
  const sys = flagValue(max, '--append-system-prompt');
  assert.ok(sys.startsWith(ECO_PROMPT));
  assert.ok(!sys.includes('jarvis-result') && !sys.includes('AskUserQuestion') && !sys.includes('mcp__jarvis__'));
  assert.ok(sys.length < 1000);
});

test('token mode medium: JARVIS MCP (web + Google) stays, but no prompt tool and a short prompt', async () => {
  const med = (await coreWith({ tokenMode: 'medium' })).argsFor();
  assert.ok(med.includes('--mcp-config'));
  assert.ok(!med.includes('--permission-prompt-tool'));
  assert.ok(med.includes('--settings'), 'the guard hook still asks for web plans and new calendar events');
  assert.strictEqual(flagValue(med, '--disallowedTools'), ['AskUserQuestion', ...ECO_DISALLOWED_TOOLS].join(','));
  const sys = flagValue(med, '--append-system-prompt');
  assert.ok(sys.startsWith(ECO_PROMPT) && sys.includes('mcp__jarvis__google_*'));
  assert.ok(!sys.includes('jarvis-result') && !sys.includes('AskUserQuestion'));
  assert.ok(sys.length < 1000);
});

test('token mode: plan mode still blocks writes on top of the mode tool list', async () => {
  for (const tokenMode of ['medium', 'max']) {
    const args = (await coreWith({ tokenMode, permissionMode: 'plan' })).argsFor();
    const list = flagValue(args, '--disallowedTools').split(',');
    for (const t of ['Write', 'Edit', ...ECO_DISALLOWED_TOOLS]) assert.ok(list.includes(t), tokenMode + ' ' + t);
  }
});

test('guard: new calendar events and web plans are always asked, so medium mode keeps them safe', () => {
  const { evaluate } = require('../lib/hooks/guard-rules');
  const g = new SettingsStore(fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-g-'))).get();
  const cfg = { enabled: g.guardEnabled, block: g.guardBlock, ask: g.guardAsk, blockPaths: g.guardBlockPaths };
  for (const tool of ['mcp__jarvis__google_calendar_add', 'mcp__jarvis__web_plan']) assert.strictEqual(evaluate(tool, {}, cfg).action, 'ask', tool);
});

test.after(() => { for (const c of opened) c.cleanup(); }); // the permission broker's pipe would keep node alive
