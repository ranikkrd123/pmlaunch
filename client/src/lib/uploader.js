import { api, errorInfo } from './api.js';

const PARALLEL = 3;
const GIVE_UP = 30 * 60_000; // no part got through for this long
const STALLED = 90_000; // a request that no longer moves, for example after a change from Wi-Fi to mobile data
/** Waits, but goes on at once when the internet or the page comes back. */
const wait = (ms, signal) => new Promise((resolve, reject) => {
  const finish = (fn) => () => { clearTimeout(t); window.removeEventListener('online', go); document.removeEventListener('visibilitychange', seen); signal.removeEventListener('abort', stop); fn(); };
  const go = finish(resolve); const stop = finish(() => reject(new DOMException('Cancelled', 'AbortError')));
  const seen = () => { if (!document.hidden) go(); };
  const t = setTimeout(go, ms);
  window.addEventListener('online', go); document.addEventListener('visibilitychange', seen); signal.addEventListener('abort', stop);
  if (signal.aborted) stop();
});

/** Keeps the screen on, because phones stop an upload when they go to sleep. Returns a function that ends it. */
function stayAwake() {
  let lock = null; let over = false;
  const ask = async () => { if (over || document.hidden) return; try { lock = await navigator.wakeLock.request('screen'); if (over) lock.release(); } catch { /* not supported or battery saver */ } };
  ask(); document.addEventListener('visibilitychange', ask);
  return () => { over = true; document.removeEventListener('visibilitychange', ask); lock?.release().catch(() => {}); };
}

/** Length as seen by the browser; the server only uses it when the file itself does not say. */
function readDuration(file) {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    const done = (v) => { clearTimeout(timer); URL.revokeObjectURL(url); resolve(Number.isFinite(v) && v > 0 ? v : null); };
    const timer = setTimeout(() => done(null), 5000);
    video.preload = 'metadata';
    video.onloadedmetadata = () => done(video.duration);
    video.onerror = () => done(null);
    video.src = url;
  });
}

const keyFor = (taskId, f) => `tcrm-upload:${taskId}:${f.name}:${f.size}:${f.lastModified}`;
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } }, del: (k) => { try { localStorage.removeItem(k); } catch { /* private mode */ } } };

/**
 * Sends a file in parts. Choosing the same file again after a failure or reload continues where it stopped.
 * Resolves only after the server has checked and stored the whole file.
 */
export function startUpload({ taskId, file, kind, onProgress }) {
  const controller = new AbortController();
  const { signal } = controller;
  const key = keyFor(taskId, file);
  let uploadId = null;
  let lastSuccess = Date.now();
  let onWaiting = () => {};

  /** Repeats a request while the connection or the server is away. `request` gets a signal and a function to call when data moves. */
  async function persist(request) {
    for (let attempt = 1; ; attempt += 1) {
      const one = new AbortController(); const stop = () => one.abort();
      let timer; const moving = () => { clearTimeout(timer); timer = setTimeout(stop, STALLED); };
      signal.addEventListener('abort', stop); if (signal.aborted) stop();
      moving();
      try {
        const result = await request(one.signal, moving);
        lastSuccess = Date.now(); onWaiting(false);
        return result;
      } catch (e) {
        const { status } = errorInfo(e);
        const final = status && status !== 429 && status !== 408 && (status < 500 || status === 507) && !(status === 401 && attempt < 5);
        if (signal.aborted || final || (status === 500 && attempt >= 8) || Date.now() - lastSuccess > GIVE_UP) throw e;
        if (!status) onWaiting(true);
      } finally { clearTimeout(timer); signal.removeEventListener('abort', stop); }
      await wait(Math.min(1000 * 2 ** (attempt - 1), 20_000), signal);
    }
  }

  async function open() {
    const saved = store.get(key);
    if (saved) {
      try {
        const { data } = await persist((one) => api.get(`/student/uploads/${saved}`, { signal: one }));
        if (data.status === 'uploading' && data.totalSize === file.size) return data;
      } catch (e) {
        if (errorInfo(e).status !== 404) throw e;
      }
      store.del(key);
    }
    const { data } = await persist((one) => api.post('/student/uploads', { taskId, kind, fileName: file.name, size: file.size }, { signal: one }));
    store.set(key, data.id);
    return data;
  }

  async function run() {
    const durationPromise = kind === 'video' ? readDuration(file) : Promise.resolve(null);
    const session = await open();
    uploadId = session.id;
    const received = new Set(session.receivedParts);
    const sent = new Map();
    const sizeOf = (n) => Math.min(session.chunkSize, file.size - (n - 1) * session.chunkSize);
    for (const n of received) sent.set(n, sizeOf(n));
    let waiting = false;
    const report = (phase = waiting ? 'waiting' : 'uploading') => onProgress({ phase, percent: Math.min(phase === 'checking' ? 100 : 99, Math.floor(([...sent.values()].reduce((a, b) => a + b, 0) / file.size) * 100)) });
    onWaiting = (v) => { if (v !== waiting) { waiting = v; report(); } };
    report();

    const queue = [];
    for (let n = 1; n <= session.partCount; n += 1) if (!received.has(n)) queue.push(n);

    const send = async (n) => {
      const start = (n - 1) * session.chunkSize;
      await persist(async (one, moving) => {
        try {
          await api.put(`/student/uploads/${session.id}/parts/${n}`, file.slice(start, start + sizeOf(n)), {
            signal: one, headers: { 'Content-Type': 'application/octet-stream' },
            onUploadProgress: (e) => { moving(); sent.set(n, Math.min(e.loaded, sizeOf(n))); report(); },
          });
        } catch (e) { sent.delete(n); report(); throw e; }
      });
      sent.set(n, sizeOf(n)); report();
    };
    // The first part goes alone, so the server can refuse a wrong file early.
    if (queue[0] === 1) await send(queue.shift());
    let failure = null;
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      while (queue.length && !failure) {
        try { await send(queue.shift()); } catch (e) { failure ??= e; }
      }
    }));
    if (failure) throw failure;

    report('checking');
    onWaiting = () => {};
    const durationSeconds = await durationPromise;
    const { data } = await persist(async (one) => {
      try { return await api.post(`/student/uploads/${session.id}/complete`, { durationSeconds }, { signal: one }); } catch (e) {
        // The answer to an earlier try was lost and the server is still busy with it: ask again.
        if (errorInfo(e).code === 'UPLOAD_CLOSED' && (await api.get(`/student/uploads/${session.id}`, { signal: one })).data.status === 'completing') throw new Error('Still being checked');
        throw e;
      }
    });
    store.del(key);
    return data;
  }

  // Time in which the phone slept does not count as time without a connection.
  const awake = () => { if (!document.hidden) lastSuccess = Date.now(); };
  document.addEventListener('visibilitychange', awake);
  const sleepAgain = stayAwake();
  const promise = run().finally(() => { sleepAgain(); document.removeEventListener('visibilitychange', awake); }).catch((e) => {
    if ([409, 422].includes(errorInfo(e).status)) store.del(key); // the server closed this upload; the next try starts fresh
    throw e;
  });
  return {
    promise,
    async cancel() {
      controller.abort();
      store.del(key);
      if (uploadId) await api.delete(`/student/uploads/${uploadId}`).catch(() => {});
    },
  };
}
