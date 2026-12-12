import type { AudioFrame } from './AudioSource';
import type { VisualParams } from './JarvisStateManager';

export interface FrameContext {
  /** Clamped seconds since last frame. */
  dt: number;
  /** Seconds since start. */
  t: number;
  params: VisualParams;
  /** Orb breathing, −1..1 (shared so every breathing part stays in sync). */
  breath: number;
  audio: AudioFrame;
}

export interface Updatable {
  update(ctx: FrameContext): void;
}

/**
 * Single requestAnimationFrame loop. Every subsystem receives delta time so
 * motion is frame-rate independent. Also measures frame time for the
 * adaptive-quality controller.
 */
export class AnimationManager {
  private items: Updatable[] = [];
  private raf = 0;
  private last = 0;
  private t = 0;
  private running = false;

  /** Rolling average frame time (ms). */
  avgFrameMs = 16.7;
  onFrame: ((dt: number, t: number) => void) | null = null;

  add(...u: Updatable[]) {
    this.items.push(...u);
  }

  start(getCtx: (dt: number, t: number) => FrameContext, render: () => void) {
    this.running = true;
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      const rawMs = now - this.last;
      this.last = now;
      // ignore huge gaps (tab hidden) for perf stats; clamp dt for motion
      if (rawMs < 250) this.avgFrameMs += (rawMs - this.avgFrameMs) * 0.05;
      const dt = Math.min(rawMs / 1000, 0.1);
      this.t += dt;
      const ctx = getCtx(dt, this.t);
      for (const it of this.items) it.update(ctx);
      this.onFrame?.(dt, this.t);
      render();
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }
}
