const test = require('node:test');
const assert = require('node:assert');
const { countRemindersToday, countChangedFiles } = require('../lib/startup-info');

test('buildBrief: folder, changes, reminders', async () => {
  const { buildBrief } = await import('../renderer/ui/startup-brief.js');
  const t = buildBrief({ cwd: 'D:\\mee-jarvis', changedFiles: 3, remindersToday: 2 });
  assert.match(t, /mee-jarvis/);
  assert.match(t, /3 ไฟล์/);
  assert.match(t, /เตือนความจำ 2/);
});

test('buildBrief: failed checks come first, no folder', async () => {
  const { buildBrief } = await import('../renderer/ui/startup-brief.js');
  const t = buildBrief({ failed: ['mic'] });
  assert.ok(t.startsWith('ระบบไมโครโฟนยังไม่พร้อม'));
  assert.match(t, /ยังไม่ได้เลือกโฟลเดอร์/);
});

test('buildBrief: unknown git state says nothing about files', async () => {
  const { buildBrief } = await import('../renderer/ui/startup-brief.js');
  assert.doesNotMatch(buildBrief({ cwd: 'C:\\a', changedFiles: null }), /ไฟล์/);
});

test('countRemindersToday counts only later today', () => {
  const now = new Date(2026, 11, 15, 10, 0).getTime();
  const at = (h, d = 15) => new Date(2026, 11, d, h, 0).getTime();
  assert.strictEqual(countRemindersToday([{ at: at(9) }, { at: at(15) }, { at: at(8, 16) }], now), 1);
});

test('countChangedFiles returns null without a folder', () => {
  assert.strictEqual(countChangedFiles(''), null);
});
