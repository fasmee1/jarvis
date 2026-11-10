'use strict';
// End-to-end check of the web tools in real Chrome: a throwaway profile and a local form server.
// Uses no Claude quota, no account, and sends nothing to outside sites.
//
//   node scripts/chrome-agent-e2e.js
//
// Exit code 0 = every check passed.

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { ChromeBrowser, findChrome } = require('../lib/web/chrome-browser');
const { PageReader } = require('../lib/web/page-reader');
const { WebAgent } = require('../lib/web/agent-tools');

const PAGE = `<!doctype html><html lang="th"><head><meta charset="utf-8"><title>สมัครทดสอบ</title></head><body>
<h1>สมัครบริการทดสอบ</h1><p>หน้านี้ใช้ทดสอบการกรอกข้อมูลใน Chrome จริง ไม่มีการสมัครบริการจริงเกิดขึ้น</p>
<form action="/signup" method="post">
  <label>ชื่อ <input id="name" name="name"></label><span id="inputs">0</span>
  <label>อีเมล <input id="email" name="email" type="email"></label>
  <label>รหัสไปรษณีย์ <input id="zip" name="zip"></label>
  <label>จังหวัด <select id="prov" name="prov"><option value="">เลือก</option><option value="hdy">สงขลา</option></select></label>
  <label><input id="agree" type="checkbox" name="agree"> ยอมรับเงื่อนไข</label>
  <label>รหัสผ่าน <input id="pw" name="pw" type="password"></label>
  <button type="submit">สมัคร</button>
</form>
<button id="real" type="button">ปุ่มคนจริง</button><span id="realout"></span>
<button id="buy" type="button">ชำระเงิน</button><span id="buyout"></span>
<button id="del" type="button">ลบบัญชี</button><span id="delout"></span>
<form action="/find" method="get"><input type="search" name="q" aria-label="ค้นหา"></form>
<div style="height:2400px"></div>
<script>
document.getElementById('name').addEventListener('input', () => { const c = document.getElementById('inputs'); c.textContent = Number(c.textContent) + 1; });
document.getElementById('real').addEventListener('click', (e) => { document.getElementById('realout').textContent = e.isTrusted ? 'real' : 'scripted'; });
document.getElementById('buy').addEventListener('click', () => { document.getElementById('buyout').textContent = 'paid'; });
document.getElementById('del').addEventListener('click', () => { document.getElementById('delout').textContent = 'deleted'; });
</script></body></html>`;

const posts = [];
const server = http.createServer((req, res) => {
  if (req.method === 'POST') {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => { posts.push(body); res.writeHead(303, { Location: '/thanks' }); res.end(); });
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(req.url.startsWith('/thanks') ? '<title>เสร็จ</title><h1>สมัครแล้ว</h1><p>ขอบคุณที่สมัครบริการทดสอบของเรา</p>' : PAGE);
});

const results = [];
function check(name, ok, detail) {
  results.push(!!ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  → ${JSON.stringify(detail)}`}`);
}

async function main() {
  if (!findChrome()) { console.log('SKIP  Chrome is not installed'); return 0; }
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-chrome-e2e-'));
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  const prompts = [];
  let answer = false;
  let shown = 0;
  const b = new ChromeBrowser({ profile, onShow: () => { shown++; }, checkPublicUrl: async (u) => new URL(u), prompt: async (p) => { prompts.push(p); return { allow: answer }; } });
  const reader = new PageReader({ browser: b, send: () => {}, rules: () => ({ moneyOnly: true }), show: true });
  const agent = new WebAgent({ browser: b, reader });
  const doIt = (a) => agent.handle({ op: 'do', ...a });
  const evalIn = (code) => b.run(b.active, code);
  try {
    const opened = await agent.handle({ op: 'open', url: `${base}/` });
    check('open: a page loads in real Chrome', opened.ok && opened.loaded && /สมัครทดสอบ/.test(await evalIn('document.title')), opened);
    check('open: tells the app Chrome is on screen (JARVIS steps aside)', shown === 1, shown);
    const look = await agent.handle({ op: 'look' });
    const by = (l) => (look.controls || []).find((c) => c.label.includes(l));
    check('look: finds the controls and the page text', look.ok && by('อีเมล') && by('จังหวัด') && /ใช้ทดสอบการกรอก/.test(look.pageText), look);
    check('look: the password box is marked secret', by('รหัสผ่าน').secret === true, by('รหัสผ่าน'));
    check('look: "สมัคร" does not ask, "ชำระเงิน" and "ลบบัญชี" do', by('สมัคร').risky === false && by('ชำระเงิน').risky === true && by('ลบบัญชี').risky === true, look.controls);

    const name = await doIt({ action: 'type', ref: by('ชื่อ').ref, text: 'คุณทดสอบ' });
    check('type: Thai text goes in', name.ok && name.value === 'คุณทดสอบ', name);
    check('type: letter by letter, Thai marks kept with their letter', Number(await evalIn('document.getElementById("inputs").textContent')) >= 5, await evalIn('document.getElementById("inputs").textContent'));
    check('show: the arrow is on the page', await evalIn('!!document.querySelector("[data-jv-cursor]")'));
    check('type: the field being filled lights up', /2f6bff|47, 107, 255/.test(await evalIn('document.getElementById("name").style.outline')));
    await new Promise((r) => setTimeout(r, 2900));
    check('type: the highlight goes away by itself', (await evalIn('document.getElementById("name").style.outline')) === '');
    const mail = await doIt({ action: 'type', ref: by('อีเมล').ref, text: 'test@example.com' });
    check('type: an email box', mail.ok && mail.value === 'test@example.com', mail);
    const zip = await doIt({ action: 'type', ref: by('รหัสไปรษณีย์').ref, text: '90110' });
    check('type: a postal code', zip.ok && zip.value === '90110', zip);
    const sel = await doIt({ action: 'select', ref: by('จังหวัด').ref, option: 'สงขลา' });
    check('select: picks an option', sel.ok && (await evalIn('document.getElementById("prov").value')) === 'hdy', sel);
    const tick = await doIt({ action: 'click', ref: by('ยอมรับ').ref });
    check('click: ticks a box', tick.ok && (await evalIn('document.getElementById("agree").checked')) === true, tick);
    const pw = await doIt({ action: 'type', ref: by('รหัสผ่าน').ref, text: 'hunter2' });
    check('type: the password box is refused and stays empty', !pw.ok && pw.secret === true && (await evalIn('document.getElementById("pw").value')) === '', pw);
    const real = await doIt({ action: 'click', ref: by('ปุ่มคนจริง').ref });
    check('click: the page sees a real mouse click', real.ok && (await evalIn('document.getElementById("realout").textContent')) === 'real', real);

    const buy = await doIt({ action: 'click', ref: by('ชำระเงิน').ref });
    check('click: a money button asks, and "no" presses nothing', buy.declined === true && prompts.length === 1 && (await evalIn('document.getElementById("buyout").textContent')) === '', buy);
    const del = await doIt({ action: 'click', ref: by('ลบบัญชี').ref });
    check('click: a delete button asks, and "no" presses nothing', del.declined === true && prompts.length === 2 && (await evalIn('document.getElementById("delout").textContent')) === '', del);
    answer = true;
    const paid = await doIt({ action: 'click', ref: by('ชำระเงิน').ref });
    check('click: after "yes" it is pressed', paid.ok && (await evalIn('document.getElementById("buyout").textContent')) === 'paid', paid);
    answer = false;

    const down = await doIt({ action: 'scroll', direction: 'down' });
    check('scroll: the page moves', down.ok && (await evalIn('window.scrollY')) > 0, down);

    const n = prompts.length;
    const sent = await doIt({ action: 'click', ref: by('สมัคร').ref });
    check('click: "สมัคร" goes through without asking, and the form is sent', sent.ok && prompts.length === n && posts.length === 1 && /name=/.test(posts[0]) && /\/thanks$/.test(sent.url), { sent, posts });
    const after = await agent.handle({ op: 'look' });
    check('look: reads the new page', after.ok && /สมัครแล้ว|ขอบคุณ/.test(after.pageText), after.pageText);

    await agent.handle({ op: 'open', url: `${base}/` });
    const l2 = await agent.handle({ op: 'look' });
    await doIt({ action: 'type', ref: l2.controls.find((c) => c.label === 'ค้นหา').ref, text: 'cat' });
    const enter = await doIt({ action: 'key', key: 'Enter' });
    check('key: Enter is a real key press', enter.ok && /\/find\?q=cat/.test(enter.url || ''), enter);
  } finally {
    await b.stop();
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome may hold it a moment longer */ }
  }
  const failed = results.filter((r) => !r).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  return failed ? 1 : 0;
}

main().then((code) => process.exit(code)).catch((err) => { console.error('E2E crashed:', err); process.exit(2); });
