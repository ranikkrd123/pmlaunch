import { Router } from 'express';
import { pipeline } from 'node:stream/promises';
import { authenticate, validate } from '../middleware/index.js';
import { createMediaUrl, openMediaToken } from '../services/media.js';
import { idParam } from './schemas.js';

/** Issues temporary links. Mounted for both roles; ownership is checked in the service. */
export const fileRoutes = Router();
const issue = (type) => async (req, res) => res.json(await createMediaUrl(req.user, req.sessionId, type, req.ids.id));
fileRoutes.get('/files/:id/url', authenticate, validate({ params: idParam }), issue('file'));
fileRoutes.get('/resources/:id/url', authenticate, validate({ params: idParam }), issue('resource'));

/** Streams a file for a valid signed link, with byte ranges so the player can seek. */
export const mediaRoutes = Router();
mediaRoutes.get('/:token', async (req, res) => {
  const { store, key, mime, disposition } = await openMediaToken(req.params.token);
  const size = await store.size(key);
  res.set({
    'Content-Type': mime, 'Content-Disposition': disposition, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; sandbox",
  });
  let range;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.get('range') ?? '');
  if (m && (m[1] || m[2])) {
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start > end || start >= size) return res.status(416).set('Content-Range', `bytes */${size}`).end();
    range = { start, end };
    res.status(206).set('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  res.set('Content-Length', String(range ? range.end - range.start + 1 : size));
  try {
    await pipeline(await store.stream(key, range), res);
  } catch (err) {
    // Players close the connection whenever the user seeks; that is not an error.
    if (err.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw err;
  }
  return undefined;
});
