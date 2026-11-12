'use strict';
// Picks a Claude model alias from the kind of task. Pure keyword rules, no extra model call.
//   planning: documents / tech choice -> opus, the interview itself -> sonnet
//   web search, sign-up, Google       -> haiku
//   writing / fixing code             -> sonnet
//   anything else                     -> null (keep the model already in use)
// A switch restarts the CLI and drops the prompt cache, so once the conversation is long the
// current model is kept (CONTEXT_KEEP).

const SONNET = 'claude-sonnet-5-5'; // coding always gets this exact version, not the moving "sonnet" alias
const CONTEXT_KEEP = 30000; // tokens in use above which the model is not switched
const PLAN = /(ออกแบบระบบ|สถาปัตยกรรม|ออกแบบ\s*(?:โครงสร้าง|ฐานข้อมูล)|architecture|roadmap)/i;
const PLAN_DOC = /(เอกสารขอบเขต|เลือกเทคโนโลยี|เทคโนโลยี|tech\s*stack|แผนผัง|สถาปัตยกรรม|architecture)/i;
const WEB = /(เว็บ|กูเกิล|google|gmail|อีเมล|ปฏิทิน|ไดรฟ์|drive|สมัคร|ลงทะเบียน|เที่ยวบิน|ตั๋ว|โรงแรม|หอพัก|ราคา|ข่าว|อากาศ|พยากรณ์|ยูทูป|youtube|เปิดเพลง|เปิดคลิป|ค้นหาข้อมูล|ค้นข้อมูล|หาข้อมูล|รีวิว)/i;
const CODE = /(โค้ด|โค๊ด|โค็ด|code|บั๊ก|บัก|bug|ฟังก์ชัน|function|เทสต์|\btest\b|แก้(?:ไข)?\s*(?:ไฟล์|โปรแกรม|ระบบ)|เขียน\s*(?:โปรแกรม|สคริปต์|script)|คอมไพล์|อัปโหลดโค้ด|arduino|อาดูโน่|refactor|คอมมิต|commit|\bnpm\b|\bgit\b)/i;

/**
 * @param {string} text user message
 * @param {{codingMode?:boolean, planningMode?:boolean, ctxTokens?:number}} [o]
 * @returns {'opus'|'sonnet'|'haiku'|null}
 */
function pickModel(text, o = {}) {
  const t = String(text || '').trim();
  if (!t || t.startsWith('/')) return null;
  if ((o.ctxTokens || 0) > CONTEXT_KEEP) return null;
  if (o.planningMode) return PLAN_DOC.test(t) ? 'opus' : SONNET;
  if (PLAN.test(t)) return 'opus';
  if (WEB.test(t) && !/โค้ด|โค๊ด|code|บั๊ก|bug|ฟังก์ชัน/i.test(t)) return 'haiku';
  if (o.codingMode || CODE.test(t)) return SONNET;
  return null;
}

module.exports = { pickModel, CONTEXT_KEEP, SONNET };
