// Shapes the particle body can become while JARVIS explains ([[shape:pencil]] / [[shape:🚗]] tags,
// lib/expression.js). A shape is drawn once into a small hidden canvas (an emoji, or short text), and the
// dots are scattered over what was drawn, more of them on the outlines so the picture reads clearly;
// some float around it as a soft haze and a ring circles it (it ripples like a sound wave as JARVIS speaks).
// The sampling is pure (tests feed it pixels); drawing needs a canvas.

// library words → the emoji drawn for them (Claude may also send any emoji directly)
export const LIBRARY = {
  pencil: '✏️', pen: '🖊️', 'fountain-pen': '🖋️', brush: '🖌️', crayon: '🖍️', ruler: '📏', book: '📖', books: '📚', notebook: '📓',
  paper: '📄', clipboard: '📋', calendar: '📅', chart: '📊', graph: '📈', idea: '💡', bulb: '💡', 'light-bulb': '💡',
  heart: '❤️', star: '⭐', sparkles: '✨', fire: '🔥', rocket: '🚀', globe: '🌍', earth: '🌍', world: '🌍', map: '🗺️',
  house: '🏠', home: '🏠', building: '🏢', school: '🏫', hospital: '🏥', car: '🚗', bus: '🚌', train: '🚆', plane: '✈️',
  airplane: '✈️', ship: '🚢', bicycle: '🚲', bike: '🚲', phone: '📱', smartphone: '📱', computer: '💻', laptop: '💻',
  desktop: '🖥️', keyboard: '⌨️', mouse: '🖱️', robot: '🤖', camera: '📷', video: '🎥', music: '🎵', headphones: '🎧',
  microphone: '🎤', clock: '⏰', time: '⏰', hourglass: '⌛', check: '✅', cross: '❌', question: '❓', warning: '⚠️',
  sun: '☀️', moon: '🌙', cloud: '☁️', rain: '🌧️', umbrella: '☂️', snow: '❄️', lightning: '⚡', rainbow: '🌈',
  tree: '🌳', flower: '🌸', leaf: '🍃', cat: '🐱', dog: '🐶', fish: '🐟', bird: '🐦', money: '💰', coin: '🪙',
  dollar: '💵', gift: '🎁', cake: '🎂', coffee: '☕', cup: '☕', food: '🍜', rice: '🍚', apple: '🍎', pizza: '🍕',
  gear: '⚙️', settings: '⚙️', tools: '🛠️', wrench: '🔧', hammer: '🔨', lock: '🔒', key: '🔑', shield: '🛡️',
  mail: '✉️', email: '📧', message: '💬', chat: '💬', bell: '🔔', search: '🔍', magnifier: '🔍', link: '🔗',
  trophy: '🏆', medal: '🏅', target: '🎯', flag: '🚩', thumbs: '👍', 'thumbs-up': '👍', hand: '✋', brain: '🧠',
  eye: '👁️', battery: '🔋', plug: '🔌', magnet: '🧲', atom: '⚛️', dna: '🧬', microscope: '🔬', telescope: '🔭',
  pill: '💊', water: '💧', drop: '💧', game: '🎮', ball: '⚽', football: '⚽', guitar: '🎸', piano: '🎹',
};

const SIZE = 192; // the hidden canvas (square)

/** The text to draw for a shape name, or null when it is an unknown word. Pure, for tests. */
export function glyphFor(name) {
  const n = String(name || '').trim();
  if (!n) return null;
  if (LIBRARY[n.toLowerCase()]) return LIBRARY[n.toLowerCase()];
  if (/^[a-z][a-z-]*$/i.test(n)) return Array.from(n).length <= 4 ? n.toUpperCase() : null; // AI, 42, OK; not unknown words
  return Array.from(n).length <= 8 ? n : null;
}

/**
 * Dots for a drawn picture. pixels: RGBA bytes (w*h*4). Returns n*3 positions in sphere radii:
 * x right, y up, inside about ±0.95, z a little forward where the picture is bright. Pure, for tests.
 */
export function samplePoints(pixels, w, h, n, rand = Math.random) {
  const weight = new Float32Array(w * h);
  const lum = new Float32Array(w * h);
  let minX = w, minY = h, maxX = -1, maxY = -1;
  const A = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : pixels[(y * w + x) * 4 + 3] / 255);
  const L = (i) => (0.3 * pixels[i * 4] + 0.59 * pixels[i * 4 + 1] + 0.11 * pixels[i * 4 + 2]) / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const a = pixels[i * 4 + 3] / 255;
      if (a < 0.2) continue;
      lum[i] = L(i);
      // outlines (alpha or colour changes) get more dots, so the picture's lines and inner details show
      const da = Math.abs(a - A(x + 1, y)) + Math.abs(a - A(x, y + 1)) + Math.abs(a - A(x - 1, y)) + Math.abs(a - A(x, y - 1));
      let dc = 0;
      if (x + 1 < w && pixels[(i + 1) * 4 + 3] > 50) dc += Math.abs(lum[i] - L(i + 1));
      if (y + 1 < h && pixels[(i + w) * 4 + 3] > 50) dc += Math.abs(lum[i] - L(i + w));
      weight[i] = a * (0.35 + 2.5 * Math.min(1, da) + 3 * Math.min(1, dc * 2));
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const out = new Float32Array(n * 3);
  if (maxX < 0) return out; // nothing drawn: every dot sits in the middle
  const cum = new Float64Array(w * h);
  let total = 0;
  for (let i = 0; i < w * h; i++) { total += weight[i]; cum[i] = total; }
  // fit the drawing's box into ±0.95, keeping its proportions
  const cx = (minX + maxX + 1) / 2;
  const cy = (minY + maxY + 1) / 2;
  const half = Math.max(maxX - minX + 1, maxY - minY + 1) / 2;
  const k = 0.95 / half;
  for (let p = 0; p < n; p++) {
    const r = rand() * total;
    let lo = 0;
    let hi = w * h - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; }
    const x = (lo % w) + rand();
    const y = Math.floor(lo / w) + rand();
    out[p * 3] = (x - cx) * k;
    out[p * 3 + 1] = -(y - cy) * k;
    out[p * 3 + 2] = (lum[lo] - 0.5) * 0.25 + (rand() - 0.5) * 0.06;
  }
  return out;
}

export const RING_R = 1.12; // the ring around every picture (sphere radii)
const RING_SHARE = 0.16;
const HAZE_SHARE = 0.16;
const PIC_R = 0.9; // the picture's farthest dot from the middle

/**
 * All the dots of a shown shape: the picture, a soft haze around it and a ring around both.
 * Returns n*4 = [x, y, z, kind] with kind 0 picture, 1 ring, 2 haze; kinds are mixed over the indices so
 * every part of the sphere sends dots everywhere. Pure, for tests.
 */
export function shapeTargets(pixels, w, h, n, rand = Math.random) {
  const ringN = Math.round(n * RING_SHARE);
  const hazeN = Math.round(n * HAZE_SHARE);
  const picN = Math.max(1, n - ringN - hazeN);
  const pic = samplePoints(pixels, w, h, picN, rand);
  // the whole picture fits inside the ring (a diagonal pencil would poke out of a box fit)
  let far = 0;
  for (let i = 0; i < picN; i++) far = Math.max(far, Math.hypot(pic[i * 3], pic[i * 3 + 1]));
  const fit = far > 0 ? Math.min(1.15, PIC_R / far) : 1;
  for (let i = 0; i < picN * 3; i++) if (i % 3 !== 2) pic[i] *= fit;
  const kinds = new Uint8Array(n);
  for (let i = 0; i < n; i++) kinds[i] = i < ringN ? 1 : i < ringN + hazeN ? 2 : 0;
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = kinds[i]; kinds[i] = kinds[j]; kinds[j] = t; }
  const out = new Float32Array(n * 4);
  let p = 0;
  const gauss = () => (rand() + rand() + rand() - 1.5) * 0.06;
  for (let i = 0; i < n; i++) {
    const k = kinds[i];
    out[i * 4 + 3] = k;
    if (k === 1) {
      const a = rand() * Math.PI * 2;
      const r = RING_R + (rand() - 0.5) * 0.018;
      out[i * 4] = Math.cos(a) * r;
      out[i * 4 + 1] = Math.sin(a) * r;
      out[i * 4 + 2] = (rand() - 0.5) * 0.02;
    } else if (k === 2) {
      const q = Math.floor(rand() * picN) * 3; // haze floats around the picture's own dots
      out[i * 4] = pic[q] + gauss();
      out[i * 4 + 1] = pic[q + 1] + gauss();
      out[i * 4 + 2] = pic[q + 2] - 0.05;
    } else {
      const q = (p++ % picN) * 3;
      out[i * 4] = pic[q];
      out[i * 4 + 1] = pic[q + 1];
      out[i * 4 + 2] = pic[q + 2];
    }
  }
  return out;
}

/** Draw a shape and its dots (browser only): n*4 from shapeTargets. Returns null for an unknown name. */
export function shapePoints(name, n) {
  const g = glyphFor(name);
  if (!g) return null;
  const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(SIZE, SIZE) : Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, SIZE, SIZE);
  const emoji = /\p{Extended_Pictographic}/u.test(g);
  const len = Array.from(g).length;
  const px = emoji ? SIZE * 0.78 : SIZE * (len <= 1 ? 0.8 : len === 2 ? 0.6 : 0.42);
  ctx.font = emoji ? `${px}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif` : `800 ${px}px "Segoe UI","Leelawadee UI",sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.fillText(g, SIZE / 2, SIZE / 2 + (emoji ? SIZE * 0.04 : 0));
  const img = ctx.getImageData(0, 0, SIZE, SIZE);
  return shapeTargets(img.data, SIZE, SIZE, n);
}
