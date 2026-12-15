// Spoken startup briefing: built only from real facts (folder, git changes, reminders, failed checks).
// Pure module, no DOM.

const FAIL_WORDS = { core: 'แกนระบบ', mic: 'ไมโครโฟน', voice: 'เสียงพูด', stt: 'ถอดเสียง' };

/**
 * @param {{cwd?: string, changedFiles?: number|null, remindersToday?: number, failed?: string[]}} f
 * @returns {string} short Thai text, '' when there is nothing to say
 */
export function buildBrief({ cwd, changedFiles, remindersToday = 0, failed = [] } = {}) {
  const parts = [];
  if (failed.length) {
    const names = failed.map((id) => FAIL_WORDS[id] || id).join(' กับ ');
    parts.push(`ระบบ${names}ยังไม่พร้อมครับ`);
  }
  if (cwd) {
    const name = String(cwd).split(/[\\/]/).filter(Boolean).pop();
    parts.push(`ตอนนี้อยู่โฟลเดอร์ ${name}`);
    if (Number.isInteger(changedFiles)) {
      parts.push(changedFiles > 0 ? `มีไฟล์ที่แก้ค้างอยู่ ${changedFiles} ไฟล์` : 'ไม่มีไฟล์แก้ค้าง');
    }
  } else {
    parts.push('ยังไม่ได้เลือกโฟลเดอร์งาน');
  }
  if (remindersToday > 0) parts.push(`วันนี้มีเตือนความจำ ${remindersToday} รายการ`);
  return parts.join(' ') + (parts.length ? 'ครับ' : '');
}
