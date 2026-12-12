// Final grade: subtle radial chromatic aberration, vignette, fine grain and
// faint scanlines. Runs in linear space before OutputPass (sRGB conversion).
uniform sampler2D tDiffuse;
uniform float uTime;
uniform float uChroma;
uniform float uVignette;
uniform float uGrain;
uniform float uExposure;
uniform vec2 uRes;

varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  vec2 c = vUv - 0.5;
  float d = length(c);
  vec2 off = c * uChroma * d;
  vec3 col;
  col.r = texture2D(tDiffuse, vUv + off).r;
  col.g = texture2D(tDiffuse, vUv).g;
  col.b = texture2D(tDiffuse, vUv - off).b;

  col *= uExposure;
  col *= 1.0 - uVignette * smoothstep(0.3, 0.85, d);
  col *= 0.985 + 0.015 * sin(vUv.y * uRes.y * 1.5708);
  float n = hash(vUv * uRes + fract(uTime * 13.0) * 100.0) - 0.5;
  col += n * uGrain * col; // multiplicative: never lifts the blacks
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
