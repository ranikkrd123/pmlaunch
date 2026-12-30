// AI pages in a real browser, against a STAND-IN for Google (tests/fakeGemini.js) and the test microphone of the browser (a beep).
// It proves microphone, connection, playback, screens and limits. It is not a conversation with the real Gemini.
// Needs a running app on a fresh seeded database, started with GEMINI_API_KEY=fake-key-for-tests-only and GEMINI_API_URL=http://127.0.0.1:<E2E_FAKE_PORT>.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { sessionAnswer, startFake, videoAnswer } from '../fakeGemini.js';

const { E2E_URL: base, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD, E2E_SHOTS, E2E_FAKE_PORT, E2E_VIDEO, E2E_BROWSER = 'msedge' } = process.env;
const started = Date.now();
const pass = (text) => console.log(`PASS  ${text} (${Math.round((Date.now() - started) / 1000)} s)`);
const call = async (token, method, url, body, raw) => {
  const r = await fetch(`${base}/api${url}`, { method, headers: { 'Content-Type': raw ? 'application/octet-stream' : 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: raw ?? (body && JSON.stringify(body)) });
  assert.ok(r.ok, `${method} ${url}: ${r.status} ${await r.clone().text()}`);
  return r.status === 204 ? null : r.json();
};
const signIn = async (email, password) => (await call(null, 'POST', '/auth/login', { email, password })).accessToken;
const day = (shift) => new Date(Date.now() + shift * 86400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const until = async (test, what, ms = 15_000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((n) => { setTimeout(n, 150); })) { const v = await test(); if (v) return v; } throw new Error(`Timeout: ${what}`); };
const problems = [];
const watch = (page) => { page.setDefaultTimeout(10_000); page.on('pageerror', (e) => problems.push(e.message)); page.on('console', (m) => m.type() === 'error' && /Content Security|worklet/i.test(m.text()) && problems.push(m.text())); page.on('response', (r) => { if (r.status() >= 500 && !page.expectErrors) problems.push(`${r.status()} ${r.url()}`); }); return page; };
const fake = await startFake({ port: Number(E2E_FAKE_PORT), heard: 48_000, speech: 0.35 });
const browser = await chromium.launch({ channel: E2E_BROWSER, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const plain = await chromium.launch({ channel: E2E_BROWSER, args: ['--use-fake-device-for-media-stream'] }); // nobody allows the microphone here
const desk = { viewport: { width: 1360, height: 900 } }; const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const check = async (page, name, full = true) => {
  await page.waitForTimeout(400);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name} is wider than the screen`);
  if (E2E_SHOTS) await page.screenshot({ path: path.join(E2E_SHOTS, `${name}.png`), fullPage: full });
};
const enter = async (page, email, password) => {
  await page.goto(`${base}/login`);
  await page.getByLabel('Email').fill(email); await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click(); await page.locator('#main h1').first().waitFor();
};

try {
  const root = await signIn(E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD);
  const programId = (await call(root, 'POST', '/admin/programs', { title: 'Project Management Training', durationDays: 90, status: 'published' })).id;
  const phaseId = (await call(root, 'POST', '/admin/phases', { programId, title: 'Speaking basics' })).id;
  for (const [n, title] of [[1, 'Introduce yourself'], [2, 'My daily routine'], [6, 'Talking at the office'], [25, 'Leading a standup']]) {
    const d = await call(root, 'POST', '/admin/days', { programId, phaseId, dayNumber: n, title, status: 'published' });
    await call(root, 'POST', '/admin/tasks', { trainingDayId: d.id, title, description: 'Speak about the topic', learningObjectives: 'Speak in full sentences', instructions: 'Record one video.', submissionType: 'video', maxMarks: 100, status: 'published', questions: [{ questionText: 'What is your name?', isRequired: false }], criteria: [{ name: 'Grammar', maxMarks: 50 }, { name: 'Fluency', maxMarks: 50 }] });
  }
  const account = { email: 'asha@pmlaunch-tests.in', password: 'Student1pass' };
  const asha = await call(root, 'POST', '/admin/users', { fullName: 'Asha Verma', phone: '', status: 'active', ...account, enrollments: [{ programId, startDate: day(-6), unlockMode: 'daily', unlockTime: '00:01' }] });

  // 1. The administrator switches the functions on.
  const admin = watch(await (await browser.newContext(desk)).newPage());
  await enter(admin, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD);
  const student = watch(await (await browser.newContext(desk)).newPage());
  await enter(student, account.email, account.password);
  await student.goto(`${base}/student/ai-speaking-coach`); await student.getByText('The speaking coach is switched off').waitFor();
  await admin.goto(`${base}/admin/ai`);
  await admin.getByRole('button', { name: 'Check connection' }).click(); await admin.getByText('Connected. Both AI models are available.').waitFor();
  await admin.getByLabel('AI feedback for videos').check(); await admin.getByLabel('Speaking coach').check();
  await admin.getByRole('button', { name: 'Save', exact: true }).click(); await admin.getByText('AI settings saved').waitFor();
  pass('administrator: connection check, both functions start switched off and are switched on');

  // 1b. Switched on is not enough: the age has to be checked by an administrator.
  const years = (n) => { const [y, ...rest] = day(0).split('-'); return [y - n, ...rest].join('-').replace('-02-29', '-02-28'); };
  await student.goto(`${base}/student/ai-speaking-coach`); await student.getByText('Your age has to be checked first').waitFor();
  await student.goto(`${base}/student/ai`); await student.getByText('Your age has to be checked first').waitFor(); await check(student, '13-age-needed');
  await student.goto(`${base}/dashboard`); await student.locator('#main h1').first().waitFor(); assert.equal(await student.getByText('AI practice', { exact: true }).locator('visible=true').and(student.locator('h2')).count(), 0);
  await admin.goto(`${base}/admin/users/${asha.id}`); await admin.getByText('Age not checked').waitFor();
  await admin.getByRole('button', { name: 'Record age check' }).click(); const form = admin.getByRole('dialog');
  await form.getByLabel('Date of birth on the document').fill(years(17)); await form.getByRole('button', { name: 'Save' }).click(); await form.getByText('Confirm that you saw the document yourself').waitFor();
  await form.getByLabel(/I saw the document myself/).check(); await form.getByRole('button', { name: 'Save' }).click(); await form.getByText('This student is under 18', { exact: false }).waitFor(); await check(admin, '14-age-refused', false);
  await form.getByLabel('Date of birth on the document').fill(years(24)); await form.getByRole('button', { name: 'Save' }).click(); await admin.getByText('Age check saved').waitFor(); await admin.getByText('18 or older').waitFor(); await check(admin, '15-age-checked');
  pass('age check: closed without it, refused under 18, open after it');

  // 2. Video feedback, from handing in to the corrected sample.
  const own = await signIn(account.email, account.password);
  const { items } = await call(own, 'GET', '/student/tasks?pageSize=50');
  const row = items.find((x) => x.task.title === 'Introduce yourself');
  const file = fs.readFileSync(E2E_VIDEO || path.join(import.meta.dirname, '../fixtures/valid.mp4'));
  const hand = async (id) => {
    const up = await call(own, 'POST', '/student/uploads', { taskId: id, kind: 'video', fileName: 'answer.mp4', size: file.length });
    for (let n = 1; n <= up.partCount; n += 1) await call(own, 'PUT', `/student/uploads/${up.id}/parts/${n}`, null, file.subarray((n - 1) * up.chunkSize, n * up.chunkSize));
    await call(own, 'POST', `/student/uploads/${up.id}/complete`, {});
  };
  await hand(row.id);
  fake.state.video = videoAnswer({ segments: videoAnswer().segments.map((s, i) => ({ ...s, startSeconds: i, endSeconds: i + 1 })) });
  fake.state.delay = 1500;
  await student.goto(`${base}/my-tasks/${row.id}`);
  await student.getByRole('button', { name: /Submit/ }).last().click();
  await student.getByRole('dialog').getByText('sent to Google Gemini').waitFor();
  await student.getByRole('dialog').getByRole('button', { name: 'Submit', exact: true }).click();
  await student.waitForURL(/my-submissions\/\d+/);
  const submissionId = student.url().match(/(\d+)$/)[1];
  await student.goto(`${base}/student/ai/feedback/${submissionId}`);
  await student.getByText('Your video is being analysed').waitFor(); await check(student, '10-analysis-waiting');
  await student.getByText('Your answer, corrected').waitFor({ timeout: 25_000 }); // the page looks again by itself
  await student.locator('.better', { hasText: 'I work in Pune' }).waitFor();
  assert.equal(await student.getByText('She goes to school').count(), 0);
  await student.locator('video').first().waitFor(); await student.waitForTimeout(500);
  await student.locator('.segments button').nth(1).click();
  await until(() => student.evaluate(() => document.querySelector('video').currentTime >= 1), 'the video jumps to the sentence');
  await student.evaluate(() => document.querySelector('video').pause());
  await check(student, '02-video-analysis');
  if (E2E_SHOTS) { await student.locator('.review-grid > .stack').first().screenshot({ path: path.join(E2E_SHOTS, '03a-transcript.png') }); await student.locator('section.panel', { hasText: 'Grammar' }).nth(1).screenshot({ path: path.join(E2E_SHOTS, '03b-corrections.png') }); await student.locator('section.panel', { hasText: 'What to practise' }).last().screenshot({ path: path.join(E2E_SHOTS, '04-weakness-report.png') }); }
  pass('video: notice before sending, waiting state, transcript with replay, corrections, advice');

  // 3. A live conversation with the test microphone.
  await student.goto(`${base}/student/ai-speaking-coach`);
  await student.getByRole('button', { name: 'Start talking' }).waitFor();
  assert.equal(await student.locator('.choices input[name=topic]:enabled').count(), 2); assert.equal(await student.getByText('Leading a standup').count(), 0);
  await student.getByText('Intermediate', { exact: true }).click(); await check(student, '05-coach-start');
  const heard = fake.state.audioBytes;
  await student.getByRole('button', { name: 'Start talking' }).click();
  await student.getByText('The coach is speaking').waitFor(); await student.getByText('What do you do?').first().waitFor();
  await student.locator('.bubble.student', { hasText: 'I am work' }).waitFor({ timeout: 20_000 }); await student.getByText('We usually say').first().waitFor();
  assert.ok(fake.state.audioBytes > heard + 30_000, 'the microphone reaches the server');
  assert.match(await student.locator('[role=timer]').innerText(), /^0:\d\d$/);
  await student.getByText('The coach is speaking').waitFor(); await check(student, '06-live-conversation', false);
  assert.match(fake.state.setups.at(-1).systemInstruction.parts[0].text, /INTERMEDIATE/);
  pass('coach: microphone in, voice out, both transcripts, timer');

  fake.state.interrupt(); await student.waitForTimeout(150);
  assert.equal(await student.getByText('The coach is speaking').count(), 0, 'interrupting stops the voice');
  await student.locator('.bubble.student', { hasText: 'talk with clients' }).waitFor({ timeout: 20_000 });
  await student.getByRole('button', { name: 'Mute', exact: true }).click();
  await until(() => fake.state.lastLoud < Date.now() - 1000, 'muting sends silence'); await student.getByText('Your microphone is off').waitFor();
  await student.getByRole('button', { name: 'Unmute' }).click();
  await until(() => fake.state.lastLoud > Date.now() - 500, 'sound again after unmuting');
  await student.getByRole('button', { name: 'Voice only' }).click(); assert.equal(await student.locator('.live-text').count(), 0); await student.getByRole('button', { name: 'Show text' }).click();
  pass('coach: interrupting, mute, voice only');

  const setups = fake.state.setups.length; fake.drop();
  await until(() => fake.state.setups.length > setups, 'connects to Google again');
  await student.waitForFunction(() => document.querySelector('.live-state').textContent !== 'Connecting again');
  await student.context().setOffline(true); await student.waitForTimeout(300); // the student's own internet
  await student.reload().catch(() => {}); await student.context().setOffline(false);
  await student.goto(`${base}/student/ai-speaking-coach`);
  await student.getByRole('button', { name: 'Continue' }).click();
  await student.locator('.bubble.student', { hasText: 'I am work' }).waitFor(); // everything said so far is there
  pass('coach: lost connections on both sides, reload and continue');

  fake.state.report = sessionAnswer();
  await student.getByRole('button', { name: 'End', exact: true }).click();
  await student.waitForURL(/ai-speaking-coach\/\d+/);
  await student.getByText('Next step').waitFor({ timeout: 25_000 }); await student.locator('.better', { hasText: 'I work' }).waitFor();
  await student.getByText('The sound of a conversation is not stored', { exact: false }).waitFor();
  await check(student, '07-session-report');
  const reportUrl = student.url();
  pass('coach: end, saved transcript and report');

  const small = watch(await (await browser.newContext(phone)).newPage()); await enter(small, account.email, account.password);
  const second = async (page) => { await page.goto(`${base}/student/ai-speaking-coach`); await page.getByRole('button', { name: 'Start talking' }).click(); };
  await small.goto(`${base}/student/ai-speaking-coach`); await check(small, '05b-coach-start-phone');
  await second(small); await small.locator('.bubble.student').first().waitFor({ timeout: 20_000 }); await check(small, '06b-live-conversation-phone', false);
  await small.getByRole('button', { name: 'End', exact: true }).click(); await small.waitForURL(/ai-speaking-coach\/\d+/); await small.getByText('Next step').waitFor({ timeout: 25_000 }); await check(small, '07b-session-report-phone');
  await small.goto(`${base}/student/ai-speaking-coach`); await small.getByText('You have used all conversations for today').waitFor();
  assert.ok(await small.getByRole('button', { name: 'Start talking' }).isDisabled());
  for (const [url, name] of [['/student/ai', '01b-ai-overview-phone'], [`/student/ai/feedback/${submissionId}`, '02b-video-analysis-phone'], ['/student/ai/history', '09b-history-phone']]) { await small.goto(base + url); await small.locator('#main h1').waitFor(); await small.waitForLoadState('networkidle'); await check(small, name); }
  pass('phone: conversation, report, daily limit and all AI pages fit');

  await student.goto(`${base}/dashboard`); await student.getByText('Practise next:').waitFor(); await check(student, '01c-dashboard-with-ai');
  await student.goto(`${base}/student/ai`); await student.getByText('Grammar mistakes to watch').waitFor(); await check(student, '01-student-ai-overview');
  await student.goto(`${base}/student/ai/history`); await student.locator('table a').first().waitFor(); await check(student, '09-student-ai-history');
  await student.getByRole('button', { name: 'Video feedback' }).click(); await student.getByRole('link', { name: /Introduce yourself/ }).waitFor();

  // 4. The microphone is refused, then the coach is not reachable.
  const other = { email: 'ravi@pmlaunch-tests.in', password: 'Student1pass' };
  const ravi = await call(root, 'POST', '/admin/users', { fullName: 'Ravi Nair', phone: '', status: 'active', ...other, enrollments: [{ programId, startDate: day(0), unlockMode: 'daily', unlockTime: '00:01' }] });
  await call(root, 'PUT', `/admin/ai/eligibility/${ravi.id}`, { dateOfBirth: '1999-05-05', method: 'official_record', documentChecked: true });
  const refused = watch(await (await plain.newContext(desk)).newPage()); await enter(refused, other.email, other.password);
  await second(refused); await refused.getByText('The microphone is blocked').waitFor(); await check(refused, '11-microphone-blocked');
  const down = watch(await (await browser.newContext(desk)).newPage()); down.expectErrors = true; await enter(down, other.email, other.password);
  fake.state.liveRefuse = 429; await second(down); await down.getByText('has reached its usage limit').waitFor(); fake.state.liveRefuse = 0;
  await down.goto(`${base}/student/ai-speaking-coach`); await down.getByText('2 of 2 conversations left today').waitFor();
  await down.goto(reportUrl); await down.getByText('Conversation not found').waitFor(); await down.goto(`${base}/student/ai/feedback/${submissionId}`); await down.getByText('Submission not found').waitFor();
  pass('blocked microphone, coach not reachable, pages of another student stay closed');

  // 5. Administration next to the official marks.
  const detail = await call(root, 'GET', `/admin/submissions/${submissionId}`); assert.equal(detail.status, 'submitted'); assert.equal(detail.evaluation, null);
  await admin.goto(`${base}/admin/submissions/${submissionId}/review`); await admin.getByRole('link', { name: 'Open AI feedback' }).waitFor(); await check(admin, '12-review-with-ai');
  await call(root, 'PUT', `/admin/submissions/${submissionId}/evaluation`, { scores: detail.criteria.map((c) => ({ criterionId: c.id, marks: 41 })), feedback: { didWell: 'Clear voice' }, decision: 'approved' });
  await admin.goto(`${base}/admin/ai/feedback/${submissionId}`); await admin.getByText('Official evaluation').waitFor(); await admin.getByText('Clear voice').waitFor(); await check(admin, '08c-compare-with-marks');
  await admin.goto(`${base}/admin/ai`); await admin.getByText('Usage of the last 30 days').waitFor(); await check(admin, '08-admin-ai-management');
  for (const [tab, text] of [['Usage', 'Asha Verma'], ['Video feedback', 'Introduce yourself'], ['Conversations', 'Asha Verma'], ['Recommendations', 'Simple present'], ['Failures', 'has reached its usage limit']]) { await admin.locator('.tabs-row').getByRole('button', { name: tab, exact: true }).click(); await admin.locator('table').getByText(text).first().waitFor(); await check(admin, `08-${tab.toLowerCase().replace(' ', '-')}`); }
  pass('administrator: usage, reports, failures, AI next to the official marks');
  assert.deepEqual(fake.state.protocolErrors, []); assert.deepEqual(problems, []);
  console.log('ALL PASSED');
} catch (e) { console.error('FAIL', e.message, problems); process.exitCode = 1;
  if (E2E_SHOTS) for (const [i, p] of browser.contexts().flatMap((c) => c.pages()).entries()) await p.screenshot({ path: path.join(E2E_SHOTS, `fail-${i}.png`) }).catch(() => {});
} finally { await Promise.race([Promise.all([browser.close(), plain.close(), fake.stop()]), new Promise((n) => { setTimeout(n, 5000); })]); process.exit(); }
