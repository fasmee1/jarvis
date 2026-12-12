import { CircleGeometry, Group, Mesh, NormalBlending, type ShaderMaterial } from 'three';
import hologramVert from '../shaders/hologram.vert?raw';
import discFrag from '../shaders/disc.frag?raw';
import ribbonVert from '../shaders/circuit.vert?raw';
import ribbonFrag from '../shaders/circuit.frag?raw';
import { createRing, holoMaterial, type RingMesh } from '../core/materials';
import { buildRibbonGeometry, type RibbonPath } from '../core/ribbon';
import { shared } from '../core/sharedUniforms';
import { hueColor, color } from '../core/palette';
import type { V2 } from '../core/coords';
import { IndicatorField, type Indicator } from './DigitalIndicators';
import type { FrameContext, Updatable } from '../systems/AnimationManager';

/**
 * LAYER 1 — inner energy core.
 * Dark transparent surface, luminous centre point, concentric rings with red
 * markers, rotating crosshair and the optical targeting square.
 */
export class CentralCore implements Updatable {
  readonly group = new Group();
  readonly disc: Mesh<CircleGeometry, ShaderMaterial>;
  readonly rings: RingMesh[] = [];
  readonly markers: IndicatorField;
  private markerGroup = new Group();
  private crossGroup = new Group();
  readonly targeting: IndicatorField;
  readonly center: IndicatorField;
  readonly cross: Mesh;
  private beat = 0;

  constructor() {
    this.group.position.z = 0.55;

    // dark inner surface (normal blending — it occludes what is behind it)
    const R = 0.75;
    this.disc = new Mesh(
      new CircleGeometry(R, 128),
      holoMaterial({
        vertexShader: hologramVert,
        fragmentShader: discFrag,
        blending: NormalBlending,
        uniforms: {
          uR: { value: R },
          uInner: { value: color('#03161b') },
          uOuter: { value: color('#0a3a40') },
          uLine: { value: hueColor('cyan') },
          uOpacity: { value: 0.88 },
          uTime: shared.uTime,
          uAlert: shared.uAlert,
          uRed: shared.uRed,
        },
      }),
    );
    this.disc.position.z = -0.25;
    this.disc.renderOrder = 30;
    this.group.add(this.disc);

    const cyan = hueColor('cyan');
    const bright = hueColor('bright');
    const white = hueColor('white');
    const ringSpecs = [
      { inner: 0.085, outer: 0.098, color: bright, intensity: 1.6, spin: 0.5 },
      { inner: 0.16, outer: 0.168, color: cyan, intensity: 1.0, spin: -0.3, segments: 3, duty: 0.82 },
      { inner: 0.245, outer: 0.257, color: bright, intensity: 1.1, spin: 0.22, segments: 4, duty: 0.9 },
      { inner: 0.34, outer: 0.348, color: cyan, intensity: 0.8, spin: -0.12 },
      { inner: 0.4, outer: 0.43, color: white, intensity: 0.5, spin: 0.35, segments: 48, duty: 0.3, arcs: 4, arcDuty: 0.18 },
      { inner: 0.47, outer: 0.477, color: cyan, intensity: 0.75, spin: 0.08, segments: 2, duty: 0.94 },
      { inner: 0.58, outer: 0.585, color: cyan, intensity: 0.45, spin: -0.05 },
      { inner: 0.66, outer: 0.672, color: bright, intensity: 0.7, spin: 0.15, segments: 6, duty: 0.7, travel: 0.6, travelCount: 2, travelSpeed: 0.2 },
    ];
    for (const s of ringSpecs) {
      const ring = createRing({ ...s, z: 0 });
      ring.userData.spin = s.spin;
      ring.renderOrder = 40;
      this.rings.push(ring);
      this.group.add(ring);
    }

    // rotating red markers + inward cyan arrows on the inner rings
    const red = hueColor('red');
    const marks: Indicator[] = [];
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + (k * Math.PI) / 2;
      marks.push({ x: Math.cos(a) * 0.45, y: Math.sin(a) * 0.45, w: 0.07, h: 0.022, rot: a + Math.PI / 2, color: red, shape: 'rect', intensity: 1.5, blink: 3 });
      const b = a + 0.32;
      marks.push({ x: Math.cos(b) * 0.62, y: Math.sin(b) * 0.62, w: 0.045, h: 0.02, rot: b + Math.PI / 2, color: red, shape: 'rect', intensity: 1.3, blink: 2 });
      const c = (k * Math.PI) / 2;
      marks.push({ x: Math.cos(c) * 0.53, y: Math.sin(c) * 0.53, w: 0.05, h: 0.04, rot: c + Math.PI, color: white, shape: 'tri', intensity: 1.3 });
      marks.push({ x: Math.cos(c + 0.6) * 0.3, y: Math.sin(c + 0.6) * 0.3, w: 0.018, h: 0.018, color: bright, shape: 'dot', intensity: 1.5, blink: 1 });
    }
    this.markers = new IndicatorField(marks, { stroke: 0.008, renderOrder: 45 });
    this.markerGroup.add(this.markers.mesh);
    this.group.add(this.markerGroup);

    // crosshair (real ribbons) — slowly counter-rotating
    const crossPaths: RibbonPath[] = [];
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const p0: V2 = [Math.cos(a) * 0.12, Math.sin(a) * 0.12];
      const p1: V2 = [Math.cos(a) * 0.38, Math.sin(a) * 0.38];
      crossPaths.push({ pts: [p0, p1], width: 0.008, color: cyan, intensity: 0.7, signal: 1, speed: 0.3, seed: k * 11, z: 0 });
      const d = a + Math.PI / 4;
      crossPaths.push({
        pts: [
          [Math.cos(d) * 0.5, Math.sin(d) * 0.5],
          [Math.cos(d) * 0.64, Math.sin(d) * 0.64],
        ],
        width: 0.006,
        color: white,
        intensity: 0.6,
        signal: 0,
        speed: 0,
        seed: k,
        z: 0,
      });
    }
    this.cross = new Mesh(
      buildRibbonGeometry(crossPaths),
      holoMaterial({
        vertexShader: ribbonVert,
        fragmentShader: ribbonFrag,
        uniforms: {
          uWorldPerPx: shared.uWorldPerPx,
          uSignalTime: shared.uFlowTime,
          uTime: shared.uTime,
          uAlert: shared.uAlert,
          uRed: shared.uRed,
          uSignalDensity: { value: 1 },
          uScanX: { value: -99 },
          uScanStrength: { value: 0 },
          uWaveR: { value: 0 },
          uWave: { value: 0 },
          uOpacity: { value: 1 },
          uSoft: { value: 0 },
          uFlowDir: { value: 1 },
        },
      }),
    );
    this.cross.renderOrder = 42;
    this.cross.frustumCulled = false;
    this.crossGroup.add(this.cross);
    this.group.add(this.crossGroup);

    // optical targeting square (static frame, breathes slightly)
    const T = 0.7;
    const L = 0.15;
    const tgt: Indicator[] = [];
    for (const [sx, sy] of [
      [-1, 1],
      [1, 1],
      [-1, -1],
      [1, -1],
    ] as const) {
      // bracket shape has its corner at top-left; negative scale mirrors it so
      // every corner points outward
      tgt.push({ x: sx * (T - L / 2), y: sy * (T - L / 2), w: L * -sx, h: L * sy, color: white, shape: 'bracket', intensity: 0.95 });
    }
    this.targeting = new IndicatorField(tgt, { stroke: 0.01, renderOrder: 44 });
    this.group.add(this.targeting.mesh);

    // luminous centre point
    this.center = new IndicatorField(
      [
        { x: 0, y: 0, w: 0.055, h: 0.055, color: white, shape: 'dot', intensity: 3.2 },
        { x: 0, y: 0, w: 0.22, h: 0.22, color: bright, shape: 'bokeh', intensity: 0.9 },
      ],
      { renderOrder: 50 },
    );
    this.center.mesh.position.z = 0.05;
    this.group.add(this.center.mesh);
  }

  update({ dt, t, params, audio }: FrameContext) {
    const rot = params.rotation;
    for (const r of this.rings) r.rotation.z += dt * r.userData.spin * rot;
    this.markerGroup.rotation.z += dt * 0.18 * rot;
    this.crossGroup.rotation.z -= dt * 0.06 * rot;

    // subtle energy pulses (+ audio, + state boost)
    this.beat += dt * params.pulseRate * (1.1 + params.activity * 1.5);
    const pulse = 0.5 + 0.5 * Math.sin(this.beat * 2.2);
    const a = audio.level * params.audioReactivity;
    const s = 1 + pulse * 0.08 + a * 0.6 + params.coreBoost * 0.15;
    this.center.mesh.scale.setScalar(s);
    const tScale = 1 + Math.sin(t * 0.8) * 0.012 + a * 0.04;
    this.targeting.mesh.scale.setScalar(tScale);

    for (const r of this.rings) {
      r.material.uniforms.uOpacity.value = 0.85 + pulse * 0.15 + a * 0.4;
    }
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        (m.material as ShaderMaterial).dispose();
      }
    });
  }
}
