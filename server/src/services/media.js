import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AssignmentUser, Resource, SubmissionFile, User } from '../models/index.js';
import { storage, storageFor } from '../storage/index.js';
import { loadSessionUser } from './auth.js';
import { ROLE } from './notifications.js';
import { forbidden, notFound } from '../utils/errors.js';

const sign = (payload, minutes) => jwt.sign(payload, env.MEDIA_URL_SECRET, { expiresIn: `${minutes}m`, algorithm: 'HS256' });
const disposition = (kind, name) => `${kind}; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`;

/** The one place that decides who may read a stored file. */
async function loadAuthorized(user, type, id) {
  const isAdmin = user.roleId === ROLE.ADMIN;
  if (type === 'file') {
    const file = await SubmissionFile.findByPk(id);
    // Same answer for "missing" and "someone else's", so ids cannot be probed.
    if (!file || (!isAdmin && file.userId !== user.id)) throw notFound('File');
    return {
      driver: file.storageDriver, key: file.storageKey, mime: file.mimeType,
      disposition: disposition(file.kind === 'video' ? 'inline' : 'attachment', file.originalName),
    };
  }
  const resource = await Resource.findByPk(id);
  if (!resource?.storageKey) throw notFound('File');
  if (!isAdmin) {
    const row = await AssignmentUser.findOne({ where: { userId: user.id, taskId: resource.taskId } });
    if (!row || row.onHold || row.availableAt > new Date()) throw notFound('File');
  }
  return { driver: storage.driver, key: resource.storageKey, mime: resource.mimeType, disposition: disposition('attachment', resource.originalName) };
}

export async function createMediaUrl(user, sessionId, type, id) {
  const file = await loadAuthorized(user, type, id);
  const minutes = env.PLAYBACK_URL_MINUTES;
  const store = await storageFor(file.driver);
  const url = store.signedUrl
    ? await store.signedUrl(file.key, { mime: file.mime, disposition: file.disposition, expiresIn: minutes * 60 })
    : `/api/media/${sign({ t: type, id: Number(id), u: user.id, s: sessionId }, minutes)}`;
  return { url, expiresAt: new Date(Date.now() + minutes * 60_000) };
}

export const avatarUrl = (user) => (user?.profileImageKey ? `/api/media/${sign({ t: 'avatar', id: user.id, k: user.profileImageKey }, 720)}` : null);

/** Resolves a signed link, checking again that the session and the permission still exist. */
export async function openMediaToken(token) {
  let claims;
  try {
    claims = jwt.verify(token, env.MEDIA_URL_SECRET, { algorithms: ['HS256'] });
  } catch {
    throw forbidden('This link has expired. Reload the page to get a new one.');
  }
  if (claims.t === 'avatar') {
    const owner = await User.findByPk(claims.id);
    if (!owner || owner.profileImageKey !== claims.k) throw notFound('Image');
    return { store: storage, key: claims.k, mime: claims.k.endsWith('.png') ? 'image/png' : 'image/jpeg', disposition: 'inline' };
  }
  const user = await loadSessionUser(claims.s, claims.u);
  if (!user) throw forbidden('This link is no longer valid');
  const file = await loadAuthorized(user, claims.t, claims.id);
  return { ...file, store: await storageFor(file.driver) };
}
