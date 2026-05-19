const express = require('express');
const router = express.Router();
const db = require('../../src/db');
const dohisDb = require('../../src/dohisDb');
const dohisRepo = require('../../src/dohisRepo');
const { authRequired } = require('../middleware/auth');

// GET /api/employees?q=&page=
router.get('/', authRequired, async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(200, Math.max(1, parseInt(req.query.page_size, 10) || 25));
    const offset = (page - 1) * pageSize;
    const result = await dohisRepo.searchEmployees({ q: req.query.q, limit: pageSize, offset });
    res.json({
      total: result.total,
      page, page_size: pageSize,
      pages: Math.ceil(result.total / pageSize),
      employees: result.employees,
    });
  } catch (e) { next(e); }
});

// GET /api/employees/:id   (DOHIS user_id)
router.get('/:id', authRequired, async (req, res, next) => {
  try {
    const emp = await dohisRepo.findById(req.params.id);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    res.json({ employee: emp });
  } catch (e) { next(e); }
});

// GET /api/employees/by-biometric/:bid
router.get('/by-biometric/:bid', authRequired, async (req, res, next) => {
  try {
    const emp = await dohisRepo.findByBiometricId(req.params.bid);
    if (!emp) return res.status(404).json({ error: 'No employee linked to that biometric ID' });
    res.json({ employee: emp });
  } catch (e) { next(e); }
});

/**
 * GET /api/employees/integrity/unmatched
 *
 * Find biometric USERIDs that appear in CHECKINOUT but have NO matching
 * dohis_user.biometrics_id. Useful for HR cleanup.
 */
router.get('/integrity/unmatched', authRequired, async (req, res, next) => {
  try {
    const p = await db.connect();
    // Get distinct biometric IDs from recent CHECKINOUT (last 60 days for cost)
    const r = await p.request().query(`
      SELECT USERID, MAX(CHECKTIME) AS last_seen, COUNT(*) AS punch_count
      FROM dbo.CHECKINOUT
      WHERE CHECKTIME >= DATEADD(DAY, -60, GETDATE())
      GROUP BY USERID
      ORDER BY MAX(CHECKTIME) DESC;
    `);
    const ids = r.recordset.map(x => x.USERID);
    const found = await dohisRepo.lookupByBiometricIds(ids);

    const unmatched = r.recordset
      .filter(x => !found.has(x.USERID))
      .map(x => ({
        biometric_id: x.USERID,
        punch_count: x.punch_count,
        last_seen: x.last_seen,
      }));

    res.json({
      checked: ids.length,
      matched: found.size,
      unmatched_count: unmatched.length,
      unmatched,
    });
  } catch (e) { next(e); }
});

/**
 * GET /api/employees/integrity/orphans
 *
 * Find dohis_user rows whose biometrics_id has NEVER appeared in CHECKINOUT.
 * Either the device user never enrolled, or the biometrics_id is wrong.
 */
router.get('/integrity/orphans', authRequired, async (req, res, next) => {
  try {
    const orphans = await dohisDb.query(`
      SELECT user_id, biometrics_id, user_code, username,
             CONCAT_WS(' ', first_name, last_name) AS full_name,
             account_status
      FROM dohis_user
      WHERE deleted_at IS NULL
        AND account_status = 'Active'
        AND biometrics_id IS NOT NULL
      ORDER BY last_name, first_name
    `);

    // Check which biometrics_ids have any CHECKINOUT rows
    if (orphans.length === 0) return res.json({ orphans: [] });

    const p = await db.connect();
    const reqst = p.request();
    const placeholders = orphans.map((o, i) => {
      const k = `b${i}`;
      reqst.input(k, db.sql.Int, o.biometrics_id);
      return `@${k}`;
    }).join(',');
    const seenResult = await reqst.query(`
      SELECT DISTINCT USERID FROM dbo.CHECKINOUT WHERE USERID IN (${placeholders});
    `);
    const seenSet = new Set(seenResult.recordset.map(x => x.USERID));

    const unenrolled = orphans.filter(o => !seenSet.has(o.biometrics_id));

    res.json({
      total_active_with_biometric: orphans.length,
      ever_punched: seenSet.size,
      never_punched_count: unenrolled.length,
      orphans: unenrolled,
    });
  } catch (e) { next(e); }
});

module.exports = router;
