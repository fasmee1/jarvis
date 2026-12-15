// Real facts for the startup briefing. No shell string building: git is run with an argument list.
const { execFileSync } = require('child_process');

/** Number of changed or untracked files in the git repo at cwd, or null when unknown. */
function countChangedFiles(cwd) {
  if (!cwd) return null;
  try {
    const out = execFileSync('git', ['status', '--porcelain'], {
      cwd, encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.split('\n').filter((l) => l.trim()).length;
  } catch {
    return null;
  }
}

/** Reminders due from now until the end of today (local time). */
function countRemindersToday(items, now = Date.now()) {
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  return (items || []).filter((r) => r && r.at >= now && r.at <= end.getTime()).length;
}

function startupInfo({ cwd, reminders, now }) {
  return {
    changedFiles: countChangedFiles(cwd),
    remindersToday: countRemindersToday(reminders ? reminders.list() : [], now),
  };
}

module.exports = { countChangedFiles, countRemindersToday, startupInfo };
