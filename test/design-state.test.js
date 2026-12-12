'use strict';
const test = require('node:test');
const assert = require('node:assert');

test('designState maps every app state onto one of the six design looks', async () => {
  const { designState, DESIGN_STATES } = await import('../renderer/ui/design-state.js');
  const cases = {
    STANDBY: 'IDLE', WAKE_LISTENING: 'IDLE', WAKE_DETECTED: 'IDLE',
    LISTENING: 'LISTENING', FOLLOW_UP: 'LISTENING',
    TRANSCRIBING: 'THINKING', THINKING: 'THINKING', STREAMING: 'THINKING',
    TOOL_RUNNING: 'PROCESSING', AWAITING_APPROVAL: 'PROCESSING',
    SPEAKING: 'SPEAKING', ERROR: 'ERROR',
  };
  for (const [app, look] of Object.entries(cases)) assert.strictEqual(designState(app), look, app);
  assert.strictEqual(designState('SOMETHING_NEW'), 'IDLE');
  assert.strictEqual(designState(undefined), 'IDLE');
  for (const look of Object.values(cases)) assert.ok(DESIGN_STATES.includes(look));
});
