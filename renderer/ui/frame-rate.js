// How often the home screen redraws for each graphics quality. Pure, for tests.
// high: every display frame. balanced: 30 fps at rest, 60 while busy. low: 30 fps.

const RESTING = new Set(['STANDBY', 'WAKE_LISTENING']);

export function normQuality(q) {
  return q === 'low' || q === 'balanced' ? q : 'high';
}

/** Minimum ms between two redraws (0 = no limit). */
export function frameStep(quality, state, speaking) {
  if (quality === 'low') return 1000 / 30;
  if (quality !== 'balanced') return 0;
  return !speaking && RESTING.has(state) ? 1000 / 30 : 1000 / 60;
}

/**
 * null = skip this display frame, otherwise the time the next redraw is due.
 * Keeping a schedule (not "time since last draw") holds the average rate on any monitor.
 */
export function nextDue(now, due, step) {
  if (now < due - 1) return null;
  return Math.max(due + step, now);
}
