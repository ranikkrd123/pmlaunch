// The installable app in a real browser: manifest, icons, service worker, offline screen, private data, celebrations.
// Needs a running server with SERVE_CLIENT=true and a fresh seeded database: E2E_URL (localhost), SEED_STUDENT_EMAIL, SEED_STUDENT_PASSWORD, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD.
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from 'playwright-core';

const { E2E_URL: base, SEED_STUDENT_EMAIL, SEED_STUDENT_PASSWORD, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD, E2E_SHOTS, E2E_BROWSER = 'msedge' } = process.env;
const pass = (text) => console.log(`PASS  ${text}`);
const problems = [];
const browser = await chromium.launch({ channel: E2E_BROWSER });
const shot = (page, name, full) => E2E_SHOTS && page.screenshot({ path: path.join(E2E_SHOTS, `${name}.png`), fullPage: Boolean(full) });
async function open(options) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security|manifest|Refused/i.test(m.text())) problems.push(m.text()); });
  return page;
}
const login = async (page) => { await page.goto(`${base}/login`); await page.getByLabel('Email').fill(SEED_STUDENT_EMAIL); await page.getByLabel('Password').fill(SEED_STUDENT_PASSWORD); await shot(page, 'pwa-login'); await page.getByRole('button', { name: 'Sign in' }).click(); await page.getByRole('heading', { name: /^Welcome/ }).waitFor(); };
const api = async (token, method, url, body) => { const r = await fetch(`${base}/api${url}`, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) }); assert.ok(r.ok, `${method} ${url}: ${r.status}`); return r.json(); };

try {
  const head = async (url) => { const r = await fetch(base + url); return [r.status, r.headers.get('content-type').split(';')[0], r.headers.get('cache-control')]; };
  const manifest = await (await fetch(`${base}/manifest.webmanifest`)).json();
  for (const i of manifest.icons) assert.deepEqual((await head(i.src)).slice(0, 2), [200, 'image/png']);
  assert.match((await head('/sw.js')).join(), /javascript.*max-age=0/);
  assert.equal((await head('/assets/missing.js'))[0], 404);
  pass('manifest and icons load; the service worker file is always checked for updates');

  const page = await open();
  await login(page);
  await page.evaluate(() => navigator.serviceWorker.getRegistration());
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.reload();
  await page.locator('.path').waitFor();
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  assert.deepEqual(installabilityErrors.filter((e) => e.errorId !== 'in-incognito'), []);
  pass('the browser accepts the app as installable');

  await page.goto(`${base}/my-programs`); await page.getByRole('heading', { name: 'My programs' }).waitFor();
  await page.goto(`${base}/dashboard`); await page.locator('.figures').first().waitFor();
  const stored = await page.evaluate(async () => { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname); return out; });
  assert.ok(stored.some((p) => p.startsWith('/assets/')) && stored.includes('/'));
  assert.deepEqual(stored.filter((p) => p.startsWith('/api')), []);
  pass(`${stored.length} app files are stored on the device, none from /api`);

  await page.context().setOffline(true);
  await page.reload();
  await page.getByText('No connection').waitFor();
  await shot(page, 'pwa-offline');
  await page.context().setOffline(false);
  await page.locator('.path').waitFor();
  pass('without internet a friendly screen appears; it reconnects by itself');

  // Send in Day 1, let the trainer approve it, and look at the rewards.
  await page.getByRole('link', { name: /Start task|Continue/ }).click();
  await page.getByRole('button', { name: 'Start task' }).click();
  await page.locator('input[data-kind=video]').setInputFiles(path.join(import.meta.dirname, '../fixtures/valid.mp4'));
  await page.locator('video').waitFor();
  for (const t of await page.locator('.questions textarea').all()) await t.fill('My answer.');
  await page.getByRole('button', { name: 'Submit assignment' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Submit' }).click();
  await page.locator('.celebration-card').getByText('Great work!').waitFor();
  assert.equal(await page.locator('canvas.confetti').count(), 1);
  await page.waitForTimeout(450); await shot(page, 'pwa-submitted');
  await page.locator('.celebration-card button').click();
  await page.goto(`${base}/dashboard`); await page.locator('.lit-streak').waitFor();
  assert.equal(await page.locator('.celebration-card').count(), 0);

  const admin = (await api(null, 'POST', '/auth/login', { email: E2E_ADMIN_EMAIL, password: E2E_ADMIN_PASSWORD })).accessToken;
  const { items: [{ id }] } = await api(admin, 'GET', '/admin/submissions');
  const { task: { id: taskId } } = await api(admin, 'GET', `/admin/submissions/${id}`);
  const task = await api(admin, 'GET', `/admin/tasks/${taskId}`);
  await api(admin, 'PUT', `/admin/submissions/${id}/evaluation`, { scores: task.criteria.map((c) => ({ criterionId: c.id, marks: c.maxMarks * 0.95 })), feedback: { didWell: 'Very clear.' }, decision: 'approved' });
  await page.reload();
  await page.locator('.celebration-card').getByText('Day 1 approved!').waitFor();
  assert.equal(await page.locator('.big-stars .bi-star-fill').count(), 3);
  await page.waitForTimeout(1300); await shot(page, 'pwa-approved');
  await page.locator('.celebration-card button').click();
  assert.equal(await page.locator('.badges .earned').count(), 2);
  await page.waitForTimeout(900);
  await shot(page, 'pwa-dashboard-top'); await shot(page, 'pwa-dashboard', true);
  await page.reload(); await page.locator('.path').waitFor(); await page.waitForTimeout(500);
  assert.equal(await page.locator('.celebration-card').count(), 0);
  pass('sending work and an approval are celebrated once; 95% gives 3 stars and two badges');

  const quiet = await open({ reducedMotion: 'reduce' });
  await login(quiet); await quiet.locator('.lit-streak').waitFor(); await quiet.waitForTimeout(300);
  assert.equal(await quiet.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length), 0);
  pass('no movement when the device asks for reduced motion');

  const wide = await open({ viewport: { width: 1360, height: 900 }, isMobile: false, hasTouch: false });
  await login(wide); await wide.locator('.path').waitFor(); await wide.waitForTimeout(1500); await shot(wide, 'pwa-dashboard-desktop', true);
  for (const p of [page, wide]) assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'sideways scrolling');
  assert.deepEqual(problems, []);
  pass('no page errors, no sideways scrolling at 390 and 1360 px (emulated)');
  console.log('\nAll PWA checks passed');
} catch (e) { console.error(e, problems); process.exitCode = 1; } finally { await browser.close(); }
