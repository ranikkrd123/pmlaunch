import crypto from 'node:crypto';
import { DateTime } from 'luxon';
import qrcode from 'qrcode-generator';
import { env } from '../config/env.js';
import { Certificate, Enrollment, User, sequelize } from '../models/index.js';
import { localNow } from '../utils/dates.js';
import { conflict, notFound } from '../utils/errors.js';
import { completionOf } from './assessment.js';
import { audit } from './audit.js';
import { queueEmail } from './email/queue.js';
import { notify } from './notifications.js';
import { LOGO_FILE, newPdf, plain } from './pdf.js';

// Letters and digits that are hard to mix up. Ten of them are about 49 bits, so a number cannot be guessed.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newNumber = () => `PML-${localNow().year}-${Array.from({ length: 10 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('')}`;
export const verifyUrl = (number) => `${env.appUrl}/verify/${number}`;

const present = (c) => ({
  id: c.id, number: c.certificateNumber, userId: c.userId, programId: c.programId, studentName: c.studentName, programTitle: c.programTitle, startDate: c.startDate, completionDate: c.completionDate,
  finalScore: Number(c.finalScore), signatoryName: c.signatoryName, issuedAt: c.issuedAt, valid: Boolean(c.active), revokedAt: c.revokedAt, revokeReason: c.revokeReason, verifyUrl: verifyUrl(c.certificateNumber),
});

/** The administrator's approval. The conditions are checked again here, under a lock, whatever the screen showed. */
export const issueCertificate = ({ userId, programId }, ctx) => sequelize.transaction(async (transaction) => {
  await Enrollment.findOne({ where: { userId, programId }, transaction, lock: transaction.LOCK.UPDATE });
  const c = await completionOf(userId, programId, transaction);
  if (await Certificate.count({ where: { userId, programId, active: true }, transaction })) throw conflict('This student already has a certificate for this program');
  const open = c.checks.filter((x) => !x.ok);
  if (open.length) throw conflict(`The certificate cannot be issued yet. ${open.map((x) => `${x.label} (${x.detail})`).join('; ')}`, { code: 'NOT_ELIGIBLE' });
  const signatoryName = c.rules.signatoryName || (await User.findByPk(ctx.userId, { transaction })).fullName;
  const row = await Certificate.create({
    certificateNumber: newNumber(), userId, programId, studentName: c.plan.user.fullName, programTitle: c.plan.program.title, startDate: c.plan.startDate, completionDate: c.completionDate,
    finalScore: c.finalScore, signatoryName, issuedBy: ctx.userId, issuedAt: new Date(),
  }, { transaction });
  await audit(ctx, 'certificate.issued', 'certificate', row.id, { userId, programId, number: row.certificateNumber, finalScore: c.finalScore }, transaction);
  await notify(userId, { type: 'certificate', title: 'Your certificate is ready', body: row.programTitle, link: '/final-assessment', dedupeKey: `certificate:${row.id}` }, transaction);
  await queueEmail('certificate_issued', c.plan.user, { programTitle: row.programTitle, completionDate: row.completionDate, number: row.certificateNumber }, { key: row.id, related: ['certificate', row.id], transaction });
  return present(row);
});

export const revokeCertificate = (id, { reason }, ctx) => sequelize.transaction(async (transaction) => {
  const row = await Certificate.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!row) throw notFound('Certificate');
  if (!row.active) throw conflict('This certificate was already withdrawn');
  await row.update({ active: null, revokedAt: new Date(), revokedBy: ctx.userId, revokeReason: reason }, { transaction });
  await audit(ctx, 'certificate.revoked', 'certificate', id, { number: row.certificateNumber, reason }, transaction);
  return present(row);
});

export async function listCertificates({ userId, programId, page, pageSize }) {
  const { rows, count } = await Certificate.findAndCountAll({ where: { ...(userId && { userId }), ...(programId && { programId }) }, order: [['id', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize });
  return { items: rows.map(present), total: count, page, pageSize };
}
export async function myCertificates(userId) {
  return (await Certificate.findAll({ where: { userId, active: true }, order: [['id', 'DESC']] })).map((c) => { const { revokedAt, revokeReason, ...x } = present(c); return x; });
}
export async function findCertificate(id, userId) {
  const row = await Certificate.findOne({ where: { id, ...(userId && { userId, active: true }) } });
  if (!row) throw notFound('Certificate');
  return row;
}

/** What anybody with the number may see: only what is printed on the certificate, without the score. No account data. */
export async function verifyCertificate(number) {
  const c = await Certificate.findOne({ where: { certificateNumber: String(number).trim().toUpperCase() } });
  if (!c) throw notFound('Certificate');
  const base = { number: c.certificateNumber, status: c.active ? 'valid' : 'withdrawn' };
  return c.active ? { ...base, studentName: c.studentName, programTitle: c.programTitle, startDate: c.startDate, completionDate: c.completionDate, issuedBy: 'PMLaunch' } : base;
}

const long = (iso) => DateTime.fromISO(iso).toFormat('d LLLL yyyy');
export function certificatePdf(c, stream) {
  const doc = newPdf({ layout: 'landscape', margin: 0, info: { Title: `Certificate ${c.certificateNumber}`, Author: 'PMLaunch' } });
  doc.pipe(stream);
  const { width: W, height: H } = doc.page;
  const [navy, orange, muted] = ['#172f3d', '#d0460a', '#5b6870'];
  const center = (text, y, font, size, color, options) => doc.font(font).fontSize(size).fillColor(color).text(text, 90, y, { width: W - 180, align: 'center', lineBreak: true, ...options });
  doc.rect(0, 0, W, H).fill('#ffffff');
  doc.rect(18, 18, W - 36, H - 36).lineWidth(3).strokeColor(navy).stroke();
  doc.rect(25, 25, W - 50, H - 50).lineWidth(1).strokeColor('#f2841e').stroke();
  doc.image(LOGO_FILE, W / 2 - 34, 44, { width: 68 });
  doc.font('Strong').fontSize(17);
  const name = doc.widthOfString('PMLaunch');
  doc.fillColor(navy).text('PM', W / 2 - name / 2, 116, { continued: true, lineBreak: false }).fillColor(orange).text('Launch', { lineBreak: false });
  center('Certificate of Completion', 146, 'Strong', 32, navy);
  center('This certificate is presented to', 200, 'Body', 13, muted);
  let size = 30;
  doc.font('Strong').fontSize(size);
  while (size > 14 && doc.widthOfString(plain(c.studentName)) > W - 200) doc.fontSize(size -= 1);
  center(plain(c.studentName), 220, 'Strong', size, orange, { lineBreak: false });
  doc.moveTo(W / 2 - 170, 268).lineTo(W / 2 + 170, 268).lineWidth(1).strokeColor('#d9d5cf').stroke();
  center('for successfully completing the training program', 278, 'Body', 13, muted);
  center(plain(c.programTitle), 298, 'Strong', 19, navy);
  const facts = [['Start date', long(c.startDate)], ['Completion date', long(c.completionDate)], ['Final score', `${Number(c.finalScore)}%`]];
  facts.forEach(([label, value], i) => {
    const x = W / 2 - 270 + i * 180;
    doc.font('Body').fontSize(10).fillColor(muted).text(label, x, 364, { width: 180, align: 'center' });
    doc.font('Strong').fontSize(14).fillColor(navy).text(value, x, 379, { width: 180, align: 'center' });
  });
  // signature
  doc.font('Strong').fontSize(15).fillColor(navy).text(plain(c.signatoryName), 70, 462, { width: 210, align: 'center', height: 22, ellipsis: true });
  doc.moveTo(70, 488).lineTo(280, 488).lineWidth(1).strokeColor(navy).stroke();
  doc.font('Body').fontSize(10).fillColor(muted).text('Super Admin, PMLaunch', 70, 493, { width: 210, align: 'center' });
  // number and address
  const url = verifyUrl(c.certificateNumber);
  doc.font('Body').fontSize(10).fillColor(muted).text('Certificate ID', W / 2 - 130, 462, { width: 260, align: 'center' });
  doc.font('Strong').fontSize(12).fillColor(navy).text(c.certificateNumber, W / 2 - 130, 476, { width: 260, align: 'center' });
  doc.font('Body').fontSize(8).fillColor(muted).text(url, W / 2 - 130, 496, { width: 260, align: 'center', link: url });
  // QR code with the quiet zone that scanners need
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount();
  const box = 92; const unit = box / (n + 8); const x0 = W - 70 - 105 - box / 2; const y0 = 416;
  doc.rect(x0, y0, box, box).fill('#ffffff');
  for (let r = 0; r < n; r += 1) for (let k = 0; k < n; k += 1) if (qr.isDark(r, k)) doc.rect(x0 + (k + 4) * unit, y0 + (r + 4) * unit, unit + 0.05, unit + 0.05);
  doc.fill('#000000');
  doc.font('Body').fontSize(9).fillColor(muted).text('Scan to check this certificate', x0 - 40, y0 + box, { width: box + 80, align: 'center' });
  doc.end();
}
