import { HalfFloatType, NoBlending, type Object3D, type PerspectiveCamera, type Scene, type ShaderMaterial, Vector2, WebGLRenderer, WebGLRenderTarget } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import fsVert from '../shaders/fullscreen.vert?raw';
import badgeFrag from '../shaders/badge.frag?raw';
import type { HolographicLighting } from './HolographicLighting';

export interface BadgeView {
  /** Square around the home-size orb, main buffer px. */
  need: number;
  /** Side of the badge canvas, px. */
  size: number;
  /** Where the soft edge starts (share of the half side). */
  edge: number;
}

/**
 * Motion "balanced": the small orb above popups, drawn straight into its own canvas by its own
 * renderer (same scene, same clocks, so it moves exactly like the big one). Copying it out of the
 * full-screen canvas every frame cost the GPU more than drawing the whole HUD.
 */
export class OrbBadge {
  readonly canvas = document.createElement('canvas');
  /** Shaders are compiled; until then the owner keeps copying. */
  ready = false;
  onLost: (() => void) | null = null;
  private renderer: WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private grade: ShaderPass | null = null;
  private out: ShaderPass | null = null;
  private side = 0;
  private size = 0;
  private builtFor: EffectComposer | null = null;
  private disposed = false;

  constructor(
    private main: WebGLRenderer,
    private lighting: HolographicLighting,
    private scene: Scene,
    private camera: PerspectiveCamera,
  ) {
    this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = main.outputColorSpace;
    this.renderer.toneMapping = main.toneMapping;
    this.renderer.setPixelRatio(1);
    this.renderer.setClearColor(0x000000, 1);
    this.canvas.addEventListener('webglcontextlost', this.lost);
  }

  private lost = (e: Event) => {
    e.preventDefault();
    this.ready = false;
    if (!this.disposed) this.onLost?.();
  };

  /** Compile in the background, so opening the first popup does not stutter. */
  async prepare(orb: Object3D) {
    const rt = new WebGLRenderTarget(1, 1, { type: HalfFloatType });
    this.renderer.setRenderTarget(rt); // programs depend on the target's colour space
    const compiled = this.renderer.compileAsync(orb, this.camera, this.scene);
    this.renderer.setRenderTarget(null);
    await compiled;
    rt.dispose();
    this.ready = !this.disposed;
  }

  private build(side: number) {
    this.composer?.dispose();
    this.bloom?.dispose();
    this.grade?.dispose();
    this.out?.dispose();
    const main = this.lighting;
    this.side = side;
    this.builtFor = main.composer;
    const c = new EffectComposer(this.renderer, new WebGLRenderTarget(side, side, { type: HalfFloatType, samples: main.composer.readBuffer.samples }));
    c.setPixelRatio(1);
    c.setSize(side, side);
    c.addPass(new RenderPass(this.scene, this.camera));
    const b = (side * main.bloomScale) / this.main.getPixelRatio();
    this.bloom = new UnrealBloomPass(new Vector2(b, b), main.bloom.strength, main.bloom.radius, main.bloom.threshold);
    c.addPass(this.bloom);
    this.bloom.setSize(b, b); // addPass sizes it to the composer
    main.grade.uniforms.tDiffuse.value = null; // set again by its next render; a live texture cannot be cloned
    this.grade = new ShaderPass(main.grade.material.clone());
    c.addPass(this.grade);
    c.addPass(new OutputPass());
    this.out = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uSpan: { value: 1 }, uStep: { value: 0 }, uEdge: { value: 1 } },
      vertexShader: fsVert,
      fragmentShader: badgeFrag,
    });
    (this.out.material as ShaderMaterial).blending = NoBlending;
    c.addPass(this.out);
    this.composer = c;
  }

  /** Draw the orb; the caller has put it at its home place and hidden everything else. */
  render({ need, size, edge }: BadgeView) {
    const { width: w, height: h } = this.main.domElement;
    const side = Math.min(h, Math.ceil(need / 64) * 64 + 64); // a little air for the bloom
    if (size !== this.size) {
      this.size = size;
      this.renderer.setSize(size, size, false);
    }
    if (side !== this.side || this.builtFor !== this.lighting.composer) this.build(side);
    const from = this.lighting;
    const bloom = this.bloom!;
    const grade = this.grade!.uniforms;
    const out = this.out!.uniforms;
    bloom.enabled = from.bloom.enabled;
    bloom.strength = from.bloom.strength;
    for (const k of ['uTime', 'uExposure', 'uChroma', 'uVignette', 'uGrain', 'uBlur', 'uBlurPx', 'uWaveR', 'uScanX']) grade[k].value = from.grade.uniforms[k].value;
    (grade.uView.value as Vector2).copy(from.grade.uniforms.uView.value as Vector2);
    (grade.uRes.value as Vector2).set(side, side);
    (grade.uCrop.value as Vector2).set(side / w, side / h);
    out.uSpan.value = need / side;
    out.uStep.value = need / side / size;
    out.uEdge.value = edge;
    // the middle square of the full frame, at the same pixel density: lines and glow keep their look
    this.camera.setViewOffset(w, h, (w - side) / 2, (h - side) / 2, side, side);
    this.composer!.render();
    this.camera.clearViewOffset();
  }

  dispose() {
    this.disposed = true;
    this.ready = false;
    this.composer?.dispose();
    this.bloom?.dispose();
    this.grade?.dispose();
    this.out?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss(); // free the context now, not at the next garbage collection
    this.canvas.remove();
  }
}
