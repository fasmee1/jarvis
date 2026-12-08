import test from 'node:test';
import assert from 'node:assert';

const { toolPhase, waitPhase } = await import('../renderer/ui/task-phase.js');

test('toolPhase names the action and the file', () => {
  assert.strictEqual(toolPhase('Read', { file_path: 'D:\\mee-jarvis\\jarvis\\main.js' }), 'กำลังอ่าน main.js');
  assert.strictEqual(toolPhase('Edit', { file_path: '/a/b/app.js' }), 'กำลังแก้ app.js');
  assert.strictEqual(toolPhase('Write', { file_path: 'x.txt' }), 'กำลังเขียน x.txt');
});

test('toolPhase works without input or for unknown tools', () => {
  assert.strictEqual(toolPhase('Bash', null), 'กำลังรันคำสั่ง');
  assert.strictEqual(toolPhase('Foo', {}), 'กำลังใช้ Foo');
  assert.strictEqual(toolPhase('', {}), 'กำลังทำงาน');
});

test('toolPhase shortens long targets', () => {
  const out = toolPhase('Grep', { pattern: 'x'.repeat(100) });
  assert.ok(out.startsWith('กำลังค้นข้อความ "'));
  assert.ok(out.endsWith('…'));
  assert.ok(out.length < 70);
});

test('waitPhase explains a long wait', () => {
  assert.strictEqual(waitPhase('กำลังคิด', { state: 'THINKING', quietMs: 1000 }), 'กำลังคิด');
  assert.strictEqual(waitPhase('กำลังคิด', { state: 'THINKING', quietMs: 6000 }), 'รอ Claude เริ่มตอบ');
  assert.strictEqual(waitPhase('กำลังคิด', { state: 'THINKING', quietMs: 20000 }), 'Claude ตอบช้ากว่าปกติ ยังรออยู่');
  assert.strictEqual(waitPhase('กำลังคิด', { state: 'THINKING', compacting: true }), 'กำลังย่อบทสนทนาที่ยาว รอสักครู่');
  assert.strictEqual(waitPhase('รอคุณกดอนุญาต', { state: 'AWAITING_APPROVAL', quietMs: 60000 }), 'รอคุณกดอนุญาต');
  assert.strictEqual(waitPhase('', { state: 'STANDBY', quietMs: 60000 }), '');
});
