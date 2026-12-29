// E-mail end to end: the real app, the real cron scripts and a local TLS mail server that keeps the messages. Nothing leaves this computer.
// Needs a fresh seeded database and SERVE_CLIENT=true. Starts and stops the app itself. Uses: PORT, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD (openssl must be on the PATH).
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { chromium } from 'playwright-core';

const { PORT, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD, E2E_SHOTS, E2E_BROWSER = 'msedge' } = process.env;
const base = `http://localhost:${PORT}`;
const root = path.resolve(import.meta.dirname, '../../..');
const pass = (text) => console.log(`PASS  ${text}`);
const until = async (fn, what, ms = 15_000) => { const end = Date.now() + ms; for (;;) { const r = await fn(); if (r) return r; if (Date.now() > end) throw new Error(`Timed out: ${what}`); await new Promise((d) => { setTimeout(d, 100); }); } };

// ---- mail server ----
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem')], { stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
const unfold = (s) => s.replace(/=\r?\n/g, '').replace(/(=[0-9A-F]{2})+/g, (m) => Buffer.from(m.replaceAll('=', ''), 'hex').toString());
const mails = [];
let broken = false;
const smtp = tls.createServer({ key: fs.readFileSync(path.join(dir, 'k.pem')), cert: fs.readFileSync(path.join(dir, 'c.pem')) }, (c) => {
  let data = false; let buffer = ''; let to = '';
  const say = (t) => c.write(`${t}\r\n`);
  c.on('error', () => {}); say('220 test');
  c.on('data', (chunk) => {
    buffer += chunk;
    if (data) {
      if (!buffer.endsWith('\r\n.\r\n')) return;
      if (!broken) { const [, text, html] = buffer.split(/\r\n--[^\r\n]+/); mails.push({ to, raw: buffer, subject: /^Subject: (.*)/m.exec(buffer)[1], text: unfold(text), html: unfold(html.slice(html.indexOf('\r\n\r\n'))) }); }
      buffer = ''; data = false; say(broken ? '451 4.3.0 try later' : '250 2.0.0 Ok: queued'); return;
    }
    let i;
    while ((i = buffer.indexOf('\r\n')) >= 0) {
      const line = buffer.slice(0, i); buffer = buffer.slice(i + 2);
      if (/^EHLO/i.test(line)) say('250-test\r\n250 AUTH PLAIN'); else if (/^AUTH/i.test(line)) say('235 ok'); else if (/^RCPT/i.test(line)) { [, to] = /<(.*)>/.exec(line); say('250 ok'); } else if (/^DATA/i.test(line)) { data = true; say('354 go'); } else if (/^QUIT/i.test(line)) c.end('221 bye\r\n'); else say('250 ok');
    }
  });
});
await new Promise((d) => { smtp.listen(0, '127.0.0.1', d); });
const mail = (to, subject) => until(() => mails.find((m) => m.to === to && subject.test(m.subject)), `mail ${subject} to ${to}`);
const count = (to, subject) => mails.filter((m) => m.to === to && subject.test(m.subject)).length;
const linkIn = (m) => /http\S*reset-password\?token=[\w-]+/.exec(m.text)[0];

// ---- app and cron ----
const env = { ...process.env, SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.address().port), SMTP_SECURE: 'true', SMTP_USER: 'training@pmlaunch-tests.in', SMTP_PASS: 'local-only-pass', MAIL_FROM: 'training@pmlaunch-tests.in', MAIL_ONLY_TO: '', APP_URL: base, NODE_EXTRA_CA_CERTS: path.join(dir, 'c.pem') };
let app; let log = '';
async function start() {
  app = spawn(process.execPath, ['src/server.js'], { cwd: path.join(root, 'server'), env });
  for (const s of [app.stdout, app.stderr]) s.on('data', (d) => { log += d; });
  await until(() => fetch(`${base}/api/health`).then((r) => r.ok, () => false), 'app start', 30_000);
}
const cron = (name) => new Promise((done) => {
  const p = spawn(process.execPath, [path.join(root, 'scripts/cron', name)], { cwd: os.tmpdir(), env });
  let out = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { out += d; });
  p.on('close', (code) => { log += out; done({ code, out }); });
});
const call = async (token, method, url, body) => { const r = await fetch(`${base}/api${url}`, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) }); assert.ok(r.ok, `${method} ${url}: ${r.status} ${await r.clone().text()}`); return r.status === 204 ? null : r.json(); };
const signIn = async () => (await call(null, 'POST', '/auth/login', { email: SEED_ADMIN_EMAIL, password: SEED_ADMIN_PASSWORD })).accessToken;

const browser = await chromium.launch({ channel: E2E_BROWSER });
const problems = [];
const open = async (options) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, ...options })).newPage();
  page.setDefaultTimeout(10_000); page.on('pageerror', (e) => problems.push(e.message));
  return page;
};
const shot = (page, name, full) => E2E_SHOTS && page.screenshot({ path: path.join(E2E_SHOTS, `${name}.png`), fullPage: Boolean(full) });
const noOverflow = async (page) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'the page is wider than the screen');

try {
  await start();
  let token = await signIn();
  const student = 'asha@pmlaunch-tests.in';
  const program = (await call(token, 'GET', '/admin/programs'))[0];
  const { id } = await call(token, 'POST', '/admin/users', { fullName: 'Asha Verma', email: student, password: 'Temporary1' });
  const welcome = await mail(student, /Welcome/);
  assert.ok(!welcome.raw.includes('Temporary1'));
  await mail(SEED_ADMIN_EMAIL, /student account/);
  pass('welcome and administrator mail arrive over TLS within seconds, without a password');

  const page = await open();
  await page.goto(linkIn(welcome));
  await page.getByRole('heading', { name: 'Welcome! Set your password' }).waitFor();
  assert.ok(!page.url().includes('token'));
  await shot(page, 'email-set-password');
  await page.getByLabel('New password', { exact: false }).first().fill('Chosen1pass');
  await page.getByLabel('Repeat new password').fill('Chosen1pass');
  await page.getByRole('button', { name: 'Save password' }).click();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Email').fill(student); await page.getByLabel('Password').fill('Chosen1pass');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: /^Welcome/ }).waitFor();
  pass('the student sets a password from the mail and signs in; the token leaves the address bar');

  await page.goto(`${base}/profile`);
  await page.getByLabel('Weekly progress report: email').click();
  await page.getByText('Choice saved').waitFor();
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('input[role=switch]').length === 6);
  assert.equal(await page.getByLabel('Weekly progress report: email').isChecked(), false);
  await noOverflow(page); await shot(page, 'email-choices', true);
  pass('the student switches the weekly report off and the choice is kept');

  // Forgotten password in a second browser: the first session must end.
  const other = await open();
  await other.goto(`${base}/login`); await other.getByRole('link', { name: 'Forgot password?' }).click();
  await other.getByLabel('Email').fill(student); await shot(other, 'email-forgot');
  await other.getByRole('button', { name: 'Send link' }).click();
  await other.getByText('we have sent a link').waitFor();
  const link = linkIn(await mail(student, /Reset/));
  await other.goto(link);
  await other.getByLabel('New password').first().fill('Second2pass'); await other.getByLabel('Repeat new password').fill('Second2pass');
  await other.getByRole('button', { name: 'Save password' }).click();
  await other.getByText('You can now sign in').waitFor();
  await other.goto(link);
  await other.getByRole('heading', { name: 'This link does not work' }).waitFor(); await shot(other, 'email-link-used');
  await mail(student, /was changed/);
  await page.goto(`${base}/dashboard`); await page.getByRole('heading', { name: 'Sign in' }).waitFor();
  const cached = await other.evaluate(async () => { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(r.url); return out; });
  assert.ok(!cached.some((u) => u.includes('reset-password')));
  pass('forgotten password works, the link works once, the old session ends, and the link is not stored on the device');

  // The app is killed right after an event, before it could send anything.
  await call(token, 'POST', `/admin/programs/${program.id}/assign`, { userId: id });
  app.kill('SIGKILL'); await until(() => app.exitCode !== null || app.signalCode, 'app stop');
  const lost = count(student, /program is ready/);
  const first = await cron('process-email-queue.js');
  assert.equal(first.code, 0, first.out);
  await mail(student, /program is ready/);
  pass(`the app was killed ${lost ? 'after' : 'before'} sending; the cron script finished the work while the app was off`);
  const all = await Promise.all(['process-email-queue.js', 'process-email-queue.js', 'send-daily-task-emails.js', 'send-daily-task-emails.js', 'send-deadline-reminders.js', 'send-weekly-progress-reports.js', 'verify-email-system.js'].map(cron));
  for (const r of all) assert.equal(r.code, 0, r.out);
  const again = await cron('send-daily-task-emails.js'); assert.equal(again.code, 0);
  assert.equal(count(student, /program is ready/), 1); const aboutDay1 = mails.filter((m) => m.to === student && /^Day 1/.test(m.subject)).map((m) => m.subject); assert.equal(new Set(aboutDay1).size, aboutDay1.length, aboutDay1.join(' | ')); // in the evening the reminder comes too assert.equal(count(student, /weekly/), 0);
  assert.equal(new Set(mails.map((m) => /^Message-ID: (.*)/mi.exec(m.raw)[1])).size, mails.length);
  pass(`eight more cron runs, seven at once: no message was sent twice (${mails.length} messages so far)`);
  await start(); token = await signIn();

  // Administrator pages.
  const desk = await open({ viewport: { width: 1366, height: 900 } });
  await desk.goto(`${base}/login`); await desk.getByLabel('Email').fill(SEED_ADMIN_EMAIL); await desk.getByLabel('Password').fill(SEED_ADMIN_PASSWORD); await desk.getByRole('button', { name: 'Sign in' }).click();
  await desk.getByRole('link', { name: 'Email', exact: true }).click();
  await desk.getByRole('button', { name: 'Check connection' }).click();
  await desk.getByText('Connection and login work.').waitFor();
  await desk.getByRole('button', { name: 'Send test email' }).click();
  await desk.getByLabel('Send to').fill('visitor@pmlaunch-tests.in'); await desk.getByRole('button', { name: 'Send', exact: true }).click();
  await desk.getByText('The mail server accepted the test email').waitFor(); await mail('visitor@pmlaunch-tests.in', /test email/);
  await shot(desk, 'email-admin-overview', true);
  broken = true;
  await call(token, 'POST', '/auth/forgot-password', { email: student });
  await until(async () => (await call(token, 'GET', '/admin/email/messages?status=RETRY_SCHEDULED')).total === 1, 'a planned retry');
  broken = false;
  await desk.getByRole('button', { name: 'History' }).click();
  await desk.getByLabel('Student or address').fill('asha');
  await desk.getByText('Next try').waitFor();
  await desk.getByLabel('All types').selectOption('welcome');
  await desk.waitForFunction(() => document.querySelectorAll('.data-table tbody tr').length === 1);
  await shot(desk, 'email-admin-history', true);
  await desk.getByRole('button', { name: 'Types and templates' }).click();
  await desk.getByRole('button', { name: 'Preview: Task approved' }).click();
  await desk.frameLocator('iframe').getByRole('heading', { name: 'Day 3 is approved' }).waitFor();
  await shot(desk, 'email-admin-preview'); await desk.getByRole('dialog').getByLabel('Close').click();
  await desk.getByLabel('Phase completed: Students').click(); await desk.getByText('Switched off').waitFor();
  assert.equal((await call(token, 'GET', '/admin/email/settings')).disabledTypes.join(), 'phase_completed');
  await desk.getByRole('button', { name: 'Schedule' }).click();
  await desk.getByLabel('Announce new tasks from').fill('08:30'); await desk.getByRole('button', { name: 'Save schedule' }).click(); await desk.getByText('Email schedule saved').waitFor();
  assert.equal((await call(token, 'GET', '/admin/email/settings')).dailyTaskTime, '08:30');
  await shot(desk, 'email-admin-schedule', true);
  await desk.setViewportSize({ width: 390, height: 844 });
  for (const tab of ['', '?tab=history', '?tab=types', '?tab=settings']) { await desk.goto(`${base}/admin/email${tab}`); await desk.locator('.panel').first().waitFor(); await noOverflow(desk); }
  await desk.goto(`${base}/admin/email`); await desk.getByText('Last cron run').first().waitFor({ state: 'attached' }); await shot(desk, 'email-admin-phone', true);
  pass('administrator pages: check, test mail, history with filters, preview, switches, schedule; all fit a phone');

  // Every template on a small phone.
  const phone = await open({ viewport: { width: 360, height: 740 } });
  const types = await call(token, 'GET', '/admin/email/types');
  for (const t of types) { const m = await call(token, 'GET', `/admin/email/types/${t.id}/preview`); await phone.setContent(m.html); await noOverflow(phone); if (['welcome', 'task_approved', 'weekly_report', 'password_reset'].includes(t.id)) await shot(phone, `mail-${t.id}`, true); }
  pass(`${types.length} templates fit a 360 px wide screen`);

  assert.ok(!log.includes('local-only-pass') && !/token=[\w-]{20}/.test(log), 'a secret is in the log');
  assert.deepEqual(problems, []);
  pass('no password or link in any log line, no page errors');
  console.log(`Done: ${mails.length} messages received locally`);
} catch (err) {
  console.error(err, log.slice(-1500)); process.exitCode = 1;
} finally {
  await browser.close(); app?.kill(); smtp.close(); fs.rmSync(dir, { recursive: true, force: true });
  setTimeout(() => process.exit(), 500);
}
