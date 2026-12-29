import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { hidePush, syncPush, testPush, turnOffPush, turnOnPush, usePush } from '../lib/push.js';
import { Card, Icon, useAction } from './ui.jsx';

/** Runs while someone is signed in: registers the device and opens the page of a tapped notification. */
export function usePushEvents(userId, onNotice) {
  const navigate = useNavigate();
  const { hash, pathname, search } = useLocation();
  useEffect(() => { syncPush(); }, [userId]);
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return undefined;
    const listen = ({ data }) => { if (data?.type === 'notice') onNotice(); if (data?.type === 'open') navigate(data.path); };
    navigator.serviceWorker.addEventListener('message', listen);
    return () => navigator.serviceWorker.removeEventListener('message', listen);
  }, [navigate, onNotice]);
  useEffect(() => {
    const id = /^#n=(\d+)$/.exec(hash)?.[1];
    if (!id) return;
    api.post(`/notifications/${id}/read`).catch(() => {}).finally(onNotice);
    navigate(pathname + search, { replace: true });
  }, [hash, pathname, search, navigate, onNotice]);
}

export function PushBanner({ admin }) {
  const { status, hidden } = usePush();
  const [run, busy] = useAction();
  if (status !== 'off' || hidden) return null;
  return (
    <section className="install mb-3"><Icon name="bell-fill" className="fs-3 text-accent" /><div className="flex-grow-1 min-w-0"><b>Get notifications on this device</b><div className="text-secondary">{admin ? 'Know at once when a student sends in work.' : 'New tasks, reminders and feedback from your trainer, also when the app is closed.'}</div></div>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(turnOnPush, 'Notifications are on')}>Turn on</button><button type="button" className="icon-btn" aria-label="Hide" onClick={hidePush}><Icon name="x-lg" /></button></section>
  );
}

const TEXT = {
  loading: 'Checking this device…',
  on: 'This device shows your notifications, also when the app is closed.',
  off: 'This device does not show notifications while the app is closed.',
  blocked: 'Notifications are blocked. Open the settings of this site in your browser, or the app settings on your phone, allow notifications, then open the app again.',
  install: 'On iPhone and iPad, first install the app: tap Share, then Add to Home Screen. Open it from there and turn notifications on.',
  unsupported: 'This browser cannot show notifications. Try Chrome, Edge or Safari with the latest version.',
};
export function PushCard() {
  const { status } = usePush();
  const [run, busy] = useAction();
  const on = status === 'on';
  return (
    <Card title="Notifications on this device" className="mb-3">
      {(on || status === 'off') && <label className="form-check form-switch mb-2"><input type="checkbox" role="switch" className="form-check-input" checked={on} disabled={busy} onChange={() => run(on ? turnOffPush : turnOnPush, on ? 'Notifications are off' : 'Notifications are on')} /> Show notifications</label>}
      <p className="text-secondary mb-0">{TEXT[status]}</p>
      {on && <button type="button" className="btn btn-outline-secondary btn-sm mt-3" disabled={busy} onClick={() => run(testPush, 'Test sent')}>Send a test</button>}
    </Card>
  );
}
