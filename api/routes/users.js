const express = require('express');
const router = express.Router();
const db = require('../../src/db');
const dohisRepo = require('../../src/dohisRepo');
const { authRequired } = require('../middleware/auth');

/**
 * GET /api/users — biometric users (zk_device_users) joined with DOHIS dohis_user
 * via biometrics_id at the app layer.
 *
 * Search semantics:
 *   ?q=  matches against:
 *     - biometric record's name / user_id / card_number       (MSSQL side)
 *     - DOHIS first/last/username/user_code/biometrics_id     (MySQL side)
 *   Result is the union of biometric IDs found on either side.
 */
router.get('/', authRequired, async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(500, Math.max(1, parseInt(req.query.page_size, 10) || 50));
    const offset = (page - 1) * pageSize;

    const p = await db.connect();
    const r = p.request();

    const where = [];
    let bioIdsFromDohis = null;

    if (req.query.q) {
      const q = req.query.q.trim();
      where.push('(u.name LIKE @q OR u.user_id LIKE @q OR u.card_number LIKE @q)');
      r.input('q', db.sql.NVarChar(128), `%${q}%`);

      // Also search DOHIS to expand the result set
      try {
        const dohisHits = await dohisRepo.searchEmployees({ q, limit: 500 });
        bioIdsFromDohis = dohisHits.employees.map(e => e.biometrics_id).filter(Boolean);
      } catch (_) { bioIdsFromDohis = []; }
    }

    if (req.query.device_sn) {
      where.push('u.device_sn = @sn');
      r.input('sn', db.sql.NVarChar(64), String(req.query.device_sn));
    }

    // Layer in the DOHIS-matched biometric IDs (as OR with the existing q filter)
    let whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    if (bioIdsFromDohis && bioIdsFromDohis.length > 0) {
      const placeholders = bioIdsFromDohis.map((_, i) => `@bid${i}`).join(',');
      bioIdsFromDohis.forEach((id, i) => r.input(`bid${i}`, db.sql.Int, id));
      // Replace the q-AND with q-OR-dohis match
      // Easiest correct form: rebuild WHERE
      const w2 = [];
      if (req.query.q) {
        w2.push(`(u.name LIKE @q OR u.user_id LIKE @q OR u.card_number LIKE @q OR TRY_CAST(u.user_id AS INT) IN (${placeholders}))`);
      } else {
        w2.push(`TRY_CAST(u.user_id AS INT) IN (${placeholders})`);
      }
      if (req.query.device_sn) w2.push('u.device_sn = @sn');
      whereClause = `WHERE ${w2.join(' AND ')}`;
    }

    const countResult = await r.query(`SELECT COUNT(*) AS total FROM dbo.zk_device_users u ${whereClause};`);
    const total = countResult.recordset[0].total;

    r.input('offset', db.sql.Int, offset);
    r.input('limit', db.sql.Int, pageSize);
    const data = await r.query(`
      SELECT u.id, u.device_sn, u.user_id, u.name, u.role, u.card_number, u.last_synced
      FROM dbo.zk_device_users u
      ${whereClause}
      ORDER BY u.name, u.user_id
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;
    `);

    // Enrich each row with DOHIS employee info (where biometrics_id matches user_id)
    const ids = data.recordset.map(u => parseInt(u.user_id, 10)).filter(Number.isFinite);
    let empMap = new Map();
    try { empMap = await dohisRepo.lookupByBiometricIds(ids); } catch (_) {}

    const enriched = data.recordset.map(u => {
      const uidInt = parseInt(u.user_id, 10);
      const emp = Number.isFinite(uidInt) ? empMap.get(uidInt) : null;
      return {
        ...u,
        employee_matched: !!emp,
        employee: emp ? {
          dohis_user_id: emp.user_id,
          full_name: emp.full_name,
          username: emp.username,
          user_code: emp.user_code,
          email_address: emp.email_address,
          account_status: emp.account_status,
        } : null,
      };
    });

    res.json({
      total, page, page_size: pageSize,
      pages: Math.ceil(total / pageSize),
      users: enriched,
    });
  } catch (e) { next(e); }
});

// GET /api/users/export.csv
router.get('/export.csv', authRequired, async (req, res, next) => {
  try {
    const p = await db.connect();
    const data = await p.request().query(`
      SELECT device_sn, user_id, name, role, card_number, last_synced
      FROM dbo.zk_device_users
      ORDER BY name;
    `);

    // Enrich
    const ids = data.recordset.map(u => parseInt(u.user_id, 10)).filter(Number.isFinite);
    let empMap = new Map();
    try { empMap = await dohisRepo.lookupByBiometricIds(ids); } catch (_) {}

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="zk_users_${Date.now()}.csv"`);
    res.write('DEVICE_SN,USER_ID,DEVICE_NAME,DOHIS_FULL_NAME,DOHIS_USERNAME,USER_CODE,ROLE,CARD_NUMBER,LAST_SYNCED\n');

    const esc = (v) => {
      if (v === null || v === undefined) return '';
      const s = String(v);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    for (const row of data.recordset) {
      const emp = empMap.get(parseInt(row.user_id, 10));
      res.write([
        esc(row.device_sn),
        esc(row.user_id),
        esc(row.name),
        esc(emp?.full_name),
        esc(emp?.username),
        esc(emp?.user_code),
        row.role ?? '',
        esc(row.card_number),
        row.last_synced?.toISOString?.() || '',
      ].join(',') + '\n');
    }
    res.end();
  } catch (e) { next(e); }
});

// GET /api/users/by-id/:user_id
router.get('/by-id/:user_id', authRequired, async (req, res, next) => {
  try {
    const p = await db.connect();
    const r = await p.request()
      .input('uid', db.sql.NVarChar(32), req.params.user_id)
      .query(`
        SELECT device_sn, user_id, name, role, card_number, last_synced
        FROM dbo.zk_device_users
        WHERE user_id = @uid;
      `);

    let employee = null;
    const uidInt = parseInt(req.params.user_id, 10);
    if (Number.isFinite(uidInt)) {
      try { employee = await dohisRepo.findByBiometricId(uidInt); } catch (_) {}
    }

    res.json({ devices: r.recordset, employee });
  } catch (e) { next(e); }
});

module.exports = router;
