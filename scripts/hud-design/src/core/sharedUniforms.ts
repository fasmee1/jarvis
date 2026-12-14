import { Color } from 'three';
import { PALETTE } from './palette';

/**
 * Uniform objects shared by reference across every holographic material.
 * Updating `.value` here updates all materials at once (no per-material work).
 *
 * Clocks are *accumulated* (dt × rate) rather than `time × rate`, so a state
 * change that alters a rate never makes an animation jump.
 */
export const shared = {
  uTime: { value: 0 },
  /** Background clock: stops while the board holds still (motion "balanced"). */
  uBoardTime: { value: 0 },
  /** 0 = background animates, 1 = held still (no blinking). */
  uStill: { value: 0 },
  /** Ring / energy flow clock (scaled by state activity). */
  uFlowTime: { value: 0 },
  /** Circuit signal clock (scaled by signal speed). */
  uSignalTime: { value: 0 },
  /** Core light-pulse clock (slow in IDLE). */
  uPulseTime: { value: 0 },
  /** Particle drift clock. */
  uDriftTime: { value: 0 },
  /** World units covered by one device pixel at z = 0 (for minimum line widths). */
  uWorldPerPx: { value: 0.01 },
  /** Converts world-space point size into pixels: bufferHeight / (2·tan(fov/2)). */
  uProjScale: { value: 1000 },
  /** 1 = the soft halos drawn into the shapes, 0 = crisp (motion "balanced"). */
  uHalo: { value: 1 },
  /** 0..1: circuit traces thicken where the wave and the scan line pass (balanced, thinking). */
  uThick: { value: 0 },
  uAlert: { value: 0 },
  uActivity: { value: 0 },
  uAudio: { value: 0 },
  uRed: { value: new Color(PALETTE.red) },
};

export type SharedUniforms = typeof shared;
