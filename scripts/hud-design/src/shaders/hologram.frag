// Procedural holographic ring.
// One shader drives every mechanical / calibration / scanning ring:
//   - radial band with pixel-accurate AA (never thinner than ~1px)
//   - N angular segments (dashes or precision ticks) with per-segment variance
//   - optional arc mask (clusters of ticks / broken circles)
//   - travelling light packets around the circumference
//   - radar sweep trail
uniform vec3 uColor;
uniform vec3 uColor2;
uniform float uInner;
uniform float uOuter;
uniform float uIntensity;
uniform float uOpacity;
uniform float uFlowTime;
uniform float uTime;
uniform float uSegments;
uniform float uDuty;
uniform float uSegVar;
uniform float uSegFlicker;
// dashes hidden where the orbiting markers sit (uHideCount markers evenly spaced)
uniform float uHide;
uniform float uHideAngle;
uniform float uHideCount;
uniform float uArcs;
uniform float uArcDuty;
uniform float uArcPhase;
uniform float uProfile;
uniform float uTravel;
uniform float uTravelSpeed;
uniform float uTravelCount;
uniform float uTravelLen;
uniform float uSweep;
uniform float uSweepAngle;
uniform float uSweepLen;
uniform float uAlert;
uniform float uAlertMix;
uniform vec3 uRed;
uniform float uGain;
uniform float uReveal;
// voice (uMode 0 = none, 1 = loudness fill, 2 = fine ticks); uTurn is the ring's own rotation
uniform float uMode;
uniform float uTalk;
uniform float uVoice;
uniform float uTurn;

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
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }

void main() {
  float r = length(vPos);
  float an = atan(vPos.y, vPos.x) / TAU + 0.5;

  float mid = 0.5 * (uInner + uOuter);
  float hw = 0.5 * (uOuter - uInner);

  // where this whole dash sits on screen: 0 at the top, growing counter-clockwise
  float fromTop = 0.0;
  if (uMode > 0.5) {
    float centre = ((floor(an * uSegments) + uDuty * 0.5) / uSegments - 0.5) * TAU + uTurn;
    fromTop = fract(centre / TAU - 0.25);
  }
  float px = max(fwidth(r), 1e-5);
  float hwE = max(hw, px * 0.6);
  float dr = abs(r - mid);
  float radial = 1.0 - smoothstep(hwE - px * 0.75, hwE + px * 0.75, dr);
  radial *= hw / hwE;
  float prof = mix(1.0, exp(-(dr * dr) / (hwE * hwE) * 2.2), uProfile);

  // Angular AA from radial derivative (avoids the atan seam discontinuity).
  float aTurn = px / max(r, 1e-4) / TAU;

  float seg = 1.0;
  float revealTurn = an;
  if (uSegments > 0.5) {
    float s = an * uSegments;
    float id = floor(s);
    float f = fract(s);
    revealTurn = (id + uDuty * 0.5) / uSegments; // whole dashes / ticks pop in
    float aa = max(aTurn * uSegments, 1e-4);
    float duty = max(uDuty, aa);
    seg = smoothstep(0.0, aa, f) * (1.0 - smoothstep(duty - aa, duty, f));
    seg *= uDuty / duty;
    if (uHide > 0.0) {
      // angle of this dash's centre (same convention as `an`)
      float centre = ((id + uDuty * 0.5) / uSegments - 0.5) * TAU;
      float spacing = TAU / uHideCount;
      float d = abs(mod(centre - uHideAngle + spacing * 0.5, spacing) - spacing * 0.5);
      float segAng = TAU / uSegments;
      seg *= mix(1.0, smoothstep(segAng * 0.3, segAng * 0.62, d), uHide);
    }
    seg *= mix(1.0, 0.3 + 1.4 * hash(id + 3.7), uSegVar);
    if (uSegFlicker > 0.0) {
      float fl = step(0.9, hash(id * 1.37 + floor(uTime * 2.5 + hash(id) * 9.0)));
      seg *= 1.0 + fl * uSegFlicker;
    }
  }

  float arc = 1.0;
  if (uArcs > 0.5) {
    float f = fract(an * uArcs + uArcPhase);
    float aa = max(aTurn * uArcs, 1e-4);
    arc = smoothstep(0.0, aa, f) * (1.0 - smoothstep(uArcDuty - aa, uArcDuty, f));
  }

  float travel = 0.0;
  if (uTravel > 0.0) {
    float f = fract(an * uTravelCount - uFlowTime * uTravelSpeed);
    travel = uTravel * exp(-(1.0 - f) * uTravelLen);
  }

  float sweep = 0.0;
  if (uSweep > 0.0) {
    float head = fract(uSweepAngle / TAU + 0.5);
    float behind = fract(head - an);
    sweep = uSweep * exp(-behind * uSweepLen);
  }

  vec3 col = mix(uColor, uColor2, clamp(travel * 0.8 + sweep * 0.4, 0.0, 1.0));
  // alert: cyan structures dim (mixing cyan→red would read as grey)
  col *= 1.0 - uAlert * (0.35 + uAlertMix * 0.5);
  float I = uIntensity * prof + travel * 1.8 + sweep;

  if (uMode > 0.5 && uMode < 1.5) {
    // blocks light one after another from the top, as far as the voice is loud
    float lit = clamp(min(1.0, uVoice * 1.4) * uSegments - floor(fromTop * uSegments), 0.0, 1.0);
    I = mix(I, I * 0.45 + lit * 1.6, uTalk);
    col = mix(col, uColor2, lit * uTalk * 0.35);
  } else if (uMode > 1.5) {
    // the fine ticks light up from the top, in step with the block ring
    float lit = clamp(min(1.0, uVoice * 1.4) * uSegments - floor(fromTop * uSegments), 0.0, 1.0);
    I = mix(I, I * 0.6 + lit * 2.6, uTalk);
    col = mix(col, vec3(1.0), lit * uTalk * 0.5);
  }

  vec2 rv = revealMask(revealTurn, uReveal);
  I += rv.y * 2.5;
  float alpha = radial * seg * arc * uOpacity * rv.x * min(uGain, 1.0);
  gl_FragColor = vec4(col * I * max(uGain, 1.0), alpha);
}
