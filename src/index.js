#!/usr/bin/env node
require('dotenv').config();

const cron = require('node-cron');
const deviceStore = require('./deviceStore');
const { syncOne, syncTimeOnly, testOne } = require('./syncDevice');
const db = require('./db');
const log = require('./logger').scope('main');

// --- CLI flags ---
const args = process.argv.slice(2);
const flags = {
  once:          args.includes('--once'),
  test:          args.includes('--test'),
  usersOnly:     args.includes('--users-only'),
  logsOnly:      args.includes('--logs-only'),
  timeSyncOnly:  args.includes('--time-sync') || args.includes('--time-sync-only'),
  skipTime:      args.includes('--no-time-sync'),
  device:        null,
};
for (const a of args) {
  if (a.startsWith('--device=')) flags.device = a.split('=')[1];
}

function showHelp() {
  console.log(`
zk-sync — multi-device ZKTeco sync into ZKBIO.dbo.CHECKINOUT

Usage:
  node src/index.js [flags]

Flags:
  --once                run a single sync then exit (otherwise runs on cron schedule)
  --test                connectivity check only, no DB writes
  --time-sync           ONLY push server time to devices, nothing else
  --no-time-sync        skip the clock push during a normal sync
  --users-only          pull users only (no attendance)
  --logs-only           pull attendance only (no users)
  --device=NAME         restrict to one device (e.g. --device=OFFICE)
  -h, --help            show this help

Examples:
  node src/index.js --test
  node src/index.js --once --device=MSD --logs-only
  node src/index.js --time-sync                      # all enabled devices
  node src/index.js --time-sync --device=OFFICE      # one device
  npm start                                          # scheduled mode
`);
}
if (args.includes('-h') || args.includes('--help')) { showHelp(); process.exit(0); }

async function runAll(opts = {}) {
  const allDevices = await deviceStore.load(true);
  const list = flags.device
    ? allDevices.filter(d => d.name.toLowerCase() === flags.device.toLowerCase())
    : allDevices;

  if (list.length === 0) {
    log.warn(`No devices match filter '${flags.device}'`);
    return;
  }

  const enabledCount = list.filter(d => d.enabled).length;
  log.info(`Starting ${opts.timeOnly ? 'TIME-SYNC' : 'sync'} — ${enabledCount} enabled device(s) of ${list.length}`);

  const results = [];
  for (const d of list) {
    const r = opts.timeOnly ? await syncTimeOnly(d) : await syncOne(d, opts);
    results.push({ name: d.name, ...r });
    if (d.id) {
      await deviceStore.updateLastSync(d.id, r.device_sn, r.success ? 'ok' : 'fail');
    }
  }

  log.info('===== Summary =====');
  for (const r of results) {
    const status = r.success ? 'OK   ' : 'FAIL ';
    log.info(`  ${status} ${r.name.padEnd(12)}  logs=${r.logs_pulled} new=${r.logs_inserted} users=${r.users_pulled} time=${r.time_synced}${r.error_message ? '  err=' + r.error_message : ''}`);
  }
}

async function runTests() {
  log.info('Connectivity test mode — no DB writes');
  const devices = await deviceStore.load(true);
  for (const d of devices) {
    if (!d.enabled) {
      log.info(`  ${d.name.padEnd(12)}  ${d.ip}  [disabled]`);
      continue;
    }
    const ok = await testOne(d);
    log.info(`  ${d.name.padEnd(12)}  ${d.ip}  ${ok ? 'OK' : 'FAIL'}`);
  }
}

async function main() {
  if (flags.test) {
    await runTests();
    await db.close();
    return;
  }

  const syncOpts = {
    usersOnly: flags.usersOnly,
    logsOnly:  flags.logsOnly,
    skipTime:  flags.skipTime,
    timeOnly:  flags.timeSyncOnly,
  };

  // Time-sync-only and one-shot modes don't schedule
  if (flags.timeSyncOnly || flags.once) {
    await runAll(syncOpts);
    await db.close();
    return;
  }

  // Initial run
  await runAll(syncOpts);

  // Schedule
  const expr = process.env.SYNC_CRON || '*/15 * * * *';
  if (!cron.validate(expr)) {
    log.error(`Invalid SYNC_CRON expression: ${expr}`);
    await db.close();
    process.exit(1);
  }

  log.info(`Scheduled: ${expr}`);
  let running = false;
  cron.schedule(expr, async () => {
    if (running) { log.warn('Previous sync still running — skipping this tick'); return; }
    running = true;
    try { await runAll(syncOpts); }
    catch (e) { log.error('Scheduled run failed', e); }
    finally { running = false; }
  });

  const shutdown = async (sig) => {
    log.info(`Got ${sig} — shutting down...`);
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch(async (e) => {
  log.error('Fatal', e);
  await db.close().catch(() => {});
  process.exit(1);
});
