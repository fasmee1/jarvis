// Calm boot intro: the 2D light layer drawn over the star field.
//   · four straight light ribbons fly in from the four corners, each with a small whip (a flick
//     that dies out as it nears the middle), and merge at the core
//   · the ignition shockwave (a ring in the stage plane and one in the tilted plane)
//   · one hologram scan line, top to bottom, as the real core resolves
// Driven by the fly / shockR / shockA / scanY / scanA fields of introFrame()
// (ui/calm-intro-timeline.js). The geometry helpers are pure so node --test can cover them.

const TAU = Math.PI * 2;
const TILT_Y = Math.cos(1.0); // the tilted ring plane: circles become ellipses this tall
const ROLL = -0.22;

/** Where each ribbon starts (stage px from the core, beyond the frame) and its colour. */
export const STREAKS = Object.freeze([
  { from: [-1180, -700], rgb: '112,223,255', phase: 0.0 }, // top-left, cyan
  { from: [1180, -700], rgb: '255,120,60', phase: 1.7 }, // top-right, orange-red (the warm ribbon)
  { from: [1180, 700], rgb: '60,150,255', phase: 3.1 }, // bottom-right, blue
  { from: [-1180, 700], rgb: '112,223,255', phase: 4.6 }, // bottom-left, cyan
]);
const TRAIL = 0.34; // trail length as a share of the path
const WHIP = 62; // px, the largest sideways flick

/** Head and tail position (0..1 along the path) for flight progress f 0..1; both reach 1 together at f = 1. */
export function streakSpan(f) {
  const u = Math.min(1, Math.max(0, f)) * (1 + TRAIL);
  return [Math.max(0, u - TRAIL), Math.min(1, u)];
}

/**
 * A point on streak i's path, s 0..1 (0 = its corner, 1 = the core centre), relative to the core.
 * A straight line plus a sideways flick that swells in the first part of the flight and dies out.
 */
export function streakPoint(i, s, sec) {
  const d = STREAKS[i];
  const x = d.from[0] * (1 - s), y = d.from[1] * (1 - s);
  const len = Math.hypot(d.from[0], d.from[1]);
  const nx = -d.from[1] / len, ny = d.from[0] / len; // unit normal of the path
  const flick = WHIP * Math.sin(s * 7 + d.phase + sec * 9) * Math.sin(Math.PI * Math.min(1, s * 1.15)) * (1 - s) ** 0.8;
  return [x + nx * flick, y + ny * flick];
}

/** Shockwave ring radius (stage px) for progress p 0..1: fast at first, slowing like a blast wave. */
export function shockRadius(p) {
  return 30 + 1250 * (1 - Math.pow(1 - Math.min(1, Math.max(0, p)), 2.6));
}

const BLUE = '112,223,255';
const WARM = '255,155,69';

/**
 * @param {HTMLElement} layer parent (the intro layer)
 * @param {{ x: number, y: number }} core centre of the core on the 1920×1080 stage
 * @param {number} pixelScale backing-store scale (stage scale × devicePixelRatio)
 */
export function makeFx(layer, core, pixelScale = 1) {
  const cv = document.createElement('canvas');
  cv.className = 'ci-fx';
  const s = Math.max(1, Math.min(2, pixelScale));
  cv.width = Math.round(1920 * s);
  cv.height = Math.round(1080 * s);
  layer.prepend(cv);
  const ctx = cv.getContext('2d');

  const ring = (r, rgb, a, w, plane) => {
    if (a <= 0.003) return;
    ctx.strokeStyle = `rgba(${rgb},${a.toFixed(3)})`;
    ctx.lineWidth = w;
    ctx.beginPath();
    if (plane) ctx.ellipse(core.x, core.y, r, r * TILT_Y, ROLL, 0, TAU);
    else ctx.arc(core.x, core.y, r, 0, TAU);
    ctx.stroke();
  };

  return {
    /** @param {object} f introFrame()  @param {number} sec real time (drives the whip) */
    frame(f, sec) {
      ctx.setTransform(s, 0, 0, s, 0, 0);
      ctx.clearRect(0, 0, 1920, 1080);
      const flying = f.fly.some((v) => v > 0.001 && v < 0.999);
      if (!flying && f.shockA <= 0.003 && f.scanA <= 0.003) return;
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // ---- four light ribbons: a tapering trail (thin tail → bright head), a soft glow under it ----
      STREAKS.forEach((d, i) => {
        const [tail, head] = streakSpan(f.fly[i]);
        if (head - tail < 0.004) return;
        const N = 34;
        let prev = null;
        for (let k = 0; k <= N; k++) {
          const sp = tail + ((head - tail) * k) / N;
          const [px, py] = streakPoint(i, sp, sec);
          const q = k / N; // 0 tail → 1 head
          if (prev) {
            const a = q ** 1.5;
            ctx.strokeStyle = `rgba(${d.rgb},${(0.16 * a).toFixed(3)})`;
            ctx.lineWidth = 3 + 17 * q;
            ctx.beginPath(); ctx.moveTo(core.x + prev[0], core.y + prev[1]); ctx.lineTo(core.x + px, core.y + py); ctx.stroke();
            ctx.strokeStyle = `rgba(${d.rgb},${(0.9 * a).toFixed(3)})`;
            ctx.lineWidth = 0.8 + 3.4 * q;
            ctx.beginPath(); ctx.moveTo(core.x + prev[0], core.y + prev[1]); ctx.lineTo(core.x + px, core.y + py); ctx.stroke();
          }
          prev = [px, py];
        }
        // the head: a bright spark
        const arrive = Math.min(1, (1 - f.fly[i]) * 6); // shrinks as it reaches the core
        const hr = 5 + 7 * arrive;
        const g = ctx.createRadialGradient(core.x + prev[0], core.y + prev[1], 0, core.x + prev[0], core.y + prev[1], hr * 3);
        g.addColorStop(0, 'rgba(255,255,255,0.95)');
        g.addColorStop(0.3, `rgba(${d.rgb},0.7)`);
        g.addColorStop(1, `rgba(${d.rgb},0)`);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(core.x + prev[0], core.y + prev[1], hr * 3, 0, TAU); ctx.fill();
      });

      // ---- ignition shockwave: a ring in the stage plane and one in the tilted plane, colour-fringed ----
      if (f.shockA > 0.003) {
        const r = shockRadius(f.shockR);
        const a = f.shockA * (1 - 0.7 * f.shockR);
        ring(r + 5, WARM, a * 0.45, 2.2, false);
        ring(r, BLUE, a * 0.9, 2.6 - 1.6 * f.shockR, false);
        ring(r - 5, '70,120,255', a * 0.5, 1.6, false);
        ring(r * 0.82 + 5, WARM, a * 0.3, 1.6, true);
        ring(r * 0.82, BLUE, a * 0.6, 1.6, true);
      }

      // ---- hologram scan line: bright head and a fading trail above it ----
      if (f.scanA > 0.003) {
        const top = core.y - 470, h = 940;
        const y = top + f.scanY * h;
        const x0 = core.x - 820, x1 = core.x + 820;
        for (let i = 0; i < 25; i++) {
          const k = 1 - i / 25;
          const g2 = ctx.createLinearGradient(x0, 0, x1, 0);
          const al = (0.2 * f.scanA * k * k).toFixed(3);
          g2.addColorStop(0, `rgba(${BLUE},0)`);
          g2.addColorStop(0.5, `rgba(${BLUE},${al})`);
          g2.addColorStop(1, `rgba(${BLUE},0)`);
          ctx.fillStyle = g2;
          ctx.fillRect(x0, y - 6 * (i + 1), x1 - x0, 6);
        }
        const edge = ctx.createLinearGradient(x0, 0, x1, 0);
        edge.addColorStop(0, `rgba(${BLUE},0)`);
        edge.addColorStop(0.5, `rgba(235,250,255,${(0.9 * f.scanA).toFixed(3)})`);
        edge.addColorStop(1, `rgba(${BLUE},0)`);
        ctx.fillStyle = edge;
        ctx.fillRect(x0, y - 1, x1 - x0, 2);
      }

      ctx.globalCompositeOperation = 'source-over';
    },
    dispose() { cv.remove(); },
  };
}
