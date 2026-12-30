import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { env } from '../config/env.js';
import { HttpError } from '../utils/errors.js';

const root = env.storageRoot;

function resolve(key) {
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error('Storage key escapes the storage root');
  return full;
}
const partPath = (id, n) => resolve(path.join('tmp', id, String(n)));
const dataPath = (id) => partPath(id, 'data');
const exists = (file) => fsp.access(file).then(() => true, () => false);
/** The hosting plan is full: say so, instead of "something went wrong". */
const full = (e) => {
  if (!['ENOSPC', 'EDQUOT'].includes(e.code)) throw e;
  console.error('The disk is full. Uploads fail until space is freed.', e.code);
  throw new HttpError(507, 'The storage of the server is full. Tell your trainer, then try again later.', { code: 'STORAGE_FULL' });
};

export const local = {
  driver: 'local',
  async put(key, buffer) {
    await fsp.mkdir(path.dirname(resolve(key)), { recursive: true });
    await fsp.writeFile(resolve(key), buffer, { flag: 'wx' });
  },
  async read(key, start, length) {
    const file = await fsp.open(resolve(key));
    try {
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await file.read(buffer, 0, length, start);
      return buffer.subarray(0, bytesRead);
    } finally {
      await file.close();
    }
  },
  async size(key) { return (await fsp.stat(resolve(key))).size; },
  async stream(key, range) { return fs.createReadStream(resolve(key), range); },
  async remove(key) { await fsp.rm(resolve(key), { force: true }); },
  signedUrl: null, // the API streams local files itself

  async createMultipart(_key, uploadId) {
    await fsp.mkdir(resolve(path.join('tmp', uploadId)), { recursive: true }).catch(full);
    await fsp.writeFile(dataPath(uploadId), '').catch(full);
    return null;
  },
  async putPart({ uploadId, partNumber, body, offset }) {
    // Every part goes straight to its place in one file. So a large file needs its space only once and is ready at once.
    // A half-written part is harmless: it only counts after this returns, and a retry writes the same place again.
    const file = await fsp.open(dataPath(uploadId), 'r+').catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
    if (file) {
      try {
        for (let at = 0; at < body.length;) at += (await file.write(body, at, body.length - at, offset + at)).bytesWritten;
      } catch (e) { full(e); } finally { await file.close(); }
      return null;
    }
    // Uploads that began before 30 December 2026 have one file per part.
    // Rename is atomic, so a dropped connection never leaves a half-written part behind.
    const temp = `${partPath(uploadId, partNumber)}.${process.hrtime.bigint()}`;
    await fsp.writeFile(temp, body);
    await fsp.rename(temp, partPath(uploadId, partNumber));
    return null;
  },
  async completeMultipart({ key, uploadId, parts }) {
    const target = resolve(key);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    if (await exists(dataPath(uploadId))) {
      await fsp.rename(dataPath(uploadId), target);
      return this.abortMultipart({ uploadId });
    }
    if (await exists(target)) return undefined; // stopped after the rename, now tried again
    await pipeline(async function* read() {
      for (const p of parts) yield* fs.createReadStream(partPath(uploadId, p.partNumber));
    }, fs.createWriteStream(`${target}.partial`));
    await fsp.rename(`${target}.partial`, target);
    return this.abortMultipart({ uploadId });
  },
  async abortMultipart({ uploadId }) { await fsp.rm(resolve(path.join('tmp', uploadId)), { recursive: true, force: true }); },
};
