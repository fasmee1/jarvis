'use strict';
// Web Viewer page reader (main process): page → extracted content → summary.
//
//   did-stop-loading → inject the agent (isolated world) → wait for the DOM to
//   settle (800 ms quiet, ≤ 8 s) → extract → captcha / login wall? → summarize
//
// A newer navigation cancels older work (the summarizer process is killed).
// A blocked page keeps the notice up; once the user gets past it the next
// navigation is read automatically.

const fs = require('fs');
const path = require('path');
const { blockedSignals, readingMinutes } = require('./page-text');
const { KEYS, isSecretField, isRiskyClick, isRiskyKey, describeRisk, cleanTyped } = require('./act-risk');

let agentSource = null;
function agent() {
  if (!agentSource) {
    const read = (p) => fs.readFileSync(p, 'utf8');
    const readability = read(require.resolve('@mozilla/readability/Readability.js'));
    agentSource = [readability, read(path.join(__dirname, 'page-text.js')), read(path.join(__dirname, 'page-agent.js'))].join('\n;\n');
  }
  return agentSource;
}

const REF = /^p\d{1,6}$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { speedProfile } = require('./speed'); // typing pace, waits and arrow speed (setting webSpeed, 1-5)

function fmtDate(s) {
  if (!s) return '';
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return String(s).slice(0, 40);
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
}

class PageReader {
  /** o: { browser: WebBrowser | ChromeBrowser, summarizer?: Summarizer, send(channel, payload), pdf?: PdfReader, log?(msg), rules?(): {moneyOnly}, show?: boolean (let the user watch: arrow, letter-by-letter typing) } */
  constructor(o) {
    this.o = o;
    this.b = o.browser;
    this.st = new Map(); // tabId → { ac, ex, question, nav }
    this.b.onSettled = (tab) => {
      const auto = this.o.autoSummary ? this.o.autoSummary() : true;
      if (!tab.agent && auto) { this.read(tab, 'full').catch(() => {}); return; }
      if (!tab.agent) { this._send(tab.id, { state: 'failed', error: 'ยังไม่ได้สรุปหน้านี้ (ประหยัดโทเคน) · พูดว่า “สรุปหน้านี้” ถ้าอยากให้สรุป' }); return; }
      // JARVIS is working on this page: no automatic summary; the panel says so instead of a skeleton that never ends
      this._send(tab.id, { state: 'failed', error: 'JARVIS กำลังใช้หน้านี้ตามที่คุณสั่ง จึงยังไม่ได้สรุป · พูดว่า “สรุปหน้านี้” ถ้าอยากให้สรุป' });
    };
    this.b.onClosed = (id) => this.drop(id);
  }

  /** Which actions ask first (lib/web/act-risk.js). */
  _rules() {
    return this.o.rules ? this.o.rules() : {};
  }

  _s(id) {
    let s = this.st.get(id);
    if (!s) this.st.set(id, (s = { ac: null, ex: null, question: '' }));
    return s;
  }

  drop(id) {
    const s = this.st.get(id);
    if (s && s.ac) s.ac.abort();
    this.st.delete(id);
    if (this.o.pdf) this.o.pdf.drop(id);
  }

  /** The user's question for this page (answered first in the next summary). */
  setQuestion(id, q) {
    this._s(id).question = String(q || '').slice(0, 500);
  }

  _send(id, data) {
    this.o.send('web:summary', { tabId: id, ...data });
  }

  /** The current speed step. */
  _p() {
    return speedProfile(this.o.speed ? this.o.speed() : undefined);
  }

  async _inject(tab) {
    const has = await this.b.run(tab.id, 'typeof window.__jv === "object" && window.__jv.v === 5');
    if (!has) await this.b.run(tab.id, `${agent()}\n;true`);
    // speed of the drawn arrow and the gentle scroll (an older injected script may not have setSpeed)
    await this.b.run(tab.id, `window.__jv.setSpeed && window.__jv.setSpeed(${this._p().factor})`);
  }

  /** Extract the page (from the top, or what's after the scroll position). */
  async extract(tab, from = 'top') {
    const s = this._s(tab.id);
    s.pdf = !!(this.o.pdf && (await this.o.pdf.isPdf(tab)));
    if (s.pdf) return this.o.pdf.extract(tab);
    await this._inject(tab);
    await this.b.run(tab.id, `window.__jv.settle(${this._p().readQuiet}, 8000)`);
    const ex = await this.b.run(tab.id, `window.__jv.extract(${JSON.stringify({ from })})`);
    if (!ex || !Array.isArray(ex.passages)) throw new Error('อ่านหน้าเว็บไม่ได้');
    return ex;
  }

  source(ex, tab) {
    const text = ex.passages.map((p) => p.text).join(' ');
    let site = ex.siteName;
    if (!site) { try { site = new URL(ex.url).hostname.replace(/^www\./, ''); } catch { site = ''; } }
    return {
      siteName: site,
      title: ex.title || (tab && tab.st.title) || '',
      url: ex.canonical && /^https?:/i.test(ex.canonical) ? ex.canonical : ex.url,
      published: fmtDate(ex.published),
      author: ex.author || '',
      readingMin: readingMinutes(text),
      image: (ex.images || [])[0] || '',
    };
  }

  /**
   * Read + summarize a tab. mode 'full' (from the top) | 'continue' (after the
   * scroll position). Results go to the renderer as web:summary events.
   */
  async read(tab, mode = 'full', { force = false } = {}) {
    const s = this._s(tab.id);
    // a PDF jumping to #page=N reloads the viewer: same file, same summary
    const base = tab.wc.getURL().replace(/#.*$/, '');
    if (!force && mode === 'full' && !s.question && s.pdfReady && s.pdfReady.base === base) {
      this._send(tab.id, s.pdfReady.payload);
      return;
    }
    if (s.ac) s.ac.abort();
    const ac = new AbortController();
    s.ac = ac;
    const nav = tab.nav;
    const stale = () => ac.signal.aborted || tab.nav !== nav || !this.b.tab(tab.id);
    this._send(tab.id, { state: 'loading', mode });
    try {
      const ex = await this.extract(tab, mode === 'continue' ? 'scroll' : 'top');
      if (stale()) return;
      const source = this.source(ex, tab);
      const blocked = ex.blockSignals ? blockedSignals({ ...ex.blockSignals, status: tab.st.status }) : { blocked: false };
      if (blocked.blocked && mode === 'full') {
        s.ex = null;
        this._send(tab.id, { state: 'blocked', kind: blocked.kind, source });
        return;
      }
      if (!ex.passages.length && !ex.description) {
        this._send(tab.id, { state: 'failed', error: 'ไม่พบเนื้อหาที่อ่านได้ในหน้านี้', source });
        return;
      }
      s.ex = ex;
      if (!ex.passages.length) ex.passages = [{ id: 'p0', tag: 'p', text: ex.description, section: '' }];
      const question = mode === 'full' ? s.question : '';
      const r = await this.o.summarizer.summarize(ex, { question, signal: ac.signal });
      if (stale()) return;
      if (question) s.question = '';
      const tall = ex.scroll && ex.scroll.h > ex.scroll.view * 2.5;
      const payload = {
        state: 'ready',
        mode,
        source,
        tldr: r.tldr,
        translatedFrom: r.translatedFrom,
        keyPoints: r.keyPoints,
        keyData: r.keyData,
        tables: (ex.tables || []).slice(0, 3).map((t) => ({ caption: t.caption, columns: t.columns, rows: t.rows })),
        answer: r.answer ? { question, ...r.answer } : null,
        injection: r.injection,
        more: r.more || (mode === 'full' && !!tall),
      };
      s.pdfReady = s.pdf && mode === 'full' ? { base, payload } : null;
      this._send(tab.id, payload);
    } catch (err) {
      if (stale() || (err && err.name === 'AbortError')) return;
      this._log(`read ${tab.id}: ${err && err.message}`);
      this._send(tab.id, { state: 'failed', error: friendly(err) });
    }
  }

  /** "ถามหน้านี้" → { ok, text, refs, found } */
  async ask(id, question) {
    const tab = this.b.tab(id);
    if (!tab) return { ok: false, error: 'ไม่พบแท็บ' };
    const s = this._s(id);
    try {
      let ex = s.ex;
      if (!ex || ex.url !== tab.wc.getURL()) ex = s.ex = await this.extract(tab, 'top');
      const r = await this.o.summarizer.ask(ex, question);
      return { ok: true, ...r };
    } catch (err) {
      return { ok: false, error: friendly(err) };
    }
  }

  async highlight(id, ref) {
    const tab = this.b.tab(id);
    if (!tab || !REF.test(String(ref))) return false;
    if (this._s(id).pdf) return this.o.pdf.highlight(tab, ref);
    await this._inject(tab);
    return !!(await this.b.run(tab.id, `window.__jv.highlight(${JSON.stringify(ref)})`));
  }

  async scroll(id, dir) {
    const tab = this.b.tab(id);
    if (!tab) return false;
    await this._inject(tab);
    return !!(await this.b.run(tab.id, `window.__jv.scroll(${JSON.stringify(dir)})`));
  }

  /**
   * "คลิกลิงก์ <text>": links are followed (navigation only). A button or form
   * control is reported back and clicked only with confirmed = true (the user
   * confirmed it on screen).
   */
  async clickLink(id, text, confirmed = false) {
    const tab = this.b.tab(id);
    if (!tab) return { ok: false, error: 'ไม่พบแท็บ' };
    await this._inject(tab);
    const r = await this.b.run(tab.id, `window.__jv.findLink(${JSON.stringify(String(text).slice(0, 200))})`);
    if (r && r.kind === 'link' && /^https?:\/\//i.test(r.href)) {
      tab.st.jarvis = true;
      tab.wc.loadURL(r.href).catch(() => {});
      return { ok: true, kind: 'link', label: r.label };
    }
    if (r && r.kind === 'button' && REF.test(r.ref)) {
      if (!confirmed) return { ok: false, kind: 'button', label: r.label };
      await this.b.run(tab.id, `window.__jv.clickButton(${JSON.stringify(r.ref)})`, { userGesture: true });
      return { ok: true, kind: 'button', label: r.label };
    }
    return { ok: false, kind: 'none', error: `ไม่พบลิงก์ “${String(text).slice(0, 60)}” ในหน้านี้` };
  }

  /**
   * The controls on the page, numbered (ref "p12"), so JARVIS can say which one to use.
   * Secret fields are marked and their value is never included.
   */
  async observe(id) {
    const tab = this.b.tab(id);
    if (!tab) return { ok: false, error: 'ไม่พบแท็บ' };
    if (this._s(id).pdf) return { ok: false, error: 'หน้านี้เป็นไฟล์ PDF ไม่มีช่องให้กรอก' };
    try {
      await this._inject(tab);
      await this.b.run(tab.id, `window.__jv.settle(${this._p().observeQuiet}, 4000)`);
      const r = await this.b.run(tab.id, 'window.__jv.observe()');
      if (!r || !Array.isArray(r.controls)) return { ok: false, error: 'อ่านหน้าเว็บไม่ได้' };
      const controls = r.controls.map((c) => {
        const secret = c.kind === 'input' && isSecretField(c);
        const o = { ref: c.ref, kind: c.kind, label: c.label, disabled: c.disabled };
        if (secret) o.secret = true;
        else if (c.value) o.value = c.value;
        if (c.kind === 'checkbox' || c.kind === 'radio') o.checked = c.checked;
        if (c.options) o.options = c.options;
        if (c.host) o.host = c.host;
        if (c.kind === 'button' || c.kind === 'link') o.risky = isRiskyClick(c, this._rules());
        return o;
      });
      return { ok: true, url: r.url, title: r.title, controls };
    } catch (err) {
      return { ok: false, error: friendly(err) };
    }
  }

  /**
   * Do one thing on the page: op 'type' (text) | 'select' (option) | 'click' | 'hover' on a numbered
   * control, or 'key' (key) | 'scroll' (direction) on the page. Clicks and typing are real mouse and
   * keyboard input, so sites that ignore scripted clicks still respond.
   * The rules are checked here, in main, never trusted from the renderer:
   *   • secret fields are refused; the user types those on screen
   *   • risky controls (send / buy / post / delete) wait for the user's yes, and so does Enter on them
   *   • a file box opens the Windows file picker; only the user chooses the file
   */
  async act(id, { op, ref, text = '', option = '', key = '', direction = '' } = {}) {
    const tab = this.b.tab(id);
    if (!tab) return { ok: false, error: 'ไม่พบแท็บ' };
    const call = (code, gesture) => this.b.run(tab.id, code, { userGesture: !!gesture });
    try {
      await this._inject(tab);
      if (op === 'key') return await this._press(tab, key, call);
      if (op === 'scroll') {
        if (!['up', 'down', 'top'].includes(direction)) return { ok: false, error: 'direction ต้องเป็น up, down หรือ top' };
        await this.scroll(id, direction);
        await sleep(this.o.show ? this._p().scrollMs : Math.min(350, this._p().scrollMs)); // the scroll is animated
        return { ok: true };
      }
      if (!REF.test(String(ref))) return { ok: false, error: 'เลขช่องไม่ถูกต้อง' };
      const info = await call(`window.__jv.describe(${JSON.stringify(ref)})`);
      if (!info) return { ok: false, stale: true, error: 'ไม่เจอช่องนั้นแล้ว หน้าอาจเปลี่ยน ให้ดูหน้านี้ใหม่อีกครั้ง' };
      if (info.disabled) return { ok: false, error: `“${info.label}” ใช้งานไม่ได้ตอนนี้` };
      if (op === 'type') {
        if (info.kind !== 'input') return { ok: false, error: `“${info.label}” ไม่ใช่ช่องพิมพ์` };
        if (isSecretField(info)) return { ok: false, secret: true, error: 'นี่คือช่องรหัสผ่านหรือบัตร ผมไม่กรอกให้ ขอให้คุณกรอกเองบนจอ' };
        const clean = cleanTyped(text);
        // a line break in a one-line box could send the form
        return await this._type(tab, ref, info, info.multiline ? clean : clean.replace(/[\r\n]+/g, ' '), call);
      }
      if (op === 'select') {
        if (info.kind !== 'select') return { ok: false, error: `“${info.label}” ไม่ใช่ช่องเลือก` };
        await this._reach(ref, call);
        const r = await call(`window.__jv.choose(${JSON.stringify(ref)}, ${JSON.stringify(String(option).slice(0, 200))})`);
        if (r && r.ok) return { ok: true, label: info.label, chosen: r.chosen };
        return { ok: false, error: r && r.reason === 'no-option' ? `ไม่มีตัวเลือก “${String(option).slice(0, 40)}” ใน “${info.label}”` : `เลือกใน “${info.label}” ไม่ได้` };
      }
      if (op === 'click') {
        if (!['button', 'link', 'checkbox', 'radio', 'file'].includes(info.kind)) return { ok: false, error: `“${info.label}” กดไม่ได้` };
        if (isRiskyClick(info, this._rules())) {
          if (!(await this._ask(tab, describeRisk(info.label)))) return { ok: false, declined: true, error: 'คุณไม่อนุญาต จึงยังไม่ได้กด' };
          // the page may have moved on while the question was open
          const again = await call(`window.__jv.describe(${JSON.stringify(ref)})`);
          if (!again || again.label !== info.label) return { ok: false, stale: true, error: 'หน้าเปลี่ยนระหว่างรอคำตอบ จึงยังไม่ได้กด' };
        }
        if (info.kind === 'file') {
          await call(`window.__jv.clickButton(${JSON.stringify(ref)})`, true);
          return { ok: true, label: info.label, needUser: true, note: 'เปิดหน้าต่างเลือกไฟล์แล้ว ให้ผู้ใช้เลือกไฟล์เอง แล้วรอผู้ใช้บอกว่าเลือกเสร็จ' };
        }
        return await this._click(tab, ref, info, call);
      }
      if (op === 'hover') {
        if (this.o.show) await call(`window.__jv.bringIn(${JSON.stringify(ref)})`);
        const p = await call(`window.__jv.point(${JSON.stringify(ref)})`);
        if (p && p.ok && this.o.show) await call(`window.__jv.moveCursor(${Number(p.x)}, ${Number(p.y)})`);
        if (!p || !p.ok) return { ok: false, error: `ชี้ที่ “${info.label}” ไม่ได้` };
        await this.b.mouse(tab.id, p.x, p.y);
        await sleep(this._p().hoverMs); // menus open on a short delay
        return { ok: true, label: info.label, note: 'ให้ web_look ใหม่เพื่อดูเมนูที่อาจเปิดขึ้น' };
      }
      return { ok: false, error: 'ไม่รู้จักการกระทำนี้' };
    } catch (err) {
      return { ok: false, error: friendly(err) };
    }
  }

  /** Ask the user on screen; true = yes. */
  async _ask(tab, text) {
    let host = '';
    try { host = new URL(tab.wc.getURL()).host; } catch { /* no host */ }
    const a = await this.b.prompt({ kind: 'action', tabId: tab.id, text, host });
    return !!a.allow;
  }

  /** Let the user watch: bring the control on screen and move the arrow onto it. */
  async _reach(ref, call) {
    if (!this.o.show) return;
    const q = JSON.stringify(ref);
    await call(`window.__jv.bringIn(${q})`);
    const p = await call(`window.__jv.point(${q})`);
    if (p && p.ok) {
      await call(`window.__jv.moveCursor(${Number(p.x)}, ${Number(p.y)})`);
      await call('window.__jv.pressCursor()');
    }
  }

  /** The text goes in as a keyboard would: all at once, or letter by letter while the user is watching. */
  async _keys(tab, value) {
    if (!this.o.show) {
      await this.b.insertText(tab.id, value);
      return;
    }
    // a Thai letter and its marks stay together
    const letters = [...new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(value)].map((x) => x.segment);
    const p = this._p();
    const step = p.keySteps <= 1 ? letters.length || 1 : Math.ceil(letters.length / p.keySteps);
    for (let i = 0; i < letters.length; i += step) {
      await this.b.insertText(tab.id, letters.slice(i, i + step).join(''));
      if (p.keyGapMs && i + step < letters.length) await sleep(p.keyGapMs);
    }
  }

  /** A real click in the middle of the control. A hidden tab gets no mouse, so then it is clicked directly. */
  async _click(tab, ref, info, call) {
    const q = JSON.stringify(ref);
    if (this.o.show) await call(`window.__jv.bringIn(${q})`);
    const p = await call(`window.__jv.point(${q})`);
    if (!p || p.reason === 'gone') return { ok: false, stale: true, error: 'ไม่เจอช่องนั้นแล้ว หน้าอาจเปลี่ยน ให้ดูหน้านี้ใหม่อีกครั้ง' };
    if (p.reason === 'covered') return { ok: false, covered: true, error: `มีสิ่งอื่นบัง “${info.label}” อยู่${p.by ? ` (${p.by})` : ''} ให้ปิดสิ่งที่บังก่อน แล้วลองใหม่` };
    await call(`window.__jv.highlight(${q}, true)`);
    if (p.ok) {
      if (this.o.show) {
        await call(`window.__jv.moveCursor(${Number(p.x)}, ${Number(p.y)})`);
        await call('window.__jv.pressCursor()');
      }
      await this.b.mouse(tab.id, p.x, p.y, true);
      if (await this._landed(tab, p.clicks)) return { ok: true, label: info.label };
    }
    await call(`window.__jv.clickButton(${q})`, true);
    return { ok: true, label: info.label };
  }

  /** Did the mouse click reach the page? A page that moved on counts as yes. Waits long enough never to click twice. */
  async _landed(tab, before) {
    for (let i = 0; i < 20; i++) {
      try {
        if (await this.b.run(tab.id, `!window.__jv || window.__jv.clicks() > ${Number(before)}`)) return true;
      } catch { return true; }
      await sleep(50);
    }
    return false;
  }

  /** Type like a keyboard; fields that refuse that (dates, some custom boxes) get the value set directly. */
  async _type(tab, ref, info, value, call) {
    const q = JSON.stringify(ref);
    if (value) {
      await this._reach(ref, call);
      const f = await call(`window.__jv.focusField(${q})`);
      if (f && f.ok) {
        await this._keys(tab, value);
        const now = await call(`window.__jv.valueOf(${q})`);
        if (typeof now === 'string' && (now === value || now !== f.before)) return { ok: true, label: info.label, value: now.slice(0, 80) };
      }
    }
    const r = await call(`window.__jv.setText(${q}, ${JSON.stringify(value)})`);
    if (!r || !r.ok) return { ok: false, error: `กรอก “${info.label}” ไม่ได้` };
    const now = await call(`window.__jv.valueOf(${q})`);
    return { ok: true, label: info.label, value: String(now || '').slice(0, 80) };
  }

  /** One allowed key on the focused control. Enter or Space that would send something asks first. */
  async _press(tab, key, call) {
    if (!KEYS.includes(key)) return { ok: false, error: `กดได้เฉพาะปุ่ม ${KEYS.join(', ')}` };
    const f = await call('window.__jv.focusInfo()');
    if (isRiskyKey(key, f, this._rules())) {
      if (!(await this._ask(tab, `กด ${key} ที่ “${String(f.label || f.submitLabel || '').slice(0, 80)}”`))) return { ok: false, declined: true, error: 'คุณไม่อนุญาต จึงยังไม่ได้กด' };
      const again = await call('window.__jv.focusInfo()');
      if (!again || again.ref !== f.ref) return { ok: false, stale: true, error: 'หน้าเปลี่ยนระหว่างรอคำตอบ จึงยังไม่ได้กด' };
    }
    await this.b.key(tab.id, key);
    return { ok: true, key };
  }

  _log(m) {
    if (this.o.log) this.o.log(m);
  }
}

function friendly(err) {
  const m = String((err && err.message) || err || '');
  if (/CLAUDE_NOT_FOUND|ไม่พบคำสั่ง claude/i.test(m) || (err && err.code === 'CLAUDE_NOT_FOUND')) return 'ไม่พบ Claude Code ในเครื่อง';
  if (/Script failed to execute|Object has been destroyed|ERR_ABORTED/i.test(m)) return 'อ่านหน้าเว็บไม่ได้';
  return m.slice(0, 200) || 'สรุปไม่ได้';
}

module.exports = { PageReader, fmtDate };
