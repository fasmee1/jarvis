// Calm style holographic HUD (vendor/hud-design.min.js): app state → design state (pure).
// The design has six looks: IDLE, LISTENING, THINKING, SPEAKING, PROCESSING, ERROR.

export const DESIGN_STATES = ['IDLE', 'LISTENING', 'THINKING', 'SPEAKING', 'PROCESSING', 'ERROR'];

export function designState(state) {
  switch (state) {
    case 'LISTENING': case 'FOLLOW_UP': return 'LISTENING';
    case 'TRANSCRIBING': case 'THINKING': case 'STREAMING': return 'THINKING';
    case 'TOOL_RUNNING': case 'AWAITING_APPROVAL': return 'PROCESSING';
    case 'SPEAKING': return 'SPEAKING';
    case 'ERROR': return 'ERROR';
    default: return 'IDLE'; // STANDBY, WAKE_LISTENING, WAKE_DETECTED, unknown
  }
}

/**
 * Motion "balanced": the board behind the orb moves only while thinking / working.
 * live = 1 the background animates, 0 it holds still. light = share of the light flowing into the orb.
 */
export function boardMotion(balanced, design, introDone = true) {
  if (!balanced || !introDone) return { live: 1, light: 1 };
  return design === 'THINKING' || design === 'PROCESSING' ? { live: 1, light: 0.5 } : { live: 0, light: 0.5 };
}

/**
 * Minimum ms between two redraws of the design (0 = every display frame).
 * fps 30 (setting): every state in full and balanced motion; a moving orb still gets 60.
 * fps 60: full motion is not limited, balanced motion rests at 30.
 */
export function designFrameStep(balanced, design, introDone = true, moving = false, fps = 60) {
  if (!introDone) return 0;
  if (fps === 30) return moving ? 1000 / 60 : 1000 / 30;
  if (!balanced) return 0;
  return design === 'IDLE' && !moving ? 1000 / 30 : 1000 / 60;
}

/** Motion "balanced": stop drawing the design while a full-screen page covers it. */
export function designHidden(balanced, covered, introDone = true) {
  return !!(balanced && covered && introDone);
}

/** Motion "balanced": 1 = soften the board behind the orb (in every state), 0 = sharp. */
export function boardBlur(balanced, introDone = true) {
  return balanced && introDone ? 1 : 0;
}

/** Motion "balanced": no glow, no anti-aliasing, no colour fringes or grain, brighter. Otherwise the level as it is. */
export function balancedQuality(level, balanced) {
  if (!balanced) return level;
  return { ...level, msaa: 0, glow: false, chroma: 0, grain: 0, exposure: 1.4 };
}
