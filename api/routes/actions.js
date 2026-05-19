const express = require('express');
const router = express.Router();
const deviceStore = require('../../src/deviceStore');
const { syncOne, syncTimeOnly, testOne } = require('../../src/syncDevice');
const { authRequired, adminRequired } = require('../middleware/auth');

// Coarse lock — prevent concurrent sync runs on the same device.
// In-process only; if you run multiple API instances, replace with a DB lock.
const locks = new Map();

async function withLock(key, fn) {
  if (locks.get(key)) {
    const err = new Error(`Device "${key}" is busy with another action`);
    err.status = 409;
    err.expose = true;
    throw err;
  }
  locks.set(key, true);
  try { return await fn(); }
  finally { locks.delete(key); }
}

// POST /api/actions/devices/:id/test
router.post('/devices/:id/test', authRequired, async (req, res, next) => {
  try {
    const device = await deviceStore.getById(req.params.id);
    if (!device) return res.status(404).json({ error: 'Device not found' });
    const ok = await withLock(`test:${device.name}`, () => testOne(device));
    res.json({ ok });
  } catch (e) { next(e); }
});

// POST /api/actions/devices/:id/sync-time
router.post('/devices/:id/sync-time', authRequired, async (req, res, next) => {
  try {
    const device = await deviceStore.getById(req.params.id);
    if (!device) return res.status(404).json({ error: 'Device not found' });
    if (!device.enabled) return res.status(400).json({ error: 'Device is disabled' });
    const result = await withLock(`sync:${device.name}`, () => syncTimeOnly(device));
    res.json({ result });
  } catch (e) { next(e); }
});

// POST /api/actions/devices/:id/sync-now  (admin — modifies CHECKINOUT)
router.post('/devices/:id/sync-now', adminRequired, async (req, res, next) => {
  try {
    const device = await deviceStore.getById(req.params.id);
    if (!device) return res.status(404).json({ error: 'Device not found' });
    if (!device.enabled) return res.status(400).json({ error: 'Device is disabled' });
    const opts = {
      usersOnly: req.body?.users_only === true,
      logsOnly:  req.body?.logs_only === true,
      skipTime:  req.body?.skip_time === true,
    };
    const result = await withLock(`sync:${device.name}`, () => syncOne(device, opts));
    if (device.id) {
      await deviceStore.updateLastSync(device.id, result.device_sn, result.success ? 'ok' : 'fail');
    }
    res.json({ result });
  } catch (e) { next(e); }
});

// POST /api/actions/sync-all  (admin)
router.post('/sync-all', adminRequired, async (req, res, next) => {
  try {
    const all = await deviceStore.load(true);
    const opts = {
      usersOnly: req.body?.users_only === true,
      logsOnly:  req.body?.logs_only === true,
      skipTime:  req.body?.skip_time === true,
      timeOnly:  req.body?.time_only === true,
    };
    // Don't block the response on the entire run — fire and forget
    setImmediate(async () => {
      for (const d of all) {
        if (!d.enabled) continue;
        try {
          const r = opts.timeOnly ? await syncTimeOnly(d) : await syncOne(d, opts);
          if (d.id) await deviceStore.updateLastSync(d.id, r.device_sn, r.success ? 'ok' : 'fail');
        } catch (_) {}
      }
    });
    res.json({ ok: true, message: `Sync started for ${all.filter(d => d.enabled).length} devices in background. Watch the sync runs page for results.` });
  } catch (e) { next(e); }
});

module.exports = router;
