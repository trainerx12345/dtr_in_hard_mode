/**
 * MySQL (MariaDB) connection pool for the DOHIS users database.
 *
 * Read separately from the MSSQL ZKBIO database — different host, different
 * engine, different schema. We never JOIN across them in SQL; we merge results
 * in JavaScript at the API layer.
 *
 * Env vars (PLAIN values — the encrypted format from your other DOHIS app
 * stays in that app; this app is a different process and the .env file is
 * already gitignored on the same host):
 *
 *   DOHIS_HOST
 *   DOHIS_PORT
 *   DOHIS_DATABASE
 *   DOHIS_USER
 *   DOHIS_PASSWORD
 */
const mysql = require('mysql2/promise');
const log = require('./logger').scope('dohis-db');

let pool = null;

function buildConfig() {
  const cfg = {
    host:     process.env.DOHIS_HOST     || 'localhost',
    port:     parseInt(process.env.DOHIS_PORT || '3306', 10),
    database: process.env.DOHIS_DATABASE || 'dohis',
    user:     process.env.DOHIS_USER,
    password: process.env.DOHIS_PASSWORD,
    waitForConnections: true,
    connectionLimit: 5,
    queueLimit: 0,
    timezone: 'local',
    dateStrings: false,
  };
  if (!cfg.user || !cfg.password) {
    throw new Error('DOHIS_USER and DOHIS_PASSWORD must be set in .env');
  }
  return cfg;
}

function getPool() {
  if (pool) return pool;
  const cfg = buildConfig();
  log.info(`Connecting to MySQL ${cfg.host}:${cfg.port} db=${cfg.database} as ${cfg.user}`);
  pool = mysql.createPool(cfg);
  pool.on('error', (err) => log.error('MySQL pool error', err));
  return pool;
}

async function query(sql, params = []) {
  const [rows] = await getPool().execute(sql, params);
  return rows;
}

async function close() {
  if (pool) { await pool.end(); pool = null; }
}

module.exports = { query, getPool, close };
