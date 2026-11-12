// Energy orb preview: a glass sphere full of plasma filaments that drift through a curl-noise
// flow field and leave long-exposure trails. Three.js + additive blending + bloom.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
const MOBILE = innerWidth < 720 || matchMedia('(pointer: coarse)').matches;
const N = MOBILE ? 170 : 440;   // filaments
const M = 72;                   // points per trail
const H = MOBILE ? 6 : 12;      // thick, bright filaments (the first H)
const STEP = 1 / 60;

const C_WHITE = new THREE.Color('#ffffff'), C_BLUE = new THREE.Color('#4da6ff'), C_DEEP = new THREE.Color('#0b3d91');
const C_BG = new THREE.Color('#03060d'), C_BG2 = new THREE.Color('#0a1a3a');

// ---------- simplex noise + curl ----------
const perm = new Uint8Array(512);
{ const p = new Uint8Array(256); for (let i = 0; i < 256; i++) p[i] = i;
  let s = 1337; for (let i = 255; i > 0; i--) { s = (s * 16807) % 2147483647; const j = s % (i + 1); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255]; }
const G3 = [1,1,0,-1,1,0,1,-1,0,-1,-1,0,1,0,1,-1,0,1,1,0,-1,-1,0,-1,0,1,1,0,-1,1,0,1,-1,0,-1,-1];
function corner(x, y, z, gi) {
  let t = 0.6 - x * x - y * y - z * z; if (t < 0) return 0;
  const g = (gi % 12) * 3; t *= t; return t * t * (G3[g] * x + G3[g + 1] * y + G3[g + 2] * z);
}
function noise3(x, y, z) {
  const s = (x + y + z) / 3, i = Math.floor(x + s), j = Math.floor(y + s), k = Math.floor(z + s);
  const t = (i + j + k) / 6, x0 = x - i + t, y0 = y - j + t, z0 = z - k + t;
  let i1, j1, k1, i2, j2, k2;
  if (x0 >= y0) { if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; } else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; } else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; } }
  else { if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; } else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; } else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; } }
  const ii = i & 255, jj = j & 255, kk = k & 255, G = 1 / 6;
  return 32 * (corner(x0, y0, z0, perm[ii + perm[jj + perm[kk]]])
    + corner(x0 - i1 + G, y0 - j1 + G, z0 - k1 + G, perm[ii + i1 + perm[jj + j1 + perm[kk + k1]]])
    + corner(x0 - i2 + 2 * G, y0 - j2 + 2 * G, z0 - k2 + 2 * G, perm[ii + i2 + perm[jj + j2 + perm[kk + k2]]])
    + corner(x0 - 1 + 3 * G, y0 - 1 + 3 * G, z0 - 1 + 3 * G, perm[ii + 1 + perm[jj + 1 + perm[kk + 1]]]));
}
const CURL = [0, 0, 0];
function curl(x, y, z) {
  const e = 0.07, d = 1 / (2 * e);
  const a = (x, y, z) => noise3(x, y, z), b = (x, y, z) => noise3(x + 31.4, y - 12.7, z + 7.1), c = (x, y, z) => noise3(x - 19.3, y + 44.2, z - 3.9);
  CURL[0] = ((c(x, y + e, z) - c(x, y - e, z)) - (b(x, y, z + e) - b(x, y, z - e))) * d;
  CURL[1] = ((a(x, y, z + e) - a(x, y, z - e)) - (c(x + e, y, z) - c(x - e, y, z))) * d;
  CURL[2] = ((b(x + e, y, z) - b(x - e, y, z)) - (a(x, y + e, z) - a(x, y - e, z))) * d;
  return CURL;
}
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- renderer / scene ----------
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(MOBILE ? 1.5 : 2, devicePixelRatio || 1));
renderer.setClearColor(C_BG, 1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.1, 100);
camera.position.set(0, 0.3, 6.4);

// background: near black with a faint deep-blue glow, drawn as a full-screen quad
const bgMat = new THREE.ShaderMaterial({
  depthTest: false, depthWrite: false,
  uniforms: { uA: { value: C_BG2 }, uB: { value: C_BG }, uRes: { value: new THREE.Vector2(1, 1) }, uC: { value: new THREE.Vector2(0.5, 0.5) } },
  vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.999, 1.0); }',
  fragmentShader: `uniform vec3 uA, uB; uniform vec2 uRes, uC;
    void main(){ vec2 p = gl_FragCoord.xy / uRes; p.x = (p.x - uC.x) * uRes.x / uRes.y; p.y -= uC.y;
      float d = length(p); gl_FragColor = vec4(mix(uA, uB, smoothstep(0.0, 0.85, d)), 1.0); }`,
});
const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bgMat);
bg.frustumCulled = false; bg.renderOrder = -10; scene.add(bg);

const orb = new THREE.Group();      // float, tilt, scroll offset
const inner = new THREE.Group();    // slow spin; filaments live here
orb.add(inner); scene.add(orb);

// ---------- filament state ----------
const P = new Float32Array(N * 3), V = new Float32Array(N * 3);
const home = new Float32Array(N), base = new Float32Array(N), boost = new Float32Array(N).fill(1), written = new Float32Array(N).fill(1);
const pos = new Float32Array(N * M * 3), uAttr = new Float32Array(N * M), bAttr = new Float32Array(N * M);
function randDir() { const z = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - z * z); return [r * Math.cos(a), r * Math.sin(a), z]; }
for (let s = 0; s < N; s++) {
  // most strands live near the shell, some swirl deeper inside
  home[s] = s < H ? 0.78 + Math.random() * 0.16 : 0.3 + 0.66 * Math.pow(Math.random(), 0.45);
  base[s] = s < H ? 1.0 : 0.22 + Math.random() * 0.5;
  const d = randDir(), r = REDUCE ? home[s] : 3.2 + Math.random() * 3.2;
  for (let k = 0; k < 3; k++) P[s * 3 + k] = d[k] * r;
  for (let j = 0; j < M; j++) {
    const o = (s * M + j) * 3; pos[o] = P[s * 3]; pos[o + 1] = P[s * 3 + 1]; pos[o + 2] = P[s * 3 + 2];
    uAttr[s * M + j] = j / (M - 1); bAttr[s * M + j] = base[s];
  }
}
const idx = new Uint16Array(N * (M - 1) * 2);
for (let s = 0, n = 0; s < N; s++) for (let j = 0; j < M - 1; j++) { idx[n++] = s * M + j; idx[n++] = s * M + j + 1; }

const lineGeo = new THREE.BufferGeometry();
lineGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
lineGeo.setAttribute('u', new THREE.BufferAttribute(uAttr, 1));
lineGeo.setAttribute('b', new THREE.BufferAttribute(bAttr, 1).setUsage(THREE.DynamicDrawUsage));
lineGeo.setIndex(new THREE.BufferAttribute(idx, 1));
const U = { uGain: { value: REDUCE ? 1 : 0 }, uCenter: { value: new THREE.Vector3() }, uDeep: { value: C_DEEP }, uBlue: { value: C_BLUE }, uWhite: { value: C_WHITE } };
const lineMat = new THREE.ShaderMaterial({
  uniforms: U, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute float u; attribute float b; uniform float uGain; uniform vec3 uCenter; varying float vI;
    void main(){
      vec4 wp = modelMatrix * vec4(position, 1.0);
      float dz = dot(normalize(cameraPosition - uCenter), wp.xyz - uCenter);
      float depth = mix(0.3, 1.0, smoothstep(-1.0, 0.9, dz));
      float fade = pow(1.0 - u, 1.6) * smoothstep(0.0, 0.05, u + 0.01);
      vI = fade * b * depth * uGain;
      gl_Position = projectionMatrix * viewMatrix * wp; }`,
  fragmentShader: `uniform vec3 uDeep, uBlue, uWhite; varying float vI;
    void main(){ float i = clamp(vI, 0.0, 2.5);
      vec3 c = mix(uDeep, uBlue, smoothstep(0.0, 0.42, i)); c = mix(c, uWhite, smoothstep(0.55, 1.25, i));
      gl_FragColor = vec4(c * i * 1.1, 1.0); }`,
});
const lines = new THREE.LineSegments(lineGeo, lineMat);
lines.frustumCulled = false; inner.add(lines);

// thick hero strands (screen-space width) sharing the same trails
const heroes = [];
for (let h = 0; h < H; h++) {
  const g = new LineGeometry();
  g.setPositions(pos.subarray(h * M * 3, (h + 1) * M * 3));
  const col = new Float32Array(M * 3), c = new THREE.Color();
  for (let j = 0; j < M; j++) {
    const i = Math.pow(1 - j / (M - 1), 1.4) * 1.25;
    c.copy(C_DEEP).lerp(C_BLUE, sstep(0, 0.42, i)).lerp(C_WHITE, sstep(0.55, 1.25, i)).multiplyScalar(i);
    col[j * 3] = c.r; col[j * 3 + 1] = c.g; col[j * 3 + 2] = c.b;
  }
  g.setColors(col);
  const m = new LineMaterial({ linewidth: MOBILE ? 1.8 : 2.4 + Math.random() * 1.2, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
  const l = new Line2(g, m); l.frustumCulled = false; inner.add(l);
  heroes.push({ g, m, off: Math.random(), sp: 0.35 + Math.random() * 0.35 });
}

// hotspots travelling along the hero strands
const hotPos = new Float32Array(H * 2 * 3), hotA = new Float32Array(H * 2);
const hotGeo = new THREE.BufferGeometry();
hotGeo.setAttribute('position', new THREE.BufferAttribute(hotPos, 3).setUsage(THREE.DynamicDrawUsage));
hotGeo.setAttribute('a', new THREE.BufferAttribute(hotA, 1).setUsage(THREE.DynamicDrawUsage));
const hotMat = new THREE.ShaderMaterial({
  uniforms: { uPR: { value: renderer.getPixelRatio() }, uGain: U.uGain, uBlue: U.uBlue, uWhite: U.uWhite },
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute float a; uniform float uPR; varying float vA;
    void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vA = a; gl_PointSize = (10.0 + 14.0 * a) * uPR * (6.0 / -mv.z); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform vec3 uBlue, uWhite; uniform float uGain; varying float vA;
    void main(){ float d = length(gl_PointCoord - 0.5); float a = exp(-d * d * 26.0);
      vec3 c = mix(uBlue, uWhite, exp(-d * d * 90.0)); gl_FragColor = vec4(c * a * vA * uGain * 1.6, 1.0); }`,
});
const hot = new THREE.Points(hotGeo, hotMat); hot.frustumCulled = false; inner.add(hot);

// glass shell with a thin glowing rim
const glassMat = new THREE.ShaderMaterial({
  uniforms: { uGain: U.uGain, uBlue: U.uBlue, uWhite: U.uWhite, uDeep: U.uDeep },
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `varying vec3 vN, vV; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform vec3 uBlue, uWhite, uDeep; uniform float uGain; varying vec3 vN, vV;
    void main(){ float f = 1.0 - max(dot(vN, vV), 0.0);
      float rim = pow(f, 3.5), edge = pow(f, 14.0);
      float spec = pow(max(dot(reflect(-vV, vN), normalize(vec3(-0.45, 0.65, 0.6))), 0.0), 60.0);
      vec3 c = uBlue * rim * 0.16 + uWhite * (edge * 0.35 + spec * 0.08);
      gl_FragColor = vec4(c * min(uGain, 1.2), 1.0); }`,
});
orb.add(new THREE.Mesh(new THREE.SphereGeometry(1.05, 96, 64), glassMat));

// faint inner haze
function glowTex(stops) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const x = cv.getContext('2d'), gr = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [o, c] of stops) gr.addColorStop(o, c);
  x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const haze = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex([[0, 'rgba(120,190,255,0.5)'], [0.35, 'rgba(40,110,230,0.18)'], [1, 'rgba(0,0,0,0)']]), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, opacity: 0 }));
haze.scale.setScalar(3.1); orb.add(haze);

// soft blue light pool on the floor
const poolMat = new THREE.ShaderMaterial({
  uniforms: { uI: { value: 0 }, uBlue: U.uBlue },
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform float uI; uniform vec3 uBlue; varying vec2 vUv;
    void main(){ float d = length(vUv - 0.5) * 2.0; float a = exp(-d * d * 5.0) * 0.8 + exp(-d * d * 30.0) * 0.6; gl_FragColor = vec4(uBlue * a * uI, 1.0); }`,
});
const pool = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), poolMat);
pool.rotation.x = -Math.PI / 2; pool.position.y = -1.75; scene.add(pool);

// ---------- post ----------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.9, 0.55, 0.08);
composer.addPass(bloom);
composer.addPass(new OutputPass());

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); composer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  const pr = renderer.getPixelRatio();
  bgMat.uniforms.uRes.value.set(w * pr, h * pr);
  for (const hr of heroes) hr.m.resolution.set(w, h);
  if (REDUCE) render(0);
}
addEventListener('resize', resize);

// ---------- input ----------
const mouse = { x: 0, y: 0, has: false }, ray = new THREE.Raycaster(), tmpV = new THREE.Vector3(), center = new THREE.Vector3();
const mLocal = new THREE.Vector3(); let mW = 0;
addEventListener('pointermove', (e) => { mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = -(e.clientY / innerHeight) * 2 + 1; mouse.has = true; });
addEventListener('pointerleave', () => { mouse.has = false; });
function updateMouse() {
  if (!mouse.has) { mW = lerp(mW, 0, 0.08); return; }
  ray.setFromCamera(mouse, camera);
  // closest point on the sphere surface to the cursor ray
  const toC = tmpV.copy(center).sub(ray.ray.origin), t = toC.dot(ray.ray.direction);
  const closest = ray.ray.at(t, new THREE.Vector3()), dist = closest.distanceTo(center);
  const hit = dist < 1 ? ray.ray.at(t - Math.sqrt(1 - dist * dist), new THREE.Vector3()) : closest.sub(center).normalize().add(center);
  mLocal.copy(inner.worldToLocal(hit));
  mW = lerp(mW, Math.max(0, Math.min(1, 1.5 - dist)), 0.12);
}

// ---------- flash + burst ----------
const flash = document.getElementById('flash');
let imp = 0, bloomKick = 0;
function burst(s) {
  if (REDUCE) return;
  imp = Math.max(imp, 3.2 * s); bloomKick = Math.max(bloomKick, 2.4 * s);
  const p = center.clone().project(camera);
  flash.style.setProperty('--fx', `${(p.x * 0.5 + 0.5) * 100}%`);
  flash.style.setProperty('--fy', `${(-p.y * 0.5 + 0.5) * 100}%`);
  flash.animate([{ opacity: Math.min(0.95, s) }, { opacity: 0 }], { duration: 600 + 1400 * s, easing: 'cubic-bezier(.2,.7,.2,1)' });
}
document.querySelectorAll('.btn.primary').forEach((b) => b.addEventListener('click', () => burst(0.4)));

// section reveals; entering a new section fires a small burst
let ready = false;
const io = new IntersectionObserver((es) => {
  for (const e of es) if (e.isIntersecting && !e.target.classList.contains('in')) {
    e.target.classList.add('in');
    if (ready && e.target.tagName === 'SECTION' && !e.target.classList.contains('hero')) burst(0.3);
  }
}, { threshold: 0.25 });
document.querySelectorAll('.reveal, .reveal-line').forEach((el) => io.observe(el));

// ---------- simulation ----------
let simT = 0;
function step(gather) {
  simT += STEP;
  const decay = Math.exp(-STEP * 2.1); imp *= decay;
  const contain = Math.max(0, 1 - imp);
  for (let s = 0; s < N; s++) {
    const o = s * 3; let x = P[o], y = P[o + 1], z = P[o + 2];
    const r = Math.hypot(x, y, z) || 1e-4, nx = x / r, ny = y / r, nz = z / r;
    const c = curl(x * 1.15, y * 1.15, z * 1.15 + simT * 0.07);
    // keep the flow mostly along the shell so strands wrap round in S-shaped currents
    const dn = c[0] * nx + c[1] * ny + c[2] * nz;
    let fx = (c[0] - nx * dn * 0.85) * 0.24, fy = (c[1] - ny * dn * 0.85) * 0.24, fz = (c[2] - nz * dn * 0.85) * 0.24;
    let radial = (home[s] - r) * (gather ? 1.1 : 1.6) * (r > home[s] ? contain + 0.15 : 1);
    radial = Math.max(-3.5, Math.min(1.5, radial)) + imp * (0.6 + 0.4 * Math.sin(s * 12.9898));
    fx += nx * radial; fy += ny * radial; fz += nz * radial;
    if (r > 1.0 && imp < 0.4) { const k = (r - 1.0) * 3; fx -= nx * k; fy -= ny * k; fz -= nz * k; }
    // cursor attraction
    let tb = 1;
    if (mW > 0.01) {
      const dx = mLocal.x - x, dy = mLocal.y - y, dz = mLocal.z - z, d = Math.hypot(dx, dy, dz);
      if (d < 0.75) { const w = (1 - d / 0.75) * mW; fx += dx * 1.4 * w; fy += dy * 1.4 * w; fz += dz * 1.4 * w; tb = 1 + 2.2 * w; }
    }
    boost[s] += (tb - boost[s]) * 0.08;
    const blend = gather ? 0.05 : 0.055;
    V[o] += (fx - V[o]) * blend; V[o + 1] += (fy - V[o + 1]) * blend; V[o + 2] += (fz - V[o + 2]) * blend;
    x += V[o] * STEP; y += V[o + 1] * STEP; z += V[o + 2] * STEP;
    P[o] = x; P[o + 1] = y; P[o + 2] = z;
    const b0 = s * M * 3;
    pos.copyWithin(b0 + 3, b0, b0 + (M - 1) * 3);
    pos[b0] = x; pos[b0 + 1] = y; pos[b0 + 2] = z;
    if (Math.abs(boost[s] - written[s]) > 0.03) { written[s] = boost[s]; bAttr.fill(base[s] * boost[s], s * M, (s + 1) * M); lineGeo.attributes.b.needsUpdate = true; }
  }
  lineGeo.attributes.position.needsUpdate = true;
}

function syncHeroes(T) {
  for (let h = 0; h < H; h++) {
    const hr = heroes[h], arr = hr.g.attributes.instanceStart.data.array, b0 = h * M * 3;
    for (let j = 0; j < M - 1; j++) {
      const a = b0 + j * 3, o = j * 6;
      arr[o] = pos[a]; arr[o + 1] = pos[a + 1]; arr[o + 2] = pos[a + 2];
      arr[o + 3] = pos[a + 3]; arr[o + 4] = pos[a + 4]; arr[o + 5] = pos[a + 5];
    }
    hr.g.attributes.instanceStart.data.needsUpdate = true;
    hr.m.opacity = Math.min(1.4, U.uGain.value) * (0.75 + 0.35 * (boost[h] - 1) + 0.25);
    for (let q = 0; q < 2; q++) {
      const s = ((T * hr.sp + hr.off + q * 0.5) % 1), f = (1 - s) * (M - 1) * 0.85, j = Math.floor(f), w = f - j, a = b0 + j * 3, k = (h * 2 + q) * 3;
      hotPos[k] = lerp(pos[a], pos[a + 3], w); hotPos[k + 1] = lerp(pos[a + 1], pos[a + 4], w); hotPos[k + 2] = lerp(pos[a + 2], pos[a + 5], w);
      hotA[h * 2 + q] = Math.sin(s * Math.PI) * (0.6 + 0.4 * boost[h]);
    }
  }
  hotGeo.attributes.position.needsUpdate = true; hotGeo.attributes.a.needsUpdate = true;
}

// ---------- frame ----------
const scrollState = { camZ: 6.4, x: 0, lift: MOBILE ? 0 : 1 };
function scrollTargets() {
  const max = Math.max(1, document.documentElement.scrollHeight - innerHeight), p = scrollY / max;
  const push = sstep(0, 0.45, p) * (1 - sstep(0.8, 1, p));
  const side = MOBILE ? 0 : sstep(0.12, 0.4, p) * (1 - sstep(0.78, 1, p));
  return { camZ: 6.4 - 2.6 * push + 0.7 * (1 - sstep(0, 0.12, p)), x: 1.75 * side, lift: MOBILE ? 0 : 1 - sstep(0, 0.12, p) };
}

let start = performance.now(), last = start, acc = 0, flashed = REDUCE;
function render(dt) {
  const T = (performance.now() - start) / 1000;
  const tg = scrollTargets();
  const k = REDUCE ? 1 : Math.min(1, dt * 2.2);
  scrollState.camZ = lerp(scrollState.camZ, tg.camZ, k); scrollState.x = lerp(scrollState.x, tg.x, k); scrollState.lift = lerp(scrollState.lift, tg.lift, k);
  camera.position.z = scrollState.camZ;
  camera.lookAt(scrollState.x * 0.35, -0.78 * scrollState.lift, 0); // hero: orb sits above the headline
  orb.position.x = scrollState.x;
  orb.position.y = REDUCE ? 0 : Math.sin(T * 0.7) * 0.12;
  if (!REDUCE) {
    orb.rotation.x = lerp(orb.rotation.x, mouse.has ? -mouse.y * 0.22 : 0, 0.04);
    orb.rotation.y = lerp(orb.rotation.y, mouse.has ? mouse.x * 0.3 : 0, 0.04);
    inner.rotation.y += dt * 0.07; inner.rotation.z = Math.sin(T * 0.05) * 0.25;
  }
  orb.updateMatrixWorld(); orb.getWorldPosition(center); U.uCenter.value.copy(center);
  pool.position.x = orb.position.x;
  poolMat.uniforms.uI.value = Math.min(1.3, U.uGain.value) * (0.16 - orb.position.y * 0.35);
  haze.material.opacity = Math.min(1, U.uGain.value) * 0.12;
  bloom.strength = 0.85 + bloomKick;
  const p = center.clone().project(camera);
  bgMat.uniforms.uC.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5);
  if (!REDUCE) syncHeroes(T);
  composer.render();
}

function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const T = (now - start) / 1000;
  // intro: gather -> build -> flash + burst -> settle
  if (T < 3.4) U.uGain.value = sstep(0, 2.4, T) * (1 + 0.9 * sstep(2.1, 3.4, T));
  else {
    if (!flashed) { flashed = true; burst(1); setTimeout(() => { ready = true; }, 1500); }
    U.uGain.value = 1 + 0.9 * Math.exp(-(T - 3.4) * 1.6);
  }
  bloomKick *= Math.exp(-dt * 2.4);
  updateMouse();
  acc += dt; let n = 0;
  while (acc >= STEP && n < 4) { step(T < 3.4); acc -= STEP; n++; }
  if (n === 4) acc = 0;
  render(dt);
  requestAnimationFrame(loop);
}

if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
scrollTo(0, 0);
resize();
if (REDUCE) {
  // static glowing orb: settle the flow once, then draw only on resize / scroll
  for (let i = 0; i < 260; i++) step(false);
  syncHeroes(0); for (const hr of heroes) hr.m.opacity = 1; hotA.fill(0.6); hotGeo.attributes.a.needsUpdate = true;
  render(0); ready = true;
  addEventListener('scroll', () => render(0), { passive: true });
} else requestAnimationFrame(loop);
