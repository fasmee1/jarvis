import {
  AdditiveBlending,
  Color,
  DoubleSide,
  Mesh,
  NormalBlending,
  RingGeometry,
  ShaderMaterial,
  type Blending,
} from 'three';
import hologramVert from '../shaders/hologram.vert?raw';
import hologramFrag from '../shaders/hologram.frag?raw';
import { shared } from './sharedUniforms';

/**
 * Build controls used by the boot intro. Every holographic material gets them;
 * the defaults mean "fully built", so nothing changes outside the intro.
 *   uGain       visibility / brightness (0 hidden, 1 normal, >1 flash)
 *   uReveal     angular draw-on for rings, 0..1 clockwise from the top
 *   uRevealR    radial draw-on radius for circuits and indicators (world units)
 *   uAxisReveal radial draw-on along the two main axes only
 *   uRevealGlow brightness of the construction front
 */
export function introUniforms() {
  return {
    uGain: { value: 1 },
    uReveal: { value: 1 },
    uRevealR: { value: 1000 },
    uAxisReveal: { value: 1000 },
    uRevealGlow: { value: 0 },
  };
}

export function holoMaterial(opts: {
  vertexShader: string;
  fragmentShader: string;
  uniforms: Record<string, { value: unknown }>;
  blending?: Blending;
}) {
  return new ShaderMaterial({
    vertexShader: opts.vertexShader,
    fragmentShader: opts.fragmentShader,
    uniforms: { ...introUniforms(), uHalo: shared.uHalo, uThick: shared.uThick, ...opts.uniforms },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: opts.blending ?? AdditiveBlending,
    side: DoubleSide,
  });
}

export interface RingOptions {
  inner: number;
  outer: number;
  color: Color;
  color2?: Color;
  intensity?: number;
  opacity?: number;
  segments?: number;
  duty?: number;
  segVar?: number;
  segFlicker?: number;
  arcs?: number;
  arcDuty?: number;
  arcPhase?: number;
  profile?: number;
  travel?: number;
  travelSpeed?: number;
  travelCount?: number;
  travelLen?: number;
  sweep?: number;
  sweepLen?: number;
  alertMix?: number;
  z?: number;
  blending?: Blending;
  /** extra geometry padding beyond the band (for soft profiles) */
  pad?: number;
}

/** pop: the ring follows the energy ring's size loop; tune: which loop curve brightens it; base: its rest intensity. */
export type RingTune = 'tick' | 'data' | 'far';
export type RingMesh = Mesh<RingGeometry, ShaderMaterial> & { userData: { spin: number; pop?: boolean; tune?: RingTune; base?: number } };

/** A procedural ring: real annulus geometry + the hologram shader. */
export function createRing(o: RingOptions): RingMesh {
  const pad = o.pad ?? 0.02;
  const r0 = Math.max(0, o.inner - pad);
  const r1 = o.outer + pad;
  const thetaSegs = Math.min(512, Math.max(96, Math.round(r1 * 140)));
  const geo = new RingGeometry(r0, r1, thetaSegs, 1);
  const mat = holoMaterial({
    vertexShader: hologramVert,
    fragmentShader: hologramFrag,
    blending: o.blending,
    uniforms: {
      uTalk: { value: 0 },
      uMode: { value: 0 },
      uVoice: { value: 0 },
      uTurn: { value: 0 },
      uColor: { value: o.color },
      uColor2: { value: o.color2 ?? new Color(1, 1, 1) },
      uInner: { value: o.inner },
      uOuter: { value: o.outer },
      uIntensity: { value: o.intensity ?? 1 },
      uOpacity: { value: o.opacity ?? 1 },
      uFlowTime: shared.uFlowTime,
      uTime: shared.uTime,
      uSegments: { value: o.segments ?? 0 },
      uDuty: { value: o.duty ?? 0.5 },
      uSegVar: { value: o.segVar ?? 0 },
      uSegFlicker: { value: o.segFlicker ?? 0 },
      uHide: { value: 0 },
      uHideAngle: { value: 0 },
      uHideCount: { value: 4 },
      uArcs: { value: o.arcs ?? 0 },
      uArcDuty: { value: o.arcDuty ?? 0.5 },
      uArcPhase: { value: o.arcPhase ?? 0 },
      uProfile: { value: o.profile ?? 0 },
      uTravel: { value: o.travel ?? 0 },
      uTravelSpeed: { value: o.travelSpeed ?? 0.1 },
      uTravelCount: { value: o.travelCount ?? 1 },
      uTravelLen: { value: o.travelLen ?? 10 },
      uSweep: { value: o.sweep ?? 0 },
      uSweepAngle: { value: 0 },
      uSweepLen: { value: o.sweepLen ?? 6 },
      uAlert: shared.uAlert,
      uAlertMix: { value: o.alertMix ?? 0.35 },
      uRed: shared.uRed,
    },
  });
  const mesh = new Mesh(geo, mat) as unknown as RingMesh;
  mesh.position.z = o.z ?? 0;
  mesh.frustumCulled = false;
  mesh.userData.spin = 0;
  return mesh;
}

export { NormalBlending, AdditiveBlending };
