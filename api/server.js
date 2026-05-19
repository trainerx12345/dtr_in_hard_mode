#!/usr/bin/env node
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const compression = require('compression');
const path = require('path');

const log = require('../src/logger').scope('api');
const db = require('../src/db');
const dohisDb = require('../src/dohisDb');

const authRoutes = require('./routes/auth');
const deviceRoutes = require('./routes/devices');
const logRoutes = require('./routes/logs');
const userRoutes = require('./routes/users');
const employeeRoutes = require('./routes/employees');
const syncRunRoutes = require('./routes/syncRuns');
const actionRoutes = require('./routes/actions');
const settingsRoutes = require('./routes/settings');
const dashboardRoutes = require('./routes/dashboard');

const app = express();

// --- CORS ---
const origins = (process.env.API_CORS_ORIGIN || 'http://localhost:5173')
  .split(',').map(s => s.trim()).filter(Boolean);
app.use(cors({ origin: origins, credentials: true }));

app.use(compression());
app.use(express.json({ limit: '1mb' }));

// --- Request logging ---
app.use((req, res, next) => {
  const t = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - t;
    const lvl = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
    log[lvl](`${req.method} ${req.originalUrl} -> ${res.statusCode} (${ms}ms)`);
  });
  next();
});

// --- Routes ---
app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date() }));

app.use('/api/auth', authRoutes);
app.use('/api/devices', deviceRoutes);
app.use('/api/logs', logRoutes);
app.use('/api/users', userRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/sync-runs', syncRunRoutes);
app.use('/api/actions', actionRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/dashboard', dashboardRoutes);

// --- Static serve of built web UI (production) ---
const webDist = path.join(__dirname, '..', 'web', 'dist');
const fs = require('fs');
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  // SPA fallback — let React Router handle client-side routes
  app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(webDist, 'index.html')));
}

// --- Error handler ---
app.use((err, req, res, next) => {
  log.error(`${req.method} ${req.originalUrl} threw`, err);
  res.status(err.status || 500).json({
    error: err.expose ? err.message : 'Internal Server Error',
    detail: process.env.NODE_ENV === 'development' ? err.message : undefined,
  });
});

// --- Boot ---
const PORT = parseInt(process.env.API_PORT || '3001', 10);
const server = app.listen(PORT, () => {
  log.info(`API listening on http://localhost:${PORT}`);
  log.info(`CORS origins: ${origins.join(', ')}`);
});

// Graceful shutdown
async function shutdown(sig) {
  log.info(`Got ${sig} — shutting down`);
  server.close();
  try { await db.close(); } catch (_) {}
  try { await dohisDb.close(); } catch (_) {}
  process.exit(0);
}
process.on('SIGINT',  () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

module.exports = app;
