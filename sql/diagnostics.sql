-- ============================================================
-- DIAGNOSTIC QUERIES — run these in SSMS against ZKBIO
-- to understand why "Inserted 0 new rows" happened.
-- ============================================================

-- 1) How many CHECKINOUT rows match MSD's serial number that the script wrote?
SELECT COUNT(*) AS rows_with_my_sn
FROM dbo.CHECKINOUT
WHERE sn = 'PKD7022588719';

-- 2) What `sn` values actually exist in CHECKINOUT and how many rows each?
--    If the official software is using a different `sn` format (e.g. empty,
--    or just MachineNo like '106'), this exposes that mismatch.
SELECT
    ISNULL(sn, '<NULL>') AS sn,
    COUNT(*)             AS row_count,
    MIN(CHECKTIME)       AS first_punch,
    MAX(CHECKTIME)       AS last_punch
FROM dbo.CHECKINOUT
GROUP BY sn
ORDER BY row_count DESC;

-- 3) What SENSORID values exist?
SELECT
    ISNULL(SENSORID, '<NULL>') AS SENSORID,
    COUNT(*) AS row_count
FROM dbo.CHECKINOUT
GROUP BY SENSORID
ORDER BY row_count DESC;

-- 4) Date range coverage — does CHECKINOUT already cover the period
--    the device's 1182 records span?
SELECT
    MIN(CHECKTIME) AS earliest,
    MAX(CHECKTIME) AS latest,
    COUNT(*)       AS total_rows
FROM dbo.CHECKINOUT;

-- 5) Sample latest 10 rows — look at the actual data format the official
--    software has been writing, so we can match it.
SELECT TOP 10
    USERID, CHECKTIME, CHECKTYPE, VERIFYCODE, SENSORID, sn, created_at
FROM dbo.CHECKINOUT
ORDER BY CHECKTIME DESC;

-- 6) Did the script's run get logged? (Useful sanity check)
SELECT TOP 10 *
FROM dbo.zk_sync_runs
ORDER BY id DESC;
