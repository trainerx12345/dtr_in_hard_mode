-- ============================================================
-- zk-sync sidecar schema for the EXISTING ZKBIO database.
--
-- This script DOES NOT touch:
--   - dbo.CHECKINOUT   (we INSERT into it via MERGE, never alter it)
--   - dbo.USERINFO     (we don't touch this at all)
--   - any other ZKBIO-managed table
--
-- It only adds two sidecar tables:
--   - dbo.zk_device_users   (mirror of users pulled from devices)
--   - dbo.zk_sync_runs      (audit log of every sync run)
--
-- Run this ONCE against the ZKBIO database.
-- ============================================================

-- USE ZKBIO;
-- GO

-- ----------------------------
-- Sidecar: users pulled from devices (not USERINFO)
-- ----------------------------
IF OBJECT_ID('dbo.zk_device_users', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.zk_device_users (
        id          BIGINT IDENTITY(1,1) PRIMARY KEY,
        device_sn   NVARCHAR(64)  NOT NULL,
        user_id     NVARCHAR(32)  NOT NULL,
        name        NVARCHAR(128) NULL,
        role        INT           NULL,
        card_number NVARCHAR(64)  NULL,
        password    NVARCHAR(64)  NULL,
        last_synced DATETIME      NOT NULL DEFAULT GETDATE(),
        CONSTRAINT uq_zk_device_user UNIQUE (device_sn, user_id)
    );
    CREATE INDEX ix_zk_user_id ON dbo.zk_device_users(user_id);
END
GO

-- ----------------------------
-- Sidecar: per-device sync audit log
-- ----------------------------
IF OBJECT_ID('dbo.zk_sync_runs', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.zk_sync_runs (
        id              BIGINT IDENTITY(1,1) PRIMARY KEY,
        device_sn       NVARCHAR(64)  NULL,
        device_name     NVARCHAR(64)  NULL,
        action          NVARCHAR(32)  NULL,  -- 'sync', 'time-sync', 'users-only', 'logs-only'
        started_at      DATETIME      NOT NULL DEFAULT GETDATE(),
        finished_at     DATETIME      NULL,
        success         BIT           NULL,
        logs_pulled     INT           NULL,
        logs_inserted   INT           NULL,
        users_pulled    INT           NULL,
        time_synced     BIT           NULL,
        error_message   NVARCHAR(MAX) NULL
    );
    CREATE INDEX ix_zk_sync_finished ON dbo.zk_sync_runs(finished_at DESC);
END
GO

-- ============================================================
-- Useful queries for monitoring (no objects created — just paste in SSMS)
-- ============================================================
--
-- -- Latest sync per device:
-- SELECT device_name, action, finished_at, success, logs_inserted, error_message
-- FROM (
--   SELECT *, ROW_NUMBER() OVER (PARTITION BY device_name ORDER BY finished_at DESC) rn
--   FROM dbo.zk_sync_runs
-- ) x WHERE rn = 1;
--
-- -- Recent CHECKINOUT activity by device:
-- SELECT sn, SENSORID, COUNT(*) AS rows_inserted_today
-- FROM dbo.CHECKINOUT
-- WHERE created_at >= CAST(GETDATE() AS DATE)
-- GROUP BY sn, SENSORID;
--
-- -- Last punch per user (cross-device):
-- SELECT USERID, MAX(CHECKTIME) AS last_punch
-- FROM dbo.CHECKINOUT
-- GROUP BY USERID
-- ORDER BY last_punch DESC;
