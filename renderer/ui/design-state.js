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
