import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import mysql from 'mysql2/promise';
import { Umzug, SequelizeStorage } from 'umzug';
import { env } from '../config/env.js';
import { sequelize } from './sequelize.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

export const migrator = new Umzug({
  storage: new SequelizeStorage({ sequelize, tableName: 'schema_migrations' }),
  logger: undefined,
  migrations: fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort().map((file) => ({
    name: file.replace('.js', ''),
    async up() {
      const { up } = await import(pathToFileURL(path.join(dir, file)).href);
      for (const sql of up) {
        const suffix = sql.startsWith('CREATE TABLE') ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci' : '';
        await sequelize.query(sql + suffix);
      }
    },
    async down() {
      const { down } = await import(pathToFileURL(path.join(dir, file)).href);
      // A bare name is a table to drop; anything longer is a statement.
      for (const step of down) await sequelize.query(step.includes(' ') ? step : `DROP TABLE IF EXISTS ${step}`);
    },
  })),
});

export async function createDatabase() {
  const conn = await mysql.createConnection({ host: env.DB_HOST, port: env.DB_PORT, user: env.DB_USER, password: env.DB_PASSWORD });
  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${env.DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await conn.end();
}
