// Layer 3 — the luminous cyan energy ring.
// Thick band with a white-cyan hot core, bright inner/outer rims, fine
// striations, angular brightness variation (top-left / bottom-right hot spots
// like the blueprint), travelling light packets and an audio-driven pulse.
uniform float uR;
uniform float uHW;
uniform float uGlow;
uniform float uIntensity;
uniform float uFlowTime;
uniform float uTime;
uniform float uPulseTime;
uniform float uAudio;
uniform float uAlert;
uniform float uBoost;
uniform vec3 uCyan;
uniform vec3 uBright;
uniform vec3 uWhite;
uniform vec3 uRed;
uniform float uGain;
uniform float uHalo;
uniform float uReveal;

varying vec2 vPos;

const float TAU = 6.28318530718;

// Boot-intro reveal: 0..1 clockwise from 12 o'clock. Returns mask (x) and head glow (y).
vec2 revealMask(float turn, float reveal) {
  if (reveal >= 1.0) return vec2(1.0, 0.0);
  float rel = fract(0.75 - turn);             // 0 at the top, increasing clockwise
  float m = 1.0 - smoothstep(reveal - 0.006, reveal, rel);
  float head = exp(-max(reveal - rel, 0.0) * 35.0) * m;
  return vec2(m, head);
}

void main() {
  float r = length(vPos);
  float a = atan(vPos.y, vPos.x);
  float an = a / TAU + 0.5;

  float R = uR * (1.0 + uAudio * 0.03);
  float hw = uHW * (1.0 + uAudio * 0.25);
  float d = r - R;
  float px = max(fwidth(r), 1e-5);

  float band = 1.0 - smoothstep(hw - px, hw + px, abs(d));
  float core = exp(-pow(d / (hw * 0.5), 2.0));
  float rimIn = exp(-pow((d + hw * 0.78) / (hw * 0.16 + px), 2.0));
  float rimOut = exp(-pow((d - hw * 0.78) / (hw * 0.16 + px), 2.0));
  float halo = exp(-abs(d) / uGlow) * 0.16 * uHalo;

  float ang = 0.7 + 0.3 * cos(2.0 * (a - 2.35));
  float stri = 0.86 + 0.14 * sin(an * TAU * 96.0 + sin(an * TAU * 5.0) * 2.0);

  float h = 0.0;
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float f = fract(an + fk / 3.0 - uFlowTime * (0.045 + fk * 0.012));
    h += exp(-(1.0 - f) * 16.0) * (0.55 + 0.25 * fk);
  }
  float f2 = fract(-an + uFlowTime * 0.03);
  h += 0.45 * exp(-(1.0 - f2) * 24.0);

  float pulse = 0.92 + 0.08 * sin(uPulseTime * 1.7) + uAudio * 0.9 + uBoost * 0.35;

  vec3 col = mix(uCyan, uBright, core * 0.75);
  col = mix(col, uWhite, clamp(core * h * 0.8 + rimIn * 0.3, 0.0, 1.0));
  col = mix(col, uRed, uAlert * 0.96);

  float I = uIntensity * pulse * (band * (0.42 + 0.85 * core + 0.55 * rimIn + 0.35 * rimOut) * ang * stri + halo)
          + band * h * 1.3;
  I *= 1.0 - uAlert * 0.3;
  vec2 rv = revealMask(an, uReveal);
  I += (band + halo * 3.0) * rv.y * 4.0;
  col = mix(col, uWhite, clamp(rv.y, 0.0, 1.0));
  float alpha = clamp(max(band, halo * 5.0), 0.0, 1.0) * rv.x * min(uGain, 1.0);
  gl_FragColor = vec4(col * I * max(uGain, 1.0), alpha);
}
