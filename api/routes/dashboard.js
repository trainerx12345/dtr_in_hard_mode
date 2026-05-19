const express = require('express');
const router = express.Router();
const db = require('../../src/db');
const dohisDb = require('../../src/dohisDb');
const deviceStore = require('../../src/deviceStore');
const { authRequired } = require('../middleware/auth');

router.get('/', authRequired, async (req, res, next) => {
  try {
    const devices = await deviceStore.load(true);
    const p = await db.connect();

    const summary = await p.request().query(`
      SELECT
        (SELECT COUNT(*) FROM dbo.CHECKINOUT) AS total_punches,
        (SELECT COUNT(*) FROM dbo.CHECKINOUT WHERE CHECKTIME >= CAST(GETDATE() AS DATE)) AS today_punches,
        (SELECT COUNT(*) FROM dbo.CHECKINOUT WHERE CHECKTIME >= DATEADD(HOUR, -1, GETDATE())) AS last_hour_punches,
        (SELECT COUNT(DISTINCT USERID) FROM dbo.CHECKINOUT) AS distinct_users,
        (SELECT COUNT(*) FROM dbo.zk_sync_runs WHERE success = 0 AND finished_at >= DATEADD(DAY, -1, GETDATE())) AS recent_failures;
    `);

    // DOHIS active employee count (parallel query, separate DB)
    let dohisEmployees = null;
    try {
      const rows = await dohisDb.query(`
        SELECT
          COUNT(*) AS total_active,
          SUM(CASE WHEN biometrics_id IS NOT NULL THEN 1 ELSE 0 END) AS with_biometric
        FROM dohis_user
        WHERE deleted_at IS NULL AND account_status = 'Active'
      `);
      dohisEmployees = rows[0];
    } catch (e) {
      // DOHIS DB unreachable — leave null, UI shows '—'
    }

    const latestPerDevice = await p.request().query(`
      WITH ranked AS (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY device_name ORDER BY finished_at DESC) rn
        FROM dbo.zk_sync_runs
      )
      SELECT device_name, action, finished_at, success, logs_inserted, error_message
      FROM ranked WHERE rn = 1;
    `);

    const todayCounts = await p.request().query(`
      SELECT sn, COUNT(*) AS today_punches
      FROM dbo.CHECKINOUT
      WHERE CHECKTIME >= CAST(GETDATE() AS DATE)
      GROUP BY sn;
    `);
    const todayMap = {};
    for (const r of todayCounts.recordset) todayMap[r.sn] = r.today_punches;

    const hourly = await p.request().query(`
      SELECT DATEPART(HOUR, CHECKTIME) AS hour,
             COUNT(*) AS punches
      FROM dbo.CHECKINOUT
      WHERE CHECKTIME >= DATEADD(HOUR, -24, GETDATE())
      GROUP BY DATEPART(HOUR, CHECKTIME)
      ORDER BY hour;
    `);

    const latestMap = {};
    for (const r of latestPerDevice.recordset) latestMap[r.device_name] = r;
    const decorated = devices.map(d => ({
      ...d,
      latest_run: latestMap[d.name] || null,
      today_punches: d.last_serial ? (todayMap[d.last_serial] || 0) : 0,
    }));

    res.json({
      summary: {
        ...summary.recordset[0],
        dohis_active_employees: dohisEmployees?.total_active ?? null,
        dohis_with_biometric: dohisEmployees?.with_biometric ?? null,
      },
      devices: decorated,
      hourly: hourly.recordset,
    });
  } catch (e) { next(e); }
});

module.exports = router;
