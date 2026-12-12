// Circular waveform indicator (LISTENING / SPEAKING).
// Spectrum is a 64×1 DataTexture, mirrored left/right so the ring stays symmetric.
uniform sampler2D uSpectrum;
uniform float uBase;
uniform float uAmp;
uniform float uOpacity;
uniform float uTime;
uniform vec3 uColor;
uniform vec3 uWhite;

varying vec2 vPos;

const float TAU = 6.28318530718;

void main() {
  float r = length(vPos);
  float an = atan(vPos.y, vPos.x) / TAU + 0.5;
  float u = abs(fract(an + 0.25) * 2.0 - 1.0);
  float bins = 64.0;
  float bin = (floor(u * bins) + 0.5) / bins;
  float v = texture2D(uSpectrum, vec2(bin, 0.5)).r;
  float vs = texture2D(uSpectrum, vec2(u, 0.5)).r;

  float px = max(fwidth(r), 1e-5);
  float outer = uBase + vs * uAmp;
  float inner = uBase - vs * uAmp * 0.35;
  float lineO = exp(-pow((r - outer) / (px * 1.4), 2.0));
  float lineI = exp(-pow((r - inner) / (px * 1.2), 2.0)) * 0.5;

  // radial bars between base and amplitude
  float barT = v * uAmp;
  float inBar = step(uBase, r) * step(r, uBase + barT);
  float barMask = step(fract(u * bins), 0.55);
  float bars = inBar * barMask * 0.35;

  float baseLine = exp(-pow((r - uBase) / (px * 0.9), 2.0)) * 0.35;

  float I = lineO * 1.4 + lineI + bars + baseLine;
  vec3 col = mix(uColor, uWhite, clamp(lineO * 0.5, 0.0, 1.0));
  gl_FragColor = vec4(col * I, clamp(I, 0.0, 1.0) * uOpacity);
}
