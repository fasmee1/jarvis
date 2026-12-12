import {
  DataTexture,
  Group,
  LinearFilter,
  Mesh,
  RGBAFormat,
  RingGeometry,
  type ShaderMaterial,
  UnsignedByteType,
} from 'three';
import energyVert from '../shaders/energy.vert?raw';
import energyFrag from '../shaders/energy.frag?raw';
import hologramVert from '../shaders/hologram.vert?raw';
import waveFrag from '../shaders/waveform.frag?raw';
import { holoMaterial } from '../core/materials';
import { shared } from '../core/sharedUniforms';
import { hueColor } from '../core/palette';
import { SPECTRUM_BINS } from '../systems/AudioSource';
import type { FrameContext, Updatable } from '../systems/AnimationManager';

/**
 * LAYER 3 — prominent luminous cyan energy ring, plus the circular waveform
 * indicator that appears while LISTENING / SPEAKING.
 */
export class EnergyRing implements Updatable {
  readonly group = new Group();
  readonly ring: Mesh<RingGeometry, ShaderMaterial>;
  readonly wave: Mesh<RingGeometry, ShaderMaterial>;
  private spectrumData = new Uint8Array(SPECTRUM_BINS * 4);
  private spectrumTex: DataTexture;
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

    this.spectrumTex = new DataTexture(this.spectrumData, SPECTRUM_BINS, 1, RGBAFormat, UnsignedByteType);
    this.spectrumTex.magFilter = LinearFilter;
    this.spectrumTex.minFilter = LinearFilter;
    this.spectrumTex.needsUpdate = true;

    this.wave = new Mesh(
      new RingGeometry(1.5, 2.0, 256, 1),
      holoMaterial({
        vertexShader: hologramVert,
        fragmentShader: waveFrag,
        uniforms: {
          uSpectrum: { value: this.spectrumTex },
          uBase: { value: 1.72 },
          uAmp: { value: 0.24 },
          uOpacity: { value: 0 },
          uTime: shared.uTime,
          uColor: { value: hueColor('cyan') },
          uWhite: { value: hueColor('white') },
        },
      }),
    );
    this.wave.position.z = 0.2;
    this.wave.renderOrder = 38;
    this.wave.frustumCulled = false;
    this.wave.visible = false;
    this.group.add(this.wave);
  }

  update({ dt, params, audio }: FrameContext) {
    const a = audio.level * params.audioReactivity;
    this.audioSmooth += (a - this.audioSmooth) * (1 - Math.exp(-dt * 20));
    const u = this.ring.material.uniforms;
    u.uAudio.value = this.audioSmooth;
    u.uBoost.value = params.coreBoost;

    const w = params.waveform;
    this.wave.visible = w > 0.01;
    this.wave.material.uniforms.uOpacity.value = w;
    if (this.wave.visible) {
      for (let i = 0; i < SPECTRUM_BINS; i++) {
        const v = Math.min(255, Math.round(audio.spectrum[i] * 255 * params.audioReactivity));
        this.spectrumData[i * 4] = v;
      }
      this.spectrumTex.needsUpdate = true;
    }
  }

  dispose() {
    this.ring.geometry.dispose();
    this.ring.material.dispose();
    this.wave.geometry.dispose();
    this.wave.material.dispose();
    this.spectrumTex.dispose();
  }
}
