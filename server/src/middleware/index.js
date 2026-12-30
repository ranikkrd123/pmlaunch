import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { ROLE } from '../services/notifications.js';
import { verifyAccessToken } from '../services/auth.js';
import { HttpError, forbidden, invalid, notFound, unauthorized } from '../utils/errors.js';

export async function authenticate(req, _res, next) {
  const [scheme, token] = (req.get('authorization') ?? '').split(' ');
  if (scheme !== 'Bearer' || !token) throw unauthorized();
  const { user, sessionId } = await verifyAccessToken(token);
  req.user = user;
  req.sessionId = sessionId;
  req.ctx = { userId: user.id, ip: req.ip };
  next();
}
const requireRole = (roleId) => (req, _res, next) => next(req.user?.roleId === roleId ? undefined : forbidden());
export const adminOnly = requireRole(ROLE.ADMIN);
export const studentOnly = requireRole(ROLE.STUDENT);

/** Parses request parts with zod. Unknown keys are dropped, so clients cannot set fields that are not listed. */
export const validate = ({ body, query, params }) => (req, _res, next) => {
  const errors = {};
  const parse = (schema, value) => {
    const result = schema.safeParse(value ?? {});
    if (result.success) return result.data;
    for (const i of result.error.issues) errors[i.path.join('.') || 'form'] ??= i.message;
    return undefined;
  };
  if (body) req.body = parse(body, req.body);
  if (params) req.ids = parse(params, req.params);
  if (query) req.filters = parse(query, req.query);
  next(Object.keys(errors).length ? invalid('Check the highlighted fields', errors) : undefined);
};

const limiter = (options) => rateLimit({
  standardHeaders: 'draft-7', legacyHeaders: false,
  handler: (_req, _res, next) => next(new HttpError(429, 'Too many attempts. Wait a few minutes and try again.', { code: 'RATE_LIMITED' })),
  ...options,
});
const isUploadPart = (req) => req.method === 'PUT' && /^\/api\/student\/uploads\/[^/]+\/parts\/\d+$/.test(req.originalUrl);
// The microphone of the speaking coach sends several small requests per second, so it has its own limits.
const isCoachAudio = (req) => req.method === 'POST' && /^\/student\/ai\/coach\/sessions\/\d+\/audio$/.test(req.path);
export const apiLimiter = limiter({ windowMs: 60_000, limit: env.isTest ? 100_000 : 600, skip: (req) => isCoachAudio(req) || isUploadPart(req) });
export const coachAddressLimiter = limiter({ windowMs: 60_000, limit: env.isTest ? 100_000 : 12_000, skip: (req) => !isCoachAudio(req) }); // many students can share one address
export const coachAudioLimiter = limiter({ windowMs: 60_000, limit: env.isTest ? 100_000 : 600, keyGenerator: (req) => `user:${req.user.id}` });
export const coachStartLimiter = limiter({ windowMs: 10 * 60_000, limit: env.isTest ? 1000 : 15, keyGenerator: (req) => `user:${req.user.id}` });
export const aiCheckLimiter = limiter({ windowMs: 15 * 60_000, limit: env.isTest ? 1000 : 20 });
// Parts of files have their own, wider limit: several students can share one address, and a large file has many parts.
export const uploadPartLimiter = limiter({ windowMs: 60_000, limit: env.isTest ? 100_000 : 6000 });
// Two limits: one per account + address, and a wider one per address against password spraying.
export const loginLimiters = [
  limiter({ windowMs: 15 * 60_000, limit: 50, skipSuccessfulRequests: true }),
  limiter({ windowMs: 15 * 60_000, limit: 8, skipSuccessfulRequests: true, keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${String(req.body?.email).toLowerCase()}` }),
];

// Every request counts, because the answer is always the same. A second limit per account is kept in the database.
export const resetLimiters = [
  limiter({ windowMs: 15 * 60_000, limit: 20 }),
  limiter({ windowMs: 15 * 60_000, limit: 5, keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${String(req.body?.email).trim().toLowerCase()}` }),
];
export const tokenLimiter = limiter({ windowMs: 15 * 60_000, limit: 30 });
export const verifyLimiter = limiter({ windowMs: 15 * 60_000, limit: env.isTest ? 1000 : 60 });
export const emailTestLimiter = limiter({ windowMs: 15 * 60_000, limit: env.isTest ? 1000 : 20 });

/** Cookie-authenticated endpoints need this header, which other sites cannot send without a CORS preflight. */
export const requireAppHeader = (req, _res, next) => next(req.get('x-requested-with') === 'training-crm' ? undefined : forbidden('Request blocked'));

export const notFoundHandler = (_req, _res, next) => next(notFound('Page'));

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  if (res.headersSent) return res.destroy(err);
  let e = err;
  if (err instanceof ZodError) e = invalid('Check the highlighted fields');
  else if (err.type === 'entity.too.large') e = new HttpError(413, 'The request is too large', { code: 'TOO_LARGE' });
  else if (err.type?.startsWith('entity.') || err.type === 'request.aborted') e = new HttpError(400, 'The request could not be read', { code: 'BAD_REQUEST' });
  else if (err.name === 'SequelizeUniqueConstraintError') e = new HttpError(409, 'This was already saved. Reload the page.', { code: 'CONFLICT' });
  if (!(e instanceof HttpError)) {
    console.error(`${req.method} ${req.path.startsWith('/api/media') ? '/api/media/...' : req.path}`, err);
    e = new HttpError(500, 'Something went wrong on our side. Try again.', { code: 'SERVER_ERROR' });
  }
  return res.status(e.status).json({ error: { message: e.message, code: e.code, fields: e.fields } });
}
