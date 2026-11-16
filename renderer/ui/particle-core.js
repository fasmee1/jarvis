// Bento style core (also the Floating Orb in Bento): a WebGL point cloud arranged as a sphere.
// It reacts to real signals only: state colour / energy, mic or TTS level, activity pulses, wake.
// With { mask: true } the sphere turns into a smiling particle mask while JARVIS speaks
// (ui/mask-shape.js): every particle travels from its place on the sphere to its place on the
// mask, top of the head first, and the mouth opens and widens with the real voice.
// Same method surface as the other reactors so CoreSwitch can fan calls out to it.

import { maskTargets } from './mask-shape.js';
import { MouthModel } from './mouth.js';
import { FaceDriver, FACES } from './face.js';
import { shapePoints } from './shapes.js';

const VS = `
attribute vec3 aPos;
attribute float aSeed;
attribute vec3 aMask;   // target on the mask (mask space)
attribute vec2 aMouth;  // x: jaw weight (>0 lower jaw, <0 upper lip), y: closeness to the mouth
attribute vec3 aEye;    // x: lid (>0 upper, <0 lower, sized to the eye opening), y: brow, z: side (-1 left, 1 right)
attribute vec4 aRainA;  // binary rain: column, slot in the column, column seed, -
attribute vec4 aShape;  // target on the shape (sphere radii) + kind: 0 picture, 1 ring, 2 haze (ui/shapes.js)
attribute vec4 aRainB;  // the dot's place in a 0 glyph (xy) and in a 1 glyph (zw), glyph grid units
uniform float uTime;
uniform float uSpin;
uniform float uTiltX;
uniform float uTiltY;
uniform float uLevel;
uniform float uEnergy;
uniform float uWake;
uniform float uMorph;   // 0 sphere .. 1 mask
uniform float uOpen;    // -0.7 lips meet .. 0 resting smile .. 1.2 wide open
uniform float uWide;    // lips spread -1..1
uniform float uRound;   // lips rounded 0..1
uniform float uLift;    // smile at the corners: 1 = resting smile
uniform float uAsym;    // one corner a little higher than the other
uniform float uFloat;   // mask float offset
uniform float uLive;    // 0 with reduced motion: no drift or scatter on the mask
// expressions (ui/face.js)
uniform vec2 uLid;      // left, right: +1 closed .. -1 wide
uniform float uBrow;    // brows up +
uniform float uSmile;   // corners up + / down -
uniform float uSmirk;   // one corner up (+ right, - left)
uniform vec3 uHead;     // pitch (nod), yaw, roll
uniform float uSwirl;   // dots drift more (thinking)
uniform float uBurst;   // dots spread out (surprise)
uniform float uBright;  // lighter / dimmer
// binary rain while thinking: columns of 0 / 1 falling over the whole canvas
uniform float uRain;    // 0 off .. 1 rain
uniform float uShape;   // 0 off .. 1 the dots form a picture (pencil, car ...)
uniform vec3 uRainGrid; // columns, slots per column, canvas aspect (w / h)
uniform float uRainGain; // 1 / dot-density gain: rain dots are spread out, so they need their own brightness
uniform vec2 uCenter;   // clip space
uniform vec2 uScale;    // clip units per sphere radius (x, y)
uniform float uPx;
varying float vAlpha;
varying float vMix;
varying float vSoft;   // 0 crisp dot .. 1 soft haze

mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 rotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }

void main() {
  vec3 p = aPos;
  float t = uTime;
  // layered sine "noise" on the unit direction: cheap and smooth
  float n = sin(p.x * 3.1 + t * 0.9) * sin(p.y * 3.7 - t * 0.7) * sin(p.z * 2.9 + t * 1.1);
  float n2 = sin(p.y * 9.0 + t * 2.3 + aSeed * 6.2831) * 0.5;
  // the sphere trembles a little while it changes form
  float vib = uMorph * (1.0 - uMorph) * 4.0;
  float amp = 0.025 + uEnergy * 0.05 + uLevel * 0.22 * (1.0 - uMorph) + vib * 0.05;
  float r = length(p) * (1.0 + n * amp + n2 * uLevel * 0.06 * (1.0 - uMorph) + uWake * 0.12 * sin(aSeed * 40.0 + t * 8.0));
  vec3 q = normalize(p) * r;
  q = rotX(uTiltX + 0.32) * rotY(uSpin + uTiltY) * q;
  vec3 pos = q;
  float scatOut = 0.0; // how far this dot has spread off the face
  float eyeNear = 0.0;  // 1 on the eye rims: kept crisp while speaking
  float depth = (q.z + 1.0) * 0.5; // 0 back .. 1 front

  if (uMorph > 0.0) {
    // each particle starts on its own time: top of the head first, then down to the chin
    float d = clamp(0.5 * aSeed + 0.5 * (1.0 - (aMask.y + 1.25) / 2.25), 0.0, 1.0);
    float k = clamp((uMorph - d * 0.45) / 0.55, 0.0, 1.0);
    float e = k * k * (3.0 - 2.0 * k);
    // the mask's mouth: jaw, lips and corners follow the voice; eyes and brow stay still
    vec3 m = aMask;
    float near = aMouth.y;              // 1 at the lips, fading over the cheeks and chin
    float jaw = aMouth.x;               // > 0 lower lip and jaw, < 0 upper lip
    float tx = clamp(m.x / 0.44, -1.0, 1.0); // mask-shape.js MOUTH.w
    float mid = 1.0 - tx * tx;          // 1 in the middle of the mouth, 0 at the corners
    float lr = sign(m.x);    // -1 left, 1 right
    float corner = near * smoothstep(0.3, 0.95, abs(tx));
    float lips = near * mid;
    // jaw: opens down (and a little back); below 0 the lower lip rises to meet the upper one
    // the jaw swings on a hinge: it drops and tucks back; the lips lead, the chin follows a bit less
    float op = max(uOpen, 0.0);
    float lowJaw = max(jaw, 0.0);
    // below 0 the lower lip only rises as far as the (thin) resting gap, so the lips meet instead of crossing
    m.y -= (uOpen > 0.0 ? uOpen * (0.17 + 0.05 * lips) : uOpen * 0.09) * lowJaw;
    m.z -= op * 0.07 * lowJaw;
    m.y += op * 0.06 * max(-jaw, 0.0) * (0.6 + 0.4 * mid);
    // an open jaw pulls the corners in a little and the cheeks follow the stretch
    m.x -= lr * corner * op * 0.035;
    m.x *= 1.0 - op * 0.025 * lowJaw * (1.0 - near);
    // rounded ("uu", "oo"): corners pull in hard, the opening grows taller, lips push forward
    m.x -= lr * corner * uRound * 0.2;
    m.y += uRound * lips * (jaw < 0.0 ? 0.022 : -0.05);
    m.z += near * uRound * 0.07;
    // spread ("ii", "ee", "s"): corners out and a little up
    m.x += lr * corner * max(uWide, 0.0) * 0.08;
    m.y += corner * max(uWide, 0.0) * 0.03;
    // the smile at the corners, slightly uneven like a real face
    m.y += corner * ((uLift - 1.0) * 0.08 + uAsym * lr * 0.025);
    // expression: the mouth rests relaxed; a smile bends it up and wider, a frown bends it down
    float sad = max(-uSmile, 0.0);
    float glad = max(uSmile, 0.0);
    // the band around the mouth, full strength out to the corners (unlike near, which fades sideways)
    float bx = abs(m.x / 0.44);
    float band = exp(-(m.y + 0.43) * (m.y + 0.43) / 0.08) * (1.0 - smoothstep(0.85, 1.9, bx)); // fades softly over the cheeks
    float bend = min(bx * bx, 1.0); // the mouth curve: 0 in the middle, 1 at the corners
    m.y += band * bend * (glad * 0.17 - sad * 0.2) + band * (1.0 - bend) * sad * 0.03;
    m.x += lr * band * bend * glad * 0.06; // a smile is wider
    if (jaw > 0.0) m.y -= lips * glad * 0.05; // a big smile parts the lips
    m.y += corner * lr * uSmirk * 0.07;
    float lid = aEye.z < 0.0 ? uLid.x : uLid.y;
    float upLid = max(aEye.x, 0.0);
    float loLid = max(-aEye.x, 0.0);
    m.y -= upLid * (max(lid, 0.0) * 1.0 - max(-lid, 0.0) * 0.4);
    m.y += loLid * (max(lid, 0.0) * 0.35 - max(-lid, 0.0) * 0.25);
    m.y += aEye.y * (uBrow * 0.07 + max(-lid, 0.0) * 0.03);
    // sad eyes: the inner ends rise, the outer ends fall (the arch of the happy mask turns into a worried slope)
    vec2 eo = vec2(abs(m.x) - 0.38, m.y - 0.28);
    float eyeArea = exp(-(eo.x * eo.x / 0.05 + eo.y * eo.y / 0.05));
    m.y -= eyeArea * sad * clamp(eo.x / 0.28, -1.2, 1.2) * 0.12;
    m.z += n * 0.012;
    // alive, not a robot: every dot drifts on a slow swirling current, more while the voice is up
    float sp = uLevel * uLive;
    float ph = aSeed * 6.2831;
    vec3 flow = vec3(
      sin(m.y * 4.3 + t * 1.3 + ph) + 0.5 * sin(m.x * 7.0 - t * 2.1 + ph * 2.0),
      cos(m.x * 3.9 - t * 1.1 + ph) + 0.5 * cos(m.y * 6.5 + t * 1.7 - ph),
      sin((m.x + m.y) * 3.1 + t * 0.9 + ph));
    // the eyes stay sharp: little drift, no spreading or haze around them
    vec2 ed = vec2(abs(m.x) - 0.38, m.y - 0.29);
    eyeNear = exp(-(ed.x * ed.x / 0.045 + ed.y * ed.y / 0.03));
    float calmLips = (1.0 - 0.75 * near) * (1.0 - 0.85 * eyeNear); // the lips and eyes stay readable
    m += flow * (0.006 + 0.034 * sp + 0.03 * uSwirl) * uLive * calmLips;
    // the face breathes a little and swells with the voice
    m.xy *= 1.0 + uLive * (0.01 * sin(t * 1.5) + 0.025 * sp);
    // with the voice, some dots lift off the face and spread outward, then drift back:
    // the outline more than the middle, each dot on its own rhythm
    float edge = smoothstep(0.35, 0.95, length(m.xy * vec2(1.0, 0.85)));
    float loose = pow(fract(aSeed * 13.7), 1.6);
    float pulse = 0.55 + 0.45 * sin(t * (2.0 + 3.0 * fract(aSeed * 5.3)) + ph);
    float scat = (sp * pulse + uBurst * uLive * 1.1) * loose * (0.35 + 0.65 * edge) * calmLips;
    vec2 out2 = normalize(m.xy + vec2(0.0001));
    m.xy += (out2 + flow.xy * 0.8) * scat * 0.42;
    m.z += scat * (fract(aSeed * 3.1) - 0.3) * 0.5;
    scatOut = scat * e;
    m = rotX(uTiltX * 0.4 + 0.04 + uHead.x) * rotY(uTiltY * 0.4 + sin(t * 0.37) * 0.03 + uHead.y) * rotZ(uHead.z) * m;
    // same size and place as the orb: the face is as tall as the sphere, centred on it
    m *= 0.9;
    m.y += 0.155 + uFloat;
    // the way there bows outward and sideways, so particles visibly travel
    vec3 dir = normalize(q + vec3(0.0001));
    vec3 side = normalize(cross(dir, vec3(0.0, 1.0, 0.0)) + vec3(0.0001));
    float arc = sin(3.14159 * e);
    pos = mix(q, m, e) + (dir * 0.13 + side * (aSeed - 0.5) * 0.4) * arc;
    depth = mix(depth, clamp(0.55 + m.z * 0.9, 0.0, 1.0), e);
  }

  float shapeOn = 0.0;   // this dot is part of a picture (0..1 while it travels)
  float shapeHaze = 0.0; // a soft haze dot around the picture
  float ringLit = 0.0;   // the ring lights up with the voice
  float picOn = 0.0;     // a dot of the picture itself (not ring, not haze)
  if (uShape > 0.0) {
    // each dot leaves on its own time; the picture stays still and sharp (it does not bounce with the voice)
    float ks = clamp((uShape - aSeed * 0.4) / 0.6, 0.0, 1.0);
    float es = ks * ks * (3.0 - 2.0 * ks);
    float kind = aShape.w;
    vec3 sp;
    if (kind > 0.5 && kind < 1.5) {
      // the ring around every picture moves like a sound wave while JARVIS speaks
      float ang = atan(aShape.y, aShape.x);
      float wave = sin(ang * 6.0 + t * 7.0) * 0.5 + sin(ang * 11.0 - t * 11.0) * 0.3 + sin(ang * 19.0 + t * 16.0) * 0.2;
      float rr = length(aShape.xy) + wave * (0.006 + uLevel * 0.2);
      sp = vec3(cos(ang) * rr, sin(ang) * rr, aShape.z);
      ringLit = es * uLevel;
    } else {
      // the picture turns very gently so it reads as an object; haze drifts slowly around it
      sp = rotY(sin(t * 0.45) * 0.22) * aShape.xyz;
      if (kind > 1.5) {
        sp.xy += vec2(sin(t * 0.7 + aSeed * 6.2831), cos(t * 0.6 + aSeed * 5.0)) * 0.025;
        shapeHaze = es;
      } else {
        picOn = es;
      }
    }
    sp *= 0.95;
    sp.y += 0.05;
    float arcS = sin(3.14159 * es);
    pos = mix(pos, sp, es) + normalize(pos + vec3(0.0001)) * 0.12 * arcS;
    depth = mix(depth, clamp(0.62 + sp.z * 1.2, 0.0, 1.0), es);
    shapeOn = es;
  }
  // the mask is nearly flat to the eye: less perspective, so its outline keeps its shape
  float persp = 3.4 / (3.4 - pos.z * (1.0 - 0.75 * smoothstep(0.0, 1.0, uMorph)));
  vec2 clip = uCenter + pos.xy * uScale * persp;
  float rainA = 0.0;
  float er = 0.0;
  if (uRain > 0.0) {
    float cols = uRainGrid.x;
    float slots = uRainGrid.y;
    float col = aRainA.x;
    float slot = aRainA.y;
    float cs = aRainA.z;
    float colW = 2.0 / cols;
    float sx = colW * 0.2;
    float sy = sx * uRainGrid.z;
    float cellH = sy * 7.0;
    float strip = max(2.6, slots * cellH);
    // each column falls at its own speed; the glyphs wrap from the bottom back to the top
    float fall = t * (0.18 + 0.32 * cs) + cs * strip;
    float yc = 1.15 - mod(slot * cellH + fall, strip);
    // digits flip between 0 and 1 on their own beat; the dots slide from one shape to the other
    float ph = t * (0.5 + 1.5 * fract(cs * 7.3)) + slot * 1.37 + col * 0.61;
    float h0 = fract(sin(col * 12.9898 + slot * 78.233 + floor(ph) * 37.719) * 43758.5453);
    float h1 = fract(sin(col * 12.9898 + slot * 78.233 + (floor(ph) + 1.0) * 37.719) * 43758.5453);
    float dig = mix(step(0.5, h0), step(0.5, h1), smoothstep(0.75, 1.0, fract(ph)));
    vec2 g = mix(aRainB.xy, aRainB.zw, dig);
    vec2 rc = vec2(-1.0 + (col + 0.5) * colW + (g.x - 1.0) * sx, yc - (g.y - 2.0) * sy);
    // a bright head runs down each column, the trail behind it fades
    float head = fract(yc * 0.35 + t * (0.25 + 0.3 * cs) + cs * 5.0);
    rainA = 0.22 + 0.78 * pow(head, 4.0);
    // every dot leaves on its own time, so the sphere dissolves into the rain
    float kr = clamp((uRain - aSeed * 0.45) / 0.55, 0.0, 1.0);
    er = kr * kr * (3.0 - 2.0 * kr);
    float arcR = sin(3.14159 * er);
    clip = mix(clip, rc, er) + vec2((aSeed - 0.5) * 0.25, 0.12) * arcR;
  }
  gl_Position = vec4(clip, 0.0, 1.0);
  // while speaking the dots twinkle a little, each on its own beat
  float tw = uMorph * uLevel * uLive * 0.35 * (1.0 - 0.8 * eyeNear) * (1.0 - shapeOn) * sin(t * 6.0 + aSeed * 40.0);
  // dots that drift off the face grow into soft, dim haze: the face looks misty while it talks
  float haze = clamp(scatOut * 3.5, 0.0, 1.0);
  float glow = uMorph * uLevel * uLive * (1.0 - 0.9 * eyeNear) * (1.0 - shapeOn); // the face softens a little with the voice, not the eyes or a picture
  haze *= 1.0 - shapeOn;
  // a picture: crisp dots, a soft glowing haze around them, and a ring that lights up with the voice
  vSoft = clamp(haze + glow * 0.35 + shapeHaze, 0.0, 1.0);
  gl_PointSize = uPx * (1.0 + depth * 0.9 + uLevel * 0.6 * (1.0 - uMorph) * (1.0 - shapeOn) + tw + haze * 2.2 + glow * 0.5 + shapeHaze * 3.2 + ringLit * 0.6);
  vAlpha = (0.22 + depth * 0.78) * (0.7 + aSeed * 0.3) * (1.0 - 0.7 * haze) * (1.0 - 0.15 * glow) * (1.0 + uBright * 0.45 * uMorph);
  // the picture is dense (it fits inside the ring): dimmer dots keep its inner lines readable
  vAlpha *= (1.0 - 0.5 * picOn) * (1.0 - 0.6 * shapeHaze) * (1.0 + ringLit * 1.2);
  vMix = clamp(n * 0.5 + 0.5 + uLevel * 0.4, 0.0, 1.0);
  if (er > 0.0) {
    vAlpha = mix(vAlpha, rainA * uRainGain, er);
    vMix = mix(vMix, rainA, er); // the heads take the second colour
    gl_PointSize = mix(gl_PointSize, uPx * 1.25, er);
  }
}`;

const FS = `
precision mediump float;
uniform vec3 uColA;
uniform vec3 uColB;
uniform float uGain;
varying float vAlpha;
varying float vMix;
varying float vSoft;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float e = 1.0 - smoothstep(0.32 - 0.3 * vSoft, 0.5, length(d)); // soft dots fade from the centre
  gl_FragColor = vec4(mix(uColA, uColB, vMix), vAlpha * e * uGain);
}`;

// state → [colour A, colour B, energy, spin speed]
const LOOK = {
  STANDBY: [[0.86, 0.9, 0.96], [0.62, 0.74, 0.92], 0.15, 0.08],
  LISTENING: [[0.55, 0.86, 1.0], [0.92, 0.98, 1.0], 0.45, 0.14],
  THINKING: [[0.66, 0.7, 1.0], [0.95, 0.86, 1.0], 0.85, 0.42],
  SPEAKING: [[1.0, 0.98, 0.94], [0.7, 0.88, 1.0], 0.5, 0.16],
  ATTENTION: [[1.0, 0.76, 0.36], [1.0, 0.92, 0.72], 0.5, 0.1],
  ERROR: [[1.0, 0.38, 0.42], [1.0, 0.72, 0.7], 0.35, 0.05],
};

/** Map any app state to one of the looks above. */
export function lookOf(state) {
  const s = String(state || '').toUpperCase();
  if (s.includes('ERROR')) return 'ERROR';
  if (s.includes('APPROVAL')) return 'ATTENTION';
  if (s.includes('LISTEN') || s.includes('FOLLOW') || s.includes('WAKE')) return 'LISTENING';
  if (s.includes('SPEAK')) return 'SPEAKING';
  if (s === 'STANDBY' || s === 'IDLE' || s === 'READY' || !s) return 'STANDBY';
  return 'THINKING'; // thinking / tool use / any busy state
}

/** Unit-ish sphere points: Fibonacci directions, a thin shell for depth. Pure, for tests. */
export function spherePoints(n, rand = Math.random) {
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n);
  const ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2;
    const rr = Math.sqrt(1 - y * y);
    const th = i * ga;
    const shell = 1 - 0.07 * rand() * rand();
    pos[i * 3] = Math.cos(th) * rr * shell;
    pos[i * 3 + 1] = y * shell;
    pos[i * 3 + 2] = Math.sin(th) * rr * shell;
    seed[i] = rand();
  }
  return { pos, seed };
}

/** Sphere points as seen at rest (the 0.32 rad tilt the shader applies, no spin). Pure, for tests. */
export function restingView(pos) {
  const c = Math.cos(0.32);
  const s = Math.sin(0.32);
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const y = pos[i + 1];
    const z = pos[i + 2];
    out[i] = pos[i];
    out[i + 1] = c * y - s * z;
    out[i + 2] = s * y + c * z;
  }
  return out;
}

export const POINTS = { high: 90000, low: 50000 };
export const MORPH_SEC = 1.2; // sphere ↔ mask
export const SPEAK_HOLD_SEC = 0.7; // short gaps between sentences keep the mask

/**
 * Brightness per dot so a sphere reads the same at any size / dot count:
 * ~0.4 × (visible disc pixels per dot), capped. Pure, for tests.
 */
export function gainFor(radiusPx, count, cap = 0.8) {
  const area = Math.PI * radiusPx * radiusPx;
  return Math.max(0.05, Math.min(cap, (0.4 * area) / Math.max(1, count)));
}

// 3x5 dot glyphs (x right, y down). The one repeats dots so both digits use the same 12 dots.
const GLYPH0 = [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2], [0, 3], [2, 3], [0, 4], [1, 4], [2, 4]];
const GLYPH1 = [[1, 0], [0, 1], [1, 1], [1, 2], [1, 3], [0, 4], [1, 4], [2, 4], [1, 1], [1, 2], [1, 3], [1, 4]];

/**
 * Binary rain layout: every 12 dots make one digit cell; cells fill the columns side by side.
 * Pure, for tests. Returns { a, b, cols, slots }: a = n*4 [column, slot, column seed, 0], b = n*4 [x0, y0, x1, y1].
 */
export function rainTargets(n, rand = Math.random) {
  const cells = Math.max(1, Math.floor(n / 12));
  const cols = Math.max(40, Math.min(140, Math.round(Math.sqrt(cells * 2))));
  const slots = Math.ceil(cells / cols);
  const seeds = Array.from({ length: cols }, () => rand());
  const a = new Float32Array(n * 4);
  const b = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const cell = Math.min(cells - 1, Math.floor(i / 12));
    const k = i % 12;
    const col = cell % cols;
    a[i * 4] = col;
    a[i * 4 + 1] = Math.floor(cell / cols);
    a[i * 4 + 2] = seeds[col];
    b[i * 4] = GLYPH0[k][0];
    b[i * 4 + 1] = GLYPH0[k][1];
    b[i * 4 + 2] = GLYPH1[k][0];
    b[i * 4 + 3] = GLYPH1[k][1];
  }
  return { a, b, cols, slots };
}

/** One step of the sphere ↔ mask morph: linear at MORPH_SEC, instant with reduced motion. Pure, for tests. */
export function morphStep(m, target, dt, reduced = false) {
  if (reduced) return target;
  const step = dt / MORPH_SEC;
  return target > m ? Math.min(target, m + step) : Math.max(target, m - step);
}

export class ParticleCore {
  /**
   * @param {HTMLCanvasElement} canvas  drawn at its own CSS size (the main window: full screen)
   * @param {{ quality?: 'high'|'low', reduced?: boolean, points?: number, dotPx?: number, mask?: boolean }} opts
   *   points / dotPx override the quality's dot count and dot size (the small Floating Orb);
   *   mask turns the sphere into the smiling mask while speaking; rain turns it into falling 0 / 1 columns
   *   over the whole canvas while thinking (also while the chat is open).
   */
  constructor(canvas, { quality = 'high', reduced = false, points = 0, dotPx = 1.5, mask = false, rain = false } = {}) {
    this.canvas = canvas;
    this.fixedPoints = points;
    this.dotPx = dotPx;
    this.maskOn = !!mask;
    this.rainOn = !!rain;
    this.rain = 0; // 0 sphere .. 1 binary rain
    this.shapeM = 0; // 0 .. 1 the dots form a picture
    this.shapeUntil = 0; // performance.now() until which the picture stays
    this.shapeName = '';
    this.quality = quality === 'low' ? 'low' : 'high';
    this.reduced = !!reduced;
    this.state = 'STANDBY';
    this.level = 0;
    this.bands = null;
    this.energy = LOOK.STANDBY[2];
    this.spinSpeed = LOOK.STANDBY[3];
    this.colA = LOOK.STANDBY[0].slice();
    this.colB = LOOK.STANDBY[1].slice();
    this.spin = 0;
    this.spinGoal = null; // while the mask shows: the sphere turns back to face front
    this.time = 0;
    this.wakeV = 0;
    this.burst = 0;
    this.morph = 0;
    this.hold = 0;
    this.mouthModel = new MouthModel();
    this.mouth = this.mouthModel.pose;
    this.faceDriver = new FaceDriver();
    this.pendingFace = null; // waits for the mask to form
    this.face = this.faceDriver.p;
    this.intentUntil = 0; // the voice is about to start: form the mask now
    this.tilt = { x: 0, y: 0, tx: 0, ty: 0 };
    this.center = null; // { x, y } css px; null = viewport centre
    this.radius = 0.3; // fraction of min(viewport w, h)
    this.onLost = null;
    const gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL unavailable');
    this.gl = gl;
    this._lost = (e) => { e.preventDefault(); this.dead = true; if (this.onLost) this.onLost(); };
    canvas.addEventListener('webglcontextlost', this._lost);
    this._prog();
    this._build();
    this._move = (e) => {
      this.tilt.ty = ((e.clientX / innerWidth) - 0.5) * 0.5;
      this.tilt.tx = ((e.clientY / innerHeight) - 0.5) * 0.3;
    };
    addEventListener('pointermove', this._move, { passive: true });
    this.resize();
  }

  _prog() {
    const gl = this.gl;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
    this.prog = p;
    this.u = {};
    for (const k of ['uTime', 'uSpin', 'uTiltX', 'uTiltY', 'uLevel', 'uEnergy', 'uWake', 'uMorph', 'uOpen', 'uWide', 'uRound', 'uLift', 'uAsym', 'uFloat', 'uLive', 'uLid', 'uBrow', 'uSmile', 'uSmirk', 'uHead', 'uSwirl', 'uBurst', 'uBright', 'uRain', 'uShape', 'uRainGrid', 'uRainGain', 'uCenter', 'uScale', 'uPx', 'uColA', 'uColB', 'uGain']) this.u[k] = gl.getUniformLocation(p, k);
    this.attr = {};
    for (const k of ['aPos', 'aSeed', 'aMask', 'aMouth', 'aEye', 'aRainA', 'aRainB', 'aShape']) this.attr[k] = gl.getAttribLocation(p, k);
  }

  _build() {
    const gl = this.gl;
    this.count = this.fixedPoints || POINTS[this.quality];
    const { pos, seed } = spherePoints(this.count);
    for (const b of [this.bufPos, this.bufSeed, this.bufMask, this.bufMouth, this.bufEye, this.bufRainA, this.bufRainB, this.bufShape]) if (b) gl.deleteBuffer(b);
    this.bufShape = null;
    this.shapeName = '';
    const upload = (data) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      return b;
    };
    this.bufPos = upload(pos);
    this.bufSeed = upload(seed);
    this.bufMask = null;
    this.bufMouth = null;
    this.bufEye = null;
    this.bufRainA = null;
    this.bufRainB = null;
    if (this.rainOn) {
      const r = rainTargets(this.count);
      this.bufRainA = upload(r.a);
      this.bufRainB = upload(r.b);
      this.rainGrid = [r.cols, r.slots];
    }
    if (this.maskOn) {
      const { mask, mouth, eye } = maskTargets(restingView(pos));
      this.bufMask = upload(mask);
      this.bufMouth = upload(mouth);
      this.bufEye = upload(eye);
    }
  }

  setQuality(q) {
    const next = q === 'low' ? 'low' : 'high';
    if (next === this.quality || this.dead) return;
    this.quality = next;
    this._build();
    this.resize();
  }

  setReduced(on) { this.reduced = !!on; }
  setState(s) { this.state = s; }
  setSignals({ level, bands } = {}) {
    if (typeof level === 'number') this.level = level;
    if (bands !== undefined) this.bands = bands;
  }
  pulseActivity() { this.burst = Math.min(1, this.burst + 0.25); }
  wake() { this.wakeV = 1; }

  /**
   * Turn the dots into a picture for a few seconds (ui/shapes.js: a library word or an emoji).
   * Returns false for an unknown shape. The dots go back by themselves.
   */
  showShape(name, holdMs = 4500) {
    if (this.dead) return false;
    if (name !== this.shapeName || !this.bufShape) {
      const pts = shapePoints(name, this.count);
      if (!pts) return false;
      const gl = this.gl;
      if (!this.bufShape) this.bufShape = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufShape);
      gl.bufferData(gl.ARRAY_BUFFER, pts, gl.STATIC_DRAW);
      // a new picture while another shows: start from the current dots again
      if (this.shapeName && this.shapeM > 0) this.shapeM = 0;
      this.shapeName = name;
    }
    this.shapeUntil = performance.now() + holdMs;
    return true;
  }

  /** Show a feeling on the mask (ui/face.js FACES: happy, thinking, surprised, nod, sad, curious, wink). */
  express(name) {
    if (!FACES[name] || !this.maskOn) return false;
    // not speaking (a feeling at the end of a reply): form the mask first, then show it long enough to see
    this.pendingFace = name;
    this.intentUntil = Math.max(this.intentUntil, performance.now() + MORPH_SEC * 1000 + 400);
    return true;
  }

  /** A sentence starts being spoken: small automatic gestures (nod, tilt on a question). */
  cue(text) { this.faceDriver.cue(text); }

  /**
   * The voice is about to start: begin forming the mask now. Returns the ms until it is whole,
   * so the first word can wait for it (0 when there is no mask or it is already formed).
   */
  intend() {
    if (!this.maskOn || this.dead) return 0;
    this.intentUntil = performance.now() + 4000;
    return this.reduced ? 0 : Math.ceil((1 - this.morph) * MORPH_SEC * 1000) + 60;
  }

  /** Where the sphere sits (css px) and how big (radius in css px). */
  place(cx, cy, r) {
    this.center = { x: cx, y: cy };
    this.radiusPx = r;
  }

  resize() {
    const dpr = Math.min(this.quality === 'low' ? 1 : 2, devicePixelRatio || 1);
    const cw = this.canvas.clientWidth || innerWidth;
    const ch = this.canvas.clientHeight || innerHeight;
    const w = Math.max(1, Math.round(cw * dpr));
    const h = Math.max(1, Math.round(ch * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.dpr = dpr;
  }

  /** Mask morph, mouth and the spin that turns the face front. */
  _speech(dt, look) {
    if (!this.maskOn) return;
    const speaking = look === 'SPEAKING';
    this.hold = speaking ? SPEAK_HOLD_SEC : Math.max(0, this.hold - dt);
    const target = speaking || this.hold > 0 || performance.now() < this.intentUntil ? 1 : 0;
    this.morph = morphStep(this.morph, target, dt, this.reduced);
    // the mouth follows the real voice only once the mask is whole; it rests in its smile in pauses
    this.mouth = this.mouthModel.step(this.level, this.bands, dt, speaking && this.morph >= 1);
    if (this.pendingFace && (this.morph >= 0.9 || this.reduced)) {
      const f = FACES[this.pendingFace];
      this.faceDriver.express(this.pendingFace);
      this.pendingFace = null;
      this.intentUntil = Math.max(this.intentUntil, performance.now() + (f.hold + 0.85) * 1000);
    }
    this.face = this.faceDriver.step(dt, this.morph > 0.6);
    // the face looks at you: the sphere's spin settles on a whole turn while the mask is up
    if (target) {
      if (this.spinGoal == null) this.spinGoal = Math.round(this.spin / (Math.PI * 2)) * Math.PI * 2;
      this.spin += (this.spinGoal - this.spin) * (this.reduced ? 1 : 1 - Math.exp(-dt * 4));
    } else if (this.morph === 0) {
      this.spinGoal = null;
    }
  }

  frame(now, dt) {
    if (this.dead) return;
    const gl = this.gl;
    const lookName = lookOf(this.state);
    const look = LOOK[lookName];
    const k = 1 - Math.exp(-dt * 3);
    for (let i = 0; i < 3; i++) {
      this.colA[i] += (look[0][i] - this.colA[i]) * k;
      this.colB[i] += (look[1][i] - this.colB[i]) * k;
    }
    this.energy += (look[2] + this.burst * 0.4 - this.energy) * k;
    this.spinSpeed += (look[3] - this.spinSpeed) * k;
    this.burst *= Math.exp(-dt * 2.5);
    this.wakeV *= Math.exp(-dt * 3);
    this.lv = (this.lv || 0) + (this.level - (this.lv || 0)) * (1 - Math.exp(-dt * 12));
    if (!this.reduced) {
      this.time += dt * (0.6 + this.energy);
      if (this.spinGoal == null) this.spin += dt * this.spinSpeed;
    }
    this._speech(dt, lookName);
    // thinking: the dots rain as 0 / 1 over the whole screen (the owner wants it even with reduced motion)
    const rainGoal = this.rainOn && lookName === 'THINKING' ? 1 : 0;
    this.rain = morphStep(this.rain, rainGoal, dt * 1.2);
    // a picture shows for a few seconds, then the dots go back (to the face while speaking)
    const shapeGoal = this.bufShape && performance.now() < this.shapeUntil ? 1 : 0;
    this.shapeM = morphStep(this.shapeM, shapeGoal, dt * 1.3, this.reduced);
    this.tilt.x += (this.tilt.tx - this.tilt.x) * (1 - Math.exp(-dt * 2));
    this.tilt.y += (this.tilt.ty - this.tilt.y) * (1 - Math.exp(-dt * 2));

    const W = this.canvas.width;
    const H = this.canvas.height;
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.prog);
    gl.enable(gl.BLEND);
    // additive light; alpha adds up linearly so a dense sphere stays opaque over the page (premultiplied canvas)
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE);

    const cssW = W / this.dpr;
    const cssH = H / this.dpr;
    const c = this.center || { x: cssW / 2, y: cssH / 2 };
    const r = this.radiusPx || Math.min(cssW, cssH) * 0.3;
    gl.uniform2f(this.u.uCenter, (c.x / cssW) * 2 - 1, 1 - (c.y / cssH) * 2);
    gl.uniform2f(this.u.uScale, (r / cssW) * 2 / 1.25, (r / cssH) * 2 / 1.25); // /1.25: perspective of the front face
    gl.uniform1f(this.u.uTime, this.time);
    gl.uniform1f(this.u.uSpin, this.spin);
    gl.uniform1f(this.u.uTiltX, this.reduced ? 0 : this.tilt.x);
    gl.uniform1f(this.u.uTiltY, this.reduced ? 0 : this.tilt.y);
    gl.uniform1f(this.u.uLevel, Math.min(1, this.lv));
    gl.uniform1f(this.u.uEnergy, this.energy);
    gl.uniform1f(this.u.uWake, this.wakeV);
    gl.uniform1f(this.u.uMorph, this.morph);
    gl.uniform1f(this.u.uRain, this.rain);
    gl.uniform1f(this.u.uShape, this.bufShape ? this.shapeM : 0);
    if (this.rainGrid) gl.uniform3f(this.u.uRainGrid, this.rainGrid[0], this.rainGrid[1], W / Math.max(1, H));
    gl.uniform1f(this.u.uRainGain, 0.85 / Math.max(0.05, gainFor(r * this.dpr, this.count, this.quality === 'low' ? 0.6 : 0.45)));
    const oh = this.face.oh || 0; // surprise: an open, round "oh"
    gl.uniform1f(this.u.uOpen, this.mouth.open + oh * (0.7 - Math.max(0, this.mouth.open) * 0.5));
    gl.uniform1f(this.u.uWide, this.mouth.wide);
    gl.uniform1f(this.u.uRound, Math.max(0, this.mouth.round, oh));
    gl.uniform1f(this.u.uLift, this.mouth.lift);
    gl.uniform1f(this.u.uAsym, this.mouth.asym);
    gl.uniform1f(this.u.uLive, this.reduced ? 0 : 1);
    const f = this.face;
    const head = this.reduced ? 0 : 1;
    gl.uniform2f(this.u.uLid, f.lidL, f.lidR);
    gl.uniform1f(this.u.uBrow, f.brow);
    gl.uniform1f(this.u.uSmile, f.smile);
    gl.uniform1f(this.u.uSmirk, f.smirk);
    gl.uniform3f(this.u.uHead, f.pitch * head, f.yaw * head, f.roll * head);
    gl.uniform1f(this.u.uSwirl, f.swirl);
    gl.uniform1f(this.u.uBurst, f.burst);
    gl.uniform1f(this.u.uBright, f.bright);
    // the face floats up and down gently: two slow sines so the bob never looks mechanical
    const bob = Math.sin(this.time * 1.05) * 0.045 + Math.sin(this.time * 0.43 + 1.2) * 0.02;
    gl.uniform1f(this.u.uFloat, this.reduced ? 0 : this.morph * bob);
    gl.uniform1f(this.u.uPx, this.dotPx * this.dpr);
    gl.uniform3fv(this.u.uColA, this.colA);
    gl.uniform3fv(this.u.uColB, this.colB);
    // brightness follows dot density, so every size and dot count reads the same
    gl.uniform1f(this.u.uGain, gainFor(r * this.dpr, this.count, this.quality === 'low' ? 0.6 : 0.45) * (0.9 + this.lv * 0.4 * (1 - this.morph)));

    const bind = (name, buf, size) => {
      const loc = this.attr[name];
      if (loc < 0) return;
      if (!buf) { gl.disableVertexAttribArray(loc); return; } // reads as 0: no mask
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    bind('aPos', this.bufPos, 3);
    bind('aSeed', this.bufSeed, 1);
    bind('aMask', this.bufMask, 3);
    bind('aMouth', this.bufMouth, 2);
    bind('aEye', this.bufEye, 3);
    bind('aRainA', this.bufRainA, 4);
    bind('aRainB', this.bufRainB, 4);
    bind('aShape', this.bufShape, 4);
    gl.drawArrays(gl.POINTS, 0, this.count);
  }

  dispose() {
    removeEventListener('pointermove', this._move);
    this.canvas.removeEventListener('webglcontextlost', this._lost);
    const gl = this.gl;
    if (!this.dead) {
      for (const b of [this.bufPos, this.bufSeed, this.bufMask, this.bufMouth, this.bufEye, this.bufRainA, this.bufRainB, this.bufShape]) if (b) gl.deleteBuffer(b);
      gl.deleteProgram(this.prog);
      const ext = gl.getExtension('WEBGL_lose_context');
      if (ext) ext.loseContext();
    }
    this.dead = true;
  }
}
