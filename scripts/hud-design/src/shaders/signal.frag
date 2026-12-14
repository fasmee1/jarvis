uniform float uGain;
uniform float uHalo;
varying vec3 vColor;
varying float vAlpha;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = dot(c, c);
  float m = exp(-d * 30.0) * uHalo + exp(-d * 120.0) * 1.5;
  if (vAlpha <= 0.0) discard;
  gl_FragColor = vec4(vColor * (1.0 + exp(-d * 120.0)), m * vAlpha * uGain);
}
