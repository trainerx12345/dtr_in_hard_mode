const express = require('express');
const router = express.Router();
const db = require('../../src/db');
const dohisRepo = require('../../src/dohisRepo');
const { authRequired } = require('../middleware/auth');

/**
 * Build the WHERE clause for CHECKINOUT queries.
 *
 * Name filtering is now app-layer: when the user types a name we first hit
 * DOHIS to resolve matching biometrics_ids, then constrain CHECKINOUT to
 * those USERIDs. Two queries instead of a cross-DB join.
 */
async function buildFilters(q, requestObj) {
  const where = [];
  const params = {};

  if (q.user_id) {
    const uid = parseInt(q.user_id, 10);
    if (Number.isFinite(uid)) {
      where.push('c.USERID = @user_id');
      requestObj.input('user_id', db.sql.Int, uid);
    }
  }
  if (q.sn) {
    where.push('c.sn = @sn');
    requestObj.input('sn', db.sql.VarChar(20), String(q.sn).slice(0, 20));
  }
  if (q.sensor_id) {
    where.push('c.SENSORID = @sensor_id');
    requestObj.input('sensor_id', db.sql.VarChar(5), String(q.sensor_id).slice(0, 5));
  }
  if (q.from) {
    const d = new Date(q.from);
    if (!isNaN(d.getTime())) {
      where.push('c.CHECKTIME >= @from');
      requestObj.input('from', db.sql.DateTime, d);
    }
  }
  if (q.to) {
    const d = new Date(q.to);
    if (!isNaN(d.getTime())) {
      where.push('c.CHECKTIME < @to');
      requestObj.input('to', db.sql.DateTime, d);
    }
  }
  if (q.checktype) {
    where.push('c.CHECKTYPE = @checktype');
    requestObj.input('checktype', db.sql.VarChar(1), String(q.checktype).slice(0, 1));
  }

  // Name search: resolve DOHIS → biometric_ids, then constrain CHECKINOUT
  if (q.name && q.name.trim()) {
    try {
      const { employees } = await dohisRepo.searchEmployees({ q: q.name.trim(), limit: 500 });
      const ids = employees.map(e => e.biometrics_id).filter(Boolean);
      if (ids.length === 0) {
        // No matching employee → guarantee empty result set
        where.push('1 = 0');
      } else {
        // Build IN clause with safe parameterized values
        const placeholders = ids.map((_, i) => `@nbid${i}`).join(',');
        ids.forEach((id, i) => requestObj.input(`nbid${i}`, db.sql.Int, id));
        where.push(`c.USERID IN (${placeholders})`);
      }
    } catch (e) {
      // If DOHIS is unreachable, fall through with no name filter — clearly log it
      requestObj.parent?.()?._?.warn?.('Name filter ignored — DOHIS lookup failed: ' + e.message);
    }
  }

  return where.length ? 'WHERE ' + where.join(' AND ') : '';
}

/**
 * Enrich a page of CHECKINOUT rows with employee names from DOHIS.
 * Falls back to '—' when no match — flagged with employee_matched=false
 * so the UI can highlight unmatched biometric IDs.
 */
async function enrich(rows) {
  if (rows.length === 0) return rows;
  const ids = rows.map(r => r.user_id);
  let map = new Map();
  try {
    map = await dohisRepo.lookupByBiometricIds(ids);
  } catch (e) {
    // DOHIS down — return rows as-is, mark unmatched
  }
  return rows.map(r => {
    const emp = map.get(r.user_id);
    return {
      ...r,
      employee_matched: !!emp,
      user_name:    emp?.full_name || null,
      user_code:    emp?.user_code || null,
      dohis_user_id: emp?.user_id || null,
    };
  });
}

// GET /api/logs — paginated CHECKINOUT with DOHIS enrichment
router.get('/', authRequired, async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(500, Math.max(1, parseInt(req.query.page_size, 10) || 50));
    const offset = (page - 1) * pageSize;

    const p = await db.connect();
    const r = p.request();
    const whereClause = await buildFilters(req.query, r);

    // Total count
    const countResult = await r.query(`SELECT COUNT(*) AS total FROM dbo.CHECKINOUT c ${whereClause};`);
    const total = countResult.recordset[0].total;

    r.input('offset', db.sql.Int, offset);
    r.input('limit', db.sql.Int, pageSize);
    const data = await r.query(`
      SELECT c.USERID     AS user_id,
             c.CHECKTIME  AS check_time,
             c.CHECKTYPE  AS check_type,
             c.VERIFYCODE AS verify_code,
             c.SENSORID   AS sensor_id,
             c.sn         AS device_sn,
             c.created_at
      FROM dbo.CHECKINOUT c
      ${whereClause}
      ORDER BY c.CHECKTIME DESC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;
    `);

    const enriched = await enrich(data.recordset);

    res.json({
      total,
      page,
      page_size: pageSize,
      pages: Math.ceil(total / pageSize),
      logs: enriched,
    });
  } catch (e) { next(e); }
});

// GET /api/logs/export.csv — capped at 50k rows
router.get('/export.csv', authRequired, async (req, res, next) => {
  try {
    const p = await db.connect();
    const r = p.request();
    const whereClause = await buildFilters(req.query, r);

    const data = await r.query(`
      SELECT TOP 50000
             c.USERID, c.CHECKTIME, c.CHECKTYPE, c.VERIFYCODE,
             c.SENSORID, c.sn, c.created_at
      FROM dbo.CHECKINOUT c
      ${whereClause}
      ORDER BY c.CHECKTIME DESC;
    `);

    // Enrich in chunks to avoid huge IN clauses
    const rows = data.recordset;
    const CHUNK = 1000;
    const empMap = new Map();
    for (let i = 0; i < rows.length; i += CHUNK) {
      const chunk = rows.slice(i, i + CHUNK).map(x => x.USERID);
      try {
        const partial = await dohisRepo.lookupByBiometricIds(chunk);
        for (const [k, v] of partial) empMap.set(k, v);
      } catch (_) {}
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="checkinout_${Date.now()}.csv"`);
    res.write('USERID,FULL_NAME,USER_CODE,CHECKTIME,CHECKTYPE,VERIFYCODE,SENSORID,SN,CREATED_AT\n');

    const esc = (v) => {
      if (v === null || v === undefined) return '';
      const s = String(v);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    for (const row of rows) {
      const emp = empMap.get(row.USERID);
      res.write([
        row.USERID,
        esc(emp?.full_name),
        esc(emp?.user_code),
        row.CHECKTIME?.toISOString?.() || row.CHECKTIME,
        esc(row.CHECKTYPE),
        row.VERIFYCODE ?? '',
        esc(row.SENSORID),
        esc(row.sn),
        row.created_at?.toISOString?.() || '',
      ].join(',') + '\n');
    }
    res.end();
  } catch (e) { next(e); }
});

router.get('/summary', authRequired, async (req, res, next) => {
  try {
    const p = await db.connect();
    const r = await p.request().query(`
      SELECT
        (SELECT COUNT(*) FROM dbo.CHECKINOUT) AS total_punches,
        (SELECT COUNT(*) FROM dbo.CHECKINOUT WHERE CHECKTIME >= CAST(GETDATE() AS DATE)) AS today_punches,
        (SELECT COUNT(DISTINCT USERID) FROM dbo.CHECKINOUT) AS distinct_users,
        (SELECT COUNT(DISTINCT sn) FROM dbo.CHECKINOUT) AS distinct_devices;
    `);
    res.json(r.recordset[0]);
  } catch (e) { next(e); }
});

module.exports = router;
