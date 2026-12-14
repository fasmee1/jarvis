// Shapes are signed-distance functions evaluated in world units, so stroke
// widths stay crisp at any resolution.
//  0 rect  1 frame  2 dot  3 triangle  4 capsule  5 bracket  6 bokeh
//  7 data cell  8 cross  9 pill (glowing needle)  10 soft rect
uniform float uTime;
uniform float uStill;
uniform float uWorldPerPx;
uniform float uStroke;
uniform float uAlert;
uniform float uActivity;
uniform float uOpacity;
uniform float uGain;
uniform float uHalo;

varying vec2 vUv;
varying vec2 vSize;
varying vec3 vColor;
varying vec4 vParams;
varying float vBuild;

float hash(float n) { return fract(sin(n * 78.233) * 43758.5453); }
float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
float sdRound(vec2 p, vec2 b, float r) { return sdBox(p, b - r) - r; }

void main() {
  float shape = vParams.x;
  float seed = vParams.y;
  float mode = vParams.z;
  float intensity = vParams.w;

  vec2 hs = vSize * 0.5;
  vec2 p = (vUv - 0.5) * vSize;
  float aa = max(fwidth(p.x), fwidth(p.y)) * 0.8;
  float t = max(uStroke, uWorldPerPx * 1.1);
  float d = 1.0;
  float m = 0.0;

  if (shape < 0.5) {                       // rect
    d = sdBox(p, hs - aa);
  } else if (shape < 1.5) {                // frame
    d = abs(sdBox(p, hs - t * 0.5 - aa)) - t * 0.5;
  } else if (shape < 2.5) {                // dot
    d = length(p) - min(hs.x, hs.y) + aa;
  } else if (shape < 3.5) {                // triangle pointing +x
    float k = hs.y / (2.0 * hs.x);
    float d1 = -hs.x - p.x;
    float d2 = (abs(p.y) - k * (hs.x - p.x)) / sqrt(1.0 + k * k);
    d = max(d1, d2) + aa;
  } else if (shape < 4.5) {                // capsule outline with inner bar
    float rr = min(hs.x, hs.y) * 0.85;
    float o = abs(sdRound(p, hs - t * 0.5 - aa, rr)) - t * 0.5;
    float bar = sdBox(p, vec2(hs.x * 0.35, t * 0.5));
    d = min(o, bar);
  } else if (shape < 5.5) {                // corner bracket (corner at top-left)
    float h1 = sdBox(p - vec2(0.0, hs.y - t * 0.5), vec2(hs.x, t * 0.5));
    float v1 = sdBox(p - vec2(-hs.x + t * 0.5, 0.0), vec2(t * 0.5, hs.y));
    d = min(h1, v1);
  } else if (shape < 6.5) {                // bokeh
    float rr = min(hs.x, hs.y);
    float q = length(p / hs);
    m = exp(-q * q * 3.2) * 0.75 + (1.0 - smoothstep(0.55, 0.95, q)) * 0.35;
    m *= uHalo;
  } else if (shape < 7.5) {                // data cell: frame + live fill level
    float fr = abs(sdBox(p, hs - t * 0.5 - aa)) - t * 0.5;
    float level = hash(seed * 3.1 + floor(uTime * (0.8 + uActivity * 2.0) + seed * 5.0));
    float fill = sdBox(p - vec2(0.0, -hs.y + hs.y * level), vec2(hs.x - t * 2.0, hs.y * level - t * 1.5));
    d = min(fr, fill);
  } else if (shape < 8.5) {                // cross
    d = min(sdBox(p, vec2(hs.x, t * 0.5)), sdBox(p, vec2(t * 0.5, hs.y)));
  } else if (shape < 9.5) {                // glowing pill / needle
    float rr = min(hs.x, hs.y);
    float dd = sdRound(p, hs * 0.75, rr * 0.75);
    m = (1.0 - smoothstep(-aa, aa, dd)) + exp(-max(dd, 0.0) / (rr * 0.6)) * 0.6 * uHalo;
  } else {                                 // soft (defocused) rect
    float rr = min(hs.x, hs.y) * 0.35;
    float dd = sdRound(p, hs * 0.8, rr);
    float blur = mix(aa, min(hs.x, hs.y) * 0.35, uHalo);
    m = 1.0 - smoothstep(-blur, blur, dd);
  }

  if (shape < 5.5 || (shape > 6.5 && shape < 8.5)) {
    m = 1.0 - smoothstep(-aa, aa, d);
  }

  // Blink behaviour.
  float b = 1.0;
  float rate = 0.25 + hash(seed) * 1.1;
  rate *= 1.0 + uActivity * 1.5;
  if (mode > 0.5 && mode < 1.5) {          // asynchronous blink
    float f = fract(uTime * rate + seed * 7.0);
    b = 0.18 + 0.82 * smoothstep(0.0, 0.04, f) * (1.0 - smoothstep(0.5, 0.56, f));
  } else if (mode > 1.5 && mode < 2.5) {   // data update
    b = hash(seed * 5.3 + floor(uTime * rate * 2.0 + seed)) > 0.38 ? 1.0 : 0.12;
  } else if (mode > 2.5) {                 // pulse
    b = 0.6 + 0.4 * sin(uTime * (1.2 + rate) + seed * 20.0);
  }

  b = mix(b, mode > 0.5 ? 0.8 : 1.0, uStill); // held still: blinkers glow steadily

  float isRed = step(vColor.g * 3.0 + 0.02, vColor.r);
  float alertFlash = step(0.5, fract(uTime * 2.2 + seed * 0.15));
  b *= mix(1.0, (1.0 + 1.6 * alertFlash), uAlert * isRed);
  b *= 1.0 - uAlert * 0.45 * (1.0 - isRed);

  float popFlash = 1.0 + vBuild * (1.0 - vBuild) * 6.0; // bright as it snaps in
  float a = m * uOpacity * step(0.001, vBuild) * min(uGain, 1.0);
  gl_FragColor = vec4(vColor * intensity * b * popFlash * max(uGain, 1.0), a);
}
