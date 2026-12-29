import path from 'node:path';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env, SERVER_ROOT } from './config/env.js';
import { sequelize } from './db/sequelize.js';
import { apiLimiter, coachAddressLimiter, errorHandler, notFoundHandler, validate, verifyLimiter } from './middleware/index.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes, profileRoutes } from './routes/auth.js';
import { fileRoutes, mediaRoutes } from './routes/media.js';
import { notificationRoutes } from './routes/notifications.js';
import { certificateNumber } from './routes/schemas.js';
import { studentRoutes } from './routes/student.js';
import { verifyCertificate } from './services/certificates.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', env.TRUST_PROXY);
  const s3Source = env.STORAGE_DRIVER === 's3' ? ['https:'] : [];
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'blob:'], fontSrc: ["'self'", 'data:'],
        mediaSrc: ["'self'", 'blob:', ...s3Source], connectSrc: ["'self'"], objectSrc: ["'none'"], frameAncestors: ["'none'"],
        upgradeInsecureRequests: env.COOKIE_SECURE ? [] : null,
      },
    },
    strictTransportSecurity: env.COOKIE_SECURE,
  }));
  app.use(cors({ origin: env.CLIENT_ORIGIN.split(',').map((o) => o.trim()), credentials: true }));
  app.use(compression({ filter: (req, res) => !req.path.startsWith('/api/media') && compression.filter(req, res) }));

  app.get('/api/health', async (_req, res) => {
    try { await sequelize.authenticate(); res.json({ status: 'ok' }); } catch { res.status(503).json({ status: 'database unavailable' }); }
  });
  app.use('/api', apiLimiter, coachAddressLimiter, express.json({ limit: '1mb' }), cookieParser());
  app.use('/api/auth', authRoutes);
  app.use('/api/media', mediaRoutes);
  app.use('/api/profile', profileRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/student', studentRoutes);
  app.get('/api/certificates/:number', verifyLimiter, validate({ params: certificateNumber }), async (req, res) => res.set('Cache-Control', 'no-store').json(await verifyCertificate(req.ids.number))); // open to everyone
  app.use('/api', fileRoutes);
  app.use('/api', notFoundHandler);

  if (env.SERVE_CLIENT) {
    const dist = path.resolve(SERVER_ROOT, '../client/dist');
    app.use('/assets', express.static(path.join(dist, 'assets'), { index: false, maxAge: '1y', immutable: true })); // file names change with the content
    app.use('/assets', (_req, res) => res.status(404).type('text').send('Not found')); // never the page in place of a script
    app.use(express.static(dist, { index: false, maxAge: 0 })); // sw.js, manifest and icons are checked on every use
    app.get('/{*path}', (_req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(dist, 'index.html')));
  }
  app.use(errorHandler);
  return app;
}
