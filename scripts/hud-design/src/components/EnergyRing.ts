import { Group, Mesh, RingGeometry, type ShaderMaterial } from 'three';
import energyVert from '../shaders/energy.vert?raw';
import energyFrag from '../shaders/energy.frag?raw';
import { holoMaterial } from '../core/materials';
import { shared } from '../core/sharedUniforms';
import { hueColor } from '../core/palette';
import type { FrameContext, Updatable } from '../systems/AnimationManager';

/** LAYER 3 — prominent luminous cyan energy ring. */
export class EnergyRing implements Updatable {
  readonly group = new Group();
  readonly ring: Mesh<RingGeometry, ShaderMaterial>;
  private audioSmooth = 0;

  constructor() {
    const R = 1.245;
    this.ring = new Mesh(
      new RingGeometry(1.0, 1.55, 384, 1),
      holoMaterial({
        vertexShader: energyVert,
        fragmentShader: energyFrag,
        uniforms: {
          uR: { value: R },
          uHW: { value: 0.062 },
          uGlow: { value: 0.07 },
          uIntensity: { value: 0.95 },
          uFlowTime: shared.uFlowTime,
          uTime: shared.uTime,
          uPulseTime: shared.uPulseTime,
          uAudio: { value: 0 },
          uAlert: shared.uAlert,
          uBoost: { value: 0 },
          uCyan: { value: hueColor('cyan') },
          uBright: { value: hueColor('bright') },
          uWhite: { value: hueColor('white') },
          uRed: shared.uRed,
        },
      }),
    );
    this.ring.position.z = 0.28;
    this.ring.renderOrder = 36;
    this.ring.frustumCulled = false;
    this.group.add(this.ring);
  }

  update({ dt, params, audio, loop }: FrameContext) {
    // listening / speaking: the ring pops open and settles like the reference loop (renderer/ui/orb-loop.js)
    if (loop) this.group.scale.setScalar(1 + (loop.ring - 1) * loop.w);
    const a = audio.level * params.audioReactivity;
    this.audioSmooth += (a - this.audioSmooth) * (1 - Math.exp(-dt * 20));
    const u = this.ring.material.uniforms;
    u.uAudio.value = this.audioSmooth * 0.08; // kept low: the ticks carry the voice
    u.uBoost.value = params.coreBoost;
  }

  dispose() {
    this.ring.geometry.dispose();
    this.ring.material.dispose();
  }
}
