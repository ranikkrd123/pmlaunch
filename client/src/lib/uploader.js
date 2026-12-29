import { api, errorInfo } from './api.js';

const PARALLEL = 3;
const RETRIES = 5;
const wait = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Cancelled', 'AbortError')); }, { once: true });
});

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

  async function open() {
    const saved = store.get(key);
    if (saved) {
      try {
        const { data } = await api.get(`/student/uploads/${saved}`, { signal });
        if (data.status === 'uploading' && data.totalSize === file.size) return data;
      } catch (e) {
        if (errorInfo(e).status !== 404) throw e;
      }
      store.del(key);
    }
    const { data } = await api.post('/student/uploads', { taskId, kind, fileName: file.name, size: file.size }, { signal });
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
    const report = (phase = 'uploading') => onProgress({ phase, percent: Math.min(phase === 'uploading' ? 99 : 100, Math.floor(([...sent.values()].reduce((a, b) => a + b, 0) / file.size) * 100)) });
    report();

    const queue = [];
    for (let n = 1; n <= session.partCount; n += 1) if (!received.has(n)) queue.push(n);

    const send = async (n) => {
      const start = (n - 1) * session.chunkSize;
      for (let attempt = 1; ; attempt += 1) {
        try {
          await api.put(`/student/uploads/${session.id}/parts/${n}`, file.slice(start, start + sizeOf(n)), {
            signal, headers: { 'Content-Type': 'application/octet-stream' },
            onUploadProgress: (e) => { sent.set(n, Math.min(e.loaded, sizeOf(n))); report(); },
          });
          sent.set(n, sizeOf(n)); report();
          return;
        } catch (e) {
          sent.delete(n); report();
          const { status } = errorInfo(e);
          if (signal.aborted || (status && status < 500 && status !== 429) || attempt >= RETRIES) throw e;
          await wait(1000 * 2 ** (attempt - 1), signal);
        }
      }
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
    const { data } = await api.post(`/student/uploads/${session.id}/complete`, { durationSeconds: await durationPromise }, { signal });
    store.del(key);
    return data;
  }

  const promise = run().catch((e) => {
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
