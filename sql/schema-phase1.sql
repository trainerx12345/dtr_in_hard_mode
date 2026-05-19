-- ============================================================
-- zk-sync Phase 1 schema additions
-- Adds: zk_devices, zk_app_users, zk_app_settings
-- Run AFTER schema.sql (which adds zk_device_users + zk_sync_runs)
-- ============================================================

-- USE ZKBIO;
-- GO

-- ----------------------------
-- Devices (replaces config/devices.js — editable from UI)
-- ----------------------------
IF OBJECT_ID('dbo.zk_devices', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.zk_devices (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        name          NVARCHAR(64)  NOT NULL UNIQUE,
        ip            NVARCHAR(45)  NOT NULL,
        port          INT           NOT NULL DEFAULT 4370,
        inport        INT           NOT NULL,
        machine_no    INT           NULL,
        serial_hint   NVARCHAR(64)  NULL,
        enabled       BIT           NOT NULL DEFAULT 1,
        last_serial   NVARCHAR(64)  NULL,
        last_synced   DATETIME      NULL,
        last_status   NVARCHAR(32)  NULL,  -- 'ok' | 'fail' | 'pending'
        created_at    DATETIME      NOT NULL DEFAULT GETDATE(),
        updated_at    DATETIME      NOT NULL DEFAULT GETDATE()
    );
END
GO

-- Seed devices from the known list (idempotent)
IF NOT EXISTS (SELECT 1 FROM dbo.zk_devices WHERE name = 'OFFICE')
    INSERT INTO dbo.zk_devices (name, ip, port, inport, machine_no, serial_hint, enabled)
    VALUES ('OFFICE', '192.168.224.71', 4370, 5200, 102, '0348141000614', 1);

IF NOT EXISTS (SELECT 1 FROM dbo.zk_devices WHERE name = 'RLED')
    INSERT INTO dbo.zk_devices (name, ip, port, inport, machine_no, serial_hint, enabled)
    VALUES ('RLED', '192.168.224.86', 4370, 5201, 105, 'AF4C211360015', 1);

IF NOT EXISTS (SELECT 1 FROM dbo.zk_devices WHERE name = 'MESS HALL')
    INSERT INTO dbo.zk_devices (name, ip, port, inport, machine_no, serial_hint, enabled)
    VALUES ('MESS HALL', '192.168.224.85', 4370, 5202, 104, 'AF4C211360008', 1);

IF NOT EXISTS (SELECT 1 FROM dbo.zk_devices WHERE name = 'LHSD')
    INSERT INTO dbo.zk_devices (name, ip, port, inport, machine_no, serial_hint, enabled)
    VALUES ('LHSD', '192.168.224.84', 4370, 5203, 103, 'BRMC182960050', 1);

IF NOT EXISTS (SELECT 1 FROM dbo.zk_devices WHERE name = 'LOBBY')
    INSERT INTO dbo.zk_devices (name, ip, port, inport, machine_no, serial_hint, enabled)
    VALUES ('LOBBY', '192.168.224.83', 4370, 5204, 1, 'BRMC182960046', 0);

IF NOT EXISTS (SELECT 1 FROM dbo.zk_devices WHERE name = 'MSD')
    INSERT INTO dbo.zk_devices (name, ip, port, inport, machine_no, serial_hint, enabled)
    VALUES ('MSD', '192.168.224.101', 4370, 5205, 106, 'PKD7022588719', 1);
GO

-- ----------------------------
-- App users (for the web UI — NOT the biometric users)
-- ----------------------------
IF OBJECT_ID('dbo.zk_app_users', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.zk_app_users (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        username      NVARCHAR(64)  NOT NULL UNIQUE,
        password_hash NVARCHAR(255) NOT NULL,
        full_name     NVARCHAR(128) NULL,
        role          NVARCHAR(16)  NOT NULL DEFAULT 'user',  -- 'admin' | 'user'
        enabled       BIT           NOT NULL DEFAULT 1,
        last_login    DATETIME      NULL,
        created_at    DATETIME      NOT NULL DEFAULT GETDATE()
    );
END
GO

-- ----------------------------
-- Settings (key/value)
-- ----------------------------
IF OBJECT_ID('dbo.zk_app_settings', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.zk_app_settings (
        [key]       NVARCHAR(64)  NOT NULL PRIMARY KEY,
        [value]     NVARCHAR(MAX) NULL,
        updated_at  DATETIME      NOT NULL DEFAULT GETDATE()
    );
END
GO

-- Seed defaults
IF NOT EXISTS (SELECT 1 FROM dbo.zk_app_settings WHERE [key] = 'sync_cron')
    INSERT INTO dbo.zk_app_settings ([key], [value]) VALUES ('sync_cron', '*/15 * * * *');
IF NOT EXISTS (SELECT 1 FROM dbo.zk_app_settings WHERE [key] = 'sync_time_enabled')
    INSERT INTO dbo.zk_app_settings ([key], [value]) VALUES ('sync_time_enabled', 'true');
IF NOT EXISTS (SELECT 1 FROM dbo.zk_app_settings WHERE [key] = 'clear_logs_after_sync')
    INSERT INTO dbo.zk_app_settings ([key], [value]) VALUES ('clear_logs_after_sync', 'false');
IF NOT EXISTS (SELECT 1 FROM dbo.zk_app_settings WHERE [key] = 'checktype_mapping')
    INSERT INTO dbo.zk_app_settings ([key], [value]) VALUES ('checktype_mapping', 'io');
GO

-- ============================================================
-- NOTE: After this schema is applied, you'll need at least one
-- admin user. The API has a /api/auth/bootstrap endpoint that
-- creates the first admin (only works while zk_app_users is empty).
-- Or insert one manually:
--
-- bcrypt hash of "ChangeMe123!" (cost 10):
-- INSERT INTO dbo.zk_app_users (username, password_hash, full_name, role)
-- VALUES ('admin', '<bcrypt_hash>', 'Administrator', 'admin');
-- ============================================================
