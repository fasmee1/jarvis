// Instanced digital indicators: one draw call for hundreds of nodes, bars,
// brackets, capsules, dots and bokeh blobs. Negative scale = mirrored copy.
uniform float uTime;
uniform float uRevealR;

attribute vec3 iPos;
attribute vec2 iScale;
attribute float iRot;
attribute vec3 iColor;
attribute vec4 iParams; // shape, seed, blink mode, intensity

varying vec2 vUv;
varying vec2 vSize;
varying vec3 vColor;
varying vec4 vParams;
varying float vBuild;

void main() {
  vUv = uv;
  vSize = abs(iScale);
  vColor = iColor;
  vParams = iParams;

  // boot intro: pop in (with overshoot) once the construction front passes
  float k = clamp((uRevealR - length(iPos.xy)) / 0.45, 0.0, 1.0);
  float km = k - 1.0;
  float pop = k >= 1.0 ? 1.0 : max(0.0, 1.0 + 2.70158 * km * km * km + 1.70158 * km * km);
  vBuild = k;

  vec2 local = (uv - 0.5) * iScale * pop;
  float c = cos(iRot);
  float s = sin(iRot);
  local = vec2(c * local.x - s * local.y, s * local.x + c * local.y);

  vec3 p = iPos + vec3(local, 0.0);
  // bokeh blobs drift very slowly
  float isBokeh = step(5.5, iParams.x) * step(iParams.x, 6.5);
  p.xy += isBokeh * vec2(sin(uTime * 0.13 + iParams.y * 6.0), cos(uTime * 0.11 + iParams.y * 4.0)) * 0.035;

  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
