// Notifications on the device, end to end: two real browser profiles (student phone, admin computer) and the real push service of the browser.
// Needs internet, a running server with SERVE_CLIENT=true and a fresh seeded database: E2E_URL (localhost), SEED_STUDENT_EMAIL, SEED_STUDENT_PASSWORD, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const { E2E_URL: base, SEED_STUDENT_EMAIL, SEED_STUDENT_PASSWORD, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD, E2E_SHOTS, E2E_BROWSER = 'chrome' } = process.env;
const pass = (text) => console.log(`PASS  ${text}`);
const problems = [];
const open = [];
// Push needs a real profile and the background connection that test browsers normally switch off.
async function device(options) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'push-'));
  const context = await chromium.launchPersistentContext(dir, { channel: E2E_BROWSER, headless: false, args: ['--window-position=-2400,0'], ignoreDefaultArgs: ['--disable-background-networking', '--disable-component-update', '--disable-default-apps'], ...options });
  open.push([context, dir]);
  await context.grantPermissions(['notifications'], { origin: base });
  const page = context.pages()[0];
  page.setDefaultTimeout(20_000);
  page.on('pageerror', (e) => problems.push(e.message));
  return page;
}
const shot = (page, name) => E2E_SHOTS && page.screenshot({ path: path.join(E2E_SHOTS, `${name}.png`) });
const shown = (page) => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ title: n.title, body: n.body, link: n.data.link })));
async function arrives(page, title) {
  const started = Date.now();
  for (;;) {
    const hit = (await shown(page)).find((n) => n.title === title);
    if (hit) { pass(`"${title}" arrived after ${((Date.now() - started) / 1000).toFixed(1)} s: ${hit.body}`); return hit; }
    if (Date.now() - started > 45_000) throw new Error(`"${title}" did not arrive. Shown: ${JSON.stringify(await shown(page))}`);
    await page.waitForTimeout(250);
  }
}
async function login(page, email, password) {
  await page.goto(`${base}/login`); await page.getByLabel('Email').fill(email); await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click(); await page.waitForURL(/dashboard/);
}
/** What a tap on the notification does. */
async function tap(page, title) {
  const worker = page.context().serviceWorkers()[0] ?? await page.context().waitForEvent('serviceworker');
  await worker.evaluate(async (t) => { const n = (await self.registration.getNotifications()).find((x) => x.title === t); self.dispatchEvent(new NotificationEvent('notificationclick', { notification: n })); }, title);
}
const send = async (page) => {
  await page.locator('input[data-kind=video]').setInputFiles(path.join(import.meta.dirname, '../fixtures/valid.mp4')); await page.locator('video').waitFor();
  for (const t of await page.locator('.questions textarea').all()) await t.fill('My answer.');
  await page.getByRole('button', { name: /^(Submit|Send)/ }).first().click(); await page.getByRole('dialog').getByRole('button', { name: 'Submit' }).click();
};
const api = async (token, method, url, body) => { const r = await fetch(`${base}/api${url}`, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) }); assert.ok(r.ok, `${method} ${url}: ${r.status}`); return r.status === 204 ? null : r.json(); };

try {
  const [student, admin] = await Promise.all([device({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), device({ viewport: { width: 1360, height: 900 } })]);
  await Promise.all([login(student, SEED_STUDENT_EMAIL, SEED_STUDENT_PASSWORD), login(admin, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD)]);
  // Permission is granted in advance here, so the app connects by itself; switching off and on is the visible choice.
  for (const [page, url, name] of [[student, '/notifications', 'student'], [admin, '/admin/notifications', 'admin']]) {
    await page.goto(base + url);
    const box = page.getByRole('switch', { name: 'Show notifications' });
    await page.getByText('This device shows your notifications').waitFor();
    await box.click(); await page.getByText('This device does not show').waitFor();
    await page.goto(base + (name === 'admin' ? '/admin/dashboard' : '/dashboard')); await page.getByText('Get notifications on this device').waitFor(); await page.waitForTimeout(400);
    await shot(page, `push-banner-${name}`);
    await page.getByRole('button', { name: 'Turn on' }).click(); await page.getByText('Notifications are on').waitFor();
    await page.goto(base + url); await page.getByText('This device shows your notifications').waitFor(); await shot(page, `push-settings-${name}`);
    await page.getByRole('button', { name: 'Send a test' }).click(); await arrives(page, 'Notifications work');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'sideways scrolling');
  }

  const token = (await api(null, 'POST', '/auth/login', { email: E2E_ADMIN_EMAIL, password: E2E_ADMIN_PASSWORD })).accessToken;
  await student.goto(`${base}/dashboard`); await student.getByRole('link', { name: /Start task|Continue/ }).click(); await student.getByRole('button', { name: 'Start task' }).click();
  await send(student);
  await Promise.all([arrives(student, 'Submission received'), arrives(admin, 'New submission')]);

  await tap(admin, 'New submission'); await admin.waitForURL(/\/admin\/submissions\/\d+\/review$/);
  pass('a tap opens the submission in the admin area');
  const review = async (decision) => {
    const { items: [{ id }] } = await api(token, 'GET', '/admin/submissions');
    const { task: { id: taskId } } = await api(token, 'GET', `/admin/submissions/${id}`);
    const task = await api(token, 'GET', `/admin/tasks/${taskId}`);
    await api(token, 'PUT', `/admin/submissions/${id}/evaluation`, { scores: task.criteria.map((c) => ({ criterionId: c.id, marks: c.maxMarks / 2 })), feedback: { didWell: 'Clear.', areasForImprovement: 'Speak slowly.' }, decision });
  };
  await review('revision_required');
  await arrives(student, 'Feedback received: revision required');
  await tap(student, 'Feedback received: revision required'); await student.waitForURL(/\/my-tasks\/\d+$/);
  await student.getByText('Revision requested').first().waitFor();
  const own = await api((await api(null, 'POST', '/auth/login', { email: SEED_STUDENT_EMAIL, password: SEED_STUDENT_PASSWORD })).accessToken, 'GET', '/notifications');
  assert.ok(own.items.find((n) => n.type === 'revision').readAt);
  pass('a tap opens the task and marks the notice as read');

  await student.getByRole('button', { name: 'Account menu' }).click(); await student.getByRole('button', { name: 'Sign out' }).click(); await student.waitForURL(/login/);
  const before = (await shown(student)).length;
  await admin.waitForTimeout(500); await review('approved').catch(() => {}); // refused or not, nothing may reach this device now
  await student.waitForTimeout(3000);
  assert.equal((await shown(student)).length, before);
  pass('after signing out the device gets nothing');
  assert.deepEqual(problems, []);
  console.log('\nAll push checks passed');
} catch (e) { console.error(e, problems); process.exitCode = 1; } finally { for (const [c, dir] of open) { await c.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } }
