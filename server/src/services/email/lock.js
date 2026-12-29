import { env } from '../../config/env.js';
import { sequelize } from '../../models/index.js';

/**
 * Runs fn only when no other process holds the same lock. Returns { skipped: true } otherwise.
 * The lock belongs to the database connection, so it disappears by itself when a process is killed.
 */
export const withLock = (name, fn) => sequelize.transaction(async (transaction) => { // the transaction only keeps one connection reserved
  const key = `${env.DB_NAME}:${name}`.slice(-64);
  const ask = async (sql) => Object.values((await sequelize.query(sql, { replacements: [key], transaction }))[0][0])[0];
  if (Number(await ask('SELECT GET_LOCK(?, 0)')) !== 1) return { skipped: true };
  try { return await fn(); } finally { await ask('SELECT RELEASE_LOCK(?)'); }
});
