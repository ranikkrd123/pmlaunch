import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

export const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
dotenv.config({ path: path.join(SERVER_ROOT, '.env'), quiet: true });

const bool = z.enum(['true', 'false']).default('false').transform((v) => v === 'true');
const boolOn = z.enum(['true', 'false']).default('true').transform((v) => v === 'true');
const named = (d, rule, message) => z.preprocess((v) => String(v ?? '').trim() || undefined, z.string().regex(rule, message).default(d)); // left empty = the default
const int = (d) => z.coerce.number().int().nonnegative().default(d);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: int(4100),
  CLIENT_ORIGIN: z.string().default('http://localhost:5180'),
  APP_TIMEZONE: z.string().default('Asia/Kolkata'),
  TRUST_PROXY: int(0),
  SERVE_CLIENT: bool,
  DB_HOST: z.string().default('127.0.0.1'),
  DB_PORT: int(3306),
  DB_USER: z.string().default('root'),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().regex(/^\w+$/).default('training_crm'),
  DB_POOL_MAX: int(10),
  JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
  MEDIA_URL_SECRET: z.string().min(32, 'must be at least 32 characters'),
  ACCESS_TOKEN_MINUTES: int(15),
  REFRESH_TOKEN_DAYS: int(7),
  COOKIE_SECURE: bool,
  BCRYPT_ROUNDS: int(12),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  LOCAL_STORAGE_PATH: z.string().default('./storage'),
  MAX_VIDEO_MB: int(0), // 0 = no limit
  MAX_DOCUMENT_MB: int(0), // 0 = no limit
  UPLOAD_CHUNK_MB: int(0), // 0 = the best size for the storage
  PLAYBACK_URL_MINUTES: int(30),
  S3_BUCKET: z.string().default(''),
  S3_REGION: z.string().default('auto'),
  S3_ENDPOINT: z.string().default(''),
  S3_ACCESS_KEY_ID: z.string().default(''),
  S3_SECRET_ACCESS_KEY: z.string().default(''),
  S3_FORCE_PATH_STYLE: bool,
  // E-mail. Optional: without SMTP_HOST, SMTP_USER and SMTP_PASS messages wait in the queue and nothing is sent.
  SMTP_HOST: z.string().trim().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_SECURE: boolOn,
  SMTP_USER: z.string().trim().default(''),
  SMTP_PASS: z.string().default(''),
  MAIL_FROM: z.string().trim().default(''),
  MAIL_FROM_NAME: z.string().trim().default('PMLaunch Training'),
  MAIL_ONLY_TO: z.string().default(''),
  APP_URL: z.string().trim().default(''),
  // Gemini AI. Optional: without GEMINI_API_KEY both AI functions stay off. The model names have their only default here.
  GEMINI_API_KEY: z.string().trim().default(''),
  GEMINI_MODEL: named('gemini-helium', /^[\w.-]+$/),
  GEMINI_LIVE_MODEL: named('gemini-live-1', /^[\w.-]+$/),
  GEMINI_LIVE_VOICE: named('Kore', /^[\w.-]+$/),
  GEMINI_LIVE_LANGUAGE: named('en-IN', /^en-[A-Z]{2}$/, 'must be an English variant such as en-IN'),
  GEMINI_API_URL: named('https://generativelanguage.googleapis.com', /^https?:\/\/[^/]+$/, 'must be an address without a path'),
  SEED_ADMIN_NAME: z.string().default('Super Admin'),
  SEED_ADMIN_EMAIL: z.string().default('admin@example.com'),
  SEED_ADMIN_PASSWORD: z.string().default(''),
  SEED_STUDENT_NAME: z.string().default('Demo Student'),
  SEED_STUDENT_EMAIL: z.string().default('student@example.com'),
  SEED_STUDENT_PASSWORD: z.string().default(''),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
  throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
}
export const env = parsed.data;
env.isProd = env.NODE_ENV === 'production';
env.isTest = env.NODE_ENV === 'test';
env.appUrl = (env.APP_URL || env.CLIENT_ORIGIN.split(',')[0]).trim().replace(/\/+$/, '');
env.mailReady = Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
env.aiReady = Boolean(env.GEMINI_API_KEY);
env.UPLOAD_CHUNK_MB ||= env.STORAGE_DRIVER === 's3' ? 8 : 2; // small parts get through slow mobile connections; S3 takes no part below 5 MB
env.storageRoot = path.resolve(SERVER_ROOT, env.LOCAL_STORAGE_PATH);

if (env.isProd && !env.GEMINI_API_URL.startsWith('https://')) throw new Error('GEMINI_API_URL must use https in production');
if (env.isProd && !env.COOKIE_SECURE) throw new Error('COOKIE_SECURE must be true in production (HTTPS is required)');
if (env.STORAGE_DRIVER === 's3') {
  if (!env.S3_BUCKET) throw new Error('S3_BUCKET is required when STORAGE_DRIVER=s3');
  if (env.UPLOAD_CHUNK_MB < 5) throw new Error('UPLOAD_CHUNK_MB must be at least 5 for S3 multipart uploads');
}
