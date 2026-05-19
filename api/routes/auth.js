const express = require('express');
const bcrypt = require('bcrypt');
const router = express.Router();

const db = require('../../src/db');
const dohisRepo = require('../../src/dohisRepo');
const { sign, authRequired, adminRequired } = require('../middleware/auth');

// POST /api/auth/bootstrap — create the first admin user.
// Only works while zk_app_users table is empty (security guard).
router.post('/bootstrap', async (req, res, next) => {
  try {
    const { username, password, full_name } = req.body;
    if (!username || !password || password.length < 8) {
      return res.status(400).json({ error: 'username and password (min 8 chars) required' });
    }

    const p = await db.connect();
    const existing = await p.request().query('SELECT COUNT(*) AS c FROM dbo.zk_app_users');
    if (existing.recordset[0].c > 0) {
      return res.status(403).json({ error: 'Bootstrap unavailable — users already exist' });
    }

    const hash = await bcrypt.hash(password, 10);
    await p.request()
      .input('u', db.sql.NVarChar(64), username)
      .input('h', db.sql.NVarChar(255), hash)
      .input('n', db.sql.NVarChar(128), full_name || username)
      .query(`
        INSERT INTO dbo.zk_app_users (username, password_hash, full_name, role)
        VALUES (@u, @h, @n, 'admin');
      `);
    res.json({ ok: true, message: 'Admin created — log in normally now.' });
  } catch (e) { next(e); }
});

// POST /api/auth/login
//
// Tries zk_app_users (bcrypt, app-managed admins) first.
// Falls back to DOHIS dohis_user (bcrypt-or-MD5, regular employees).
// DOHIS users get role='user'; only zk_app_users entries can be admin.
router.post('/login', async (req, res, next) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'username and password required' });

    // --- 1. Try zk_app_users (local app admins) ---
    const p = await db.connect();
    const result = await p.request()
      .input('u', db.sql.NVarChar(64), username)
      .query(`
        SELECT TOP 1 id, username, password_hash, full_name, role, enabled
        FROM dbo.zk_app_users
        WHERE username = @u;
      `);
    const appUser = result.recordset[0];
    if (appUser && appUser.enabled) {
      const ok = await bcrypt.compare(password, appUser.password_hash);
      if (ok) {
        await p.request().input('id', db.sql.Int, appUser.id).query(`
          UPDATE dbo.zk_app_users SET last_login = GETDATE() WHERE id = @id;
        `);
        const token = sign({
          sub: appUser.id,
          source: 'app',
          username: appUser.username,
          role: appUser.role,
          name: appUser.full_name,
        });
        return res.json({
          token,
          user: {
            id: appUser.id,
            username: appUser.username,
            full_name: appUser.full_name,
            role: appUser.role,
            source: 'app',
          },
        });
      }
    }

    // --- 2. Fall back to DOHIS dohis_user ---
    try {
      const r = await dohisRepo.verifyLogin(username, password);
      if (r.ok) {
        const token = sign({
          sub: r.user.user_id,
          source: 'dohis',
          username: r.user.username,
          role: 'user',
          name: r.user.full_name,
          biometrics_id: r.user.biometrics_id,
        });
        return res.json({
          token,
          user: {
            id: r.user.user_id,
            username: r.user.username,
            full_name: r.user.full_name,
            role: 'user',
            source: 'dohis',
            biometrics_id: r.user.biometrics_id,
            via: r.via,
            should_upgrade_password: !!r.should_upgrade,
            must_change_password: !!r.user.must_change_password,
          },
        });
      }
    } catch (e) {
      // DOHIS DB error — log it but don't reveal in API response
      console.error('[auth] DOHIS verifyLogin error:', e.message);
    }

    // --- 3. Both paths failed ---
    return res.status(401).json({ error: 'Invalid credentials' });
  } catch (e) { next(e); }
});

// GET /api/auth/me
router.get('/me', authRequired, (req, res) => {
  res.json({ user: req.user });
});

// POST /api/auth/change-password
router.post('/change-password', authRequired, async (req, res, next) => {
  try {
    const { current_password, new_password } = req.body;
    if (!new_password || new_password.length < 8) {
      return res.status(400).json({ error: 'new_password (min 8 chars) required' });
    }
    const p = await db.connect();
    const r = await p.request()
      .input('id', db.sql.Int, req.user.sub)
      .query('SELECT password_hash FROM dbo.zk_app_users WHERE id = @id;');
    const hash = r.recordset[0]?.password_hash;
    if (!hash) return res.status(404).json({ error: 'User not found' });

    const ok = await bcrypt.compare(current_password || '', hash);
    if (!ok) return res.status(401).json({ error: 'Current password incorrect' });

    const newHash = await bcrypt.hash(new_password, 10);
    await p.request()
      .input('id', db.sql.Int, req.user.sub)
      .input('h', db.sql.NVarChar(255), newHash)
      .query('UPDATE dbo.zk_app_users SET password_hash = @h WHERE id = @id;');
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// --- App users management (admin only) ---
router.get('/users', adminRequired, async (req, res, next) => {
  try {
    const p = await db.connect();
    const r = await p.request().query(`
      SELECT id, username, full_name, role, enabled, last_login, created_at
      FROM dbo.zk_app_users ORDER BY username;
    `);
    res.json({ users: r.recordset });
  } catch (e) { next(e); }
});

router.post('/users', adminRequired, async (req, res, next) => {
  try {
    const { username, password, full_name, role } = req.body;
    if (!username || !password || password.length < 8) {
      return res.status(400).json({ error: 'username and password (min 8 chars) required' });
    }
    if (role && !['admin', 'user'].includes(role)) {
      return res.status(400).json({ error: "role must be 'admin' or 'user'" });
    }
    const hash = await bcrypt.hash(password, 10);
    const p = await db.connect();
    const r = await p.request()
      .input('u', db.sql.NVarChar(64), username)
      .input('h', db.sql.NVarChar(255), hash)
      .input('n', db.sql.NVarChar(128), full_name || username)
      .input('r', db.sql.NVarChar(16), role || 'user')
      .query(`
        INSERT INTO dbo.zk_app_users (username, password_hash, full_name, role)
        OUTPUT inserted.id, inserted.username, inserted.full_name, inserted.role
        VALUES (@u, @h, @n, @r);
      `);
    res.json({ user: r.recordset[0] });
  } catch (e) {
    if (e.number === 2627 || e.number === 2601) {
      return res.status(409).json({ error: 'Username already exists' });
    }
    next(e);
  }
});

router.patch('/users/:id', adminRequired, async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { full_name, role, enabled, new_password } = req.body;
    const p = await db.connect();
    const updates = [];
    const reqst = p.request().input('id', db.sql.Int, id);
    if (full_name !== undefined) { updates.push('full_name = @n'); reqst.input('n', db.sql.NVarChar(128), full_name); }
    if (role !== undefined) {
      if (!['admin', 'user'].includes(role)) return res.status(400).json({ error: "bad role" });
      updates.push('role = @r'); reqst.input('r', db.sql.NVarChar(16), role);
    }
    if (enabled !== undefined) { updates.push('enabled = @e'); reqst.input('e', db.sql.Bit, enabled ? 1 : 0); }
    if (new_password) {
      if (new_password.length < 8) return res.status(400).json({ error: 'new_password min 8 chars' });
      const h = await bcrypt.hash(new_password, 10);
      updates.push('password_hash = @h'); reqst.input('h', db.sql.NVarChar(255), h);
    }
    if (updates.length === 0) return res.json({ ok: true, message: 'nothing to update' });
    await reqst.query(`UPDATE dbo.zk_app_users SET ${updates.join(', ')} WHERE id = @id;`);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

module.exports = router;
