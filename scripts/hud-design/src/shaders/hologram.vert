// Shared vertex stage for procedural annulus layers (rings, ticks, sweeps,
// waveform, inner disc). Passes local XY so the fragment stage can work in
// polar coordinates without any texture.
varying vec2 vPos;

void main() {
  vPos = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
