const express = require('express');
const router = express.Router();
const db = require('../../src/db');
const { authRequired, adminRequired } = require('../middleware/auth');

router.get('/', authRequired, async (req, res, next) => {
  try {
    const p = await db.connect();
    const r = await p.request().query('SELECT [key], [value], updated_at FROM dbo.zk_app_settings;');
    const settings = {};
    for (const row of r.recordset) settings[row.key] = row.value;
    res.json({ settings });
  } catch (e) { next(e); }
});

router.put('/', adminRequired, async (req, res, next) => {
  try {
    const updates = req.body || {};
    const allowed = ['sync_cron', 'sync_time_enabled', 'clear_logs_after_sync', 'checktype_mapping'];
    const p = await db.connect();
    for (const k of Object.keys(updates)) {
      if (!allowed.includes(k)) continue;
      await p.request()
        .input('k', db.sql.NVarChar(64), k)
        .input('v', db.sql.NVarChar(db.sql.MAX), String(updates[k]))
        .query(`
          MERGE dbo.zk_app_settings AS tgt
          USING (SELECT @k AS k, @v AS v) AS src
          ON tgt.[key] = src.k
          WHEN MATCHED THEN UPDATE SET [value] = src.v, updated_at = GETDATE()
          WHEN NOT MATCHED THEN INSERT ([key], [value]) VALUES (src.k, src.v);
        `);
    }
    res.json({ ok: true, message: 'Saved. Some changes (sync_cron) require restarting the sync engine.' });
  } catch (e) { next(e); }
});

module.exports = router;
