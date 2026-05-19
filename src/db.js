const sql = require('mssql');
const log = require('./logger').scope('db');

let pool = null;

function buildConfig() {
  const cfg = {
    server: process.env.DB_HOST || '192.168.224.75',
    database: process.env.DB_NAME || 'ZKBIO',
    user: process.env.DB_USER || 'zk_sync',
    password: process.env.DB_PASSWORD,
    options: {
      trustServerCertificate: (process.env.DB_TRUST_CERT || 'true') === 'true',
      encrypt: (process.env.DB_ENCRYPT || 'false') === 'true',
      enableArithAbort: true,
    },
    pool: { max: 5, min: 0, idleTimeoutMillis: 30000 },
    requestTimeout: 60000,
  };

  // Named instance vs static port:
  //   - DB_PORT set    -> use that port directly (more reliable; bypasses SQL Browser)
  //   - DB_INSTANCE only -> use instanceName (requires SQL Browser on UDP/1434)
  if (process.env.DB_PORT) {
    cfg.port = parseInt(process.env.DB_PORT, 10);
  } else if (process.env.DB_INSTANCE) {
    cfg.options.instanceName = process.env.DB_INSTANCE;
  }

  if (!cfg.password) {
    throw new Error('DB_PASSWORD is not set. Copy .env.example to .env and fill it in.');
  }
  return cfg;
}

async function connect() {
  if (pool && pool.connected) return pool;
  const cfg = buildConfig();
  log.info(`Connecting to ${cfg.server}${cfg.port ? ':' + cfg.port : ''}${cfg.options.instanceName ? '\\' + cfg.options.instanceName : ''} db=${cfg.database}`);
  pool = await new sql.ConnectionPool(cfg).connect();
  pool.on('error', (err) => log.error('Pool error', err));
  return pool;
}

async function close() {
  if (pool) { await pool.close(); pool = null; }
}

// ============================================================
// CHECKTYPE mapping (device state -> ZKBIO single-char CHECKTYPE)
// ============================================================
function mapCheckType(state) {
  if (state === null || state === undefined) return null;
  const mode = (process.env.CHECKTYPE_MAPPING || 'io').toLowerCase();
  if (mode === 'raw') return String(state).slice(0, 1);
  // 'io' mode: typical ZKTeco/ZKBIO convention
  //   0 = check-in    -> I
  //   1 = check-out   -> O
  //   2 = break-out   -> I  (note: see README; verify against your data)
  //   3 = break-in    -> O
  //   4 = OT-in       -> I
  //   5 = OT-out      -> O
  return (Number(state) % 2 === 0) ? 'I' : 'O';
}

// ============================================================
// Write attendance to existing dbo.CHECKINOUT
// ============================================================
async function upsertCheckinout(deviceSn, deviceName, machineNo, rawRecords) {
  if (!rawRecords || rawRecords.length === 0) return { inserted: 0, total: 0, skipped: 0, staged: 0, sample: [] };

  const p = await connect();
  const tx = new sql.Transaction(p);
  await tx.begin();

  try {
    // 1. Staging table inside transaction
    await new sql.Request(tx).batch(`
      IF OBJECT_ID('tempdb..#stg_checkinout') IS NOT NULL DROP TABLE #stg_checkinout;
      CREATE TABLE #stg_checkinout (
        USERID     INT          NOT NULL,
        CHECKTIME  DATETIME     NOT NULL,
        CHECKTYPE  VARCHAR(1)   NULL,
        VERIFYCODE INT          NULL,
        SENSORID   VARCHAR(5)   NULL,
        sn         VARCHAR(20)  NULL,
        WorkCode   VARCHAR(24)  NULL
      );
    `);

    const tbl = new sql.Table('#stg_checkinout');
    tbl.create = false;
    tbl.columns.add('USERID',     sql.Int,         { nullable: false });
    tbl.columns.add('CHECKTIME',  sql.DateTime,    { nullable: false });
    tbl.columns.add('CHECKTYPE',  sql.VarChar(1),  { nullable: true });
    tbl.columns.add('VERIFYCODE', sql.Int,         { nullable: true });
    tbl.columns.add('SENSORID',   sql.VarChar(5),  { nullable: true });
    tbl.columns.add('sn',         sql.VarChar(20), { nullable: true });
    tbl.columns.add('WorkCode',   sql.VarChar(24), { nullable: true });

    let skipped = 0;
    const skipReasons = { noUserId: 0, badUserId: 0, badTime: 0 };
    const userIdSet = new Set();
    const sample = [];                      // first 3 successfully-staged rows
    const skippedSample = [];               // first 3 skipped raws (for inspection)
    const sensorId = (machineNo != null) ? String(machineNo).slice(0, 5) : null;
    const snTrim = deviceSn ? String(deviceSn).slice(0, 20) : null;

    for (const r of rawRecords) {
      // Defensive field extraction — different node-zklib forks use different names
      const userIdRaw = r.deviceUserId ?? r.userSn ?? r.userId ?? r.uid;
      const tsRaw     = r.recordTime   ?? r.timestamp ?? r.time;
      const state     = r.state        ?? r.status    ?? null;
      const verify    = r.type         ?? r.verifyType ?? r.punch ?? null;

      if (userIdRaw === null || userIdRaw === undefined || userIdRaw === '') {
        skipped++; skipReasons.noUserId++;
        if (skippedSample.length < 3) skippedSample.push(r);
        continue;
      }
      const userIdInt = parseInt(userIdRaw, 10);
      if (!Number.isFinite(userIdInt)) {
        skipped++; skipReasons.badUserId++;
        if (skippedSample.length < 3) skippedSample.push(r);
        continue;
      }

      const t = (tsRaw instanceof Date) ? tsRaw : new Date(tsRaw);
      if (isNaN(t.getTime())) {
        skipped++; skipReasons.badTime++;
        if (skippedSample.length < 3) skippedSample.push(r);
        continue;
      }

      userIdSet.add(userIdInt);
      tbl.rows.add(
        userIdInt,
        t,
        mapCheckType(state),
        (verify != null && Number.isFinite(parseInt(verify, 10))) ? parseInt(verify, 10) : null,
        sensorId,
        snTrim,
        null  // WorkCode
      );

      if (sample.length < 3) {
        sample.push({ USERID: userIdInt, CHECKTIME: t.toISOString(), state, verify });
      }
    }

    if (tbl.rows.length === 0) {
      await tx.rollback();
      return {
        inserted: 0, total: rawRecords.length, skipped,
        staged: 0, sample: [], skippedSample, skipReasons,
        uniqueUserIds: 0,
      };
    }

    await new sql.Request(tx).bulk(tbl);

    // MERGE on existing PK (USERID, CHECKTIME).
    // If a row already exists (e.g. official software already pulled it), we DO NOT update —
    // that prevents fighting with the official software and prevents accidental overwrites.
    const result = await new sql.Request(tx).query(`
      MERGE [dbo].[CHECKINOUT] AS tgt
      USING (
        SELECT USERID, CHECKTIME, CHECKTYPE, VERIFYCODE, SENSORID, sn, WorkCode
        FROM #stg_checkinout
      ) AS src
      ON tgt.USERID = src.USERID AND tgt.CHECKTIME = src.CHECKTIME
      WHEN NOT MATCHED THEN
        INSERT (USERID, CHECKTIME, CHECKTYPE, VERIFYCODE, SENSORID, sn, WorkCode, created_at, updated_at)
        VALUES (src.USERID, src.CHECKTIME, src.CHECKTYPE, src.VERIFYCODE, src.SENSORID, src.sn, src.WorkCode, GETDATE(), GETDATE());
      SELECT @@ROWCOUNT AS inserted;
    `);

    await tx.commit();

    const inserted = result.recordset?.[0]?.inserted ?? 0;
    return {
      inserted,
      total: rawRecords.length,
      skipped,
      staged: tbl.rows.length,
      sample,
      skippedSample,
      skipReasons,
      uniqueUserIds: userIdSet.size,
    };
  } catch (e) {
    try { await tx.rollback(); } catch (_) {}
    throw e;
  }
}

// ============================================================
// Optional: mirror users to a sidecar table (does NOT touch USERINFO)
// ============================================================
async function upsertUsersSidecar(deviceSn, rawUsers) {
  if (!rawUsers || rawUsers.length === 0) return { upserted: 0 };

  const p = await connect();
  const tx = new sql.Transaction(p);
  await tx.begin();

  try {
    await new sql.Request(tx).batch(`
      IF OBJECT_ID('tempdb..#stg_users') IS NOT NULL DROP TABLE #stg_users;
      CREATE TABLE #stg_users (
        device_sn   NVARCHAR(64)  NOT NULL,
        user_id     NVARCHAR(32)  NOT NULL,
        name        NVARCHAR(128) NULL,
        role        INT NULL,
        card_number NVARCHAR(64) NULL,
        password    NVARCHAR(64) NULL
      );
    `);

    const tbl = new sql.Table('#stg_users');
    tbl.create = false;
    tbl.columns.add('device_sn',   sql.NVarChar(64),  { nullable: false });
    tbl.columns.add('user_id',     sql.NVarChar(32),  { nullable: false });
    tbl.columns.add('name',        sql.NVarChar(128), { nullable: true });
    tbl.columns.add('role',        sql.Int,           { nullable: true });
    tbl.columns.add('card_number', sql.NVarChar(64),  { nullable: true });
    tbl.columns.add('password',    sql.NVarChar(64),  { nullable: true });

    for (const u of rawUsers) {
      const userId = u.userId ?? u.uid ?? u.deviceUserId;
      if (!userId) continue;
      tbl.rows.add(
        deviceSn,
        String(userId),
        u.name ?? null,
        u.role ?? u.privilege ?? null,
        u.cardno != null ? String(u.cardno) : (u.cardNumber != null ? String(u.cardNumber) : null),
        u.password ?? null
      );
    }

    if (tbl.rows.length === 0) {
      await tx.rollback();
      return { upserted: 0 };
    }

    await new sql.Request(tx).bulk(tbl);

    const result = await new sql.Request(tx).query(`
      MERGE [dbo].[zk_device_users] AS tgt
      USING (SELECT * FROM #stg_users) AS src
      ON tgt.device_sn = src.device_sn AND tgt.user_id = src.user_id
      WHEN MATCHED THEN UPDATE SET
        name = src.name,
        role = src.role,
        card_number = src.card_number,
        password = src.password,
        last_synced = GETDATE()
      WHEN NOT MATCHED THEN
        INSERT (device_sn, user_id, name, role, card_number, password)
        VALUES (src.device_sn, src.user_id, src.name, src.role, src.card_number, src.password);
      SELECT @@ROWCOUNT AS affected;
    `);

    await tx.commit();
    return { upserted: result.recordset?.[0]?.affected ?? 0 };
  } catch (e) {
    try { await tx.rollback(); } catch (_) {}
    throw e;
  }
}

// ============================================================
// Audit: log every sync run (success/failure, counts, error msg)
// ============================================================
async function logRun(row) {
  const p = await connect();
  await p.request()
    .input('device_sn',     sql.NVarChar(64),  row.device_sn || null)
    .input('device_name',   sql.NVarChar(64),  row.device_name || null)
    .input('action',        sql.NVarChar(32),  row.action || 'sync')
    .input('finished_at',   sql.DateTime,      new Date())
    .input('success',       sql.Bit,           row.success ? 1 : 0)
    .input('logs_pulled',   sql.Int,           row.logs_pulled || 0)
    .input('logs_inserted', sql.Int,           row.logs_inserted || 0)
    .input('users_pulled',  sql.Int,           row.users_pulled || 0)
    .input('time_synced',   sql.Bit,           row.time_synced ? 1 : 0)
    .input('error_message', sql.NVarChar(sql.MAX), row.error_message || null)
    .query(`
      INSERT INTO [dbo].[zk_sync_runs]
        (device_sn, device_name, action, finished_at, success, logs_pulled, logs_inserted, users_pulled, time_synced, error_message)
      VALUES
        (@device_sn, @device_name, @action, @finished_at, @success, @logs_pulled, @logs_inserted, @users_pulled, @time_synced, @error_message);
    `);
}

// ============================================================
// Diagnostic probe — for each (USERID, CHECKTIME) in `sample`, check whether
// a row already exists in CHECKINOUT and report what its `sn` is. This
// distinguishes "official software already had these" from "SN format mismatch".
// ============================================================
async function probeExisting(deviceSn, sample) {
  if (!sample || sample.length === 0) return { checked: 0 };
  const p = await connect();
  const out = [];
  for (const s of sample) {
    const r = await p.request()
      .input('uid', sql.Int, s.USERID)
      .input('ct',  sql.DateTime, new Date(s.CHECKTIME))
      .query(`
        SELECT TOP 1 sn, SENSORID, CHECKTYPE
        FROM [dbo].[CHECKINOUT]
        WHERE USERID = @uid AND CHECKTIME = @ct;
      `);
    out.push({
      USERID: s.USERID,
      CHECKTIME: s.CHECKTIME,
      existsInDb: r.recordset.length > 0,
      existingSn: r.recordset[0]?.sn || null,
      existingSensorId: r.recordset[0]?.SENSORID || null,
      mySn: deviceSn,
      snMatches: r.recordset[0] ? r.recordset[0].sn === deviceSn : null,
    });
  }
  // Also: total rows already in CHECKINOUT for this device's sn
  const cnt = await p.request()
    .input('sn', sql.VarChar(20), String(deviceSn).slice(0, 20))
    .query(`SELECT COUNT(*) AS c FROM [dbo].[CHECKINOUT] WHERE sn = @sn;`);
  return { checked: sample.length, samples: out, rowsWithMySn: cnt.recordset[0].c };
}

module.exports = {
  connect, close,
  upsertCheckinout, upsertUsersSidecar, logRun, probeExisting,
  mapCheckType, sql,
};
