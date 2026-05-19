/**
 * Loads device list. Primary source is the zk_devices table.
 * Falls back to config/devices.js if the DB table doesn't exist yet
 * (i.e. on first run before phase 1 schema is applied).
 */
const db = require('./db');
const log = require('./logger').scope('devices');

let cached = null;
let cachedAt = 0;
const TTL_MS = 30_000;  // 30 seconds — short enough that UI edits propagate

async function load(force = false) {
  if (!force && cached && (Date.now() - cachedAt) < TTL_MS) return cached;

  try {
    const p = await db.connect();
    const result = await p.request().query(`
      SELECT id, name, ip, port, inport, machine_no AS machineNo,
             serial_hint AS serialHint, enabled, last_serial, last_synced, last_status
      FROM dbo.zk_devices
      ORDER BY name;
    `);
    cached = result.recordset.map(d => ({ ...d, enabled: !!d.enabled }));
    cachedAt = Date.now();
    return cached;
  } catch (e) {
    log.warn(`Could not load from zk_devices (${e.message}); falling back to config/devices.js`);
    try {
      const fallback = require('../config/devices');
      cached = fallback.map((d, i) => ({ id: i + 1, ...d }));
      cachedAt = Date.now();
      return cached;
    } catch (e2) {
      log.error('Both DB and file fallback failed', e2);
      return [];
    }
  }
}

function invalidate() { cached = null; cachedAt = 0; }

async function getById(id) {
  const list = await load();
  return list.find(d => d.id === Number(id)) || null;
}

async function getByName(name) {
  const list = await load();
  return list.find(d => d.name.toLowerCase() === String(name).toLowerCase()) || null;
}

async function updateLastSync(deviceId, serial, status) {
  try {
    const p = await db.connect();
    await p.request()
      .input('id', db.sql.Int, deviceId)
      .input('serial', db.sql.NVarChar(64), serial || null)
      .input('status', db.sql.NVarChar(32), status || null)
      .query(`
        UPDATE dbo.zk_devices
        SET last_serial = COALESCE(@serial, last_serial),
            last_synced = GETDATE(),
            last_status = @status,
            updated_at = GETDATE()
        WHERE id = @id;
      `);
    invalidate();
  } catch (e) {
    log.warn('updateLastSync failed (table may not exist yet)', e);
  }
}

module.exports = { load, invalidate, getById, getByName, updateLastSync };
