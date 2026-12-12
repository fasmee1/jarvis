// Energy ring — vertex stage (local polar coordinates for the fragment stage).
varying vec2 vPos;

void main() {
  vPos = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
