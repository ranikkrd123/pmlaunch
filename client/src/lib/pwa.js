import { useSyncExternalStore } from 'react';

export const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

const KEY = 'install-hidden';
export const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
const hidden = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let event = null;
// mode: 'prompt' = the browser can install now, 'ios' = by hand through the Share menu, null = installed or not possible
let state = { mode: isIos && !standalone() ? 'ios' : null, dismissed: hidden() };
const listeners = new Set();
const update = (patch) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); event = e; update({ mode: 'prompt' }); });
window.addEventListener('appinstalled', () => { event = null; update({ mode: null }); });

export const useInstall = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);
export async function install() { if (!event) return; const e = event; event = null; await e.prompt(); await e.userChoice; update({ mode: null }); }
export function dismissInstall() { try { localStorage.setItem(KEY, '1'); } catch { /* private mode */ } update({ dismissed: true }); }

// Service workers need HTTPS or localhost. Elsewhere the app works as a normal website.
if (import.meta.env.PROD && 'serviceWorker' in navigator) window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
