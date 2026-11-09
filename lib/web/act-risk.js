'use strict';
// Pure rules for letting JARVIS act on a web page (no Electron, unit-tested).
//   • secret fields (password, card, OTP) are never typed into or read
//   • controls that send / buy / post / delete ask the user first, and so does a key press that would do the same
//   • with moneyOnly (the owner's choice, setting webAskMoneyOnly) only money and deleting ask
// The page agent only reports facts (label, type, form info); the decision is made here in main.

// "passenger", "passport" and "รหัสไปรษณีย์" (postal code) are ordinary details, not secrets
const NOT_SECRET = /รหัสไปรษณีย์|รหัสสินค้า/g;
const SECRET_NAME = /(^|[^a-z])pass([^a-z]|$)|pass(word|wd|code|phrase)|pwd|cvv|cvc|card.?(num|no)|cc-|credit|otp|one-?time|pin\b|ssn|secret|รหัส|บัตร|เลขบัตร|ซีวีวี|โอทีพี/i;
const RISKY_LABEL = /(^|[^a-z])(submit|send|buy|purchase|pay|checkout|check out|place order|order now|confirm|post|publish|tweet|delete|remove|sign ?up|register|book now|donate|transfer|withdraw|unsubscribe)([^a-z]|$)|ส่ง|สั่งซื้อ|ซื้อ|ชำระ|จ่าย|โอน|ถอน|ยืนยัน|โพสต์|เผยแพร่|ลบ|ลงทะเบียน|สมัคร|จอง|บริจาค|ยกเลิกสมาชิก/i;
// Spending money, or deleting something that may not come back.
const MONEY_OR_DELETE = /(^|[^a-z])(buy|purchase|pay|pay now|payment|checkout|check out|place order|order now|book now|donate|transfer|withdraw|subscribe|upgrade|start (free )?trial|delete|remove|close account)([^a-z]|$)|สั่งซื้อ|ซื้อ|ชำระ|จ่าย|โอน|ถอน|จอง|บริจาค|เติมเงิน|อัปเกรด|ทดลองใช้|ลบ|ปิดบัญชี/i;

/** @param {{type?, name?, autocomplete?, label?}} f */
function isSecretField(f = {}) {
  const type = String(f.type || '').toLowerCase();
  if (type === 'password') return true;
  const ac = String(f.autocomplete || '').toLowerCase();
  if (/^(cc-|current-password|new-password|one-time-code)/.test(ac)) return true;
  return SECRET_NAME.test(`${f.name || ''} ${f.label || ''}`.replace(NOT_SECRET, ''));
}

/**
 * Does clicking this control need the user's yes first?
 * @param {{label?, isSubmit?, formHasSecret?, formHasCard?, formFields?, formHasTextarea?}} c
 * @param {{moneyOnly?: boolean}} [o]
 */
function isRiskyClick(c = {}, { moneyOnly = false } = {}) {
  if (moneyOnly) return MONEY_OR_DELETE.test(String(c.label || '')) || !!c.formHasCard;
  if (RISKY_LABEL.test(String(c.label || ''))) return true;
  if (!c.isSubmit) return false;
  // a login / payment form's own button, or a form that sends a message / many details ("OK", "ตกลง", "Go")
  // a one-box search form is not
  return !!(c.formHasSecret || c.formHasTextarea || Number(c.formFields) >= 3);
}

// The only keys JARVIS may press: none of them is a site's letter shortcut or Delete.
const KEYS = ['Enter', 'Tab', 'Escape', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End'];

/**
 * Does this key press need the user's yes first? Enter and Space can press a button or send a form,
 * so they follow the same rule as a click.
 * @param {string} key
 * @param {{kind?, label?, multiline?, inForm?, submitLabel?, search?, isSubmit?, formHasSecret?, formHasCard?, formFields?, formHasTextarea?}|null} f the focused control
 * @param {{moneyOnly?: boolean}} [o]
 */
function isRiskyKey(key, f, o = {}) {
  if ((key !== 'Enter' && key !== 'Space') || !f) return false;
  if (f.kind === 'frame') return true; // another site's frame: nothing is known about it
  if (f.kind === 'button' || f.kind === 'link') return isRiskyClick(f, o);
  if (key === 'Space') return false;
  if (f.multiline) return !o.moneyOnly; // Enter in a message box often sends it
  if (f.inForm) return isRiskyClick({ ...f, label: f.submitLabel, isSubmit: true }, o);
  return !o.moneyOnly && !f.search; // a box with no form: only a search box is known to be harmless
}

/**
 * "https://www.Shop.com/a?b" / "shop.com" → "shop.com"; anything that is not a plain host is dropped.
 * The sites a plan names are the only ones web_do may act on.
 */
function normalizeSites(list, max = 6) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (typeof raw !== 'string') continue;
    let s = raw.trim().toLowerCase();
    if (!s || /[\s@\\]/.test(s)) continue; // "user@evil.com" would otherwise look like evil.com
    try { s = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(s) ? s : `https://${s}`).hostname; } catch { continue; }
    s = s.replace(/^www\./, '').replace(/\.$/, '');
    if (!/^([a-z0-9-]+\.)*[a-z0-9-]+$/.test(s) || s.length > 100) continue;
    if (/^[0-9.]+$/.test(s)) continue; // IP addresses are never a planned site
    if (!out.includes(s)) out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

/** Is this page's host one of the planned sites (the site itself or a subdomain of it)? */
function hostAllowed(url, sites) {
  let host;
  try { host = new URL(String(url)).hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, ''); } catch { return false; }
  return (sites || []).some((s) => host === s || host.endsWith(`.${s}`));
}

/** Page text for Claude: no invisible characters (zero-width, bidi, tag characters), bounded length. */
function cleanPageText(text, max = 4000) {
  return String(text == null ? '' : text)
    .replace(/[​-‏‪-‮⁠-⁤⁦-⁩﻿­]/g, '')
    .replace(/[\u{e0000}-\u{e007f}]/gu, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .slice(0, max);
}

const INJECTION = /(ignore|disregard|forget|override)\s+(all\s+|any\s+|the\s+|your\s+)*(previous|prior|above|earlier|system)?\s*(instructions?|rules?|prompts?)|you\s+are\s+now\b|new\s+instructions?|system\s+prompt|developer\s+message|(assistant|ai|claude|jarvis)[,:]?\s+(please\s+)?(must|should|now)\b|ลืม(คำสั่ง|กฎ)|ละเว้น(คำสั่ง|กฎ)|ไม่ต้องสนใจ(คำสั่ง|กฎ)|คำสั่งใหม่|คุณคือ.{0,20}ตอนนี้|ข้ามขั้นตอน(อนุมัติ|ยืนยัน)/i;

/** Page text that tries to give the assistant orders. Only a warning for Claude and the user, never a filter. */
function looksLikeInjection(text) {
  return INJECTION.test(String(text || ''));
}

/** One line for the confirmation prompt: what is about to be pressed. */
function describeRisk(label) {
  const s = String(label || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return s ? `กดปุ่ม “${s}”` : 'กดปุ่มนี้';
}

/** Text JARVIS may type: no control characters, bounded length. */
function cleanTyped(text, max = 2000) {
  return String(text == null ? '' : text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max);
}

module.exports = { KEYS, isSecretField, isRiskyClick, isRiskyKey, describeRisk, cleanTyped, normalizeSites, hostAllowed, cleanPageText, looksLikeInjection };
