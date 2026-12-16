'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { FaceLock, LOCKED_CHANNELS } = require('../lib/face-lock');
const { FaceAssets } = require('../lib/installer/face-assets');

const ss = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(s).map((b) => b ^ 90),
  decryptString: (b) => Buffer.from(b).map((x) => x ^ 90).toString(),
};
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'face-lock-'));
/** A face vector: axis `who` plus a little noise. */
const face = (who, noise = 0.02) => Array.from({ length: 128 }, (_, i) => (i === who ? 1 : 0) + noise * Math.sin(i * 7 + who));
const many = (who, n) => Array.from({ length: n }, (_, i) => face(who, 0.01 + i * 0.002));
const open = (dir, o = {}) => new FaceLock({ dir, safeStorage: ss, ...o });
const registered = () => {
  const dir = tmp();
  const lock = open(dir);
  assert.deepStrictEqual(lock.enrol({ templates: many(3, 12), pin: '246810' }), { ok: true });
  return { dir, lock };
};

test('no registration: the app opens without a lock', () => {
  assert.strictEqual(open(tmp()).locked, false);
});

test('registered: locked at the next launch, opened by the same face only', () => {
  const { dir, lock } = registered();
  assert.strictEqual(lock.locked, false); // not locked out right after registering
  const next = open(dir);
  assert.strictEqual(next.locked, true);
  assert.strictEqual(next.unlockFace(many(9, 7)).ok, false);
  assert.strictEqual(next.locked, true);
  assert.strictEqual(next.unlockFace(many(3, 7)).ok, true);
  assert.strictEqual(next.locked, false);
});

test('one frame of another person among the right ones is refused', () => {
  const next = open(registered().dir);
  assert.strictEqual(next.unlockFace([...many(3, 6), face(9)]).ok, false);
});

test('bad face data throws and never unlocks', () => {
  const next = open(registered().dir);
  const filled = (x) => Array(7).fill(Array(128).fill(x));
  for (const bad of [undefined, [], many(3, 2), filled(0), filled(NaN), Array(7).fill([1])]) assert.throws(() => next.unlockFace(bad));
  assert.strictEqual(next.locked, true);
});

test('after five failed scans only the PIN works', () => {
  const next = open(registered().dir);
  for (let i = 0; i < 5; i++) next.unlockFace(many(9, 7));
  assert.strictEqual(next.unlockFace(many(3, 7)).pinOnly, true);
  assert.strictEqual(next.locked, true);
  assert.strictEqual(next.unlockPin('246810').ok, true);
  assert.strictEqual(next.locked, false);
});

test('wrong PINs lead to a wait that survives a restart', () => {
  let t = 1000;
  const now = () => t;
  const { dir } = registered();
  const first = open(dir, { now });
  for (let i = 0; i < 5; i++) assert.strictEqual(first.unlockPin('000000').ok, false);
  const next = open(dir, { now });
  assert.ok(next.unlockPin('246810').waitMs > 0);
  assert.strictEqual(next.locked, true);
  t += 31000;
  assert.strictEqual(next.unlockPin('246810').ok, true);
});

test('changing, switching off and removing need the PIN; the file holds no readable PIN', () => {
  const { dir, lock } = registered();
  assert.strictEqual(lock.setEnabled(false, '111111').ok, false);
  assert.strictEqual(lock.enrol({ templates: many(9, 12), pin: '999999', currentPin: '111111' }).ok, false);
  assert.ok(!ss.decryptString(fs.readFileSync(path.join(dir, 'face-lock.bin'))).includes('246810'));
  assert.strictEqual(lock.setEnabled(false, '246810').ok, true);
  assert.strictEqual(open(dir).locked, false);
  assert.strictEqual(lock.remove('246810').ok, true);
  assert.strictEqual(lock.status().enrolled, false);
});

test('registration refuses two different people and a short PIN', () => {
  const l = open(tmp());
  assert.strictEqual(l.enrol({ templates: [...many(3, 6), ...many(9, 6)], pin: '246810' }).ok, false);
  assert.strictEqual(l.enrol({ templates: many(3, 12), pin: '12' }).ok, false);
});

test('a damaged file is reported, not a crash', () => {
  const { dir } = registered();
  fs.writeFileSync(path.join(dir, 'face-lock.bin'), 'x');
  const l = open(dir);
  assert.deepStrictEqual([l.locked, l.status().unreadable], [false, true]);
});

test('while locked, nothing that sends messages or changes settings answers', () => {
  for (const c of ['chat:send', 'app:init', 'settings:update', 'face:enrol', 'face:enable', 'face:remove', 'history:read']) assert.ok(!LOCKED_CHANNELS.has(c), c);
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.match(main, /if \(isLocked\(\) && !LOCKED_CHANNELS\.has\(channel\)\) throw/);
});

test('a model with the wrong checksum is thrown away', async () => {
  const dir = tmp();
  const a = new FaceAssets({ dataDir: dir, models: { m: { file: 'm.bin', url: 'x', sha256: '00' } }, get: async (_u, dest) => fs.writeFileSync(dest, 'hello') });
  assert.strictEqual((await a.install()).ok, false);
  assert.strictEqual(a.ready(), false);
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});

test('alignment puts a turned, scaled face on the template', async () => {
  const { alignTransform } = await import('../renderer/face-lock/logic.js');
  const want = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];
  const c = Math.cos(0.3) * 2.5;
  const s = Math.sin(0.3) * 2.5;
  const pts = want.map(([x, y]) => ({ x: c * x - s * y + 200, y: s * x + c * y + 90 }));
  const [m11, m12, m21, m22, dx, dy] = alignTransform(pts);
  pts.forEach((p, i) => {
    assert.ok(Math.abs(m11 * p.x + m21 * p.y + dx - want[i][0]) < 1e-6);
    assert.ok(Math.abs(m12 * p.x + m22 * p.y + dy - want[i][1]) < 1e-6);
  });
});

test('blink: only open, closed, open counts', async () => {
  const { BlinkDetector } = await import('../renderer/face-lock/logic.js');
  const play = (scores) => {
    const b = new BlinkDetector();
    return scores.filter((s, i) => b.feed(s, i * 50)).length;
  };
  assert.strictEqual(play([0.1, 0.1, 0.1, 0.1, 0.7, 0.8, 0.2, 0.1]), 1);
  assert.strictEqual(play([0.3, 0.32, 0.3, 0.31, 0.65, 0.3]), 1); // narrow eyes
  assert.strictEqual(play(Array(60).fill(0.1)), 0); // a photo
  assert.strictEqual(play(Array(60).fill(0.8)), 0); // eyes shut
  assert.strictEqual(play([0.1, 0.1, 0.1, 0.1, ...Array(40).fill(0.8), 0.1]), 0); // covered for 2 s
});

test('scan: a still picture never finishes, a blinking face does, losing the face starts over', async () => {
  const { ScanFlow } = await import('../renderer/face-lock/logic.js');
  let t = 0;
  const f = (o = {}) => ({ count: 1, hint: '', yaw: 0, blink: 0.1, vector: face(3), t: (t += 50), ...o });
  const flow = new ScanFlow();
  for (let i = 0; i < 400; i++) flow.feed(f());
  assert.strictEqual(flow.phase, 'blink');
  flow.feed(f({ blink: 0.8 }));
  flow.feed(f({ blink: 0.1 }));
  assert.strictEqual(flow.phase, 'verify');
  for (let i = 0; i < 20; i++) flow.feed(f());
  assert.strictEqual(flow.phase, 'done');
  assert.strictEqual(flow.probes.length, 7);
  flow.reset();
  for (let i = 0; i < 100; i++) flow.feed(f());
  flow.feed(f({ count: 0, hint: 'x' }));
  assert.deepStrictEqual([flow.phase, flow.probes.length], ['find', 0]);
});

test('registration asks for front, left and right in order', async () => {
  const { EnrolFlow } = await import('../renderer/face-lock/logic.js');
  let t = 0;
  const flow = new EnrolFlow();
  const play = (yaw) => { for (let i = 0; i < 10; i++) flow.feed({ count: 1, hint: '', yaw, blink: 0.1, vector: face(3), t: (t += 300) }); };
  play(0);
  assert.strictEqual(flow.pose, 1);
  play(0.3);
  assert.strictEqual(flow.pose, 2);
  play(-0.3);
  assert.ok(flow.done);
  assert.strictEqual(flow.vectors.length, 12);
});
