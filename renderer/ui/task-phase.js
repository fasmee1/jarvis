// Thai label for the task status pill while a tool runs: what it does, and on which file when there is one.
// Pure module (no DOM) so node --test can import it.

const VERBS = {
  Read: 'กำลังอ่าน',
  Write: 'กำลังเขียน',
  Edit: 'กำลังแก้',
  MultiEdit: 'กำลังแก้',
  NotebookEdit: 'กำลังแก้',
  Bash: 'กำลังรันคำสั่ง',
  PowerShell: 'กำลังรันคำสั่ง',
  Glob: 'กำลังค้นไฟล์',
  Grep: 'กำลังค้นข้อความ',
  WebSearch: 'กำลังค้นเว็บ',
  WebFetch: 'กำลังเปิดเว็บ',
  Task: 'กำลังส่งงานให้ subagent',
  Agent: 'กำลังส่งงานให้ subagent',
};

const MAX_TARGET = 40;

const base = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || '';

function targetOf(name, input) {
  if (!input || typeof input !== 'object') return '';
  if (input.file_path) return base(input.file_path);
  if (input.notebook_path) return base(input.notebook_path);
  if (name === 'Glob' && input.pattern) return String(input.pattern);
  if (name === 'Grep' && input.pattern) return `"${input.pattern}"`;
  if (name === 'WebSearch' && input.query) return String(input.query);
  return '';
}

/** "กำลังอ่าน app.js" for Read on D:\x\app.js; "กำลังใช้ Foo" for tools without a verb. */
export function toolPhase(name, input) {
  const n = String(name || '');
  if (!n) return 'กำลังทำงาน';
  const verb = VERBS[n] || `กำลังใช้ ${n}`;
  const t = targetOf(n, input).replace(/\s+/g, ' ').trim();
  if (!t) return verb;
  return `${verb} ${t.length > MAX_TARGET ? `${t.slice(0, MAX_TARGET - 1)}…` : t}`;
}

const SLOW_MS = 5000; // nothing new for this long: say why we are waiting
const VERY_SLOW_MS = 15000;

/** The pill text, with a plain explanation once a wait gets long. quietMs: time since the last sign of progress. */
export function waitPhase(phase, { state, quietMs = 0, compacting = false } = {}) {
  if (!phase || state === 'AWAITING_APPROVAL') return phase;
  if (compacting) return 'กำลังย่อบทสนทนาที่ยาว รอสักครู่';
  if (quietMs < SLOW_MS) return phase;
  if (state === 'TOOL_RUNNING') return `${phase} · ขั้นนี้ใช้เวลาหน่อย`;
  if (state === 'THINKING') return quietMs < VERY_SLOW_MS ? 'รอ Claude เริ่มตอบ' : 'Claude ตอบช้ากว่าปกติ ยังรออยู่';
  if (state === 'STREAMING') return 'รอข้อความส่วนต่อไป';
  return phase;
}
