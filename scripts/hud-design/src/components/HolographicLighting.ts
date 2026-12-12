import {
  HalfFloatType,
  Mesh,
  PlaneGeometry,
  type PerspectiveCamera,
  type Scene,
  type ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type WebGLRenderer,
  NormalBlending,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import hologramVert from '../shaders/hologram.vert?raw';
import bgFrag from '../shaders/background.frag?raw';
import fsVert from '../shaders/fullscreen.vert?raw';
import postFrag from '../shaders/post.frag?raw';
import { holoMaterial } from '../core/materials';
import { shared } from '../core/sharedUniforms';
import { color, hueColor } from '../core/palette';
import type { FrameContext, Updatable } from '../systems/AnimationManager';

/** Overall brightness of the HUD (1 = original). Lower = dimmer. */
export const EXPOSURE = 0.57;

export interface QualityLevel {
  name: string;
  maxPixelRatio: number;
  msaa: number;
  bloomScale: number;
}

export const QUALITY_LEVELS: QualityLevel[] = [
  { name: 'ultra', maxPixelRatio: 2, msaa: 4, bloomScale: 1 },
  { name: 'high', maxPixelRatio: 1.5, msaa: 4, bloomScale: 1 },
  { name: 'medium', maxPixelRatio: 1.25, msaa: 0, bloomScale: 0.75 },
  { name: 'low', maxPixelRatio: 1, msaa: 0, bloomScale: 0.5 },
  { name: 'minimal', maxPixelRatio: 0.75, msaa: 0, bloomScale: 0.5 },
];

/**
 * Atmosphere + lighting pipeline:
 *  - procedural fog / haze backdrop (real geometry far behind the HUD)
 *  - EffectComposer: RenderPass → UnrealBloomPass → grade (chroma, vignette,
 *    grain) → OutputPass (sRGB)
 * Bloom threshold is high enough that only emissive details glow, keeping
 * hairline circuitry sharp.
 */
export class HolographicLighting implements Updatable {
  readonly backdrop: Mesh<PlaneGeometry, ShaderMaterial>;
  composer!: EffectComposer;
  bloom!: UnrealBloomPass;
  grade!: ShaderPass;
  private size = new Vector2(1, 1);
  private bloomScale = 1;
  private _bloomEnabled = true;
  get bloomEnabled() {
    return this._bloomEnabled;
  }
  set bloomEnabled(v: boolean) {
    this._bloomEnabled = v;
    if (this.bloom) this.bloom.enabled = v;
  }

  constructor(
    private renderer: WebGLRenderer,
    private scene: Scene,
    private camera: PerspectiveCamera,
  ) {
    this.backdrop = new Mesh(
      new PlaneGeometry(64, 36),
      holoMaterial({
        vertexShader: hologramVert,
        fragmentShader: bgFrag,
        blending: NormalBlending,
        uniforms: {
          uTime: shared.uTime,
          uBg: { value: color('#02080B') },
          uNavy: { value: color('#06151B') },
          uTeal: { value: hueColor('teal') },
          uRed: shared.uRed,
          uAlert: shared.uAlert,
        },
      }),
    );
    this.backdrop.material.transparent = false;
    this.backdrop.position.z = -8;
    this.backdrop.renderOrder = -100;
    this.backdrop.frustumCulled = false;
    this.scene.add(this.backdrop);
  }

  build(q: QualityLevel, width: number, height: number, pixelRatio: number) {
    this.composer?.dispose();
    const w = Math.max(1, Math.floor(width * pixelRatio));
    const h = Math.max(1, Math.floor(height * pixelRatio));
    const rt = new WebGLRenderTarget(w, h, { type: HalfFloatType, samples: q.msaa });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.bloomScale = q.bloomScale;
    this.bloom = new UnrealBloomPass(new Vector2(width * q.bloomScale, height * q.bloomScale), 0.4, 0.12, 0.4);
    this.bloom.enabled = this.bloomEnabled;
    this.composer.addPass(this.bloom);

    this.grade = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uTime: shared.uTime,
        uExposure: { value: EXPOSURE },
        uChroma: { value: 0.006 },
        uVignette: { value: 0.7 },
        uGrain: { value: 0.12 },
        uRes: { value: new Vector2(w, h) },
      },
      vertexShader: fsVert,
      fragmentShader: postFrag,
    });
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
    this.size.set(width, height);
  }

  resize(width: number, height: number, pixelRatio: number) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.bloom.setSize(width * this.bloomScale, height * this.bloomScale);
    (this.grade.uniforms.uRes.value as Vector2).set(width * pixelRatio, height * pixelRatio);
    this.size.set(width, height);
  }

  update({ params, audio }: FrameContext) {
    if (!this.bloom) return;
    // ShaderPass clones its uniforms, so the shared clock is copied explicitly
    this.grade.uniforms.uTime.value = shared.uTime.value;
    this.grade.uniforms.uExposure.value = EXPOSURE * params.exposure;
    // emissive response: slightly more bloom when the core is energised
    this.bloom.strength = 0.4 + params.coreBoost * 0.25 + audio.level * params.audioReactivity * 0.35 + params.alert * 0.1;
  }

  render() {
    this.composer.render();
  }

  dispose() {
    this.composer?.dispose();
    this.backdrop.geometry.dispose();
    this.backdrop.material.dispose();
  }
}
