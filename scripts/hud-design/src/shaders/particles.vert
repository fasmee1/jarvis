// Atmospheric particles: depth-layered drift, wrap-around, twinkle and an
// "attract" mode (THINKING) that streams data particles into the core.
uniform float uDriftTime;
uniform float uTime;
uniform float uProjScale;
uniform float uAttract;
uniform float uAttractShare; // part of the particles that stream in
uniform vec2 uHalf;

attribute float aSize;
attribute vec3 aColor;
attribute vec4 aParams; // seed, speed, shape, twinkle

varying vec3 vColor;
varying float vAlpha;
varying float vShape;

void main() {
  float seed = aParams.x;
  float spd = aParams.y;
  float t = uDriftTime;
  vec3 p = position;

  p.x += sin(t * 0.21 * spd + seed * 40.0) * 0.12 + t * 0.06 * spd * (fract(seed * 7.0) - 0.5);
  p.y += cos(t * 0.17 * spd + seed * 23.0) * 0.1 + t * 0.035 * spd * (fract(seed * 13.0) - 0.3);
  p.x = mod(p.x + uHalf.x, 2.0 * uHalf.x) - uHalf.x;
  p.y = mod(p.y + uHalf.y, 2.0 * uHalf.y) - uHalf.y;

  float k = fract(seed * 3.17 + uTime * (0.16 + 0.14 * fract(seed * 11.0)));
  vec3 target = vec3(p.xy * 0.06, p.z * 0.5 + 0.4);
  float attract = uAttract * step(fract(seed * 5.31), uAttractShare);
  vec3 pa = mix(p, target, k * k);
  p = mix(p, pa, attract);
  float fade = mix(1.0, sin(k * 3.14159), attract);

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(1.0, aSize * uProjScale / -mv.z);

  float tw = 0.55 + 0.45 * sin(uTime * (0.6 + aParams.w * 3.0) + seed * 60.0);
  vAlpha = tw * fade;
  vColor = aColor;
  vShape = aParams.z;
}
