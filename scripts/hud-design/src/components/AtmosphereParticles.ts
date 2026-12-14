import { Points, type BufferGeometry, type ShaderMaterial, Vector2 } from 'three';
import vert from '../shaders/particles.vert?raw';
import frag from '../shaders/particles.frag?raw';
import { holoMaterial } from '../core/materials';
import { shared } from '../core/sharedUniforms';
import { buildParticleGeometry, PARTICLE_BANDS } from '../systems/ParticleManager';
import type { FrameContext, Updatable } from '../systems/AnimationManager';

/** Floating holographic dust, digital squares and red glow particles (GPU-animated). */
export class AtmosphereParticles implements Updatable {
  readonly points: Points<BufferGeometry, ShaderMaterial>;
  private attract = 0;

  constructor() {
    const half = new Vector2(9.6, 5.4);
    this.points = new Points(
      buildParticleGeometry(PARTICLE_BANDS, half.x, half.y),
      holoMaterial({
        vertexShader: vert,
        fragmentShader: frag,
        uniforms: {
          uDriftTime: shared.uDriftTime,
          uTime: shared.uBoardTime,
          uProjScale: shared.uProjScale,
          uAttract: { value: 0 },
          uAttractShare: { value: 1 },
          uHalf: { value: half },
        },
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 60;
  }

  update({ dt, params, board }: FrameContext) {
    this.attract += (params.attract - this.attract) * (1 - Math.exp(-dt * 1.5));
    this.points.material.uniforms.uAttract.value = this.attract * 0.55;
    this.points.material.uniforms.uAttractShare.value = board.light;
  }

  dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
