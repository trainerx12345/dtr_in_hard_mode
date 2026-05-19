/**
 * Device registry — edit this when adding/removing/renaming biometrics.
 *
 * Fields:
 *   name        - friendly label (used in logs and audit)
 *   ip          - device IP on the LAN
 *   port        - ZKTeco protocol port (default 4370)
 *   inport      - local UDP inport used by node-zklib for realtime events.
 *                 Each device gets a unique port even though we connect
 *                 sequentially, to avoid any chance of socket reuse issues.
 *   machineNo   - matches the MachineNo column in the official software.
 *                 Stored as SENSORID (varchar(5)) in dbo.CHECKINOUT.
 *   enabled     - skip device if false
 *   serialHint  - OPTIONAL expected serial number. If set, we warn when the
 *                 device reports a different SN (catches wrong-IP mistakes).
 */
module.exports = [
  {
    name: 'OFFICE',
    ip: '192.168.224.71',
    port: 4370,
    inport: 5200,
    machineNo: 102,
    enabled: true,
    serialHint: '0348141000614',
  },
  {
    name: 'RLED',
    ip: '192.168.224.86',
    port: 4370,
    inport: 5201,
    machineNo: 105,
    enabled: true,
    serialHint: 'AF4C211360015',
  },
  {
    name: 'MESS HALL',
    ip: '192.168.224.85',
    port: 4370,
    inport: 5202,
    machineNo: 104,
    enabled: true,
    serialHint: 'AF4C211360008',
  },
  {
    name: 'LHSD',
    ip: '192.168.224.84',
    port: 4370,
    inport: 5203,
    machineNo: 103,
    enabled: true,
    serialHint: 'BRMC182960050',
  },
  {
    name: 'LOBBY',
    ip: '192.168.224.83',
    port: 4370,
    inport: 5204,
    machineNo: 1,
    enabled: false, // flip when back online
    serialHint: 'BRMC182960046',
  },
  {
    name: 'MSD',
    ip: '192.168.224.101',
    port: 4370,
    inport: 5205,
    machineNo: 106,
    enabled: true,
    serialHint: 'PKD7022588719',
  },

  // --- Planned / new devices ---
  { name: 'NEW-72', ip: '192.168.224.72', port: 4370, inport: 5206, machineNo: null, enabled: false },
  { name: 'NEW-73', ip: '192.168.224.73', port: 4370, inport: 5207, machineNo: null, enabled: false },
  { name: 'NEW-74', ip: '192.168.224.74', port: 4370, inport: 5208, machineNo: null, enabled: false },
];
