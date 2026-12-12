// Signal heads / node flashes: positions and alpha are written by SignalManager.
uniform float uProjScale;

attribute float aSize;
attribute vec3 aColor;
attribute float aAlpha;

varying vec3 vColor;
varying float vAlpha;

void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aAlpha > 0.0 ? max(1.0, aSize * uProjScale / -mv.z) : 0.0;
  vColor = aColor;
  vAlpha = aAlpha;
}
