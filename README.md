# zk-sync v2.1

ZKTeco multi-device biometric sync + **management web UI** for DOHIS — now
joined with the DOHIS MariaDB user directory.

Two databases, two roles:
- **MSSQL `ZKBIO`** — biometric punches (`CHECKINOUT`) and sync metadata
- **MariaDB `dohis`** — employee/user master data (`dohis_user`)

The join axis is `dohis_user.biometrics_id ↔ CHECKINOUT.USERID`.
Cross-DB queries can't `JOIN` in SQL across engines, so we enrich at the
API layer: query MSSQL → collect biometric IDs → look them up in MariaDB
→ merge in JavaScript.

Two parts running as separate processes:

1. **Sync engine** (`src/`) — cron-scheduled background worker that pulls
   attendance/users and pushes server time to all enabled devices, writing
   directly into the existing `ZKBIO.dbo.CHECKINOUT`.
2. **Management UI** — Express REST API (`api/`) + React/Vite frontend
   (`web/`) for monitoring, browsing, manual actions, and admin.

Both share the same SQL Server database and the same device list (in
`zk_devices`), so changes in the UI propagate to the engine on its next
cron tick (30-second cache).

---

## Architecture

```
┌─────────────────────────────────────────────────┐
│  Browser — React + Vite + Tailwind + TanStack   │
│  Dashboard · Devices · Logs · Users · Runs      │
└─────────────────────────────────────────────────┘
                   │ REST + JWT
                   ▼
┌─────────────────────────────────────────────────┐
│  Express API (port 3001)                        │
│  /api/auth /api/devices /api/logs ...           │
└─────────────────────────────────────────────────┘
                   │
                   ▼
       ┌─────────────────────────────┐
       │ SQL Server: ZKBIO database  │
       │  • CHECKINOUT (existing)    │
       │  • zk_devices  (UI source)  │
       │  • zk_device_users          │
       │  • zk_sync_runs             │
       │  • zk_app_users             │
       │  • zk_app_settings          │
       └─────────────────────────────┘
                   ▲
                   │
┌─────────────────────────────────────────────────┐
│  Sync engine (port-less, runs forever)          │
│  node-zklib → 6+ devices on TCP 4370            │
└─────────────────────────────────────────────────┘
```

---

## Setup (first time)

### 1. Install dependencies

```bash
# Root - sync engine + API
cd zk-sync
npm install

# Web frontend
cd web
npm install
cd ..
```

### 2. Apply DB schema

In SSMS against the `ZKBIO` database, run in order:

1. `sql/schema.sql`         — sidecar tables `zk_device_users`, `zk_sync_runs`
2. `sql/schema-phase1.sql`  — UI tables `zk_devices`, `zk_app_users`, `zk_app_settings` (seeded with your 6 devices)

### 3. Create dedicated SQL login (recommended)

```sql
CREATE LOGIN zk_sync WITH PASSWORD = 'strong_password_here';
USE ZKBIO;
CREATE USER zk_sync FOR LOGIN zk_sync;
ALTER ROLE db_datareader ADD MEMBER zk_sync;
ALTER ROLE db_datawriter ADD MEMBER zk_sync;
```

### 4. Configure environment

```bash
cp .env.example .env
```

Edit `.env`. Critical values:

```
DB_NAME=ZKBIO
DB_USER=zk_sync
DB_PASSWORD=your_password
JWT_SECRET=<64+ random hex chars>      # see below
API_PORT=3001
API_CORS_ORIGIN=http://localhost:5173
```

Generate a JWT secret:

```bash
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```

### 5. Start the three processes

In three terminals:

```bash
# Terminal 1: sync engine
npm start

# Terminal 2: API
npm run api

# Terminal 3: frontend (dev mode with hot reload)
npm run web:dev
```

Open http://localhost:5173.

### 6. Create the first admin

On first visit, follow the "First time setup? Create first admin" link on the
login screen (`/bootstrap`). This endpoint disables itself after one user
exists, so it's safe to leave deployed.

---

## Production deploy

Build the web UI:

```bash
npm run web:build
```

That produces `web/dist/`. The API server detects this folder at startup and
serves it as static files with SPA fallback — so you only need to expose
**port 3001** to users (not 5173).

For long-running processes, use a process manager:

- **Windows**: `nssm` to install `npm start` and `npm run api` as services
- **Linux**: `systemd` units, or `pm2`

Set `API_CORS_ORIGIN` to your production hostname.

---

## UI pages

| Path         | Role           | What it does |
|--------------|---------------|--------------|
| `/`          | any user      | Dashboard: device cards, today/hourly stats, quick actions |
| `/devices`   | view: any, edit: admin | Device CRUD, per-device test |
| `/logs`      | any user      | Browse CHECKINOUT — filter by name, user, device, date range, type. CSV export. |
| `/users`     | any user      | Biometric users (zk_device_users) — search by name/ID/card. CSV export. |
| `/sync-runs` | any user      | History of every sync attempt with status/counts/errors |
| `/settings`  | admin only    | Sync engine settings (cron, time-sync, checktype mapping) |

App users are stored in `zk_app_users` — separate from the biometric users in
`zk_device_users`. Admin role gets edit/delete; `user` role is read-only.

---

## CLI (still works)

```bash
npm run sync:once         # full sync, all enabled devices, exit
npm run sync:time         # ONLY push server time to devices
npm run test:connect      # connectivity test, no DB writes
npm run inspect 192.168.224.101    # introspect one device's API surface
node src/index.js --once --device=MSD --logs-only
```

The cron loop (`npm start`) and the API can both manually trigger syncs on
the same device — they coordinate via an in-process lock, so simultaneous
runs against the same device are rejected with HTTP 409.

---

## API reference (abbreviated)

```
POST   /api/auth/bootstrap                       (first-time only)
POST   /api/auth/login                           → { token, user }
GET    /api/auth/me                              (Bearer)
POST   /api/auth/change-password                 (Bearer)
GET    /api/auth/users                           (admin)
POST   /api/auth/users                           (admin)
PATCH  /api/auth/users/:id                       (admin)

GET    /api/dashboard                            (summary + devices + hourly)
GET    /api/devices
POST   /api/devices                              (admin)
PATCH  /api/devices/:id                          (admin)
DELETE /api/devices/:id                          (admin)

GET    /api/logs?name=&user_id=&from=&to=&page=  (paginated CHECKINOUT)
GET    /api/logs/export.csv?<same filters>       (CSV, 50k cap)
GET    /api/logs/summary

GET    /api/users?q=&device_sn=&page=            (zk_device_users)
GET    /api/users/export.csv
GET    /api/users/by-id/:user_id

GET    /api/sync-runs?device_name=&success=&action=&page=
GET    /api/sync-runs/latest-per-device

POST   /api/actions/devices/:id/test
POST   /api/actions/devices/:id/sync-time
POST   /api/actions/devices/:id/sync-now         (admin)
POST   /api/actions/sync-all                     (admin, fire-and-forget)

GET    /api/settings
PUT    /api/settings                             (admin)
```

All non-bootstrap routes require `Authorization: Bearer <JWT>`.

---

## Honest caveats

1. **I have not run this against your actual server.** Backend syntax-checked,
   React parses cleanly via Babel — but real runtime testing on your hardware
   is yours. Start with the dashboard and devices page, then work outward.

2. **bcrypt is a native module.** On Windows you may need build tools the
   first time `npm install` runs. If you hit build errors, try
   `npm install --build-from-source bcrypt` or switch to `bcryptjs` (pure JS,
   slower but no native build).

3. **First login flow:** bootstrap creates an admin → log in → check
   dashboard. If the bootstrap page shows "Bootstrap unavailable", a user
   already exists — go straight to `/login`.

4. **Settings page is partially informational.** `clear_logs_after_sync` and
   `checktype_mapping` are read from `zk_app_settings` only if you wire them
   into `src/syncDevice.js` (currently they read from `.env`). I left it that
   way for safety — `.env` is the source of truth, settings page documents
   it. Wiring the settings to be live is straightforward when you want it.

5. **No WebSocket yet** (planned phase 2). Dashboard polls every 15s, sync
   runs page every 10s. Good enough for now; live punches stream comes next.

6. **CSV export caps at 50,000 rows** per request. For larger exports, filter
   by date range. The cap is in `api/routes/logs.js`.

7. **JWT secret reuse is dangerous.** If you change `JWT_SECRET`, all existing
   tokens become invalid (users get logged out). That's the correct behavior
   but worth knowing.

---

## Project layout

```
zk-sync/
├── package.json
├── .env.example
├── README.md
├── config/
│   └── devices.js                ← legacy fallback (DB is source of truth now)
├── sql/
│   ├── schema.sql                ← run first
│   ├── schema-phase1.sql         ← run second
│   └── diagnostics.sql           ← debugging helpers
├── src/                          ← sync engine
│   ├── index.js
│   ├── syncDevice.js
│   ├── deviceStore.js            ← loads from zk_devices
│   ├── db.js
│   ├── logger.js
│   ├── inspect.js
│   └── zkSetTimePolyfill.js
├── api/                          ← REST API
│   ├── server.js
│   ├── middleware/auth.js
│   └── routes/
│       ├── auth.js
│       ├── devices.js
│       ├── logs.js
│       ├── users.js
│       ├── syncRuns.js
│       ├── actions.js
│       ├── settings.js
│       └── dashboard.js
└── web/                          ← React frontend
    ├── package.json
    ├── vite.config.js
    ├── tailwind.config.js
    ├── postcss.config.js
    ├── index.html
    └── src/
        ├── main.jsx
        ├── App.jsx
        ├── index.css
        ├── lib/
        │   ├── api.js
        │   ├── auth.jsx
        │   └── format.js
        ├── components/
        │   └── PageHeader.jsx
        └── pages/
            ├── Login.jsx
            ├── Bootstrap.jsx
            ├── Dashboard.jsx
            ├── Devices.jsx
            ├── Logs.jsx
            ├── BiometricUsers.jsx
            ├── SyncRuns.jsx
            └── Settings.jsx
```
