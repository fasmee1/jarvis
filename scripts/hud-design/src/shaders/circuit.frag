// Circuit ribbon — fragment stage.
// Per-path travelling signals, gentle breathing, horizontal scan highlight,
// radial "sequential illumination" wave (PROCESSING) and red alert (ERROR).
uniform float uSignalTime;
uniform float uTime;
uniform float uStill;
uniform float uSignalDensity;
uniform float uScanX;
uniform float uScanStrength;
uniform float uWaveR;
uniform float uWave;
uniform float uAlert;
uniform float uOpacity;
uniform float uSoft;
// +1 inward (authored direction), −1 outward; passes through 0 while flipping
uniform float uFlowDir;
// boot intro construction
uniform float uRevealR;
uniform float uAxisReveal;
uniform float uRevealGlow;
uniform float uGain;
uniform float uThick;
varying float vGrow;
uniform float uHalo;
uniform vec3 uRed;

varying float vSide;
varying float vDist;
varying float vCoverage;
varying vec3 vColor;
varying vec4 vParams;
varying vec2 vWorld;

float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }

void main() {
  float intensity = vParams.x;
  float seed = vParams.y;
  float speed = vParams.z;
  float signal = vParams.w;

  // Cross-section: crisp anti-aliased edge (or gaussian for soft smears).
  float wr = length(vWorld);
  float lit = max(exp(-pow((wr - uWaveR) * 1.4, 2.0)), exp(-abs(vWorld.x - uScanX) * 2.0));
  float grow = uThick * smoothstep(3.3, 3.9, wr) * min(1.0, 1.6 * lit);
  float side = abs(vSide) * vGrow / (1.0 + grow); // 0 at the centre line, 1 at the stroke's edge
  float aa = fwidth(side);
  float edge = 1.0 - smoothstep(1.0 - aa * 1.5, 1.0, side);
  float core = max(0.0, 1.0 - side);
  float soft = exp(-side * side * 2.6);
  float shape = mix(edge * (0.6 + 0.4 * core), soft * uHalo, uSoft);

  // Travelling signal packets.
  float h = hash(seed * 13.1);
  float sigOn = clamp((uSignalDensity * signal - h) * 8.0 + 0.5, 0.0, 1.0) * step(0.001, signal);
  float period = 2.6 + hash(seed * 3.7) * 4.5;
  float dirSign = uFlowDir >= 0.0 ? 1.0 : -1.0;
  sigOn *= 1.0 - uStill; // held still: no travelling light
  sigOn *= smoothstep(0.0, 0.7, abs(uFlowDir)); // invisible at the moment of flipping
  float x = mod(uSignalTime * abs(speed) - sign(speed) * dirSign * vDist + seed * period, period);
  float trail = exp(-x * 5.0);
  float head = exp(-x * 45.0);
  float sig = sigOn * (trail * 1.1 + head * 2.6);

  // Gentle independent breathing per path.
  float breathe = 0.86 + 0.14 * sin(uTime * (0.35 + hash(seed) * 0.9) + seed * 31.0);

  // Scan line sweeping across the board.
  float scan = uScanStrength * exp(-abs(vWorld.x - uScanX) * 2.4);

  // Sequential radial illumination (pathways light up outward from the core).
  float r = length(vWorld);

  // Construction: traces exist only inside the reveal radius; the two main
  // axes can be revealed ahead of everything else.
  float radialMask = 1.0 - smoothstep(uRevealR - 0.3, uRevealR, r);
  float onAxis = max(1.0 - smoothstep(0.03, 0.08, abs(vWorld.y)), 1.0 - smoothstep(0.03, 0.08, abs(vWorld.x)));
  float axisMask = onAxis * (1.0 - smoothstep(uAxisReveal - 0.4, uAxisReveal, r));
  float built = max(radialMask, axisMask);
  float front = uRevealGlow * (exp(-pow((r - uRevealR) / 0.22, 2.0)) + onAxis * exp(-pow((r - uAxisReveal) / 0.3, 2.0)));
  float wave = uWave * exp(-pow((r - uWaveR) * 1.6, 2.0));

  // Alert tint for non-red circuitry.
  float isRed = step(vColor.g * 3.0 + 0.02, vColor.r);
  vec3 base = vColor * (1.0 - uAlert * (1.0 - isRed) * 0.55);
  float alertBoost = 1.0 + uAlert * isRed * (0.6 + 0.6 * step(0.5, fract(uTime * 1.6 + seed * 0.37)));

  float I = intensity * breathe * alertBoost + sig + scan * 0.55 + wave * 1.1;
  vec3 col = base * I + vec3(0.85, 1.0, 1.0) * (head * sigOn * 0.6 + wave * 0.12) * (1.0 - isRed * 0.7);

  col += vec3(0.9, 1.0, 1.0) * front * 2.5;
  float a = shape * vCoverage * uOpacity * clamp(built + front * 0.8, 0.0, 1.0) * min(uGain, 1.0);
  gl_FragColor = vec4(col * max(uGain, 1.0), a);
}
