import crypto from 'node:crypto';
import { Op } from 'sequelize';
import { env } from '../config/env.js';
import { AssignmentUser, Submission, SubmissionFile, Task, Upload, UploadPart, sequelize } from '../models/index.js';
import { DOCUMENT_FORMATS, VIDEO_FORMATS, extensionOf, looksLikeVideo, probeDocument, probeVideo } from '../storage/probe.js';
import { storage, storageFor } from '../storage/index.js';
import { badRequest, conflict, invalid, notFound } from '../utils/errors.js';
import { audit } from './audit.js';
import { getSettings } from './settings.js';
import { ensureDraft, lockAssignment } from './submissions.js';

const MB = 1024 * 1024;
const EXPIRY_MS = 48 * 3600_000;
const STUCK_MS = 5 * 60_000;
const MAX_FILES = 10;
const S3_MAX_PARTS = 10_000;
const VIDEO_TASKS = ['video', 'video_written', 'multiple_files'];

export const safeName = (name) => name.replace(/^.*[\\/]/, '').replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').slice(-200);
const partCount = (u) => Math.ceil(Number(u.totalSize) / u.chunkSize);
const partSize = (u, n) => (n < partCount(u) ? u.chunkSize : Number(u.totalSize) - u.chunkSize * (partCount(u) - 1));
const target = (u) => ({ key: u.storageKey, uploadId: u.id, storageUploadId: u.storageUploadId });

export const presentFile = (f) => ({
  id: f.id, submissionId: f.submissionId, kind: f.kind, originalName: f.originalName, mimeType: f.mimeType,
  sizeBytes: Number(f.sizeBytes), durationSeconds: f.durationSeconds == null ? null : Number(f.durationSeconds), uploadedAt: f.createdAt,
});

async function present(u) {
  const parts = await UploadPart.findAll({ where: { uploadId: u.id }, order: ['partNumber'] });
  return {
    id: u.id, kind: u.kind, originalName: u.originalName, totalSize: Number(u.totalSize), chunkSize: u.chunkSize,
    partCount: partCount(u), receivedParts: parts.map((p) => p.partNumber), status: u.status, expiresAt: u.expiresAt,
  };
}

async function own(userId, id) {
  const upload = await Upload.findOne({ where: { id, userId } });
  if (!upload) throw notFound('Upload');
  return upload;
}

export async function initUpload(userId, { taskId, kind, fileName, size }, ctx) {
  const settings = await getSettings();
  const ext = extensionOf(fileName);
  const formats = kind === 'video' ? settings.allowedVideoFormats : Object.keys(DOCUMENT_FORMATS);
  if (!formats.includes(ext)) throw invalid(`This file type is not allowed. Use: ${formats.join(', ').toUpperCase()}`, { file: 'type' });
  const limit = kind === 'video' ? settings.maxVideoMb : settings.maxDocumentMb;
  if (limit && size > limit * MB) throw invalid(`The file is too large. The limit is ${limit} MB.`, { file: 'size' });
  if (size < 1) throw invalid('The file is empty', { file: 'size' });
  if (storage.driver === 's3' && size > S3_MAX_PARTS * env.UPLOAD_CHUNK_MB * MB) throw invalid('The file is too large for the storage of this server.', { file: 'size' });

  const replaced = [];
  let resumed = false;
  const upload = await sequelize.transaction(async (transaction) => {
    const row = await lockAssignment(userId, taskId, transaction);
    const task = await Task.findByPk(row.taskId, { transaction, paranoid: false });
    if (kind === 'video' && !VIDEO_TASKS.includes(task.submissionType)) throw invalid('This task does not take a video');
    const draft = await ensureDraft(row, ctx, transaction);
    if (await SubmissionFile.count({ where: { submissionId: draft.id }, transaction }) >= MAX_FILES) throw invalid(`You can attach up to ${MAX_FILES} files`);
    // Phones do not always recognise a file that is chosen again. The same video continues; anything else takes the place of the unfinished one.
    const open = await Upload.findAll({ where: { submissionId: draft.id, userId, kind, status: 'uploading' }, order: [['createdAt', 'DESC']], transaction });
    const same = kind === 'video' && open.find((u) => u.originalName === safeName(fileName) && Number(u.totalSize) === size && u.expiresAt > new Date() && (storage.driver === 'local' || u.storageUploadId));
    if (same) { resumed = true; return same; }
    const single = kind === 'video' && task.submissionType !== 'multiple_files';
    for (const u of open.filter((x) => single || x.originalName === safeName(fileName))) {
      const [stopped] = await Upload.update({ status: 'cancelled' }, { where: { id: u.id, status: 'uploading' }, transaction });
      if (stopped) replaced.push(u);
    }
    return Upload.create({
      id: crypto.randomUUID(), userId, submissionId: draft.id, kind, originalName: safeName(fileName),
      mimeType: kind === 'video' ? VIDEO_FORMATS[ext].mime : DOCUMENT_FORMATS[ext],
      totalSize: size, chunkSize: env.UPLOAD_CHUNK_MB * MB,
      storageKey: `submissions/${userId}/${draft.id}/${crypto.randomUUID()}.${ext}`,
      expiresAt: new Date(Date.now() + EXPIRY_MS),
    }, { transaction });
  });
  if (resumed) return present(upload);
  for (const u of replaced) await discard(u, 'cancelled', 'Replaced by another file');
  await upload.update({ storageUploadId: await storage.createMultipart(upload.storageKey, upload.id, upload.mimeType) });
  return present(upload);
}

export const getUpload = async (userId, id) => present(await own(userId, id));

export async function putPart(userId, id, partNumber, body) {
  const upload = await own(userId, id);
  if (upload.status !== 'uploading') throw conflict('This upload is no longer active', { code: 'UPLOAD_CLOSED' });
  if (upload.expiresAt < new Date()) throw conflict('This upload has expired. Start again.', { code: 'UPLOAD_CLOSED' });
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > partCount(upload)) throw badRequest('Invalid part number');
  if (!Buffer.isBuffer(body) || body.length !== partSize(upload, partNumber)) throw badRequest('The uploaded part has the wrong size');
  if (partNumber === 1 && upload.kind === 'video' && !looksLikeVideo(extensionOf(upload.storageKey), body)) {
    await discard(upload, 'failed', 'Content is not a video');
    throw invalid('This file is not a valid video', { file: 'content' });
  }
  const etag = await storage.putPart({ ...target(upload), partNumber, body, offset: (partNumber - 1) * upload.chunkSize });
  await UploadPart.upsert({ uploadId: id, partNumber, sizeBytes: body.length, etag });
  // A large file on a slow connection can take days. It only expires when nothing arrives any more.
  if (upload.expiresAt - Date.now() < EXPIRY_MS - 3600_000) await Upload.update({ expiresAt: new Date(Date.now() + EXPIRY_MS) }, { where: { id, status: 'uploading' } });
}

async function discard(upload, status, error) {
  await upload.update({ status, error });
  await storage.abortMultipart(target(upload)).catch((e) => console.error('Could not clean up upload', upload.id, e.message));
}

export async function completeUpload(userId, id, { durationSeconds }, ctx) {
  const upload = await own(userId, id);
  if (upload.status === 'completed') return presentFile(await SubmissionFile.findByPk(upload.fileId)); // retry after a lost response
  const parts = await UploadPart.findAll({ where: { uploadId: id }, order: ['partNumber'] });
  if (parts.length !== partCount(upload)) throw conflict('Some parts of the file are missing. Resume the upload.', { code: 'PARTS_MISSING' });

  const [claimed] = await Upload.update({ status: 'completing' }, {
    where: { id, [Op.or]: [{ status: 'uploading' }, { status: 'completing', updatedAt: { [Op.lt]: new Date(Date.now() - STUCK_MS) } }] },
  });
  if (!claimed) throw conflict('This upload is already being processed or was cancelled', { code: 'UPLOAD_CLOSED' });

  const key = upload.storageKey;
  const ext = extensionOf(key);
  let result;
  try {
    await storage.completeMultipart({ ...target(upload), parts });
    const size = await storage.size(key);
    if (size !== Number(upload.totalSize)) result = { ok: false, reason: 'The upload is incomplete. Try again.' };
    else result = await (upload.kind === 'video' ? probeVideo : probeDocument)(ext, (s, l) => storage.read(key, s, l), size);
  } catch (err) {
    await upload.update({ status: 'uploading' }); // storage problem, not a file problem: let the client retry
    throw err;
  }
  if (!result.ok) {
    await storage.remove(key);
    await upload.update({ status: 'failed', error: result.reason.slice(0, 255) });
    throw invalid(result.reason, { file: 'content' });
  }

  const replaced = [];
  let file;
  try {
    file = await sequelize.transaction(async (transaction) => {
      const draft = await Submission.findByPk(upload.submissionId, { transaction });
      await AssignmentUser.findByPk(draft.assignmentUserId, { transaction, lock: transaction.LOCK.UPDATE });
      await draft.reload({ transaction, lock: transaction.LOCK.UPDATE });
      if (draft.status !== 'draft') throw conflict('This task was submitted before the upload finished');
      const task = await Task.findByPk(draft.taskId, { transaction, paranoid: false });
      if (upload.kind === 'video' && task.submissionType !== 'multiple_files') {
        // One video per attempt: a new recording replaces the unsent one. Submitted videos never reach this code.
        const old = await SubmissionFile.findAll({ where: { submissionId: draft.id, kind: 'video' }, transaction });
        for (const f of old) { replaced.push(f); await f.destroy({ transaction }); }
      }
      const created = await SubmissionFile.create({
        submissionId: draft.id, userId, kind: upload.kind, storageDriver: storage.driver, storageKey: key,
        originalName: upload.originalName, mimeType: upload.mimeType, sizeBytes: upload.totalSize,
        durationSeconds: upload.kind === 'video' ? (result.duration ?? durationSeconds ?? null) : null,
      }, { transaction });
      await upload.update({ status: 'completed', fileId: created.id }, { transaction });
      await audit(ctx, 'file.uploaded', 'submission', draft.id, { fileId: created.id, name: created.originalName, sizeBytes: Number(created.sizeBytes) }, transaction);
      return created;
    });
  } catch (err) {
    await storage.remove(key);
    await upload.update({ status: 'failed', error: err.message.slice(0, 255) });
    throw err;
  }
  for (const f of replaced) await removeObject(f);
  return presentFile(file);
}

const removeObject = async (f) => (await storageFor(f.storageDriver)).remove(f.storageKey)
  .catch((e) => console.error('Could not remove draft file', f.id, e.message));

export async function cancelUpload(userId, id) {
  const upload = await own(userId, id);
  const [claimed] = await Upload.update({ status: 'cancelled' }, { where: { id, status: 'uploading' } });
  if (claimed) await discard(upload, 'cancelled', null);
}

/** Only files of an unsent draft can be removed. */
export async function removeDraftFile(userId, fileId, ctx) {
  const file = await sequelize.transaction(async (transaction) => {
    const found = await SubmissionFile.findOne({ where: { id: fileId, userId }, transaction });
    if (!found) throw notFound('File');
    const submission = await Submission.findByPk(found.submissionId, { transaction });
    await AssignmentUser.findByPk(submission.assignmentUserId, { transaction, lock: transaction.LOCK.UPDATE });
    await submission.reload({ transaction, lock: transaction.LOCK.UPDATE });
    if (submission.status !== 'draft') throw conflict('Submitted files cannot be removed');
    await found.destroy({ transaction });
    await audit(ctx, 'file.removed_from_draft', 'submission', submission.id, { name: found.originalName }, transaction);
    return found;
  });
  await removeObject(file);
}

export async function purgeExpiredUploads() {
  const expired = await Upload.findAll({ where: { status: 'uploading', expiresAt: { [Op.lt]: new Date() } }, limit: 50 });
  for (const u of expired) await discard(u, 'cancelled', 'Expired');
}
