'use strict';
// How fast JARVIS works on a web page, in five steps. Level 1 is the old pace (made to be watched);
// level 5 skips the show: text goes in at once and the page is read as soon as it is quiet.
// Faster is also more robot-like to sites that watch for it, so the default is the middle step.

const LEVELS = [
  { level: 1, name: 'ดูตามทัน', factor: 1, keyGapMs: 45, keySteps: 80, observeQuiet: 500, readQuiet: 800, scrollMs: 700, hoverMs: 250, pollFactor: 1 },
  { level: 2, name: 'คล่อง', factor: 0.7, keyGapMs: 25, keySteps: 60, observeQuiet: 400, readQuiet: 600, scrollMs: 500, hoverMs: 200, pollFactor: 0.8 },
  { level: 3, name: 'เร็ว', factor: 0.45, keyGapMs: 12, keySteps: 40, observeQuiet: 300, readQuiet: 450, scrollMs: 350, hoverMs: 150, pollFactor: 0.6 },
  { level: 4, name: 'มืออาชีพ', factor: 0.25, keyGapMs: 5, keySteps: 20, observeQuiet: 200, readQuiet: 300, scrollMs: 250, hoverMs: 100, pollFactor: 0.4 },
  { level: 5, name: 'สายฟ้า', factor: 0.1, keyGapMs: 0, keySteps: 1, observeQuiet: 120, readQuiet: 200, scrollMs: 150, hoverMs: 60, pollFactor: 0.3 },
];
const DEFAULT_LEVEL = 3;

/** @param {unknown} level 1..5 (anything else = the default) */
function speedProfile(level) {
  const n = Math.round(Number(level));
  return LEVELS[(n >= 1 && n <= 5 ? n : DEFAULT_LEVEL) - 1];
}

module.exports = { speedProfile, LEVELS, DEFAULT_LEVEL };
