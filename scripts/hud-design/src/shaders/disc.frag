// Dark transparent inner surface of the core (normal blending).
uniform float uR;
uniform vec3 uInner;
uniform vec3 uOuter;
uniform vec3 uLine;
uniform float uOpacity;
uniform float uTime;
uniform float uAlert;
uniform vec3 uRed;
uniform float uGain;

varying vec2 vPos;

void main() {
  float r = length(vPos);
  float t = r / uR;
  float px = fwidth(r);
  vec3 col = mix(uInner, uOuter, smoothstep(0.0, 1.0, t));
  // faint engraved concentric texture
  float rings = smoothstep(0.75, 1.0, sin(r * 150.0)) * 0.05;
  col += uLine * rings;
  col = mix(col, uRed * 0.08, uAlert * 0.35 * (1.0 - t));
  float a = uOpacity * (1.0 - smoothstep(uR - px * 1.5, uR, r));
  gl_FragColor = vec4(col, a * uGain);
}
