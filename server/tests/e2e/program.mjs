// The 20 scenarios of the 90-day assignment in a real browser. The API server is started here, restarted, and its clock is moved.
// Needs a prepared, empty-of-students database (npm run db:setup) in DB_*, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD, and the client: either SERVE_CLIENT=true or E2E_URL.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { DateTime } from 'luxon';
import { chromium } from 'playwright-core';

const { E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD, E2E_SHOTS, E2E_BROWSER = 'msedge', PORT = '4110' } = process.env;
const api = `http://127.0.0.1:${PORT}`;
const base = process.env.E2E_URL ?? `http://localhost:${PORT}`;
const root = path.join(import.meta.dirname, '../..');
const clock = path.join(os.tmpdir(), `crm-clock-${process.pid}`);
const zone = 'Asia/Kolkata';
const fixture = (n) => path.join(import.meta.dirname, '../fixtures', n);
const tag = Date.now().toString(36);
const problems = [];
const pass = (id, text) => console.log(`PASS  ${id.padEnd(7)} ${text}`);

// ---- server with a movable clock ----
let shift = 0;
const now = () => DateTime.fromMillis(Date.now() + shift, { zone });
async function setClock(dt) { shift = dt.toMillis() - Date.now(); fs.writeFileSync(clock, String(shift)); await new Promise((r) => { setTimeout(r, 250); }); }
let server;
async function start() {
  server = spawn(process.execPath, ['--import', './tests/e2e/clock.mjs', 'src/server.js'], { cwd: root, env: { ...process.env, CLOCK_FILE: clock }, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stderr.on('data', (d) => problems.push(`server: ${d}`));
  for (let i = 0; i < 100; i += 1) {
    if (await fetch(`${api}/api/health`).then((r) => r.ok, () => false)) return server.pid;
    await new Promise((r) => { setTimeout(r, 100); });
  }
  throw new Error('The server did not start');
}
const stop = () => new Promise((r) => { if (!server || server.exitCode !== null) return r(); server.once('exit', r); return server.kill(); });
const db = await mysql.createConnection({ host: process.env.DB_HOST ?? '127.0.0.1', port: process.env.DB_PORT, user: process.env.DB_USER ?? 'root', password: process.env.DB_PASSWORD ?? '', database: process.env.DB_NAME, timezone: 'Z', dateStrings: true });
const query = async (sql, ...p) => (await db.query(sql, p))[0];
const rowsOf = (userId) => query('SELECT id, task_id, status, on_hold, available_at, due_at FROM task_assignment_users WHERE user_id = ? ORDER BY id', userId);

// ---- browser ----
await setClock(DateTime.now().setZone(zone).startOf('day').plus({ hours: 10 })); // 10:00 today in India
await start();
const browser = await chromium.launch({ channel: E2E_BROWSER, headless: true });
async function open(options) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 }, timezoneId: 'America/New_York', ...options }); // a device in another zone must still show Indian time
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 500 && !restarting) problems.push(`${r.status()} ${r.url()}`); });
  return page;
}
let restarting = false;
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const shot = async (page, name) => { if (E2E_SHOTS) { await page.waitForTimeout(300); await page.screenshot({ path: path.join(E2E_SHOTS, `${name}.png`), fullPage: true, animations: 'disabled' }); } };
const login = async (page, email, password) => { await page.context().clearCookies(); await page.goto(`${base}/login`); await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(password); await page.getByRole('button', { name: 'Sign in' }).click(); await page.locator('#main h1').first().waitFor(); };
const figure = async (page, label) => Number(await page.locator('.figures .stat', { has: page.locator('.stat-label', { hasText: new RegExp(`^${label}$`) }) }).first().locator('.stat-value').innerText());
const token = async (email, password) => (await (await fetch(`${api}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })).json()).accessToken;
const call = (t, method, url, body) => fetch(`${api}/api${url}`, { method, headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });

try {
  const admin = await open();
  await login(admin, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD);
  const students = [];
  for (const name of ['Asha Verma', 'Ravi Nair']) {
    await admin.goto(`${base}/admin/users/create`);
    const email = `${name.split(' ')[0].toLowerCase()}-${tag}@example.com`;
    await admin.getByLabel('Full name').fill(name); await admin.getByLabel('Email').fill(email); await admin.getByLabel('Password').fill('Student123');
    await admin.getByRole('button', { name: 'Create user' }).click();
    await admin.waitForURL(/\/admin\/users\/\d+$/);
    students.push({ name, email, id: Number(admin.url().split('/').pop()) });
  }
  const [asha, ravi] = students;

  // S1-S3
  await admin.goto(`${base}/admin/users/${asha.id}`);
  await admin.getByRole('button', { name: 'Assign Complete 90-Day Program' }).click();
  await admin.getByText('All 90 days have complete, published content.').waitFor();
  assert.equal(await admin.getByLabel('Start date').inputValue(), DateTime.now().setZone(zone).toISODate());
  await shot(admin, '01-admin-assign-dialog');
  await admin.getByRole('button', { name: 'Assign all days' }).dblclick();
  await admin.waitForURL(/\/programs\/\d+$/);
  const programId = Number(admin.url().split('/').pop());
  const planUrl = (s) => `${base}/admin/users/${s.id}/programs/${programId}`;
  assert.equal(await figure(admin, 'Assigned days'), 90);
  assert.equal(await admin.locator('.data-table tbody tr').count(), 90);
  pass('S1', 'one click assigns the complete program; the admin sees 90 days');
  const first = await rowsOf(asha.id);
  assert.equal(first.length, 90);
  assert.equal(new Set(first.map((r) => r.task_id)).size, 90);
  pass('S2', `database: ${first.length} rows for the student, first opens ${first[0].available_at} UTC, last ${first[89].available_at} UTC`);
  await shot(admin, '02-admin-schedule-new');

  const student = await open(phone);
  await login(student, asha.email, 'Student123');
  await student.getByText('Day 1: Self Introduction').first().waitFor();
  assert.deepEqual([await figure(student, 'Assigned days'), await figure(student, 'Available'), await figure(student, 'Locked')], [90, 1, 89]);
  await shot(student, '03-student-dashboard-day1');
  await student.goto(`${base}/my-programs/${programId}`);
  await student.locator('.day-map li').first().waitFor();
  assert.equal(await student.locator('.day-map li').count(), 90);
  assert.equal(await student.locator('.day-map a').count(), 1);
  await shot(student, '04-student-90-days');
  await student.goto(`${base}/my-tasks/${first[0].id}`);
  for (const text of ['You will learn to', 'Explanation', 'Examples', 'Practical activity', 'Recording the video', 'What to submit', 'Passing marks']) await student.getByText(text).first().waitFor();
  await shot(student, '05-student-day1-lesson');
  pass('S3', 'Day 1 is open with its complete lesson');

  // S4, S5, S20
  assert.equal((await student.locator('body').innerText()).includes('Basic Grammar'), false);
  await student.goto(`${base}/my-tasks/${first[1].id}`);
  await student.getByText('Task not found').waitFor();
  await shot(student, '06-student-locked-url');
  pass('S4', 'Day 2 does not open early, even with its address typed in');
  let t = await token(asha.email, 'Student123');
  const tries = [['GET', `/student/tasks/${first[1].id}`], ['POST', `/student/tasks/${first[1].id}/start`], ['PUT', `/student/tasks/${first[1].id}/draft`, { studentNotes: 'x' }], ['POST', `/student/tasks/${first[1].id}/submit`, {}], ['POST', '/student/uploads', { taskId: first[1].id, kind: 'video', fileName: 'a.mp4', size: 10 }], ['PUT', `/admin/assignments/${first[1].id}`, { availableAt: '2020-01-01T00:00:00Z' }]];
  const codes = [];
  for (const [m, u, b] of tries) codes.push((await call(t, m, u, b)).status);
  assert.deepEqual(codes, [404, 404, 404, 404, 404, 403]);
  pass('S5', `direct API calls for the locked day are refused: ${codes.join(', ')}`);

  // S18: the second student starts two days later
  await admin.goto(`${base}/admin/users/${ravi.id}`);
  await admin.getByRole('button', { name: 'Assign Complete 90-Day Program' }).click();
  await admin.getByLabel('Start date').fill(now().plus({ days: 2 }).toISODate());
  await admin.getByRole('button', { name: 'Assign all days' }).click();
  await admin.waitForURL(/\/programs\/\d+$/);
  const raviRows = await rowsOf(ravi.id);
  assert.deepEqual([raviRows.length, await figure(admin, 'Locked')], [90, 90]);
  const raviToken = await token(ravi.email, 'Student123');
  assert.equal((await call(raviToken, 'GET', `/student/tasks/${first[0].id}`)).status, 404);
  pass('S20', 'another student cannot open the task; nobody can open a locked one');

  // S9-S13
  const submit = async (file) => {
    await student.locator('input[data-kind=video]').setInputFiles(fixture(file));
    await student.getByText('Video uploaded and checked').waitFor();
    await student.getByRole('button', { name: 'Submit assignment' }).click();
    await student.getByRole('dialog').getByRole('button', { name: 'Submit' }).click();
    await student.getByText('Waiting for evaluation').waitFor();
  };
  const evaluate = async (marks, button, status) => {
    await admin.goto(planUrl(asha));
    await admin.getByRole('link', { name: 'Review', exact: true }).click();
    for (let i = 0; i < 5; i += 1) await admin.locator('.mark-row input').nth(i).fill(String(marks));
    await admin.getByLabel('What went well').fill('Clear voice. बहुत अच्छा प्रयास।');
    await shot(admin, `08-admin-review-${marks}`);
    await admin.getByRole('button', { name: button }).click();
    await admin.getByRole('dialog').getByRole('button', { name: button.split(' ')[0] }).click();
    await admin.locator('.page-header').getByText(status).waitFor();
  };
  await student.goto(`${base}/my-tasks/${first[0].id}`);
  await student.getByRole('button', { name: 'Start task' }).click();
  await submit('valid.mp4');
  await shot(student, '07-student-submitted');
  pass('S9', 'the student uploads and submits a video');
  await evaluate(8, 'Request revision', 'Revision required');
  await student.goto(`${base}/dashboard`);
  await student.locator('.figures').first().waitFor();
  assert.deepEqual([await figure(student, 'Approved'), await figure(student, 'Revision required')], [0, 1]);
  pass('S12', 'a day that needs revision does not count as completed');
  await student.goto(`${base}/my-tasks/${first[0].id}`);
  await student.getByRole('button', { name: 'Start new attempt' }).click();
  await submit('valid.webm');
  await evaluate(17, 'Approve submission', 'Approved');
  pass('S10', 'the admin reviews from the schedule page and gives marks');
  await student.goto(`${base}/dashboard`);
  await student.getByText('1.1% complete').waitFor();
  assert.equal(await figure(student, 'Approved'), 1);
  pass('S11', 'the approved day counts: 1 of 90, 1.1%');
  const sent = await query('SELECT s.id, s.submission_number n, s.status, f.id file FROM submissions s JOIN submission_files f ON f.submission_id = s.id WHERE s.user_id = ? ORDER BY s.id', asha.id);
  assert.deepEqual(sent.map((s) => [s.n, s.status]), [[1, 'revision_required'], [2, 'approved']]);
  const reach = async (who, file) => (await call(who, 'GET', `/files/${file}/url`)).status;
  t = await token(asha.email, 'Student123');
  const boss = await token(E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD);
  assert.deepEqual([await reach(t, sent[0].file), await reach(boss, sent[0].file), await reach(raviToken, sent[0].file)], [200, 200, 404]);
  await student.goto(`${base}/my-submissions/${sent[0].id}`);
  await student.locator('video').waitFor();
  assert.ok(await student.locator('video').evaluate(async (v) => { v.muted = true; await v.play(); await new Promise((r) => { setTimeout(r, 500); }); return v.currentTime; }) > 0);
  pass('S13', 'the first video still plays for the student; admin 200, other student 404');

  // S6, S17: across midnight in India, with the same server running
  const midnight = now().plus({ days: 1 }).startOf('day');
  await setClock(midnight.minus({ seconds: 3 }));
  assert.equal((await call(await token(asha.email, 'Student123'), 'GET', `/student/tasks/${first[1].id}`)).status, 404);
  await setClock(midnight);
  const t2 = await token(asha.email, 'Student123');
  assert.equal((await call(t2, 'GET', `/student/tasks/${first[1].id}`)).status, 200);
  assert.equal(`${first[1].available_at}`, midnight.toUTC().toFormat('yyyy-MM-dd HH:mm:ss'));
  pass('S17', `Day 2 opened at 00:00 Asia/Kolkata = ${first[1].available_at} UTC, three seconds earlier it was locked`);
  await setClock(midnight.plus({ hours: 10 }));
  await login(student, asha.email, 'Student123');
  await student.getByText('Day 2: Basic Grammar').first().waitFor();
  await shot(student, '09-student-dashboard-day2');
  pass('S6', 'Day 2 appears without any action by the admin');

  // S7, S8
  const before = await rowsOf(asha.id);
  const counts = async () => (await query('SELECT (SELECT COUNT(*) FROM task_assignment_users) a, (SELECT COUNT(*) FROM task_assignments) h, (SELECT COUNT(*) FROM user_program_enrollments) e, (SELECT COUNT(*) FROM notifications) n'))[0];
  const pids = [server.pid];
  let totals;
  restarting = true;
  // The first start sends the notices that became due while the clock jumped. The second must add nothing.
  for (let i = 0; i < 2; i += 1) { totals = await counts(); await stop(); pids.push(await start()); }
  restarting = false;
  assert.deepEqual(await rowsOf(asha.id), before);
  pass('S7', `two real restarts (process ${pids.join(' > ')}); all 90 rows unchanged`);
  assert.deepEqual(await counts(), totals);
  assert.deepEqual(await query('SELECT user_id, dedupe_key, COUNT(*) c FROM notifications WHERE dedupe_key IS NOT NULL GROUP BY user_id, dedupe_key HAVING c > 1'), []);
  pass('S8', `the scheduler ran again at each start; no duplicates: ${JSON.stringify(totals)}`);

  // S16
  await login(admin, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD);
  await admin.goto(planUrl(asha));
  await admin.getByRole('button', { name: 'Change dates of day 10', exact: true }).click();
  const fixed = now().plus({ days: 20 }).set({ hour: 9, minute: 0, second: 0, millisecond: 0 });
  await admin.getByLabel('Opens').fill(fixed.toFormat("yyyy-MM-dd'T'HH:mm"));
  await admin.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await admin.getByText('Set by hand').waitFor();
  const [ten] = await query('SELECT a.available_at, a.is_manual FROM task_assignment_users a JOIN tasks t ON t.id = a.task_id JOIN training_days d ON d.id = t.training_day_id WHERE a.user_id = ? AND d.day_number = 10', asha.id);
  assert.deepEqual([ten.available_at, ten.is_manual], [fixed.toUTC().toFormat('yyyy-MM-dd HH:mm:ss'), 1]);
  const [log] = await query("SELECT details FROM activity_logs WHERE action = 'assignment.rescheduled' ORDER BY id DESC LIMIT 1");
  assert.match(typeof log.details === 'string' ? log.details : JSON.stringify(log.details), /before.*after|after.*before/);
  pass('S16', `Day 10 now opens ${fixed.toFormat('d LLL yyyy, HH:mm')} (Indian time); the change is in the activity log`);

  // S14, S15
  const [done] = await query("SELECT COUNT(*) c FROM submissions WHERE user_id = ? AND status <> 'draft'", asha.id);
  await admin.getByRole('button', { name: 'Pause program' }).click();
  await admin.getByLabel('Reason (optional)').fill('Family function');
  await admin.getByRole('dialog').getByRole('button', { name: 'Pause program' }).click();
  await admin.getByText(/Paused since/).waitFor();
  assert.deepEqual([await figure(admin, 'Locked'), await figure(admin, 'Approved')], [88, 1]);
  await shot(admin, '10-admin-paused');
  await setClock(now().plus({ days: 4 }));
  restarting = true; await stop(); await start(); restarting = false;
  await login(student, asha.email, 'Student123');
  await student.getByText('Paused. New days open when training continues.').waitFor();
  assert.deepEqual([await figure(student, 'Locked'), await figure(student, 'Available'), await figure(student, 'Overdue')], [88, 1, 0]);
  await shot(student, '11-student-paused');
  await login(admin, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD);
  await admin.goto(planUrl(asha));
  await admin.getByRole('button', { name: 'Resume program' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Resume program' }).click();
  await admin.getByRole('button', { name: 'Pause program' }).waitFor();
  assert.deepEqual([await figure(admin, 'Assigned days'), await figure(admin, 'Locked'), await figure(admin, 'Available'), await figure(admin, 'Approved')], [90, 87, 2, 1]);
  const after = await rowsOf(asha.id);
  const third = DateTime.fromSQL(after[2].available_at, { zone: 'utc' }).setZone(zone);
  assert.equal(third.toISODate(), now().toISODate());
  pass('S14', `pause for four days: nothing opened, also not after a restart; after resuming Day 3 opens ${third.toFormat('d LLL yyyy, HH:mm')}`);
  assert.deepEqual(after.map((r) => r.id), before.map((r) => r.id));
  assert.equal((await query("SELECT COUNT(*) c FROM submissions WHERE user_id = ? AND status <> 'draft'", asha.id))[0].c, done.c);
  pass('S15', 'the same 90 rows, both submissions and the approved day are kept');
  await shot(admin, '12-admin-resumed');

  // S18, S19
  const raviNow = await rowsOf(ravi.id);
  assert.deepEqual(raviNow.map((r) => [r.id, r.available_at, r.on_hold]), raviRows.map((r) => [r.id, r.available_at, r.on_hold]));
  await admin.goto(planUrl(ravi));
  await admin.locator('.figures').first().waitFor();
  assert.deepEqual([await figure(admin, 'Assigned days'), await figure(admin, 'Approved'), 90 - await figure(admin, 'Locked')], [90, 0, 4]);
  await admin.getByText('Day 4 of 90').waitFor();
  pass('S18', 'the second student follows an own start date: Day 4 while the first student is on Day 3');
  pass('S19', "pause, approval and date change of the first student did not touch the second student's rows");
  await shot(admin, '13-admin-second-student');

  // Pages that changed: readable at phone and desktop size, no sideways scrolling.
  const look = async (page, url, name) => {
    await page.goto(base + url); await page.locator('#main h1').first().waitFor(); await page.waitForLoadState('networkidle');
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 1) problems.push(`${url} (${name}): ${over}px wider than the screen`);
    await shot(page, name);
  };
  const small = await admin.context().newPage(); await small.setViewportSize({ width: 390, height: 844 });
  const wide = await student.context().newPage(); await wide.setViewportSize({ width: 1360, height: 900 });
  const path90 = `/admin/users/${asha.id}/programs/${programId}`;
  await Promise.all([
    (async () => { await look(small, path90, '14-admin-schedule-phone'); await look(small, `/admin/programs/${programId}`, '15-admin-program-phone'); })(),
    (async () => { await look(admin, `/admin/programs/${programId}`, '16-admin-program'); await look(admin, `/admin/tasks/${first[45].task_id}`, '17-admin-task-form'); await look(admin, '/admin/dashboard', '18-admin-dashboard'); await look(admin, '/admin/activity-logs', '19-admin-activity-log'); })(),
    (async () => { await look(student, `/my-programs/${programId}`, '20-student-program-phone'); await look(student, `/my-tasks/${first[1].id}`, '21-student-day2-phone'); })(),
    (async () => { await look(wide, '/dashboard', '22-student-dashboard-desktop'); await look(wide, `/my-programs/${programId}`, '23-student-program-desktop'); })(),
  ]);
  pass('layout', 'changed pages fit at 390 and 1360 px (emulated sizes, not a real phone)');
} catch (e) {
  problems.push(e.stack ?? String(e));
  for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) if (E2E_SHOTS) await p.screenshot({ path: path.join(E2E_SHOTS, `failure-${i}.png`) }).catch(() => {});
} finally {
  await browser.close();
  await stop();
  await db.end();
  fs.rmSync(clock, { force: true });
}
if (problems.length) { console.error(`\n${problems.length} problem(s):\n${[...new Set(problems)].join('\n')}`); process.exit(1); }
console.log('\nAll 20 scenarios passed');
