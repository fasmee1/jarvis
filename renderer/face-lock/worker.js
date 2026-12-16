// Face lock worker: face points, blink score and the face vector, off the UI thread and fully local.
// In: {type:'init', landmarker, sface} then {type:'frame', bitmap, t, vector}. Out: 'ready' | 'result' | 'error'.
import * as ort from '../../node_modules/onnxruntime-web/dist/ort.wasm.min.mjs';
import { fivePoints, alignTransform, yawOf, frameHint } from './logic.js';

const TASKS = new URL('../../node_modules/@mediapipe/tasks-vision/', import.meta.url).href;
const SIZE = 112;
const crop = new OffscreenCanvas(SIZE, SIZE);
const ctx = crop.getContext('2d', { willReadFrequently: true });
let marker = null;
let sface = null;

async function init({ landmarker, sface: model }) {
  const { FilesetResolver, FaceLandmarker } = await import(TASKS + 'vision_bundle.mjs');
  // the module build of the loader; MediaPipe reads the factory from the global (see vision-worker.js)
  const fileset = await FilesetResolver.forVisionTasks(TASKS + 'wasm', true);
  const { default: factory } = await import(fileset.wasmLoaderPath);
  const make = (delegate) => {
    self.ModuleFactory = factory;
    return FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer: landmarker.slice(), delegate },
      runningMode: 'VIDEO',
      canvas: new OffscreenCanvas(1, 1),
      numFaces: 2, // a second face must be noticed
      outputFaceBlendshapes: true,
    });
  };
  marker = await make('GPU').catch(() => make('CPU'));
  ort.env.wasm.wasmPaths = new URL('../../node_modules/onnxruntime-web/dist/', import.meta.url).href;
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  sface = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 });
}

/** The face turned upright at SFace's size: pixels (RGBA) and mean brightness. */
function align(bitmap, pts) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.imageSmoothingQuality = 'high';
  ctx.setTransform(...alignTransform(fivePoints(pts)));
  ctx.drawImage(bitmap, 0, 0);
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
  return { data, light: sum / (SIZE * SIZE) };
}

async function vectorOf(data) {
  const n = SIZE * SIZE;
  const x = new Float32Array(3 * n); // RGB planes, 0..255
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = data[i * 4 + c];
  const out = await sface.run({ [sface.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, SIZE, SIZE]) });
  return Array.from(out[sface.outputNames[0]].data);
}

async function frame({ bitmap, t, vector }) {
  const { width, height } = bitmap;
  const r = marker.detectForVideo(bitmap, t);
  const count = r.faceLandmarks.length;
  const out = { type: 'result', t, count, width, height, hint: '', yaw: 0, blink: 0, vector: null, points: null };
  if (count === 1) {
    const pts = r.faceLandmarks[0].map((p) => ({ x: p.x * width, y: p.y * height }));
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const x = Math.min(...xs), y = Math.min(...ys);
    const shape = Object.fromEntries((r.faceBlendshapes[0] ? r.faceBlendshapes[0].categories : []).map((c) => [c.categoryName, c.score]));
    const face = align(bitmap, pts);
    out.yaw = yawOf(pts);
    out.blink = Math.min(shape.eyeBlinkLeft || 0, shape.eyeBlinkRight || 0); // both eyes
    out.hint = frameHint({ count, box: { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }, width, height, light: face.light });
    out.points = Float32Array.from(pts.flatMap((p) => [p.x / width, p.y / height]));
    if (vector && !out.hint) out.vector = await vectorOf(face.data);
  } else out.hint = frameHint({ count });
  return out;
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      await init(data);
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'frame') {
      const out = await frame(data).finally(() => data.bitmap.close());
      self.postMessage(out);
    }
  } catch (err) {
    self.postMessage({ type: 'error', message: String((err && err.message) || err) });
  }
};
