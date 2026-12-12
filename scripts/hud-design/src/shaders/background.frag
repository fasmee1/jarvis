// Atmospheric backdrop: near-black base, navy/teal haze around the core,
// drifting volumetric fog and a very faint procedural circuit-board texture.
uniform float uTime;
uniform vec3 uBg;
uniform vec3 uNavy;
uniform vec3 uTeal;
uniform vec3 uRed;
uniform float uAlert;
uniform float uGain;

varying vec2 vPos;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}

void main() {
  vec2 p = vPos;
  float r = length(p * vec2(0.75, 1.0));

  vec3 col = uBg;
  col = mix(col, uNavy, exp(-r * r * 0.05) * 0.9);
  col += uTeal * exp(-r * r * 0.35) * 0.25;

  // drifting haze (brighter toward the top-right / left edges like the blueprint)
  float fog = fbm(p * 0.28 + vec2(uTime * 0.012, -uTime * 0.008));
  float hazeMask = smoothstep(0.2, 1.0, exp(-length(p - vec2(9.0, 4.0)) * 0.18) + exp(-length(p - vec2(-10.0, 0.5)) * 0.22));
  col += uTeal * fog * (0.08 + hazeMask * 0.6);

  // faint board texture: random short traces snapped to a grid
  vec2 g = p * 3.2;
  vec2 cell = floor(g);
  vec2 f = fract(g);
  float h = hash(cell);
  float trace = 0.0;
  if (h > 0.55) {
    float horiz = step(0.5, fract(h * 13.0));
    float w = 0.035;
    trace = horiz > 0.5 ? (1.0 - smoothstep(w, w * 1.8, abs(f.y - 0.5))) * step(0.15, f.x) * step(f.x, 0.85)
                        : (1.0 - smoothstep(w, w * 1.8, abs(f.x - 0.5))) * step(0.15, f.y) * step(f.y, 0.85);
  }
  col += uTeal * trace * 0.12 * smoothstep(0.8, 3.0, r);

  col = mix(col, col + uRed * 0.02, uAlert * exp(-r * 0.4));
  gl_FragColor = vec4(col * uGain, 1.0);
}
