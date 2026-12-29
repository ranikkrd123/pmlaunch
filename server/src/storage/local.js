import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { env } from '../config/env.js';

const root = env.storageRoot;

function resolve(key) {
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error('Storage key escapes the storage root');
  return full;
}
const partPath = (id, n) => resolve(path.join('tmp', id, String(n)));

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
    await fsp.mkdir(resolve(path.join('tmp', uploadId)), { recursive: true });
    return null;
  },
  async putPart({ uploadId, partNumber, body }) {
    // Rename is atomic, so a dropped connection never leaves a half-written part behind.
    const temp = `${partPath(uploadId, partNumber)}.${process.hrtime.bigint()}`;
    await fsp.writeFile(temp, body);
    await fsp.rename(temp, partPath(uploadId, partNumber));
    return null;
  },
  async completeMultipart({ key, uploadId, parts }) {
    const target = resolve(key);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await pipeline(async function* read() {
      for (const p of parts) yield* fs.createReadStream(partPath(uploadId, p.partNumber));
    }, fs.createWriteStream(`${target}.partial`));
    await fsp.rename(`${target}.partial`, target);
    await this.abortMultipart({ uploadId });
  },
  async abortMultipart({ uploadId }) { await fsp.rm(resolve(path.join('tmp', uploadId)), { recursive: true, force: true }); },
};
