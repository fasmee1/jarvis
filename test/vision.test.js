'use strict';
const test = require('node:test');
const assert = require('node:assert');

test('detection copy is small and keeps the video shape', async () => {
  const { detectSize } = await import('../renderer/vision.js');
  assert.deepStrictEqual(detectSize(1280, 720), { width: 640, height: 360 });
  assert.deepStrictEqual(detectSize(320, 240), { width: 320, height: 240 });
});

test('face boxes are mapped back to the full frame', async () => {
  const { scaleFaces } = await import('../renderer/vision.js');
  const out = scaleFaces([{ boundingBox: { originX: 10, originY: 20, width: 30, height: 40 } }, {}], 2, 3);
  assert.deepStrictEqual(out, [{ boundingBox: { originX: 20, originY: 60, width: 60, height: 120 } }]);
});
