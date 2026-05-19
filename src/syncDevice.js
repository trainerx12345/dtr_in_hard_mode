const ZKLib = require('node-zklib');
const db = require('./db');
const baseLog = require('./logger');
const { installSetTimePolyfill } = require('./zkSetTimePolyfill');

/**
 * Call a method on a ZKLib instance with a tolerant fallback —
 * different forks of node-zklib expose slightly different APIs.
 */
async function tryCall(zk, method, label, log, ...args) {
  if (typeof zk[method] !== 'function') {
    log.warn(`${label}: method '${method}' not available in this node-zklib version`);
    return null;
  }
  try {
    return await zk[method](...args);
  } catch (e) {
    log.warn(`${label} failed: ${e.message}`);
    return null;
  }
}

function normalizeResult(res) {
  if (!res) return [];
  if (Array.isArray(res)) return res;
  if (Array.isArray(res.data)) return res.data;
  if (Array.isArray(res.attendances)) return res.attendances;
  if (Array.isArray(res.users)) return res.users;
  return [];
}

/**
 * Resolve a device's serial number (with several fallbacks).
 */
async function resolveSerial(zk, device, log) {
  let serial = null;
  if (typeof zk.getSerialNumber === 'function') {
    try { serial = await zk.getSerialNumber(); } catch (_) {}
  }
  if (!serial) {
    const info = await tryCall(zk, 'getInfo', 'getInfo', log);
    if (info) {
      serial = info.serialNumber || info.serial || info.sn || null;
      if (info) log.debug('Device info', info);
    }
  }
  return serial;
}

// ============================================================
// FULL SYNC (time + users + logs)
// ============================================================
async function syncOne(device, opts = {}) {
  const log = baseLog.scope(device.name);
  const startedAt = new Date();
  const timeout = parseInt(process.env.DEVICE_TIMEOUT || '10000', 10);

  const stats = {
    device_sn: null,
    device_name: device.name,
    action: opts.timeOnly ? 'time-sync' : (opts.usersOnly ? 'users-only' : (opts.logsOnly ? 'logs-only' : 'sync')),
    success: false,
    logs_pulled: 0,
    logs_inserted: 0,
    users_pulled: 0,
    time_synced: false,
    error_message: null,
  };

  if (!device.enabled) {
    log.info('Skipped (disabled in config/devices.js)');
    return stats;
  }

  log.info(`Connecting to ${device.ip}:${device.port} ...`);
  const zk = new ZKLib(device.ip, device.port, timeout, device.inport);

  try {
    await zk.createSocket();
    log.info('Socket OK');

    // Install setTime polyfill if the fork lacks it
    installSetTimePolyfill(zk, log);

    // 1. Identify device
    const serial = await resolveSerial(zk, device, log);
    const deviceSn = String(serial || device.serialHint || device.ip);
    stats.device_sn = deviceSn;
    log.info(`Identified as SN=${deviceSn}`);

    if (device.serialHint && serial && serial !== device.serialHint) {
      log.warn(`Serial mismatch! Expected ${device.serialHint}, got ${serial}. Wrong IP at this device?`);
    }

    // 2. Sync time
    if ((process.env.SYNC_TIME || 'true') === 'true' && !opts.skipTime) {
      const before = await tryCall(zk, 'getTime', 'getTime', log);
      if (before) log.info(`Device clock BEFORE: ${new Date(before).toISOString()}`);

      const target = new Date();
      const setRes = await tryCall(zk, 'setTime', 'setTime', log, target);
      if (setRes !== null) {
        // Verify by reading back
        const after = await tryCall(zk, 'getTime', 'getTime (verify)', log);
        if (after) {
          const driftMs = Math.abs(new Date(after).getTime() - target.getTime());
          log.info(`Device clock AFTER:  ${new Date(after).toISOString()}  (drift from target: ${driftMs}ms)`);
          if (driftMs < 5000) {
            stats.time_synced = true;
            log.info(`Clock synced OK`);
          } else {
            log.warn(`Clock set but drift is ${driftMs}ms — verify CMD encoding matches your firmware`);
          }
        } else {
          // set succeeded but couldn't read back — assume OK
          stats.time_synced = true;
          log.info(`Clock pushed (could not verify by re-read)`);
        }
      }
    }

    // Stop here if time-only mode
    if (opts.timeOnly) {
      stats.success = true;
      const ms = Date.now() - startedAt.getTime();
      log.info(`Time-sync done in ${ms}ms`);
      return stats;
    }

    // 3. Pull users -> sidecar table
    if (!opts.logsOnly && (process.env.SYNC_USERS || 'true') === 'true') {
      log.info('Pulling users...');
      const usersRes = await tryCall(zk, 'getUsers', 'getUsers', log);
      const users = normalizeResult(usersRes);
      stats.users_pulled = users.length;
      log.info(`Got ${users.length} users`);
      if (users.length > 0) {
        const { upserted } = await db.upsertUsersSidecar(deviceSn, users);
        log.info(`Upserted ${upserted} user rows into zk_device_users`);
      }
    }

    // 4. Pull attendance logs -> dbo.CHECKINOUT
    if (!opts.usersOnly) {
      log.info('Pulling attendance logs...');
      const logsRes = await tryCall(zk, 'getAttendances', 'getAttendances', log);
      const logs = normalizeResult(logsRes);
      stats.logs_pulled = logs.length;
      log.info(`Got ${logs.length} attendance records`);

      // Diagnostic: dump shape of first raw record (key for understanding
      // which node-zklib fork field names are in play)
      if (logs.length > 0) {
        log.info(`First raw record keys: [${Object.keys(logs[0]).join(', ')}]`);
        log.info(`First raw record: ${JSON.stringify(logs[0])}`);
      }

      if (logs.length > 0) {
        const result = await db.upsertCheckinout(
          deviceSn, device.name, device.machineNo, logs
        );
        const { inserted, total, skipped, staged, sample, skippedSample, skipReasons, uniqueUserIds } = result;
        stats.logs_inserted = inserted;

        if (skipped > 0) {
          log.warn(`Skipped ${skipped} records  reasons=${JSON.stringify(skipReasons)}`);
          if (skippedSample.length > 0) log.warn(`Skipped sample: ${JSON.stringify(skippedSample)}`);
        }
        log.info(`Staged ${staged} rows  uniqueUserIds=${uniqueUserIds}`);
        if (sample.length > 0) log.info(`Staged sample: ${JSON.stringify(sample)}`);
        log.info(`Inserted ${inserted} new rows into CHECKINOUT (of ${total} pulled; ${total - inserted - skipped} were duplicates)`);

        // Diagnostic: if 0 inserted and we DID stage rows, verify duplicates are
        // really in CHECKINOUT — this distinguishes "official software has them"
        // from "our SN format doesn't match" or some other mismatch.
        if (inserted === 0 && staged > 0) {
          try {
            const probe = await db.probeExisting(deviceSn, sample);
            log.info(`Duplicate probe: ${JSON.stringify(probe)}`);
          } catch (e) {
            log.warn('Duplicate probe failed', e);
          }
        }

        if ((process.env.CLEAR_LOGS_AFTER_SYNC || 'false') === 'true' && inserted > 0) {
          log.warn('Clearing device logs (CLEAR_LOGS_AFTER_SYNC=true)...');
          await tryCall(zk, 'clearAttendanceLog', 'clearAttendanceLog', log);
        }
      }
    }

    stats.success = true;
    const ms = Date.now() - startedAt.getTime();
    log.info(`DONE in ${ms}ms — logs=${stats.logs_pulled} new=${stats.logs_inserted} users=${stats.users_pulled} time=${stats.time_synced}`);
  } catch (e) {
    stats.error_message = e.message;
    log.error('FAILED', e);
  } finally {
    try { await zk.disconnect(); } catch (_) {}
    try { await db.logRun(stats); } catch (e) { log.warn('Could not write zk_sync_runs row', e); }
  }

  return stats;
}

// ============================================================
// TIME-SYNC ONLY (fast path, no DB writes except audit)
// ============================================================
async function syncTimeOnly(device) {
  return syncOne(device, { timeOnly: true });
}

// ============================================================
// CONNECTIVITY TEST (no DB writes)
// ============================================================
async function testOne(device) {
  const log = baseLog.scope(device.name);
  if (!device.enabled) { log.info('Disabled — skip'); return false; }
  const timeout = parseInt(process.env.DEVICE_TIMEOUT || '10000', 10);
  const zk = new ZKLib(device.ip, device.port, timeout, device.inport);
  try {
    await zk.createSocket();
    log.info('OK — socket established');
    const serial = await resolveSerial(zk, device, log);
    if (serial) log.info(`Serial: ${serial}`);
    const dt = await tryCall(zk, 'getTime', 'getTime', log);
    if (dt) log.info(`Device clock: ${new Date(dt).toISOString()}`);
    await zk.disconnect();
    return true;
  } catch (e) {
    log.error(`CONNECT FAILED: ${e.message}`);
    try { await zk.disconnect(); } catch (_) {}
    return false;
  }
}

module.exports = { syncOne, syncTimeOnly, testOne };
