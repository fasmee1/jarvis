// Last step of the small orb (components/OrbBadge.ts): shrink it smoothly and fade its edge out.
uniform sampler2D tDiffuse;
uniform float uSpan; // share of the drawn square that is shown
uniform float uStep; // one badge pixel in uv
uniform float uEdge; // where the soft edge starts, share of the half side

varying vec2 vUv;

void main() {
  vec2 c = vUv - 0.5;
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
    vec2 o = (vec2(float(x), float(y)) - 1.5) * 0.2875; // 1.15 badge pixels wide: as sharp as the copied orb
    float g = exp(-dot(o, o) * 1.2);
    sum += clamp(texture2D(tDiffuse, 0.5 + c * uSpan + o * uStep).rgb, 0.0, 1.0) * g;
    total += g;
  }
  float a = 1.0 - clamp((length(c) * 2.0 - uEdge) / (1.0 - uEdge), 0.0, 1.0);
  gl_FragColor = vec4(sum / total * a, a); // premultiplied
}
