// Notifications on the device, end to end: two real browser profiles (student phone, admin computer) and the real push service of the browser.
// Also runs the real cron scripts and shows the rows in the database. Between 22:00 and 07:00 India time the daily and overdue notices wait, so run it by day.
// Needs internet, the settings of the server in the environment (DB_*), a running server with SERVE_CLIENT=true and a fresh seeded database: E2E_URL (localhost), SEED_STUDENT_EMAIL, SEED_STUDENT_PASSWORD, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';
import { sequelize } from '../../src/models/index.js';

const { E2E_URL: base, SEED_STUDENT_EMAIL, SEED_STUDENT_PASSWORD, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD, E2E_SHOTS, E2E_BROWSER = 'msedge' } = process.env;
const pass = (text) => console.log(`PASS  ${text}`);
const problems = [];
const root = path.resolve(import.meta.dirname, '../../..');
const sql = async (text) => { const [rows] = await sequelize.query(text); return rows; };
const show = async (label, text) => { const rows = await sql(text); console.log(`DB    ${label}: ${JSON.stringify(rows)}`); return rows; };
const cron = async (name) => { const { stdout, stderr } = await promisify(execFile)(process.execPath, [path.join(root, 'scripts/cron', name)]); console.log(`CRON  ${name}: ${(stdout + stderr).trim()}`); };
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
  const studentToken = (await api(null, 'POST', '/auth/login', { email: SEED_STUDENT_EMAIL, password: SEED_STUDENT_PASSWORD })).accessToken;
  assert.ok((await api(studentToken, 'GET', '/notifications')).items.find((n) => n.type === 'revision').readAt);
  pass('a tap opens the task and marks the notice as read');

  await student.getByRole('button', { name: 'Start new attempt' }).click(); await student.locator('input[data-kind=video]').waitFor({ state: 'attached' });
  await send(student);
  await arrives(admin, 'Task resubmitted');
  await tap(admin, 'Task resubmitted'); await admin.waitForURL(/\/admin\/submissions\/\d+\/review$/);
  await review('approved');
  const approval = await arrives(student, 'Feedback received: task approved');
  assert.doesNotMatch(approval.body, /\d+ *\/ *\d+/); // no marks on a locked screen
  await tap(student, 'Feedback received: task approved'); await student.waitForURL(/\/my-submissions\/\d+$/);
  pass('resubmission and approval open the right pages');

  // Day 2, driven by the scripts that cron starts. Each one runs three times, two of them at the same moment.
  const [{ id: day2, user_id: uid }] = await sql('SELECT au.id, au.user_id FROM task_assignment_users au JOIN tasks t ON t.id = au.task_id JOIN training_days d ON d.id = t.training_day_id WHERE d.day_number = 2 LIMIT 1');
  const often = async (script) => { await Promise.all([cron(script), cron(script)]); await cron(script); };
  const once = async (type, who = uid) => { const rows = await show(type, `SELECT id, user_id, type, dedupe_key, push_due, created_at FROM notifications WHERE type = '${type}' AND user_id = ${who} AND (link = '/my-tasks/${day2}' OR link LIKE '/admin/assignments%')`); assert.equal(rows.length, 1); };
  await sql(`UPDATE task_assignment_users SET available_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE, due_at = UTC_TIMESTAMP() + INTERVAL 1 DAY, unlock_notified_at = NULL WHERE id = ${day2}`);
  await often('send-daily-task-emails.js'); await arrives(student, 'New daily task available'); await once('task_assigned');
  await tap(student, 'New daily task available'); await student.waitForURL(new RegExp(`/my-tasks/${day2}$`));
  await sql(`UPDATE task_assignment_users SET due_at = UTC_TIMESTAMP() + INTERVAL 1 HOUR, unlock_notified_at = UTC_TIMESTAMP() - INTERVAL 1 DAY, available_at = UTC_TIMESTAMP() - INTERVAL 1 DAY WHERE id = ${day2}`);
  await often('send-deadline-reminders.js'); await arrives(student, 'Reminder: task pending'); await once('deadline');
  await sql(`UPDATE task_assignment_users SET due_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE id = ${day2}`);
  await often('send-deadline-reminders.js'); await Promise.all([arrives(student, 'Task pending: the deadline has passed'), arrives(admin, 'Assignment overdue')]); await once('task_pending');
  await show('notices per event that exist twice', 'SELECT user_id, dedupe_key, COUNT(*) n FROM notifications GROUP BY user_id, dedupe_key HAVING n > 1');
  await show('messages still waiting', 'SELECT COUNT(*) AS n FROM push_deliveries');
  pass('nine runs of the cron scripts gave one notice per event');

  // ---- signing out ----
  const devices = (label) => show(`devices ${label}`, 'SELECT s.id, u.role_id, LEFT(s.endpoint, 24) AS service, s.session_id IS NOT NULL AS has_session FROM push_subscriptions s JOIN users u ON u.id = s.user_id ORDER BY s.id');
  const connected = (page) => page.evaluate(async () => Boolean(await (await navigator.serviceWorker.ready).pushManager.getSubscription()));
  const signOut = async (page) => { await page.getByRole('button', { name: 'Account menu' }).click(); await page.getByRole('button', { name: 'Sign out' }).click(); await page.waitForURL(/login/); };
  const { items: [{ id }] } = await api(token, 'GET', '/admin/submissions');
  const correct = async () => { const { evaluation } = await api(token, 'GET', `/admin/submissions/${id}`); await api(token, 'POST', `/admin/submissions/${id}/evaluation/amend`, { scores: evaluation.scores.map((x) => ({ scoreId: x.id, marks: 5 })), feedback: { didWell: 'Clear.' }, reason: 'Corrected marks' }); };
  const silent = async (page) => { await correct(); await page.waitForTimeout(4000); assert.deepEqual((await shown(page)).filter((n) => n.title === 'Feedback updated'), []); }; // the others arrived within seconds
  await student.goto(`${base}/admin/submissions/${id}/review`); await student.getByText('Page not found').waitFor();
  assert.equal((await fetch(`${base}/api/admin/submissions/${id}`, { headers: { Authorization: `Bearer ${studentToken}` } })).status, 403);
  pass('an admin link gives a student nothing: page not found, and 403 from the server');
  await student.goto(`${base}/dashboard`);
  assert.equal((await devices('before signing out')).filter((d) => d.role_id === 2).length, 1);
  await signOut(student);
  assert.equal((await devices('after the student signed out')).filter((d) => d.role_id === 2).length, 0);
  assert.equal(await connected(student), false); assert.deepEqual(await shown(student), []);
  await silent(student);
  pass('signing out removes the device here and on the server, and hides what it still showed');

  await login(student, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD); await student.goto(`${base}/admin/notifications`); await student.getByText('This device shows your notifications').waitFor({ timeout: 45_000 });
  assert.ok((await devices('after the admin signed in on the same phone')).every((d) => d.role_id === 1));
  await silent(student);
  await student.getByRole('button', { name: 'Send a test' }).click(); await arrives(student, 'Notifications work');
  pass('shared phone: the next person gets their own notices, not those of the student');
  await signOut(student);

  await login(student, SEED_STUDENT_EMAIL, SEED_STUDENT_PASSWORD); await student.goto(`${base}/notifications`); await student.getByText('This device shows your notifications').waitFor({ timeout: 45_000 });
  await student.context().setOffline(true); await signOut(student);
  await student.context().setOffline(false);
  assert.equal(await connected(student), false);
  await silent(student);
  pass('signing out without internet also stops the notices');
  assert.deepEqual(problems, []);
  console.log('\nAll push checks passed');
} catch (e) { console.error(e, problems); process.exitCode = 1; } finally { await sequelize.close(); for (const [c, dir] of open) { await c.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } }
