import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import { createServer as createViteServer } from 'vite';

import db, { initializeDatabase } from './server/db.js';
import { verifyJwt } from './server/auth.js';
import { mlEngine } from './server/ml/engine.js';
import { iotSimulator } from './server/iot/simulator.js';

import authRoutes from './server/routes/auth.js';
import factoryRoutes from './server/routes/factories.js';
import machineRoutes from './server/routes/machines.js';
import sensorRoutes from './server/routes/sensors.js';
import analyticsRoutes from './server/routes/analytics.js';
import mlRoutes from './server/routes/ml.js';
import maintenanceRoutes from './server/routes/maintenance.js';
import alertRoutes from './server/routes/alerts.js';
import assistantRoutes from './server/routes/assistant.js';
import powerbiRoutes from './server/routes/powerbi.js';
import adminRoutes from './server/routes/admin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolvePort() {
  const portFlagIdx = process.argv.indexOf('--port');
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const cliPort = Number(process.argv[portFlagIdx + 1]);
    if (cliPort > 0) return cliPort;
  }
  if (process.env.DEFAULT_APP_PORT) {
    return Number(process.env.DEFAULT_APP_PORT);
  }
  const envPort = Number(process.env.PORT);
  if (envPort > 0 && String(envPort) !== String(process.env.NGINX_PORT || '8080')) {
    return envPort;
  }
  return 3000;
}

async function startServer() {
  // 1. Initialize relational database schema & seed simulated industrial baseline
  initializeDatabase();

  const app = express();
  const server = http.createServer(app);

  // Security headers & CORS (same-origin + explicit preview host)
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && (origin.includes('localhost') || origin.includes('127.0.0.1') || (process.env.APP_URL && origin === process.env.APP_URL))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    return next();
  });

  app.use(express.json({ limit: '1mb' }));

  // API Routes
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/factories', factoryRoutes);
  app.use('/api/machines', machineRoutes);
  app.use('/api/sensors', sensorRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/ml', mlRoutes);
  app.use('/api/maintenance', maintenanceRoutes);
  app.use('/api/alerts', alertRoutes);
  app.use('/api/assistant', assistantRoutes);
  app.use('/api/powerbi', powerbiRoutes);
  app.use('/api/admin', adminRoutes);

  // API error handler
  app.use('/api', (err, _req, res, _next) => {
    console.error('API Error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
  });

  // WebSocket Server for Real-Time IoT Telemetry & Alerts
  const wss = new WebSocketServer({
    server,
    path: '/ws/telemetry',
    verifyClient: (info, done) => {
      try {
        const reqUrl = new URL(info.req.url, 'http://localhost');
        const token = reqUrl.searchParams.get('token');
        if (!token) return done(false, 401, 'Unauthorized');
        verifyJwt(token);
        return done(true);
      } catch {
        return done(false, 401, 'Invalid token');
      }
    },
  });

  iotSimulator.attachWebSocketServer(wss);

  // Vite Dev Middleware or Production Static Dist
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = resolvePort();
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Smart Manufacturing IoT & AI Server listening on http://0.0.0.0:${PORT}`);
    // Warm up ML pipelines and IoT simulator after port 3000 is open
    setImmediate(() => {
      try {
        mlEngine.trainAllPipelines();
        const predCount = db.prepare('SELECT COUNT(*) AS cnt FROM ml_predictions').get().cnt;
        if (predCount === 0) {
          iotSimulator.tick();
        }
        iotSimulator.start();
      } catch (err) {
        console.error('Post-listen ML/Simulator warmup error:', err);
      }
    });
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
