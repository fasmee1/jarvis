// Face/hand detection off the UI thread, so the camera view and HUD never wait for it.
// In: {type:'init', face, hand} then {type:'detect', bitmap, ts}. Out: 'ready' | 'result' | 'error'.

const TASKS = new URL('../node_modules/@mediapipe/tasks-vision/', import.meta.url).href;
let face = null;
let hands = null;

async function init(faceBuf, handBuf) {
  const { FilesetResolver, FaceDetector, HandLandmarker } = await import(TASKS + 'vision_bundle.mjs');
  // true = the ES module build of the wasm loader, the one a module worker can import
  const fileset = await FilesetResolver.forVisionTasks(TASKS + 'wasm', true);
  // MediaPipe clears ModuleFactory after each task, and a module is only evaluated once: set it again
  const { default: factory } = await import(fileset.wasmLoaderPath);
  let delegate = 'GPU';
  const create = (Cls, options) => {
    self.ModuleFactory = factory;
    return Cls.createFromOptions(fileset, options);
  };
  const mk = async (Cls, buf, extra) => {
    const options = (d) => ({
      baseOptions: { modelAssetBuffer: buf.slice(), delegate: d },
      runningMode: 'VIDEO',
      canvas: new OffscreenCanvas(1, 1),
      ...extra,
    });
    try {
      return await create(Cls, options('GPU'));
    } catch {
      delegate = 'CPU';
      return create(Cls, options('CPU'));
    }
  };
  face = await mk(FaceDetector, faceBuf, {});
  hands = await mk(HandLandmarker, handBuf, { numHands: 2 });
  return delegate;
}

self.onmessage = async ({ data }) => {
  if (data.type === 'init') {
    try {
      self.postMessage({ type: 'ready', delegate: await init(data.face, data.hand) });
    } catch (err) {
      self.postMessage({ type: 'error', message: String(err && err.message || err) });
    }
    return;
  }
  if (data.type !== 'detect') return;
  const { bitmap, ts } = data;
  let faces = [];
  let found = [];
  try {
    if (face && hands) {
      faces = (face.detectForVideo(bitmap, ts).detections || []).map((d) => ({ boundingBox: d.boundingBox }));
      found = hands.detectForVideo(bitmap, ts).landmarks || [];
    }
  } catch { /* skip frame */ }
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  // always answer: the page waits for this before sending the next frame
  self.postMessage({ type: 'result', faces, hands: found, ...size });
};
