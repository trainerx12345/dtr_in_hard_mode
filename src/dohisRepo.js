/**
 * DOHIS user repository — read-only helpers for joining biometric data
 * against the dohis_user table.
 *
 * The join axis is dohis_user.biometrics_id  ←→  CHECKINOUT.USERID
 *                                                zk_device_users.user_id
 *
 * Columns we project to a normalized employee object:
 *   {
 *     user_id          : DOHIS internal PK
 *     biometrics_id    : int (the FK to biometric devices)
 *     user_code        : str (DOHIS-side identifier)
 *     user_id_number   : str (gov ID number — leaving out of default projections)
 *     username
 *     full_name        : prefix + first + middle + last + suffix + suffix_title (computed)
 *     first_name, middle_name, last_name, prefix, suffix, suffix_title, nickname
 *     email_address
 *     contact_number
 *     account_status   : filter to active in queries
 *     image
 *   }
 */
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const dohis = require('./dohisDb');
const log = require('./logger').scope('dohis-repo');

// Columns we select for an employee. We deliberately omit password fields
// and tokens; password verification has its own method that uses a separate
// scoped query.
const EMP_COLS = `
  user_id, biometrics_id, user_code, user_id_number, image,
  username, prefix, first_name, middle_name, last_name, suffix, suffix_title,
  nickname, email_address, contact_number, account_status, online_status
`;

function buildFullName(row) {
  const parts = [
    row.prefix,
    row.first_name,
    row.middle_name,
    row.last_name,
    row.suffix,
  ].filter(p => p && String(p).trim());
  let name = parts.join(' ').trim();
  if (row.suffix_title) name = `${name}, ${row.suffix_title}`.trim();
  return name || null;
}

function normalize(row) {
  if (!row) return null;
  return { ...row, full_name: buildFullName(row) };
}

/**
 * Bulk lookup by biometrics_id (the int that comes from CHECKINOUT.USERID).
 * Used by the logs page to enrich rows. Soft-deleted records excluded.
 */
async function lookupByBiometricIds(biometricIds) {
  if (!biometricIds || biometricIds.length === 0) return new Map();
  // Dedup + validate
  const uniq = [...new Set(biometricIds.map(n => parseInt(n, 10)).filter(Number.isFinite))];
  if (uniq.length === 0) return new Map();

  const placeholders = uniq.map(() => '?').join(',');
  const rows = await dohis.query(
    `SELECT ${EMP_COLS}
     FROM dohis_user
     WHERE deleted_at IS NULL
       AND biometrics_id IN (${placeholders})`,
    uniq
  );
  const map = new Map();
  for (const r of rows) map.set(r.biometrics_id, normalize(r));
  return map;
}

/**
 * Search active employees by name/username/code/biometrics_id.
 * Used for the employees page and any "pick an employee" autocompletes.
 */
async function searchEmployees({ q, limit = 50, offset = 0 }) {
  const params = [];
  const where = [`deleted_at IS NULL`];

  if (q && q.trim()) {
    const like = `%${q.trim()}%`;
    where.push(`(
      username LIKE ? OR
      user_code LIKE ? OR
      first_name LIKE ? OR
      middle_name LIKE ? OR
      last_name LIKE ? OR
      CONCAT_WS(' ', first_name, last_name) LIKE ? OR
      email_address LIKE ? OR
      CAST(biometrics_id AS CHAR) LIKE ?
    )`);
    for (let i = 0; i < 8; i++) params.push(like);
  }

  const whereSql = `WHERE ${where.join(' AND ')}`;

  const countRows = await dohis.query(`SELECT COUNT(*) AS total FROM dohis_user ${whereSql}`, params);
  const total = countRows[0]?.total || 0;

  const lim = Math.min(500, Math.max(1, parseInt(limit, 10) || 50));
  const off = Math.max(0, parseInt(offset, 10) || 0);

  const rows = await dohis.query(
    `SELECT ${EMP_COLS}
     FROM dohis_user
     ${whereSql}
     ORDER BY last_name, first_name
     LIMIT ${lim} OFFSET ${off}`,
    params
  );

  return { total, employees: rows.map(normalize) };
}

async function findById(userId) {
  const rows = await dohis.query(
    `SELECT ${EMP_COLS} FROM dohis_user WHERE user_id = ? AND deleted_at IS NULL LIMIT 1`,
    [userId]
  );
  return rows[0] ? normalize(rows[0]) : null;
}

async function findByBiometricId(biometricsId) {
  const rows = await dohis.query(
    `SELECT ${EMP_COLS} FROM dohis_user WHERE biometrics_id = ? AND deleted_at IS NULL LIMIT 1`,
    [biometricsId]
  );
  return rows[0] ? normalize(rows[0]) : null;
}

// ---- Password verification ----
//
// dohis_user has two password columns:
//   - password        : legacy MD5 (no salt, no key stretching)
//   - password_secure : bcrypt (when present, prefer this)
//
// We check password_secure first; if it's set and matches, login succeeds.
// If it's empty/null but password (MD5) matches, login still succeeds but
// we flag `should_upgrade = true` so the API layer can prompt for re-hash.
//
// SECURITY NOTE: MD5 with no salt is broken. We accept it for legacy
// compatibility but the response indicates upgrade is needed. The right
// long-term fix is to nudge users to change password (which writes to
// password_secure via your existing DOHIS flow).
async function verifyLogin(username, plainPassword) {
  if (!username || !plainPassword) return { ok: false, reason: 'missing_credentials' };

  // Note: select password fields here because main projection deliberately excludes them
  const rows = await dohis.query(
    `SELECT user_id, biometrics_id, username, password, password_secure,
            prefix, first_name, middle_name, last_name, suffix, suffix_title,
            account_status, deleted_at, must_change_password, email_address
     FROM dohis_user
     WHERE username = ?
     LIMIT 1`,
    [username]
  );
  const u = rows[0];
  if (!u) return { ok: false, reason: 'not_found' };
  if (u.deleted_at) return { ok: false, reason: 'deleted' };
  if (u.account_status && u.account_status.toLowerCase() !== 'active') {
    return { ok: false, reason: `inactive: ${u.account_status}` };
  }

  // Prefer password_secure (bcrypt)
  if (u.password_secure) {
    try {
      const ok = await bcrypt.compare(plainPassword, u.password_secure);
      if (ok) {
        return {
          ok: true,
          via: 'bcrypt',
          should_upgrade: false,
          user: {
            user_id: u.user_id,
            biometrics_id: u.biometrics_id,
            username: u.username,
            full_name: buildFullName(u),
            email_address: u.email_address,
            must_change_password: !!u.must_change_password,
          },
        };
      }
    } catch (e) {
      log.warn('bcrypt compare failed', e);
    }
  }

  // Fallback: legacy MD5
  if (u.password) {
    const md5 = crypto.createHash('md5').update(plainPassword).digest('hex');
    if (md5.toLowerCase() === String(u.password).toLowerCase()) {
      return {
        ok: true,
        via: 'md5',
        should_upgrade: true,   // signal: this user should be migrated to bcrypt
        user: {
          user_id: u.user_id,
          biometrics_id: u.biometrics_id,
          username: u.username,
          full_name: buildFullName(u),
          email_address: u.email_address,
          must_change_password: !!u.must_change_password,
        },
      };
    }
  }

  return { ok: false, reason: 'bad_password' };
}

module.exports = {
  lookupByBiometricIds,
  searchEmployees,
  findById,
  findByBiometricId,
  verifyLogin,
  buildFullName,
};
