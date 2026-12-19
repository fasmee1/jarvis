import { Group,
  Object3D, MathUtils, NoToneMapping, PerspectiveCamera, Scene, SRGBColorSpace, Vector2, WebGLRenderer } from 'three';
import { FRAME } from '../core/coords';
import { shared } from '../core/sharedUniforms';
import { boardBlur, boardMotion, designFrameStep } from'../../../../renderer/ui/design-state.js';
import { orbLoop } from '../../../../renderer/ui/orb-loop.js';
import { AnimationManager, type FrameContext } from '../systems/AnimationManager';
import type { AudioSource } from '../systems/AudioSource';
import type { JarvisStateManager } from '../systems/JarvisStateManager';
import { CentralCore } from '../components/CentralCore';
import { MechanicalRings } from '../components/MechanicalRings';
import { EnergyRing } from '../components/EnergyRing';
import { CircuitNetwork } from '../components/CircuitNetwork';
import { SignalParticles } from '../components/SignalParticles';
import { createBoardIndicators } from '../components/DigitalIndicators';
import { AtmosphereParticles } from '../components/AtmosphereParticles';
import { ScanningSystem } from '../components/ScanningSystem';
import { OrbitMarkers } from '../components/OrbitMarkers';
import { INTRO_DURATION, IntroSequence, type IntroPhase } from '../systems/IntroSequence';
import { IntroSound } from '../systems/IntroSound';
import { HolographicLighting, QUALITY_LEVELS } from '../components/HolographicLighting';
import { OrbBadge } from '../components/OrbBadge';

const CAMERA_DISTANCE = 40;
/**
 * Radius (world units) of everything that belongs to the orb: rings plus the four orbit markers
 * (OrbitMarkers: 2.6 × (1 + breath swing) and the marker's own length). Fitting this radius keeps
 * all four markers inside the badge and the Floating Orb.
 */
const ORB_R = 3.5; // room for the needles opened wide while speaking (2.6 × 1.22 + half a needle)
/** Reactor scale at which the orb has fully become the small badge (the app's MINI). */
const ORB_MINI = 0.35;
/** Half the view (world units) in orb-only mode: the orb plus a little air. */
const ORB_FIT = ORB_R * 1.04;
/** The mirror canvas is sharp up to this reactor scale (badges are 0.35 and 0.2). */
const MIRROR_S = 0.4;

/** Where the app's reactor is: centre in window px, its scale (1 = home) and its visible radius in px. */
export interface OrbPlacement {
  cx: number;
  cy: number;
  s: number;
  r: number;
  /** Half the side (px) of the square copied into the mirror canvas; default r × 1.2. */
  half?: number;
}

export interface EngineOptions {
  /** Hold the boot intro at its first frame until startIntro(). */
  intro?: boolean;
  /** Starting index into QUALITY_LEVELS (0 = ultra). */
  quality?: number;
  reduced?: boolean;
  /** Motion "balanced": the background moves only while thinking. */
  balanced?: boolean;
  /** Redraw limit from the settings: 30 or 60 (default). */
  fps?: number;
  /** Only the orb (core + rings), camera fitted to it: the desktop Floating Orb. */
  orbOnly?: boolean;
}

/**
 * Owns the renderer, scene, camera and every subsystem. React only mounts and
 * unmounts it — per-frame work never touches React state.
 */
export class JarvisEngine {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  readonly anim = new AnimationManager();
  private lighting: HolographicLighting;
  private disposers: (() => void)[] = [];
  private mouse = new Vector2();
  private mouseSmooth = new Vector2();
  private quality = 0;
  private breathPhase = 0;
  /** Seconds into the orb's reference loop; it restarts each time listening / speaking begins. */
  private loopT = 0;
  /** The loop's values after smoothing (the clip's one-frame pop becomes a soft move). */
  private loopS = { ring: 1, tick: 0, data: 0, far: 0 };
  readonly intro: IntroSequence;
  private introSound: IntroSound | null = null;
  private perfTimer = 0;
  private width = 1;
  private height = 1;
  private ro: ResizeObserver;
  /** Read-only stats for the overlay / debugging. */
  stats = { fps: 60, quality: QUALITY_LEVELS[0].name };

  private reduced: boolean;
  private balanced: boolean;
  private boardLive = 1;
  private fps: number;
  private circuits: CircuitNetwork;
  private orbOnly: boolean;
  private paused = false;
  private renderFrame = () => {
    // the badge copy gets its own pass with only the orb; the full frame is drawn over it right after
    if (this.balanced && this.mirror && !this.badge && !this.badgeFailed && this.intro.done) this.makeBadge();
    if (this.mirror && this.orbPlace) {
      const badge = this.badge?.ready ? this.badge : null;
      this.showBadge(!!badge);
      if (badge) this.renderBadge(badge, this.orbPlace);
      else {
        this.renderOrbAlone(() => this.lighting.render());
        this.copyMirror();
      }
    }
    this.lighting.render();
  };

  /** Everything around the orb (board, dust, haze backdrop). */
  private scenery: Object3D[] = [];

  private renderOrbAlone(draw: () => void) {
    const was = this.scenery.map((o) => o.visible);
    for (const o of this.scenery) o.visible = false;
    this.renderer.setClearColor(0x000000, 1);
    // drawn at the home size in the centre (copyMirror shrinks it), so it looks like the home orb
    const pos = this.orb.position.clone();
    const scale = this.orb.scale.x;
    this.orb.position.set(0, 0, 0);
    this.orb.scale.setScalar(1);
    draw();
    this.orb.position.copy(pos);
    this.orb.scale.setScalar(scale);
    this.renderer.setClearColor(0x02080b, 1);
    this.scenery.forEach((o, i) => { o.visible = was[i]; });
  }
  private orb = new Group();
  private orbPlace: OrbPlacement | null = null;
  /** When the orb last moved (a popup opening / closing): balanced motion draws at 60 fps then. */
  private orbMovedAt = -Infinity;
  private visibleH = FRAME.h;

  constructor(
    container: HTMLElement,
    private state: JarvisStateManager,
    private audio: AudioSource,
    opts: EngineOptions = {},
  ) {
    this.reduced = !!opts.reduced;
    this.balanced = !!opts.balanced;
    this.orbOnly = !!opts.orbOnly;
    this.fps = opts.fps === 30 ? 30 : 60;
    this.quality = Math.max(0, Math.min(QUALITY_LEVELS.length - 1, opts.quality ?? 1));
    this.renderer = new WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.setClearColor(0x02080b, 1);
    this.renderer.domElement.className = 'jarvis-canvas';
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.onLost?.();
    });
    container.appendChild(this.renderer.domElement);
    this.stats.quality = QUALITY_LEVELS[this.quality].name;

    this.camera = new PerspectiveCamera(15, 1, 1, 200);
    this.camera.position.set(0, 0, CAMERA_DISTANCE);

    // ── build the holographic system ──
    const circuits = new CircuitNetwork();
    this.circuits = circuits;
    const indicators = createBoardIndicators();
    const signals = new SignalParticles(circuits.signalPaths);
    const rings = new MechanicalRings();
    const energy = new EnergyRing();
    const core = new CentralCore();
    const scanning = new ScanningSystem();
    const particles = new AtmosphereParticles();
    const orbit = new OrbitMarkers();
    rings.linkMarkers(orbit);
    this.lighting = new HolographicLighting(this.renderer, this.scene, this.camera);

    // the orb (core + rings) is one group so it can follow the app's reactor (popups: bottom-left badge)
    this.orb.add(rings.group, energy.group, scanning.group, core.group, orbit.group);
    this.scene.add(circuits.group, indicators.mesh, signals.group, this.orb, particles.points);
    this.anim.add(circuits, indicators, signals, orbit, rings, energy, scanning, core, particles, this.lighting);
    this.scenery = [circuits.group, indicators.mesh, signals.group, particles.points, this.lighting.backdrop];
    if (this.orbOnly) {
      for (const o of this.scenery) o.visible = false;
      this.renderer.setClearColor(0x000000, 1); // black drops out through the page's alpha filter
    }

    // ── boot intro: with opts.intro the timeline waits at its first (dark) frame
    //    until startIntro(); without it the live interface shows at once ──
    const play = !!opts.intro && !this.reduced;
    this.intro = new IntroSequence(
      { scene: this.scene, camera: this.camera, cameraDistance: CAMERA_DISTANCE, circuits, board: indicators, signals, rings, energy, core, scanning, orbit, particles, lighting: this.lighting },
      { play, seek: play ? 0 : null, reducedMotion: false, clock: null },
    );
    this.intro.onPhase = (phase: IntroPhase) => {
      if (phase === 'done' && this.introSound) this.introSound.fadeOut(this.intro.t >= INTRO_DURATION - 0.1 ? 1.6 : 0.35);
      this.onIntroPhase?.(phase);
    };
    // runs last so it can shape what every component produced this frame
    this.anim.add(this.intro);
    this.disposers.push(
      () => this.introSound?.dispose(),
      () => circuits.dispose(),
      () => indicators.dispose(),
      () => signals.dispose(),
      () => rings.dispose(),
      () => energy.dispose(),
      () => scanning.dispose(),
      () => core.dispose(),
      () => particles.dispose(),
      () => orbit.dispose(),
      () => this.lighting.dispose(),
    );

    // ── sizing ──
    const rect = container.getBoundingClientRect();
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    this.lighting.balanced = this.balanced;
    this.lighting.build(QUALITY_LEVELS[this.quality], this.width, this.height, this.pixelRatio());
    this.applySize();
    this.ro =new ResizeObserver(() => {
      const r = container.getBoundingClientRect();
      this.width = Math.max(1, r.width);
      this.height = Math.max(1, r.height);
      this.applySize();
    });
    this.ro.observe(container);

    window.addEventListener('pointermove', this.onPointer, { passive: true });

    // ── loop ──
    this.anim.onFrame = this.onFrame;
    this.anim.step = () => designFrameStep(this.balanced, this.state.state, this.intro.done, performance.now() - this.orbMovedAt < 400, this.fps);
    this.anim.start(this.frameContext, this.renderFrame);
  }

  private pixelRatio() {
    return Math.min(window.devicePixelRatio || 1, QUALITY_LEVELS[this.quality].maxPixelRatio);
  }

  /**
   * Fit the reference composition to the viewport ("cover"): the core always
   * stays centred and circular; on narrow screens the sides are cropped, on
   * ultra-wide screens the top/bottom are cropped.
   */
  private applySize() {
    const pr = this.pixelRatio();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(this.width, this.height, false);
    this.lighting.resize(this.width, this.height, pr);

    const aspect = this.width / this.height;
    const refAspect = FRAME.w / FRAME.h;
    let visibleH = aspect >= refAspect ? FRAME.w / aspect : FRAME.h;
    // portrait: keep the whole core + calibration rings in view
    visibleH = Math.max(visibleH, 6.6 / aspect);
    visibleH = Math.min(visibleH, FRAME.h * 1.6);
    if (this.orbOnly) visibleH = (2 * ORB_FIT) / Math.min(1, aspect); // the whole orb fills the smaller side
    this.visibleH = visibleH;
    this.applyOrb();
    this.camera.aspect = aspect;
    this.camera.fov = MathUtils.radToDeg(2 * Math.atan(visibleH / 2 / CAMERA_DISTANCE));
    this.camera.updateProjectionMatrix();

    const bufferH = this.height * pr;
    shared.uWorldPerPx.value = visibleH / bufferH;
    shared.uProjScale.value = bufferH / (2 * Math.tan(MathUtils.degToRad(this.camera.fov) / 2));
  }

  onIntroPhase: ((p: IntroPhase) => void) | null = null;
  /** The WebGL context was lost (the owner disposes and may rebuild). */
  onLost: (() => void) | null = null;

  /** Run the held boot intro (≈7 s). With sound, the picture follows the audio clock. */
  startIntro({ sound = true, volume = 1 }: { sound?: boolean; volume?: number } = {}) {
    if (this.intro.done) return;
    const s = sound && typeof AudioContext !== 'undefined' ? new IntroSound() : null;
    if (s) s.setVolume(volume);
    this.introSound = s;
    this.intro.release(s ? () => s.now() : null);
    if (!s) return;
    // sound joins in sync (from the current point) as soon as audio is allowed
    const join = () => {
      if (s.running && !this.intro.done) s.start(this.intro.cues, this.intro.t);
    };
    if (s.running) join();
    else {
      s.ctx.addEventListener('statechange', join, { once: true });
      void s.unlock().catch(() => {});
    }
  }

  /** Stop / restart the animation loop (e.g. the Floating Orb is hidden or faded). */
  setPaused(on: boolean) {
    if (!!on === this.paused) return;
    this.paused = !!on;
    if (on) this.anim.stop();
    else this.anim.start(this.frameContext, this.renderFrame);
  }

  /** Follow the app's reactor; null = the design's own centre and size. */
  setOrbPlacement(p: OrbPlacement | null) {
    const was = this.orbPlace;
    if (p?.cx !== was?.cx || p?.cy !== was?.cy || p?.s !== was?.s) this.orbMovedAt = performance.now();
    this.orbPlace = p;
    this.applyOrb();
  }

  private mirror: HTMLCanvasElement | null = null;
  private mirrorMask: { size: number; grad: CanvasGradient } | null = null;
  private mirrorCtx: CanvasRenderingContext2D | null = null;

  /**
   * A 2D canvas that receives the orb's square every frame while it is placed (popups):
   * the page shows it above the popup, so the orb stays on top. null = off.
   */
  setMirror(c: HTMLCanvasElement | null) {
    this.dropBadge();
    this.mirror = c;
    this.mirrorMask = null;
    this.mirrorCtx = null;
  }

  // ── motion "balanced": the small orb has its own renderer, so nothing is copied (components/OrbBadge.ts) ──
  private badge: OrbBadge | null = null;
  private badgeFailed = false;

  private makeBadge() {
    const fail = () => { this.badgeFailed = true; this.dropBadge(); }; // the copy takes over again
    try {
      const b = new OrbBadge(this.renderer, this.lighting, this.scene, this.camera);
      this.badge = b;
      b.canvas.className = this.mirror!.className;
      b.canvas.setAttribute('aria-hidden', 'true');
      b.canvas.style.display = 'none';
      this.mirror!.after(b.canvas);
      b.onLost = fail;
      b.prepare(this.orb).catch(() => { if (this.badge === b) fail(); });
    } catch {
      fail();
    }
  }

  private dropBadge() {
    const b = this.badge;
    this.badge = null;
    this.showBadge(false);
    b?.dispose();
  }

  /** One of the two canvases shows; the page's CSS decides when (class of the mirror). */
  private showBadge(own: boolean) {
    if (this.badge) this.badge.canvas.style.display = own ? '' : 'none';
    if (this.mirror) this.mirror.style.display = own ? 'none' : '';
  }

  private renderBadge(badge: OrbBadge, p: OrbPlacement) {
    if (p.s <= 0) return;
    const k = this.renderer.domElement.width / this.width; // buffer px per CSS px
    const half = (p.half ?? p.r * 1.2) * k;
    const size = Math.max(2, Math.round(((half * 2) / p.s) * MIRROR_S)); // as in copyMirror
    const need = 2 * half * ((ORB_R * this.height) / this.visibleH / p.r);
    this.renderOrbAlone(() => badge.render({ need, size, edge: (p.r * k) / half }));
  }

  // the WebGL buffer is only readable in the same task as the render: copy right after it.
  // The mirror's buffer has ONE size (the orb's box at scale MIRROR_S, in buffer px), so moving or
  // scaling the reactor never reallocates the canvas or rebuilds the mask: CSS scales it with the orb.
  private copyMirror() {
    const c = this.mirror;
    const p = this.orbPlace;
    if (!c || !p || p.s <= 0) return;
    const src = this.renderer.domElement;
    const k = src.width / this.width; // buffer px per CSS px
    const half = (p.half ?? p.r * 1.2) * k; // source square, buffer px
    const size = Math.max(2, Math.round(((half * 2) / p.s) * MIRROR_S)); // constant while the window size is
    if (c.width !== size || c.height !== size) {
      c.width = size;
      c.height = size;
      this.mirrorMask = null;
      this.mirrorCtx = null;
    }
    const ctx = this.mirrorCtx ?? (this.mirrorCtx = c.getContext('2d'));
    if (!ctx) return;
    if (!this.mirrorMask) {
      // opaque orb, soft edge just outside its visible radius
      const r0 = (p.r * k / half) * (size / 2);
      const g = ctx.createRadialGradient(size / 2, size / 2, r0, size / 2, size / 2, size / 2);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      this.mirrorMask = { size, grad: g };
    }
    ctx.globalCompositeOperation = 'copy';
    ctx.imageSmoothingQuality = 'high';
    const from = half * ((ORB_R * this.height) / this.visibleH / p.r); // the same square around the home-size orb
    ctx.drawImage(src, src.width / 2 - from, src.height / 2 - from, from * 2, from * 2, 0, 0, size, size);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = this.mirrorMask.grad;
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'source-over';
  }

  private applyOrb() {
    const p = this.orbPlace;
    if (!p || (p.s >= 0.999 && Math.abs(p.cx - this.width / 2) < 0.5 && Math.abs(p.cy - this.height / 2) < 0.5)) {
      this.orb.position.set(0, 0, 0);
      this.orb.scale.setScalar(1);
      return;
    }
    const wpp = this.visibleH / this.height; // world units per CSS px at z = 0
    this.orb.position.set((p.cx - this.width / 2) * wpp, -(p.cy - this.height / 2) * wpp, 0);
    // blend from the design's own size (s = 1) to exactly the badge circle (s ≤ ORB_MINI)
    const f = Math.min(1, Math.max(0, (1 - p.s) / (1 - ORB_MINI)));
    const badge = (p.r * wpp) / ORB_R;
    this.orb.scale.setScalar(1 + (badge - 1) * f);
  }

  /** Jump straight to the live interface. */
  skipIntro() {
    this.intro.skip();
  }

  get introDone() {
    return this.intro.done;
  }

  setQuality(index: number) {
    const q = Math.max(0, Math.min(QUALITY_LEVELS.length - 1, index));
    if (q === this.quality) return;
    this.quality = q;
    this.stats.quality = QUALITY_LEVELS[q].name;
    this.lighting.build(QUALITY_LEVELS[q], this.width, this.height, this.pixelRatio());
    this.applySize();
  }

  /** Reduced motion: no camera drift or parallax (state changes still show). */
  setReduced(on: boolean) {
    this.reduced = !!on;
  }

  setFps(fps: number) {
    this.fps = fps === 30 ? 30 : 60;
  }

  setBalanced(on: boolean) {
    if (!!on === this.balanced) return;
    this.balanced = !!on;
    if (!this.balanced) this.dropBadge();
    this.lighting.balanced = this.balanced;
    this.lighting.build(QUALITY_LEVELS[this.quality], this.width, this.height, this.pixelRatio());
    this.applySize();
  }

  private onPointer = (e: PointerEvent) => {
    this.mouse.set((e.clientX / window.innerWidth) * 2 - 1, -((e.clientY / window.innerHeight) * 2 - 1));
  };

  private frameContext = (dt: number, t: number): FrameContext => {
    this.state.update(dt);
    this.audio.update(dt, this.state.state);
    const p = this.state.params;

    shared.uTime.value = t;
    const board = boardMotion(this.balanced, this.state.state, this.intro?.done ?? true);
    this.boardLive += (board.live - this.boardLive) * (1 - Math.exp(-dt * 4));
    const live = this.boardLive > 0.999 ? 1 : this.boardLive < 0.001 ? 0 : this.boardLive; // fully stops
    shared.uBoardTime.value += dt * live;
    shared.uStill.value = 1 - live;
    this.lighting.blurTarget = boardBlur(this.balanced, this.intro?.done ?? true);
    this.lighting.waveR = this.circuits.waveRadius;
    this.circuits.noScan = this.balanced;
    this.lighting.scanX = this.circuits.scanPosition;
    shared.uFlowTime.value += dt * p.flow;
    shared.uSignalTime.value += dt * p.signalSpeed;
    shared.uDriftTime.value += dt * p.drift * live;
    shared.uPulseTime.value += dt * p.pulseRate;
    if (this.intro?.takeBreathReset()) this.breathPhase = 0; // first inhale when the system comes online
    this.breathPhase += dt * p.breathRate;
    // eased breath: lingers slightly at full inhale / exhale
    const raw = Math.sin(this.breathPhase);
    const breath = Math.sign(raw) * Math.pow(Math.abs(raw), 0.8) * p.breathDepth * (this.intro?.breathGain ?? 1);
    shared.uAlert.value = p.alert;
    shared.uActivity.value = p.activity;
    shared.uAudio.value = this.audio.frame.level * p.audioReactivity;

    // subtle camera parallax (mouse + slow breathing drift); circles stay round
    const k = 1 - Math.exp(-dt * 2.5);
    this.mouseSmooth.lerp(this.mouse, k);
    const drift = this.reduced || this.orbOnly ? 0 : 1;
    this.camera.position.x = (this.mouseSmooth.x * 0.9 + Math.sin(shared.uBoardTime.value * 0.13) * 0.12) * drift;
    this.camera.position.y = (this.mouseSmooth.y * 0.5 + Math.cos(shared.uBoardTime.value * 0.11) * 0.08) * drift;
    this.camera.lookAt(0, 0, 0);

    // the orb's reference loop: only while listening / speaking (waveform is 1 in both and already
    // eased by the state manager), eased again here so it never jumps; each start begins at the pop
    let loop: FrameContext['loop'];
    if (this.intro?.done) {
      const wf = Math.min(1, Math.max(0, p.waveform));
      const w = this.reduced ? 0 : wf * wf * (3 - 2 * wf);
      const target = orbLoop(this.loopT);
      // the voice drives it: the loop runs faster and the ring and ticks push out with the loudness
      const lvl = Math.min(1, this.audio.frame.level * p.audioReactivity);
      if (w < 0.001) {
        this.loopT = 0;
        Object.assign(this.loopS, orbLoop(0), { ring: 1 }); // rest = the layout without the loop
      } else {
        this.loopT += dt * (0.7 + 0.9 * lvl);
        const S = this.loopS;
        const kr = 1 - Math.exp(-dt * 11); // the ring: about 0.1 s to follow the pop
        const kb = 1 - Math.exp(-dt * 8); // brightness curves
        S.ring += (target.ring - S.ring) * kr;
        S.tick += (target.tick - S.tick) * kb;
        S.data += (target.data - S.data) * kb;
        S.far += (target.far - S.far) * kb;
      }
      const S = this.loopS;
      loop = { ring: S.ring + lvl * 0.1, tick: Math.min(1, S.tick + lvl * 0.3), data: S.data, far: S.far, w };
    }

    return { dt, t, params: p, audio: this.audio.frame, breath, board: { live, light: board.light }, loop };
  };

  /** Adaptive quality: step down when the frame rate stays low. */
  private onFrame = (dt: number) => {
    this.perfTimer += dt;
    if (this.perfTimer < 2.5) return;
    this.perfTimer = 0;
    const fps = 1000 / this.anim.avgFrameMs;
    this.stats.fps = Math.round(fps);
    if (fps < 48 && this.quality < QUALITY_LEVELS.length - 1) {
      this.quality++;
      this.stats.quality = QUALITY_LEVELS[this.quality].name;
      this.lighting.build(QUALITY_LEVELS[this.quality], this.width, this.height, this.pixelRatio());
      this.applySize();
      this.anim.avgFrameMs = 16.7;
    }
  };

  dispose() {
    this.anim.stop();
    this.dropBadge();
    this.ro.disconnect();
    window.removeEventListener('pointermove', this.onPointer);
    this.disposers.forEach((d) => d());
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
