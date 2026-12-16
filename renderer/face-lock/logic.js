// Face lock: geometry, blink detection and the scan steps. Pure module (no DOM), tested in Node.
// Points are in pixels of the (not mirrored) camera frame.

// where SFace expects the eyes, nose tip and mouth corners in its 112×112 picture
const TEMPLATE = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];
const P = { eyeA: [33, 133], eyeB: [362, 263], nose: 1, mouthA: 61, mouthB: 291 }; // MediaPipe face mesh indexes

const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** The five points SFace is aligned on, in template order. */
export function fivePoints(lm) {
  return [mid(lm[P.eyeA[0]], lm[P.eyeA[1]]), mid(lm[P.eyeB[0]], lm[P.eyeB[1]]), lm[P.nose], lm[P.mouthA], lm[P.mouthB]];
}

/** Least-squares rotation + scale + shift from 5 points to the template, as canvas setTransform() arguments. */
export function alignTransform(pts, dst = TEMPLATE) {
  const n = pts.length;
  const c = (f) => pts.reduce((s, p, i) => s + f(p, dst[i]), 0) / n;
  const mx = c((p) => p.x), my = c((p) => p.y), ux = c((_p, d) => d[0]), uy = c((_p, d) => d[1]);
  let a = 0, b = 0, q = 0;
  pts.forEach((p, i) => {
    const x = p.x - mx, y = p.y - my, u = dst[i][0] - ux, v = dst[i][1] - uy;
    a += x * u + y * v;
    b += x * v - y * u;
    q += x * x + y * y;
  });
  a /= q;
  b /= q;
  return [a, b, -b, a, ux - (a * mx - b * my), uy - (b * mx + a * my)];
}

/** Head turn from -1 to 1: 0 looks at the camera, above 0 = turned to the person's own left. */
export function yawOf(lm) {
  const l = lm[P.nose].x - lm[P.eyeA[0]].x;
  const r = lm[P.eyeB[1]].x - lm[P.nose].x;
  return (l - r) / Math.max(1, Math.abs(l) + Math.abs(r));
}

/** '' when the frame is usable, else what the person should do (Thai). f: { count, box, width, height, light } */
export function frameHint({ count, box, width, height, light }) {
  if (!count) return 'หันหน้าเข้าหากล้อง';
  if (count > 1) return 'ให้มีแค่คนเดียวในกล้อง';
  const w = box.w / height; // against the height: same meaning for 4:3 and 16:9 cameras
  if (w < 0.2) return 'ขยับเข้ามาใกล้อีกนิด';
  if (w > 0.85) return 'ถอยออกไปอีกนิด';
  if (Math.abs(box.x + box.w / 2 - width / 2) > height * 0.32 || Math.abs(box.y + box.h / 2 - height / 2) > height * 0.3) return 'ขยับให้ใบหน้าอยู่กลางวง';
  if (light !== undefined && light < 45) return 'แสงน้อยไป เปิดไฟเพิ่มหน่อย';
  return '';
}

/** One real blink: eyes open, closed for a moment, open again. Adapts to eyes that look half closed. */
export class BlinkDetector {
  constructor() { this.reset(); }

  reset() {
    this.base = null;
    this.seen = 0;
    this.closedAt = 0;
  }

  /** score 0 (open) to 1 (closed); true when a blink has just finished. */
  feed(score, t) {
    if (this.closedAt) {
      if (score < Math.max(0.3, this.base + 0.12)) {
        const ms = t - this.closedAt;
        this.closedAt = 0;
        return ms <= 1500; // longer = eyes were shut, or something covered them
      }
      return false;
    }
    if (this.seen >= 3 && score > Math.max(0.42, this.base + 0.22)) {
      this.closedAt = t;
      return false;
    }
    this.base = this.base === null ? score : this.base * 0.85 + score * 0.15;
    this.seen++;
    return false;
  }
}

const READ = 4; // face vectors before the blink
const AFTER = 3; // and after it: the same face must still be there
const GAP_MS = 120;

/** Unlock scan: find → read → blink → verify → done. Losing the face starts over. */
export class ScanFlow {
  constructor() {
    this.blink = new BlinkDetector();
    this.reset();
  }

  reset() {
    this.phase = 'find';
    this.probes = [];
    this.steady = 0;
    this.last = -1e9;
    this.blink.reset();
  }

  /** Should the next frame also produce a face vector? */
  get wantVector() { return this.phase === 'read' || this.phase === 'verify'; }

  get progress() {
    const i = { find: 0, read: 1, blink: 2, verify: 3, done: 4 }[this.phase];
    const part = this.phase === 'read' ? this.probes.length / READ : this.phase === 'verify' ? (this.probes.length - READ) / AFTER : 0;
    return Math.min(1, (i + part) / 4);
  }

  /** f: { count, hint, yaw, blink, vector?, t } → hint for the person */
  feed(f) {
    if (this.phase === 'done') return '';
    if (f.count !== 1) {
      this.reset();
      return f.hint;
    }
    if (this.phase === 'blink') {
      if (this.blink.feed(f.blink, f.t)) this.phase = 'verify';
      return 'กะพริบตาหนึ่งครั้ง';
    }
    if (f.hint) return f.hint;
    if (Math.abs(f.yaw) > 0.3) return 'มองตรงเข้ากล้อง';
    if (this.phase === 'find') {
      if (++this.steady >= 6) this.phase = 'read';
      return 'อยู่นิ่ง ๆ สักครู่';
    }
    if (f.vector && f.t - this.last >= GAP_MS) {
      this.last = f.t;
      this.probes.push(f.vector);
      if (this.phase === 'read' && this.probes.length >= READ) this.phase = 'blink';
      else if (this.probes.length >= READ + AFTER) this.phase = 'done';
    }
    return this.phase === 'verify' ? 'กำลังตรวจสอบ' : 'กำลังอ่านใบหน้า';
  }
}

export const POSES = [
  { id: 'front', hint: 'มองตรงเข้ากล้อง', ok: (y) => Math.abs(y) < 0.16 },
  { id: 'left', hint: 'หันหน้าไปทางซ้ายช้า ๆ', ok: (y) => y > 0.2 && y < 0.6 },
  { id: 'right', hint: 'หันหน้าไปทางขวาช้า ๆ', ok: (y) => y < -0.2 && y > -0.6 },
];
const PER_POSE = 4;

/** Registration: a few vectors looking straight, then turned left and right. */
export class EnrolFlow {
  constructor() {
    this.vectors = [];
    this.last = -1e9;
  }

  get pose() { return Math.floor(this.vectors.length / PER_POSE); }
  get done() { return this.pose >= POSES.length; }
  get wantVector() { return !this.done; }
  get progress() { return this.vectors.length / (POSES.length * PER_POSE); }

  feed(f) {
    if (this.done) return '';
    if (f.hint) return f.hint;
    const pose = POSES[this.pose];
    if (!pose.ok(f.yaw)) return pose.hint;
    // eyes closed or between two poses: not a good sample
    if (f.vector && f.blink < 0.5 && f.t - this.last >= 250) {
      this.last = f.t;
      this.vectors.push(f.vector);
    }
    return 'ดีมาก ค้างไว้';
  }
}
