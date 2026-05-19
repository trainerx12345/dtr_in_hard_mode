const express = require('express');
const router = express.Router();
const db = require('../../src/db');
const { authRequired } = require('../middleware/auth');

// GET /api/sync-runs
router.get('/', authRequired, async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(200, Math.max(1, parseInt(req.query.page_size, 10) || 25));
    const offset = (page - 1) * pageSize;

    const p = await db.connect();
    const r = p.request();
    const where = [];
    if (req.query.device_name) {
      where.push('device_name = @dn');
      r.input('dn', db.sql.NVarChar(64), req.query.device_name);
    }
    if (req.query.success === 'true') where.push('success = 1');
    if (req.query.success === 'false') where.push('success = 0');
    if (req.query.action) {
      where.push('action = @ac');
      r.input('ac', db.sql.NVarChar(32), req.query.action);
    }
    if (req.query.from) {
      const d = new Date(req.query.from);
      if (!isNaN(d.getTime())) { where.push('finished_at >= @from'); r.input('from', db.sql.DateTime, d); }
    }
    if (req.query.to) {
      const d = new Date(req.query.to);
      if (!isNaN(d.getTime())) { where.push('finished_at < @to'); r.input('to', db.sql.DateTime, d); }
    }
    const whereClause = where.length ? 'WHERE ' + where.join(' AND ') : '';

    const countResult = await r.query(`SELECT COUNT(*) AS total FROM dbo.zk_sync_runs ${whereClause};`);
    const total = countResult.recordset[0].total;

    r.input('offset', db.sql.Int, offset);
    r.input('limit', db.sql.Int, pageSize);
    const data = await r.query(`
      SELECT id, device_sn, device_name, action, started_at, finished_at,
             success, logs_pulled, logs_inserted, users_pulled, time_synced, error_message
      FROM dbo.zk_sync_runs
      ${whereClause}
      ORDER BY id DESC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;
    `);

    res.json({
      total, page, page_size: pageSize,
      pages: Math.ceil(total / pageSize),
      runs: data.recordset,
    });
  } catch (e) { next(e); }
});

// GET /api/sync-runs/latest-per-device
router.get('/latest-per-device', authRequired, async (req, res, next) => {
  try {
    const p = await db.connect();
    const r = await p.request().query(`
      WITH ranked AS (
        SELECT *,
               ROW_NUMBER() OVER (PARTITION BY device_name ORDER BY finished_at DESC) rn
        FROM dbo.zk_sync_runs
      )
      SELECT device_sn, device_name, action, finished_at, success,
             logs_pulled, logs_inserted, users_pulled, time_synced, error_message
      FROM ranked WHERE rn = 1;
    `);
    res.json({ latest: r.recordset });
  } catch (e) { next(e); }
});

module.exports = router;
