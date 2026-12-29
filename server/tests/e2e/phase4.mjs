// Phase 4 in a real browser: review page, progress, weekly report, final assessment, certificate and public check, choices, dashboard.
// Needs a running app on a fresh seeded database. Uses: E2E_URL, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD, optional E2E_SHOTS.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const { E2E_URL: base, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD, E2E_SHOTS, E2E_BROWSER = 'msedge' } = process.env;
const started = Date.now();
const pass = (text) => console.log(`PASS  ${text} (${Math.round((Date.now() - started) / 1000)} s)`);
const call = async (token, method, url, body, raw) => {
  const r = await fetch(`${base}/api${url}`, { method, headers: { 'Content-Type': raw ? 'application/octet-stream' : 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: raw ?? (body && JSON.stringify(body)) });
  assert.ok(r.ok, `${method} ${url}: ${r.status} ${await r.clone().text()}`);
  return r.status === 204 ? null : r.json();
};
const signIn = async (email, password) => (await call(null, 'POST', '/auth/login', { email, password })).accessToken;
const day = (shift) => new Date(Date.now() + shift * 86400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const problems = [];
const browser = await chromium.launch({ channel: E2E_BROWSER });
const open = async (options) => {
  const page = await (await browser.newContext({ viewport: { width: 1360, height: 900 }, ...options })).newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('response', (r) => { if (r.status() >= 500) problems.push(`${r.status()} ${r.url()}`); });
  return page;
};
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const check = async (page, name) => {
  await page.waitForLoadState('networkidle');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name} is wider than the screen`);
  if (E2E_SHOTS) await page.screenshot({ path: path.join(E2E_SHOTS, `${name}.png`), fullPage: true });
};
const enter = async (page, email, password) => {
  await page.goto(`${base}/login`);
  await page.getByLabel('Email').fill(email); await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.locator('#main h1').first().waitFor();
};
const saved = async (page, click) => { const [d] = await Promise.all([page.waitForEvent('download'), click()]); return { name: d.suggestedFilename(), head: fs.readFileSync(await d.path()).subarray(0, 5).toString() }; };

try {
  const root = await signIn(E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD);
  const programId = (await call(root, 'POST', '/admin/programs', { title: 'Short program', durationDays: 2, status: 'published' })).id;
  const phaseId = (await call(root, 'POST', '/admin/phases', { programId, title: 'Basics' })).id;
  for (const n of [1, 2]) {
    const d = await call(root, 'POST', '/admin/days', { programId, phaseId, dayNumber: n, title: `Lesson ${n}`, status: 'published' });
    await call(root, 'POST', '/admin/tasks', { trainingDayId: d.id, title: `Write about topic ${n}`, description: 'About the topic', learningObjectives: 'Know the topic', explanation: 'A short text', examples: 'One example', activity: 'Discuss it', assignment: 'Write ten lines', expectedSubmission: 'One text', estimatedMinutes: 30, instructions: 'Read.\nWrite.', submissionType: 'written', maxMarks: 100, passingMarks: 60, status: 'published', questions: [{ questionText: 'What did you learn?', isRequired: true }], criteria: [{ name: 'Grammar', maxMarks: 50 }, { name: 'Content', maxMarks: 50 }], links: [] });
  }
  const account = { email: 'asha@pmlaunch-tests.in', password: 'Student1pass' };
  const user = await call(root, 'POST', '/admin/users', { fullName: 'Asha Verma', phone: '', status: 'active', ...account });
  await call(root, 'POST', `/admin/programs/${programId}/assign`, { userId: user.id, startDate: day(-12), unlockMode: 'daily', unlockTime: '08:00' });
  const own = await signIn(account.email, account.password);
  const tasks = async () => (await call(own, 'GET', '/student/tasks?pageSize=50')).items;
  const send = async (row) => {
    const { task } = await call(own, 'GET', `/student/tasks/${row.id}`);
    if (['video', 'multiple_files'].includes(task.submissionType)) {
      const file = fs.readFileSync(path.join(import.meta.dirname, '../fixtures/valid.mp4'));
      const up = await call(own, 'POST', '/student/uploads', { taskId: row.id, kind: 'video', fileName: 'answer.mp4', size: file.length });
      for (let n = 1; n <= up.partCount; n += 1) await call(own, 'PUT', `/student/uploads/${up.id}/parts/${n}`, null, file.subarray((n - 1) * up.chunkSize, n * up.chunkSize));
      await call(own, 'POST', `/student/uploads/${up.id}/complete`, {});
    }
    return (await call(own, 'POST', `/student/tasks/${row.id}/submit`, { answers: task.questions.map((q) => ({ questionId: q.id, answerText: 'I learned to plan the work in small steps.' })) })).submissionId;
  };
  const approve = async (id, share) => { const { criteria } = await call(root, 'GET', `/admin/submissions/${id}`); await call(root, 'PUT', `/admin/submissions/${id}/evaluation`, { scores: criteria.map((c) => ({ criterionId: c.id, marks: c.maxMarks * share })), feedback: { didWell: 'Clear structure', areasForImprovement: 'Give one example for each point' }, decision: 'approved' }); };
  const [one, two] = (await tasks()).sort((a, b) => a.task.dayNumber - b.task.dayNumber);
  const first = await send(one);

  const admin = await open(); const student = await open(phone);
  await Promise.all([enter(admin, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD), enter(student, account.email, account.password)]);

  // ---- review page ----
  await admin.goto(`${base}/admin/submissions?programId=${programId}`);
  await admin.getByRole('button', { name: 'To review (1)' }).waitFor();
  await admin.getByLabel('All phases').selectOption({ label: 'Basics' }); await admin.getByLabel('All days').waitFor();
  await admin.getByRole('button', { name: /^Preview: Asha Verma/ }).click();
  await admin.getByRole('dialog').getByText('I learned to plan the work in small steps.').waitFor();
  await admin.getByRole('dialog').getByRole('link', { name: 'Open the review page' }).click();
  await admin.getByLabel('Grammar', { exact: true }).fill('20'); await admin.getByLabel('Content', { exact: true }).fill('20');
  await admin.getByLabel('Areas for improvement').fill('Write longer answers');
  await admin.getByRole('button', { name: 'Request revision' }).click(); await admin.getByRole('dialog').getByRole('button', { name: 'Request revision' }).click();
  await admin.getByText('Revision requested').first().waitFor();
  await admin.getByText('Audit history').waitFor(); await admin.locator('.list-row', { hasText: 'Sent in' }).first().waitFor();
  await check(admin, 'review');
  await send(two); await send(one);
  await admin.goto(`${base}/admin/submissions/${first}/review`);
  await admin.getByText('40', { exact: true }).first().waitFor(); // the first version keeps its marks
  await admin.getByRole('link', { name: 'Review next' }).click();
  await admin.waitForURL((u) => !u.pathname.includes(`/${first}/`));
  await admin.goto(`${base}/admin/submissions?programId=${programId}`);
  await admin.getByRole('button', { name: 'To review (2)' }).waitFor(); await check(admin, 'submissions');
  for (const id of (await call(root, 'GET', `/admin/submissions?view=pending&programId=${programId}`)).items.map((x) => x.id)) await approve(id, 0.8);
  await admin.getByRole('button', { name: 'All attempts' }).click(); await admin.waitForFunction(() => document.querySelectorAll('tbody tr').length === 3);
  pass('review page: tabs, filters, preview, revision, audit history, next submission, kept versions');

  // ---- progress and weekly report ----
  await student.goto(`${base}/my-progress`);
  await student.getByText('100% complete').waitFor(); await student.getByText('Recent feedback').waitFor(); await student.getByText('1 day', { exact: true }).waitFor();
  await check(student, 'progress');
  const job = spawnSync(process.execPath, [path.resolve(import.meta.dirname, '../../../scripts/cron', fs.readdirSync(path.resolve(import.meta.dirname, '../../../scripts/cron')).find((f) => f.includes('weekly')))], { env: process.env, encoding: 'utf8' });
  assert.equal(job.status, 0, job.stdout + job.stderr);
  await student.goto(`${base}/my-reports`); await student.locator('tbody a').first().click();
  await student.getByRole('heading', { name: /^Week / }).waitFor(); await check(student, 'weekly-report');
  assert.deepEqual(await saved(student, () => student.getByRole('button', { name: 'Download PDF' }).click()).then((f) => [f.name.slice(0, 14), f.head]), ['weekly-report-', '%PDF-']);
  assert.match((await saved(student, () => student.getByRole('button', { name: 'Download CSV' }).click())).name, /\.csv$/);
  await admin.goto(`${base}/admin/weekly-reports?userId=${user.id}`); await admin.locator('tbody').getByText('Asha Verma').waitFor(); await check(admin, 'weekly-reports');
  pass('progress page and weekly report with PDF and CSV');

  // ---- final assessment ----
  await student.goto(`${base}/final-assessment`); await student.getByText('No final assessment yet').waitFor();
  await admin.goto(`${base}/admin/programs/${programId}`); await admin.getByRole('link', { name: 'Final assessment' }).click();
  await admin.getByRole('button', { name: 'Add the final assessment' }).click(); await admin.getByText('Final assessment added').waitFor();
  await admin.getByLabel('Passing criteria of IT Fundamentals Assessment').click();
  await admin.getByRole('dialog').getByLabel(/^Passing marks/).fill('70'); await admin.getByRole('dialog').getByRole('button', { name: 'Save' }).click(); await admin.getByText('Passing criteria saved').waitFor();
  await admin.getByLabel('Name under the certificate').fill('Head Trainer'); await admin.getByRole('button', { name: 'Save rules' }).click(); await admin.getByText('Rules saved').waitFor();
  await check(admin, 'assessment-admin');
  await student.reload(); await student.getByText('IT Fundamentals Assessment').waitFor(); await check(student, 'assessment-student');
  await admin.getByRole('link', { name: 'Asha Verma' }).click(); await admin.getByText('Not ready for the certificate').waitFor();
  assert.equal(await admin.getByRole('button', { name: 'Approve and issue' }).count(), 0);
  const parts = (await tasks()).filter((t) => t.task.kind === 'assessment');
  assert.equal(parts.length, 8);
  await student.getByRole('link', { name: /IT Fundamentals/ }).click(); await student.getByRole('heading', { name: 'IT Fundamentals Assessment' }).waitFor(); await check(student, 'assessment-part');
  // Below the passing marks the page does not offer the approval.
  const fundamentals = await send(parts.find((p) => p.task.title.startsWith('IT Fundamentals')));
  await admin.goto(`${base}/admin/submissions/${fundamentals}/review`);
  await admin.getByRole('heading', { name: 'Final assessment: IT Fundamentals Assessment' }).waitFor();
  const inputs = admin.locator('.mark-row input'); await inputs.first().waitFor();
  for (const el of await inputs.all()) await el.fill('10');
  assert.ok(await admin.getByRole('button', { name: 'Approve submission' }).isDisabled());
  for (const el of await inputs.all()) await el.fill(String(Number(await el.getAttribute('max')) - 2));
  await admin.getByLabel('What went well').fill('Good'); await admin.getByRole('button', { name: 'Approve submission' }).click(); await admin.getByRole('dialog').getByRole('button', { name: 'Approve' }).click(); await admin.getByText('Submission approved').waitFor();
  const rest = parts.filter((p) => !p.task.title.startsWith('IT Fundamentals'));
  for (const p of rest) await approve(await send(p), 0.8);
  pass('final assessment: added, own passing marks, opened by itself, not approved below the passing marks');

  // ---- certificate ----
  await student.goto(`${base}/final-assessment`); await student.getByText('Your trainer now checks and approves your certificate.').waitFor();
  assert.equal(await student.getByRole('button', { name: 'Download PDF' }).count(), 0);
  await admin.goto(`${base}/admin/notifications`); await admin.getByText('Certificate ready to approve').first().click();
  await admin.getByRole('button', { name: 'Approve and issue' }).click(); await admin.getByRole('dialog').getByRole('button', { name: 'Issue certificate' }).click();
  await admin.getByRole('heading', { name: 'Certificate issued' }).waitFor(); await check(admin, 'completion');
  await student.reload();
  const file = await saved(student, () => student.getByRole('button', { name: 'Download PDF' }).click());
  assert.equal(file.head, '%PDF-'); await check(student, 'certificate-student');
  const number = file.name.replace('.pdf', '');
  const visitor = await open(phone);
  await visitor.goto(`${base}/verify`); await visitor.getByLabel('Certificate ID').fill(number.toLowerCase()); await visitor.getByRole('button', { name: 'Check' }).click();
  await visitor.getByText('This certificate is valid').waitFor(); await visitor.getByText('Asha Verma').waitFor(); await check(visitor, 'verify');
  assert.ok(!(await visitor.locator('body').innerText()).includes('@'));
  await visitor.goto(`${base}/verify/PML-2027-NOTHINGHER`); await visitor.getByText('No certificate has this ID').waitFor();
  await admin.goto(`${base}/admin/certificates`); await check(admin, 'certificates');
  await admin.getByRole('button', { name: 'Withdraw' }).click(); await admin.getByRole('dialog').getByLabel('Reason').fill('Name spelled wrong'); await admin.getByRole('button', { name: 'Withdraw certificate' }).click(); await admin.getByText('Certificate withdrawn').waitFor();
  await visitor.goto(`${base}/verify/${number}`); await visitor.getByText('This certificate was withdrawn').waitFor();
  pass('certificate: approved by the administrator, downloaded, checked without an account, withdrawn');

  // ---- choices and dashboard ----
  await student.goto(`${base}/notifications`); await student.getByLabel('Deadline reminders: in the app').click(); await student.getByText('Choice saved').first().waitFor();
  await student.reload(); await student.getByLabel('Deadline reminders: in the app').waitFor(); assert.equal(await student.getByLabel('Deadline reminders: in the app').isChecked(), false); assert.ok(await student.getByLabel('Deadline reminders: email').isChecked());
  await student.getByRole('button', { name: 'Mark all as read' }).click(); await student.getByRole('button', { name: 'Unread', exact: true }).click(); await student.getByText('You have read everything').waitFor(); await student.getByLabel('Notifications, 0 unread').waitFor(); await check(student, 'notifications');
  await admin.goto(`${base}/admin/dashboard`); await admin.getByText('Finished the program').waitFor(); await check(admin, 'dashboard');
  const small = await admin.context().newPage(); await small.setViewportSize({ width: 390, height: 844 });
  for (const [url, name] of [['dashboard', 'dashboard'], ['submissions?tab=all', 'submissions'], [`programs/${programId}/assessment`, 'assessment'], [`users/${user.id}/programs/${programId}/completion`, 'completion'], ['certificates', 'certificates'], ['weekly-reports', 'weekly-reports'], [`users/${user.id}`, 'user'], ['notifications', 'notifications'], ['email?tab=settings', 'email']]) { await small.goto(`${base}/admin/${url}`); await small.locator('#main h1').first().waitFor(); await check(small, `phone-${name}`); }
  pass('choices are kept; dashboard and all new admin pages fit a phone');
} catch (e) {
  problems.push(e.stack ?? String(e));
  for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) if (E2E_SHOTS) await p.screenshot({ path: path.join(E2E_SHOTS, `failure-${i}.png`) }).catch(() => {});
} finally {
  await Promise.race([browser.close(), new Promise((d) => { setTimeout(d, 5000); })]); // Edge sometimes hangs here
}
if (problems.length) { console.error([...new Set(problems)].join('\n')); process.exit(1); }
console.log('All Phase 4 browser checks passed');
process.exit(0);
