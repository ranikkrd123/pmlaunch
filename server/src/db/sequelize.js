import { Sequelize } from 'sequelize';
import { env } from '../config/env.js';

export const sequelize = new Sequelize(env.DB_NAME, env.DB_USER, env.DB_PASSWORD, {
  host: env.DB_HOST,
  port: env.DB_PORT,
  dialect: 'mysql',
  logging: false,
  timezone: '+00:00',
  pool: { max: env.DB_POOL_MAX, idle: 10000 },
  dialectOptions: { decimalNumbers: true, charset: 'utf8mb4' },
  define: { underscored: true, charset: 'utf8mb4' },
});
