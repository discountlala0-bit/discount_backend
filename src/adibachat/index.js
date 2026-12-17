import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import morgan from 'morgan';
import { connectDB as connectAdiBachatDB, disconnectDB as disconnectAdiBachatDB } from './config/db.js';
import { env } from './config/env.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import routes from './routes/index.js';
import shareRoutes from './routes/share.routes.js';
import { isFirebaseConfigured } from './services/firebase.service.js';
import { initSocketServer as initAdiBachatSocket } from './services/socket.service.js';

const LOCALHOST_ORIGIN_RX = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

const corsOptions = {
  origin: (origin, cb) => {
    const allowed =
      !origin ||
      LOCALHOST_ORIGIN_RX.test(origin) ||
      env.corsOrigins.length === 0 ||
      env.corsOrigins.includes(origin);
    cb(null, allowed);
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Accept'],
};

export const adibachatRouter = express.Router();

adibachatRouter.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }),
);
adibachatRouter.use(cors(corsOptions));
adibachatRouter.use(express.json({ limit: '10mb' }));
adibachatRouter.use(morgan(env.isDev ? 'dev' : 'combined'));

adibachatRouter.get('/health', (_req, res) =>
  res.json({
    success: true,
    status: 'ok',
    service: 'adibachat',
    firebaseConfigured: isFirebaseConfigured(),
    mongoConnected: mongoose.connection.readyState === 1,
  }),
);

adibachatRouter.use('/', shareRoutes);
adibachatRouter.use('/v1', routes);

adibachatRouter.use(notFound);
adibachatRouter.use(errorHandler);

export { connectAdiBachatDB, disconnectAdiBachatDB, initAdiBachatSocket };
