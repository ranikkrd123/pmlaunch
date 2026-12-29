// Notifications on this phone or computer. The server keeps one entry per device; the choice is made on each device.
import { useSyncExternalStore } from 'react';
import { api } from './api.js';
import { isIos, standalone } from './pwa.js';

const OFF = 'push-off';
const HIDDEN = 'push-hidden';
const read = (k) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };
const write = (k, on) => { try { if (on) localStorage.setItem(k, '1'); else localStorage.removeItem(k); } catch { /* private mode */ } };
const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// status: loading, on, off, blocked (by the browser), install (iPhone: only the installed app can do it), unsupported
let state = { status: 'loading', hidden: read(HIDDEN) };
const listeners = new Set();
const update = (patch) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export const usePush = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);
export const hidePush = () => { write(HIDDEN, true); update({ hidden: true }); };

const worker = () => Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => { setTimeout(() => no(new Error('The app is not ready for notifications. Reload the page and try again.')), 10_000); })]);
const bytes = (key) => Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const same = (a, b) => a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);

const late = (ms) => new Promise((_, no) => { setTimeout(() => no(new DOMException('No answer', 'AbortError')), ms); });
/** The first contact of a new browser with its push service can fail or hang for a few seconds. */
async function subscribe(pushManager, options, tries = 4) {
  for (let n = 1; ; n += 1) {
    try { return await Promise.race([pushManager.subscribe(options), late(8000)]); } catch (e) { if (e.name !== 'AbortError' || n === tries) throw e; }
    await new Promise((next) => { setTimeout(next, 1500 * n); });
  }
}
async function connect() {
  const { pushManager } = await worker();
  const key = bytes((await api.get('/notifications/push')).data.publicKey);
  let device = await pushManager.getSubscription();
  if (device && !same(device.options.applicationServerKey, key)) { await device.unsubscribe(); device = null; } // made for another server key
  device ??= await subscribe(pushManager, { userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = device.toJSON();
  await api.post('/notifications/push', { endpoint, keys });
}

/** After signing in: tells the server who uses this device now, or shows that notifications are off. */
export async function syncPush() {
  if (!supported) { update({ status: isIos && !standalone() ? 'install' : 'unsupported' }); return; }
  if (Notification.permission === 'denied') { update({ status: 'blocked' }); return; }
  if (Notification.permission !== 'granted' || read(OFF)) { update({ status: 'off' }); return; }
  try { await connect(); update({ status: 'on' }); } catch { update({ status: 'off' }); }
}
/** Must be called directly from a tap: browsers only ask then. */
export async function turnOnPush() {
  const answer = await Notification.requestPermission();
  if (answer === 'denied') { update({ status: 'blocked' }); throw new Error('Notifications are blocked in the settings of this browser.'); }
  if (answer !== 'granted') throw new Error('Notifications were not allowed.');
  try { await connect(); } catch (e) {
    if (e.name === 'AbortError' || e.name === 'NotAllowedError') throw new Error('This browser could not connect to its notification service. Check the connection and try again.', { cause: e });
    throw e;
  }
  write(OFF, false);
  update({ status: 'on' });
}
const current = async () => (await worker()).pushManager.getSubscription();
export async function turnOffPush() {
  const device = await current();
  if (device) { await api.post('/notifications/push/remove', { endpoint: device.endpoint }); await device.unsubscribe(); }
  write(OFF, true);
  update({ status: 'off' });
}
/** On signing out, also without internet: this device forgets its connection and hides what it still shows. The next sign-in connects again. */
export async function dropPush() {
  if (!supported) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return;
    (await registration.getNotifications()).forEach((n) => n.close());
    await (await registration.pushManager.getSubscription())?.unsubscribe();
  } catch { /* the server also stops sending when the session ends */ }
}
export async function testPush() {
  const device = await current();
  const { data } = await api.post('/notifications/push/test', { endpoint: device?.endpoint ?? '' });
  if (!data.sent) { await syncPush(); throw new Error('The test could not be sent. Try again in a moment.'); }
}
