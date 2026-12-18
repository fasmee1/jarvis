import { nextDue } from '../../../../renderer/ui/frame-rate.js';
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
  /** Background behind the orb: live 0..1, and the share of light flowing into the orb. */
  board: { live: number; light: number };
  /**
   * The orb's reference loop (renderer/ui/orb-loop.js) and how much of it shows (w, 0..1: full while
   * idle, fading out while listening / thinking / speaking). Absent while the boot intro runs.
   */
  loop?: { ring: number; tick: number; data: number; far: number; w: number };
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
  /** Minimum ms between two redraws (0 = every display frame). */
  step: () => number = () => 0;
  private due = 0;

  add(...u: Updatable[]) {
    this.items.push(...u);
  }

  start(getCtx: (dt: number, t: number) => FrameContext, render: () => void) {
    this.running = true;
    this.last = performance.now();
    this.due = 0;
    const loop = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      const step = this.step();
      const due = nextDue(now, this.due, step);
      if (due == null) return;
      this.due = due;
      const rawMs = now - this.last;
      this.last = now;
      // ignore huge gaps (tab hidden) for perf stats; clamp dt for motion.
      // A 30 fps cap is not a slow machine: keep it out of the adaptive quality average.
      if (rawMs < 250 && step < 20)this.avgFrameMs += (rawMs - this.avgFrameMs) * 0.05;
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
