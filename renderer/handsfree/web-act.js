// Voice commands that act on the page in the web viewer: fill a field, choose an option,
// press a button, list the fields. Pure module (no DOM), unit-tested in test/web.test.js.
// The match runs on the raw transcript (spaces kept); fields are found by their on-screen label.

const END = '\\s*(?:ครับ|ค่ะ|คะ|หน่อย|ให้หน่อย|นะ|please)*[.!]?$';
const FIELD = '(?:ช่อง|ฟิลด์)';

const RE = {
  typeIn: new RegExp(`^(?:กรอก|พิมพ์|ใส่)\\s*(.+?)\\s*(?:ลงใน|ใน|ที่)\\s*${FIELD}\\s*(.+?)${END}`, 'iu'),
  typeAs: new RegExp(`^(?:กรอก|พิมพ์|ใส่)\\s*${FIELD}\\s*(.+?)\\s*(?:ว่า|เป็น)\\s*(.+?)${END}`, 'iu'),
  typeEn: /^(?:type|enter|fill(?:\s+in)?)\s+(.+?)\s+(?:in|into)\s+(?:the\s+)?(.+?)(?:\s+(?:field|box))?[.!]?$/i,
  selectIn: new RegExp(`^เลือก\\s*(.+?)\\s*(?:ใน|ที่)\\s*(?:${FIELD}|ตัวเลือก|เมนู|ดรอปดาวน์)\\s*(.+?)${END}`, 'iu'),
  selectEn: /^(?:select|choose)\s+(.+?)\s+(?:in|from)\s+(?:the\s+)?(.+?)(?:\s+(?:field|menu|dropdown))?[.!]?$/i,
  press: new RegExp(`^(?:กด|คลิก|คลิ๊ก)\\s*(?:ที่)?\\s*ปุ่ม\\s*(.+?)${END}`, 'iu'),
  pressEn: /^(?:press|click|tap)\s+(?:the\s+)?(.+?)\s+button[.!]?$/i,
  fields: new RegExp(`^(?:ดู${FIELD}(?:กรอก)?|อ่าน${FIELD}(?:กรอก)?|(?:หน้านี้|ในหน้านี้)?มี${FIELD}อะไร(?:บ้าง|ให้กรอก)?|list\\s+(?:the\\s+)?fields)${END}`, 'iu'),
};

/** Raw transcript → { op: 'type'|'select'|'press'|'fields', field?, text?, option? } or null. */
export function parseActCommand(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  let m = RE.typeIn.exec(s) || RE.typeEn.exec(s);
  if (m) return { op: 'type', text: m[1].trim().slice(0, 500), field: m[2].trim().slice(0, 100) };
  m = RE.typeAs.exec(s);
  if (m) return { op: 'type', field: m[1].trim().slice(0, 100), text: m[2].trim().slice(0, 500) };
  m = RE.selectIn.exec(s) || RE.selectEn.exec(s);
  if (m) return { op: 'select', option: m[1].trim().slice(0, 100), field: m[2].trim().slice(0, 100) };
  m = RE.press.exec(s) || RE.pressEn.exec(s);
  if (m) return { op: 'press', field: m[1].trim().slice(0, 100) };
  if (RE.fields.test(s)) return { op: 'fields' };
  return null;
}

const key = (s) => String(s || '').normalize('NFC').toLowerCase().replace(/[่-๋]/g, '').replace(/[^\p{L}\p{N}\p{M}]+/gu, '');

/**
 * Find the control a spoken label means. kinds: which control kinds are allowed.
 * → { hit, others } hit = best control (or null); others = other controls that match as well as the hit
 */
export function matchControl(controls, query, kinds) {
  const q = key(query);
  if (!q) return { hit: null, others: [] };
  const scored = [];
  for (const c of controls || []) {
    if (!kinds.includes(c.kind) || c.disabled) continue;
    const k = key(c.label);
    if (!k) continue;
    const s = k === q ? 3 : k.startsWith(q) || q.startsWith(k) ? 2 : k.includes(q) ? 1 : 0;
    if (s) scored.push({ c, s });
  }
  if (!scored.length) return { hit: null, others: [] };
  const top = Math.max(...scored.map((x) => x.s));
  const best = scored.filter((x) => x.s === top).map((x) => x.c);
  return { hit: best[0], others: best.slice(1) };
}
