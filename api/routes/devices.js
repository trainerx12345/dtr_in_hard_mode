const express = require('express');
const router = express.Router();
const db = require('../../src/db');
const deviceStore = require('../../src/deviceStore');
const { authRequired, adminRequired } = require('../middleware/auth');

// GET /api/devices
router.get('/', authRequired, async (req, res, next) => {
  try {
    const devices = await deviceStore.load(true);
    res.json({ devices });
  } catch (e) { next(e); }
});

// GET /api/devices/:id
router.get('/:id', authRequired, async (req, res, next) => {
  try {
    const d = await deviceStore.getById(req.params.id);
    if (!d) return res.status(404).json({ error: 'Device not found' });
    res.json({ device: d });
  } catch (e) { next(e); }
});

// POST /api/devices (admin)
router.post('/', adminRequired, async (req, res, next) => {
  try {
    const { name, ip, port, inport, machine_no, serial_hint, enabled } = req.body;
    if (!name || !ip || !inport) {
      return res.status(400).json({ error: 'name, ip, inport are required' });
    }
    const p = await db.connect();
    const r = await p.request()
      .input('name', db.sql.NVarChar(64), name)
      .input('ip', db.sql.NVarChar(45), ip)
      .input('port', db.sql.Int, port || 4370)
      .input('inport', db.sql.Int, inport)
      .input('mn', db.sql.Int, machine_no ?? null)
      .input('sh', db.sql.NVarChar(64), serial_hint || null)
      .input('en', db.sql.Bit, enabled === false ? 0 : 1)
      .query(`
        INSERT INTO dbo.zk_devices (name, ip, port, inport, machine_no, serial_hint, enabled)
        OUTPUT inserted.*
        VALUES (@name, @ip, @port, @inport, @mn, @sh, @en);
      `);
    deviceStore.invalidate();
    res.json({ device: r.recordset[0] });
  } catch (e) {
    if (e.number === 2627 || e.number === 2601) {
      return res.status(409).json({ error: 'Device name already exists' });
    }
    next(e);
  }
});

// PATCH /api/devices/:id (admin)
router.patch('/:id', adminRequired, async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const fields = ['name', 'ip', 'port', 'inport', 'machine_no', 'serial_hint', 'enabled'];
    const sets = [];
    const r = (await db.connect()).request().input('id', db.sql.Int, id);
    for (const f of fields) {
      if (req.body[f] === undefined) continue;
      const types = {
        name: db.sql.NVarChar(64),
        ip: db.sql.NVarChar(45),
        port: db.sql.Int,
        inport: db.sql.Int,
        machine_no: db.sql.Int,
        serial_hint: db.sql.NVarChar(64),
        enabled: db.sql.Bit,
      };
      const paramName = f.replace(/_/g, '');
      r.input(paramName, types[f], f === 'enabled' ? (req.body[f] ? 1 : 0) : req.body[f]);
      sets.push(`${f} = @${paramName}`);
    }
    if (sets.length === 0) return res.json({ ok: true, message: 'nothing to update' });
    sets.push('updated_at = GETDATE()');
    await r.query(`UPDATE dbo.zk_devices SET ${sets.join(', ')} WHERE id = @id;`);
    deviceStore.invalidate();
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// DELETE /api/devices/:id (admin)
router.delete('/:id', adminRequired, async (req, res, next) => {
  try {
    const p = await db.connect();
    await p.request()
      .input('id', db.sql.Int, parseInt(req.params.id, 10))
      .query('DELETE FROM dbo.zk_devices WHERE id = @id;');
    deviceStore.invalidate();
    res.json({ ok: true });
  } catch (e) { next(e); }
});

module.exports = router;
