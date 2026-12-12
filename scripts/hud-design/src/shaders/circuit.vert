// Circuit ribbon — vertex stage.
// Expands a centre-line vertex along its miter vector; clamps the width to a
// minimum of ~1.2 device pixels so hairline circuitry never disappears, and
// compensates brightness (vCoverage) when it had to widen.
uniform float uWorldPerPx;

attribute vec2 aOffset;
attribute float aSide;
attribute float aHalfW;
attribute float aDist;
attribute vec3 aColor;
attribute vec4 aParams; // intensity, seed, speed, signal

varying float vSide;
varying float vDist;
varying float vCoverage;
varying vec3 vColor;
varying vec4 vParams;
varying vec2 vWorld;

void main() {
  float minHw = uWorldPerPx * 0.6;
  float s = max(1.0, minHw / max(aHalfW, 1e-5));
  vec3 p = position;
  p.xy += aOffset * aSide * s;

  vSide = aSide;
  vDist = aDist;
  vCoverage = 1.0 / s;
  vColor = aColor;
  vParams = aParams;

  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorld = wp.xy;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
