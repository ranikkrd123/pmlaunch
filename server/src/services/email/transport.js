import nodemailer from 'nodemailer';
import { env } from '../../config/env.js';

let transporter = null;
export function getTransport() {
  transporter ??= nodemailer.createTransport({
    host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_SECURE, requireTLS: !env.SMTP_SECURE, auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    pool: true, maxConnections: 1, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 45_000,
    disableFileAccess: true, disableUrlAccess: true, // message content can never pull in files
  });
  return transporter;
}
/** Tests replace the transport. Pass null to go back to the configured one. */
export const setTransport = (t) => { transporter = t; };
export const hasTransport = () => Boolean(transporter) || env.mailReady;
export const closeTransport = () => { transporter?.close?.(); transporter = null; };
export const sender = () => ({ name: env.MAIL_FROM_NAME, address: env.MAIL_FROM || env.SMTP_USER });

/**
 * Turns any SMTP error into something safe to store and show.
 * stop: the whole mailbox is affected, so the other messages should wait too. permanent: this message will never be accepted.
 */
export function explain(err) {
  const code = Number(err.responseCode) || null;
  const detail = clean(err.response);
  const say = (message, extra = {}) => ({ message: `${message}${detail ? ` (${detail})` : ''}`.slice(0, 500), code, ...extra });
  if (/newly registered|rate limit|too many|limit (reached|exceeded)|quota/i.test(err.response ?? '') && code !== 552) return say('The mail server limits sending for now. It is tried again later.', { stop: true });
  if (err.code === 'EAUTH') return say('The mail server refused the login. Check SMTP_USER and SMTP_PASS on the server.', { stop: true });
  if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETLS', 'EPROTOCOL'].includes(err.code) && !(code >= 500)) return say('The mail server could not be reached.', { stop: true });
  if (code >= 500) return say('The mail server rejected this message.', { permanent: true });
  if (code >= 400) return say('The mail server asked to try again later.');
  if (err.code === 'EENVELOPE') return say('The email address is not valid.', { permanent: true });
  return say('The message could not be sent.');
}
/** Server replies never contain the password, but nothing is stored without removing secrets first. */
export function clean(value) {
  let s = String(value ?? '').replace(/\s+/g, ' ').trim();
  for (const secret of [env.SMTP_PASS, env.SMTP_PASS && Buffer.from(env.SMTP_PASS).toString('base64'), env.SMTP_PASS && Buffer.from(`\0${env.SMTP_USER}\0${env.SMTP_PASS}`).toString('base64')]) if (secret) s = s.replaceAll(secret, '***');
  return s.slice(0, 200);
}
