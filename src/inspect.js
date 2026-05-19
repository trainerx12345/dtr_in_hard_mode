/**
 * Inspector — connects to ONE device and prints what methods are available.
 * No DB writes, no clock writes. Safe to run any time.
 *
 * Usage:  node src/inspect.js 192.168.224.101
 */
require('dotenv').config();
const ZKLib = require('node-zklib');
const { installSetTimePolyfill } = require('./zkSetTimePolyfill');

const ip = process.argv[2];
if (!ip) {
  console.error('Usage: node src/inspect.js <ip>');
  process.exit(1);
}

(async () => {
  const zk = new ZKLib(ip, 4370, 5000, 5500);
  try {
    await zk.createSocket();
    console.log('Socket OK\n');

    console.log('=== Methods present on zk instance ===');
    const want = ['getInfo', 'getSerialNumber', 'getUsers', 'getAttendances',
                  'getTime', 'setTime', 'disableDevice', 'enableDevice',
                  'clearAttendanceLog', 'disconnect'];
    for (const m of want) {
      console.log(`  ${m.padEnd(22)} ${typeof zk[m]}`);
    }

    console.log('\n=== Underlying runners ===');
    const tcp = zk.zklibTcp || zk.tcp;
    const udp = zk.zklibUdp || zk.udp;
    console.log(`  zklibTcp: ${tcp ? 'present' : 'absent'}, executeCmd: ${tcp && typeof tcp.executeCmd}`);
    console.log(`  zklibUdp: ${udp ? 'present' : 'absent'}, executeCmd: ${udp && typeof udp.executeCmd}`);

    console.log('\n=== Polyfill check ===');
    const r = installSetTimePolyfill(zk, {
      info: (m) => console.log('  [polyfill]', m),
      warn: (m) => console.log('  [polyfill WARN]', m),
      debug: () => {},
    });
    console.log(`  installSetTimePolyfill returned: ${r}`);
    console.log(`  zk.setTime is now: ${typeof zk.setTime}`);

    console.log('\n=== Reading clock (no write) ===');
    if (typeof zk.getTime === 'function') {
      const t = await zk.getTime();
      console.log(`  Device clock: ${new Date(t).toISOString()}`);
      console.log(`  Server clock: ${new Date().toISOString()}`);
      const drift = Math.abs(new Date(t).getTime() - Date.now());
      console.log(`  Drift: ${drift}ms (${(drift/1000).toFixed(1)}s)`);
    } else {
      console.log('  getTime not available');
    }

    await zk.disconnect();
  } catch (e) {
    console.error('FAILED:', e.message);
    try { await zk.disconnect(); } catch (_) {}
    process.exit(1);
  }
})();
