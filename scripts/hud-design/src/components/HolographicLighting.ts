import {
  HalfFloatType,
  Mesh,
  PlaneGeometry,
  type PerspectiveCamera,
  type Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type WebGLRenderer,
  NormalBlending,
} from 'three';
import { balancedQuality } from '../../../../renderer/ui/design-state.js';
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
  bloomScale = 1;
  private exposure = EXPOSURE;
  /** Set every frame by the engine: soften the board (0 / 1) and where the sharp ring is. */
  blurTarget = 0;
  waveR = 0;
  scanX = -20;
  private blur = 0;
  /** Motion "balanced": set before build(). */
  balanced = false;
  // while the board holds still (balanced only) the backdrop is drawn once and then copied
  private still = false;
  private liveMaterial: ShaderMaterial;
  private stillMaterial: ShaderMaterial;
  private cache = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  private cacheKey = '';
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
          uTime: shared.uBoardTime,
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

    this.liveMaterial = this.backdrop.material;
    this.stillMaterial = new ShaderMaterial({
      vertexShader: hologramVert,
      fragmentShader: 'uniform sampler2D uMap; void main() { gl_FragColor = texelFetch(uMap, ivec2(gl_FragCoord.xy), 0); }',
      uniforms: { uMap: { value: this.cache.texture } },
      depthTest: false,
      depthWrite: false,
    });
  }

  private useBackdropCache() {
    if (!this.backdrop.visible) return; // orb-only passes
    if (!this.still) {
      this.backdrop.material = this.liveMaterial;
      this.cacheKey = '';
      return;
    }
    const w = Math.max(1, Math.floor(this.composer.readBuffer.width));
    const h = Math.max(1, Math.floor(this.composer.readBuffer.height));
    const cam = this.camera;
    // redrawn only when something it shows has changed (mouse parallax, size, error tint)
    const key = [w, h, cam.position.x.toFixed(3), cam.position.y.toFixed(3), cam.fov, cam.aspect, (shared.uAlert.value as number).toFixed(2)].join();
    if (key !== this.cacheKey) {
      this.cacheKey = key;
      this.cache.setSize(w, h);
      this.backdrop.material = this.liveMaterial;
      this.renderer.setRenderTarget(this.cache);
      this.renderer.render(this.backdrop, cam);
      this.renderer.setRenderTarget(null);
    }
    this.backdrop.material = this.stillMaterial;
  }

  build(q: QualityLevel, width: number, height: number, pixelRatio: number) {
    this.composer?.dispose();
    this.bloom?.dispose();
    this.cacheKey = '';
    const { msaa, bloomScale, glow = true, chroma = 0.006, grain = 0.12, exposure = 1 } = balancedQuality(q, this.balanced);
    this.exposure = EXPOSURE * exposure;
    shared.uHalo.value = glow ? 1 : 0;
    const w = Math.max(1, Math.floor(width * pixelRatio));
    const h = Math.max(1, Math.floor(height * pixelRatio));
    const rt = new WebGLRenderTarget(w, h, { type: HalfFloatType, samples: msaa });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.bloomScale = bloomScale;
    this.bloom = new UnrealBloomPass(new Vector2(width * bloomScale, height * bloomScale), 0.4, 0.12, 0.4);
    this.bloom.enabled = this.bloomEnabled && glow;
    this.composer.addPass(this.bloom);

    this.grade = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uTime: shared.uBoardTime,
        uExposure: { value: this.exposure },
        uChroma: { value: chroma },
        uVignette: { value: 0.7 },
        uGrain: { value: grain },
        uRes: { value: new Vector2(w, h) },
        uCrop: { value: new Vector2(1, 1) },
        uBlur: { value: this.blur },
        uBlurPx: { value: 3 * pixelRatio },
        uView: { value: new Vector2(19.2, 10.8) },
        uWaveR: { value: 0 },
        uScanX: { value: -20 },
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

  update({ dt, params, audio, board }: FrameContext) {
    this.still = board.live === 0;
    if (!this.bloom) return;
    // ShaderPass clones its uniforms, so the shared clock is copied explicitly
    this.grade.uniforms.uTime.value = shared.uBoardTime.value; // grain stops with the board
    this.grade.uniforms.uExposure.value = this.exposure * params.exposure;
    this.blur += (this.blurTarget - this.blur) * (1 - Math.exp(-dt * 5));
    const viewH = 2 * this.camera.position.z * Math.tan((this.camera.fov * Math.PI) / 360);
    this.grade.uniforms.uBlur.value = this.blur < 0.01 ? 0 : this.blur;
    // a board held still has no wave: no sharp ring and no thick strokes frozen on it
    this.grade.uniforms.uWaveR.value = board.live > 0.01 ? this.waveR : -100;
    this.grade.uniforms.uScanX.value = this.scanX;
    shared.uThick.value = this.blur < 0.01 ? 0 : this.blur * board.live;
    (this.grade.uniforms.uView.value as Vector2).set(viewH * this.camera.aspect, viewH);
    // emissive response: slightly more bloom when the core is energised
    this.bloom.strength = 0.4 + params.coreBoost * 0.25 + audio.level * params.audioReactivity * 0.35 + params.alert * 0.1;
  }

  render() {
    this.useBackdropCache();
    this.composer.render();
  }

  dispose() {
    this.composer?.dispose();
    this.backdrop.geometry.dispose();
    this.liveMaterial.dispose();
    this.stillMaterial.dispose();
    this.cache.dispose();
  }
}
