/**
 * setTime polyfill for node-zklib forks that lack it.
 *
 * Based on the ZKTeco protocol command CMD_SET_TIME (202) and pyzk's encoding.
 * The device packs date+time into a single uint32 using this formula:
 *
 *   encoded = ((year - 2000) * 12 * 31
 *              + (month - 1) * 31
 *              + (day - 1)) * 24 * 60 * 60
 *           + hour   * 60 * 60
 *           + minute * 60
 *           + second
 *
 * IMPORTANT — VERIFY BEFORE PRODUCTION USE:
 *   - This polyfill writes to the device clock. A bad write could shift the
 *     clock significantly. Always inspect the value with getTime() before
 *     AND after the call when first deploying to confirm behavior.
 *   - The encoding is the same one used by pyzk's set_time() — that
 *     library is the de-facto reference and has been verified across many
 *     ZKTeco models, but I cannot promise it covers every firmware.
 */

const CMD_SET_TIME = 202;

/**
 * Encode a JS Date into the uint32 the device expects.
 */
function encodeZkTime(d) {
  const year   = d.getFullYear();
  const month  = d.getMonth() + 1;   // getMonth() is 0-based
  const day    = d.getDate();
  const hour   = d.getHours();
  const minute = d.getMinutes();
  const second = d.getSeconds();

  if (year < 2000 || year > 2099) {
    throw new Error(`encodeZkTime: year out of range (${year}). Device expects 2000–2099.`);
  }

  return (
    ((year - 2000) * 12 * 31 + (month - 1) * 31 + (day - 1)) * 24 * 60 * 60
    + hour * 60 * 60
    + minute * 60
    + second
  );
}

/**
 * Attach setTime() to a zk instance if it doesn't already have one.
 * Returns true if a polyfill was installed, false if not needed,
 * 'unavailable' if we can't (no usable underlying API).
 */
function installSetTimePolyfill(zk, logger) {
  if (typeof zk.setTime === 'function') return false;

  // node-zklib forks expose either zk.zklibTcp / zk.zklibUdp with a
  // .executeCmd(commandCode, data) method that handles framing. Find it.
  const tcp = zk.zklibTcp || zk.tcp || null;
  const udp = zk.zklibUdp || zk.udp || null;
  const runner = tcp || udp;

  if (!runner || typeof runner.executeCmd !== 'function') {
    if (logger) logger.warn('setTime polyfill: no underlying executeCmd() found on this node-zklib fork — cannot polyfill');
    return 'unavailable';
  }

  zk.setTime = async function setTime(date) {
    const d = (date instanceof Date) ? date : new Date(date);
    if (isNaN(d.getTime())) throw new Error('setTime: invalid date');

    const encoded = encodeZkTime(d);
    const buf = Buffer.alloc(4);
    buf.writeUInt32LE(encoded, 0);

    if (logger) logger.debug(`setTime polyfill: sending CMD_SET_TIME(202), encoded=${encoded} (${d.toISOString()})`);
    return runner.executeCmd(CMD_SET_TIME, buf);
  };

  if (logger) logger.info('setTime polyfill installed');
  return true;
}

module.exports = { installSetTimePolyfill, encodeZkTime, CMD_SET_TIME };
