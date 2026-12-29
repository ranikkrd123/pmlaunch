// Real database, real files. Each worker gets its own database and folder, so test files can run side by side.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const worker = process.env.VITEST_POOL_ID ?? '1';
const storage = path.join(os.tmpdir(), `training-crm-test-${process.pid}-${worker}`);
Object.assign(process.env, {
  NODE_ENV: 'test', DB_NAME: `${process.env.TEST_DB_PREFIX ?? 'training_crm_test'}_${worker}`, BCRYPT_ROUNDS: '4', APP_TIMEZONE: 'Asia/Kolkata',
  JWT_SECRET: 'test-jwt-secret-test-jwt-secret-test-1', MEDIA_URL_SECRET: 'test-media-secret-test-media-secret-1',
  STORAGE_DRIVER: 'local', LOCAL_STORAGE_PATH: storage, MAX_VIDEO_MB: '20', MAX_DOCUMENT_MB: '2', UPLOAD_CHUNK_MB: '1', COOKIE_SECURE: 'false',
  // Nor the real Gemini: tests that need AI start a stand-in and set the address and the key themselves.
  GEMINI_API_KEY: '', GEMINI_API_URL: 'http://127.0.0.1:9', GEMINI_MODEL: '', GEMINI_LIVE_MODEL: '',
  // Automated tests never reach a real mail server.
  SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '', MAIL_FROM: 'training@app.test', MAIL_ONLY_TO: '', APP_URL: 'https://app.test',
});
// Optional: run the same tests against an S3-compatible server (see README).
if (process.env.TEST_S3_ENDPOINT) {
  Object.assign(process.env, {
    STORAGE_DRIVER: 's3', UPLOAD_CHUNK_MB: '5', S3_ENDPOINT: process.env.TEST_S3_ENDPOINT, S3_BUCKET: process.env.TEST_S3_BUCKET, S3_REGION: 'us-east-1',
    S3_ACCESS_KEY_ID: process.env.TEST_S3_KEY, S3_SECRET_ACCESS_KEY: process.env.TEST_S3_SECRET, S3_FORCE_PATH_STYLE: 'true',
  });
}
for (const key of ['HOST', 'PORT', 'USER', 'PASSWORD']) {
  if (process.env[`TEST_DB_${key}`] !== undefined) process.env[`DB_${key}`] = process.env[`TEST_DB_${key}`];
}

const { sequelize } = await import('../src/db/sequelize.js');
const { createDatabase, migrator } = await import('../src/db/migrator.js');

beforeAll(async () => {
  await createDatabase();
  const [tables] = await sequelize.query('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE()');
  if (tables.length) {
    await sequelize.transaction(async (transaction) => {
      await sequelize.query('SET FOREIGN_KEY_CHECKS = 0', { transaction });
      await sequelize.query(`DROP TABLE ${tables.map((x) => `\`${x.t}\``).join(', ')}`, { transaction });
      await sequelize.query('SET FOREIGN_KEY_CHECKS = 1', { transaction });
    });
  }
  await migrator.up();
});
afterAll(async () => {
  await sequelize.close();
  await fs.rm(storage, { recursive: true, force: true });
});
