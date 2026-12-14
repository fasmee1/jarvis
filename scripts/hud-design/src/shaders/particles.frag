uniform float uGain;
uniform float uHalo;
varying vec3 vColor;
varying float vAlpha;
varying float vShape;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float m;
  if (vShape < 0.5) {
    float d = dot(c, c);
    m = mix(1.0 - smoothstep(0.2, 0.26, length(c)), exp(-d * 18.0), uHalo);
  } else {
    vec2 q = abs(c);
    m = 1.0 - smoothstep(0.3, 0.48, max(q.x, q.y));
  }
  float a = m * vAlpha * uGain;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor, a);
}
