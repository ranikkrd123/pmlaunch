// The 25 acceptance steps of the brief, done by clicking through the real pages in a real browser.
// Needs a running app: E2E_URL, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD. Optional: E2E_SHOTS (folder), E2E_BROWSER (msedge | chrome).
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from 'playwright-core';

const { E2E_URL: base = 'http://localhost:5180', E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD, E2E_SHOTS, E2E_BROWSER = 'msedge' } = process.env;
const fixture = (n) => path.join(import.meta.dirname, '../fixtures', n);
const tag = Date.now().toString(36);
const studentEmail = `e2e-${tag}@example.com`;
const problems = [];
let n = 0;
const step = (text) => console.log(`${String((n += 1)).padStart(2)}  ${text}`);

const browser = await chromium.launch({ channel: E2E_BROWSER, headless: true });
async function open(options) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 }, timezoneId: 'Asia/Kolkata', ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/401|Failed to load resource/.test(m.text())) problems.push(`console: ${m.text()}`); });
  page.on('response', (r) => { if (r.status() >= 500) problems.push(`${r.status()} ${r.url()}`); });
  return page;
}
const shot = async (page, name) => { if (E2E_SHOTS) { await page.waitForTimeout(350); await page.screenshot({ path: path.join(E2E_SHOTS, `${name}.png`), fullPage: true, animations: 'disabled' }); } };
const login = async (page, email, password) => { await page.goto(base); await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(password); await page.getByRole('button', { name: 'Sign in' }).click(); };
const heading = (page, name) => page.getByRole('heading', { name, exact: false }).first().waitFor();
const playable = async (page) => {
  const video = page.locator('video').first();
  await video.waitFor();
  return video.evaluate(async (v) => { v.muted = true; await v.play(); await new Promise((r) => { setTimeout(r, 700); }); v.pause(); return { time: v.currentTime, width: v.videoWidth, src: v.currentSrc }; });
};

try {
  const admin = await open();
  await login(admin, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD);
  await heading(admin, 'Dashboard'); step('Super Admin logs in');

  await admin.getByRole('link', { name: 'Programs' }).click();
  await admin.getByRole('button', { name: 'New program' }).click();
  await admin.getByLabel('Title').fill(`E2E Program ${tag}`);
  await admin.getByLabel('Length in days').fill('1');
  await admin.getByLabel('Status').selectOption('published');
  await admin.getByRole('button', { name: 'Save' }).click();
  await heading(admin, `E2E Program ${tag}`); step('creates a training program');
  await admin.getByRole('button', { name: 'Add phase' }).click();
  await admin.getByLabel('Title').fill('Phase 1: English Communication');
  await admin.getByRole('button', { name: 'Save' }).click();
  await heading(admin, 'Phase 1: English Communication'); step('creates Phase 1');
  await admin.getByRole('button', { name: 'Add day' }).click();
  await admin.getByLabel('Title').fill('Self Introduction');
  await admin.getByRole('button', { name: 'Save' }).click();
  await admin.getByText('No task yet').waitFor(); step('creates Day 1');

  await admin.getByRole('button', { name: 'Actions for day 1' }).click();
  await admin.getByRole('button', { name: 'Add task' }).or(admin.getByRole('link', { name: 'Add task' })).click();
  await admin.getByLabel('Title', { exact: false }).first().fill('Self Introduction');
  const lesson = {
    'Learning objectives': 'Introduce yourself', Explanation: 'Say who you are. अपना परिचय दें।', 'Practical examples': 'My name is Asha.', 'Learning steps': 'Record a 2–3 minute video introducing yourself in English.',
    'Practical activity': 'Practise five times', Assignment: 'Record the video', 'Video recording instructions': 'Look at the camera', 'Expected submission': 'One video', 'Passing marks': '60', 'Estimated time (min)': '45',
  };
  for (const [label, text] of Object.entries(lesson)) await admin.getByLabel(label, { exact: true }).fill(text);
  await admin.getByLabel('Question 1', { exact: true }).fill('What is your name?');
  await admin.getByRole('button', { name: 'Add question' }).click();
  await admin.getByLabel('Question 2', { exact: true }).fill('Where are you from?'); step('adds questions and instructions');
  assert.equal(await admin.getByLabel('Criterion 1', { exact: true }).inputValue(), 'Pronunciation');
  await admin.getByText('Criteria total: 100 of 100').waitFor(); step('adds evaluation criteria');
  await admin.getByRole('button', { name: 'Publish', exact: true }).click();
  await heading(admin, 'Edit task');
  await admin.locator('.page-header').getByText('Published').waitFor(); step('publishes the task');
  await shot(admin, 'admin-task');

  await admin.getByRole('link', { name: 'Users' }).click();
  await admin.getByRole('link', { name: 'Add user' }).first().click();
  await admin.getByLabel('Full name').fill('Asha Verma');
  await admin.getByLabel('Email').fill(studentEmail);
  await admin.getByLabel('Password').fill('Student123');
  await admin.getByLabel('Complete training program').selectOption({ label: `E2E Program ${tag}` });
  await admin.getByRole('button', { name: 'Create user' }).click();
  await admin.getByRole('link', { name: 'Asha Verma' }).waitFor(); // the schedule of the new student

  // The student works on a phone-sized screen.
  const student = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await login(student, studentEmail, 'Student123');
  await heading(student, 'Welcome, Asha'); step('Student logs in');
  await student.locator('.goal-task').getByText('Day 1: Self Introduction').waitFor(); step('sees Day 1');
  await shot(student, 'student-dashboard');
  await student.getByRole('link', { name: 'Start task' }).click();
  await heading(student, 'Requirements'); step('opens the assignment');
  await student.getByRole('button', { name: 'Start task' }).click();
  await student.getByLabel('Note for your trainer').fill('My first try');
  await student.getByRole('button', { name: 'Save draft' }).click();
  await student.getByText('Draft saved').waitFor();
  assert.equal(await student.getByRole('button', { name: 'Submit assignment' }).isDisabled(), true); step('works on the task and saves a draft; submit stays locked');

  const picker = student.locator('input[data-kind=video]');
  await picker.setInputFiles({ name: 'fake.mp4', mimeType: 'video/mp4', buffer: Buffer.from('this is not a video at all') });
  await student.getByText('This file is not a valid video').waitFor();
  await student.getByRole('button', { name: 'Choose another file' }).click();
  await picker.setInputFiles(fixture('valid.mp4'));
  await student.getByText('Video uploaded and checked').waitFor();
  assert.ok((await playable(student)).time > 0); step('uploads a video (a fake one is refused, the real one plays)');
  await student.reload();
  assert.equal(await student.getByLabel('Note for your trainer').inputValue(), 'My first try');
  await shot(student, 'student-task');
  await student.getByRole('button', { name: 'Submit assignment' }).click();
  await student.getByRole('dialog').getByRole('button', { name: 'Submit' }).dblclick();
  await student.getByText('Waiting for evaluation').waitFor(); step('submits the assignment');

  await admin.goto(`${base}/admin/notifications`);
  await admin.locator('#main').getByText('Asha Verma: Self Introduction').first().click(); step('Admin receives a notification');
  await heading(admin, 'Day 1: Self Introduction');
  await admin.locator('.page-header').getByText('Under review').waitFor(); step('opens the submission');
  const played = await playable(admin);
  assert.ok(played.time > 0 && played.width === 160);
  assert.match(played.src, /\/api\/media\/|X-Amz-Signature/); step('plays the uploaded video');
  const marks = [14, 12, 13, 11, 12];
  for (const [i, m] of marks.entries()) await admin.locator('.mark-row input').nth(i).fill(String(m));
  assert.equal(await admin.locator('.total b').innerText(), '62'); step('enters marks per criterion; total is calculated');
  await admin.getByLabel('What went well').fill('Clear voice and good eye contact.');
  await admin.getByLabel('Incorrect sentences', { exact: true }).fill('I am belong to Jaipur.');
  await admin.getByLabel('Corrected sentences').fill('I belong to Jaipur.'); step('writes feedback');
  await shot(admin, 'admin-review');
  await admin.getByRole('button', { name: 'Request revision' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Request revision' }).click();
  await admin.locator('.page-header').getByText('Revision required').waitFor(); step('requests a revision');

  await student.goto(`${base}/my-tasks`);
  await student.getByRole('link', { name: 'Day 1: Self Introduction' }).click();
  await student.getByText('I belong to Jaipur.').waitFor();
  await student.getByText('62', { exact: true }).waitFor(); step('Student sees the result');
  await shot(student, 'student-revision');
  await student.getByRole('button', { name: 'Start new attempt' }).click();
  await student.locator('input[data-kind=video]').setInputFiles(fixture('valid.webm'));
  await student.getByText('Video uploaded and checked').waitFor();
  await student.getByRole('button', { name: 'Submit assignment' }).click();
  await student.getByRole('dialog').getByRole('button', { name: 'Submit' }).click();
  await student.getByText('Waiting for evaluation').waitFor(); step('submits another video');
  await student.getByRole('link', { name: /Attempt 1/ }).click();
  await student.getByText('valid.mp4').waitFor();
  assert.ok((await playable(student)).time > 0); step('the first submission is still there and plays');

  await admin.goto(`${base}/admin/notifications`);
  await admin.locator('#main').getByText('Task resubmitted').first().click();
  await admin.getByRole('button', { name: 'Compare' }).click();
  await admin.getByText('Attempt 1 for comparison').waitFor();
  await admin.locator('video').nth(1).waitFor();
  for (let i = 0; i < 5; i += 1) await admin.locator('.mark-row input').nth(i).fill('18');
  await admin.getByLabel('What went well').fill('Much better.');
  await admin.getByRole('button', { name: 'Approve submission' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await admin.locator('.page-header').getByText('Approved').waitFor(); step('Admin approves the final submission');

  await student.goto(`${base}/my-tasks`);
  await student.locator('.data-table').getByText('Completed').waitFor(); step('the task is Completed');
  await student.goto(`${base}/dashboard`);
  await student.getByText('100% complete').waitFor();
  await student.getByText('Day 1 of 1').waitFor(); step('the dashboard progress is updated');

  // Role separation in the UI, then every page once: no crash, no error state, no sideways scrolling.
  await student.goto(`${base}/admin/dashboard`);
  await student.getByText('Page not found').waitFor();
  const visit = async (page, urls, label) => {
    for (const url of urls) {
      await page.goto(base + url);
      await page.locator('#main h1').first().waitFor();
      await page.waitForLoadState('networkidle');
      if (await page.getByText(/could not be shown|Something went wrong|Page not found/).count()) problems.push(`${label} ${url}: error on page`);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (over > 1) problems.push(`${label} ${url}: ${over}px wider than the screen`);
      await shot(page, `${label}${url.replace(/[/?=&]/g, '_')}`);
    }
  };
  const adminPages = ['dashboard', 'users', 'users/create', 'programs', 'phases', 'days', 'tasks', 'tasks/create', 'questions', 'assignments', 'submissions', 'evaluations', 'reports?type=task', 'weekly-reports', 'certificates', 'notifications', 'settings', 'activity-logs', 'profile'].map((p) => `/admin/${p}`);
  const studentPages = ['/dashboard', '/my-programs', '/my-tasks', '/my-submissions', '/my-results', '/my-progress', '/my-reports', '/final-assessment', '/notifications', '/profile'];
  const half = Math.ceil(adminPages.length / 2);
  const tabs = [['desktop', 1360, adminPages.slice(0, half)], ['desktop', 1360, adminPages.slice(half)], ['phone', 390, adminPages.slice(0, half)], ['phone', 390, adminPages.slice(half)]].map(async ([label, width, urls]) => {
    const tab = await admin.context().newPage();
    await tab.setViewportSize({ width, height: 844 });
    await visit(tab, urls, label);
  });
  await Promise.all([...tabs, visit(student, studentPages, 'phone')]);
  console.log('    all pages open on desktop and phone sizes');
} catch (e) {
  problems.push(e.stack ?? String(e));
  for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) if (E2E_SHOTS) await p.screenshot({ path: path.join(E2E_SHOTS, `failure-${i}.png`) }).catch(() => {});
} finally {
  await browser.close();
}
if (problems.length) { console.error(`\n${problems.length} problem(s):\n${[...new Set(problems)].join('\n')}`); process.exit(1); }
console.log(`\nAll ${n} steps passed`);
