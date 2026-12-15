// Final grade: subtle radial chromatic aberration, vignette, fine grain and
// faint scanlines. Runs in linear space before OutputPass (sRGB conversion).
uniform sampler2D tDiffuse;
uniform float uTime;
uniform float uChroma;
uniform float uVignette;
uniform float uGrain;
uniform float uExposure;
uniform vec2 uRes;
uniform vec2 uCrop;    // share of the full frame being drawn (1 = all of it; less for the small orb)
uniform float uBlur;    // 0..1 soft board outside the orb (motion "balanced")
uniform float uBlurPx;  // blur radius, buffer px
uniform vec2 uView;     // world size of the view at z = 0
uniform float uWaveR;   // the board stays sharp on this expanding ring
uniform float uScanX;   // … and on the sweeping scan line

varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  vec2 c = (vUv - 0.5) * uCrop;
  float d = length(c);
  vec2 off = c * uChroma * d / uCrop;
  vec3 col;
  col.r = texture2D(tDiffuse, vUv + off).r;
  col.g = texture2D(tDiffuse, vUv).g;
  col.b = texture2D(tDiffuse, vUv - off).b;

  if (uBlur > 0.001) {
    float r = length(c * uView);
    // same falloff as the light in circuit.frag: sharp only where the wave actually lights
    float ring = exp(-pow((r - uWaveR) * 1.4, 2.0));
    float scan = exp(-abs(c.x * uView.x - uScanX) * 2.0);
    float lit = min(1.0, 1.6 * max(ring, scan));
    float line = smoothstep(0.08, 0.25, max(col.r, max(col.g, col.b))); // the lit stroke, not the dark around it
    float soft = uBlur * smoothstep(3.3, 3.9, r) * (1.0 - lit * line); // the orb (radius 3.3) stays sharp
    if (soft > 0.01) {
      vec2 px = soft * uBlurPx / uRes;
      vec3 sum = col;
      for (int i = 1; i <= 16; i++) { // golden-angle spiral: an even disc, no star shapes
        float a = float(i) * 2.399963;
        sum += texture2D(tDiffuse, vUv + vec2(cos(a), sin(a)) * sqrt(float(i) / 16.0) * px).rgb;
      }
      // next to a lit stroke the blur must not spread its light (no halo)
      col = mix(sum / 17.0, min(sum / 17.0, col + 0.015), lit);
    }
  }

  col *= uExposure;
  col *= 1.0 - uVignette * smoothstep(0.3, 0.85, d);
  col *= 0.985 + 0.015 * sin(vUv.y * uRes.y * 1.5708);
  float n = hash(vUv * uRes + fract(uTime * 13.0) * 100.0) - 0.5;
  col += n * uGrain * col; // multiplicative: never lifts the blacks
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
