# OI Tracker

A local tool that snapshots the **NSE NIFTY weekly option chain** every few minutes during market hours and analyses **how open interest (OI) and volume change** between snapshots: per-strike ΔOI and ΔVolume, per-minute rates, and buildup classification (long buildup, short buildup, short covering, long unwinding).

It runs entirely on your own machine. Nothing is deployed, and the API listens on `127.0.0.1` only.

> This is a personal analysis tool, not trading advice. It uses NSE's public website data through an unofficial endpoint, which can change without notice. Keep the polling interval reasonable (2–5 minutes).

## How it works

```
 ┌──────────────┐  every N min   ┌───────────────┐      ┌──────────────┐      ┌────────────────┐
 │ Collector    │ ─────────────▶ │ NSE client    │ ───▶ │ MySQL        │ ◀─── │ REST API       │ ◀── frontend (planned)
 │ (09:15–15:30 │                │ (session +    │      │ snapshots +  │      │ /api/...       │
 │  IST, Mon–Fri)│               │  retries)     │      │ quotes       │      ├────────────────┤
 └──────────────┘                └───────────────┘      └──────────────┘ ◀─── │ CLI report     │
                                                                               └────────────────┘
```

- The **collector** fetches the nearest weekly expiry's full option chain on a fixed grid (09:15, 09:18, … for a 3-minute interval), detects exchange holidays, and stores each new snapshot once. Snapshots are keyed on NSE's own data time, so repeated fetches of unchanged data are ignored.
- **Analysis** compares any two snapshots: ΔOI, ΔVolume (volume is cumulative, so the change per interval is derived), ΔPremium, per-minute rates, and the buildup type with its implied bias for spot.
- The **API** and the **CLI** read the same database. The collector and the API are separate processes, so either can restart without affecting the other.

## Project structure

```
oi-tracker/
├── package.json                 npm workspaces root (backend now, frontend later)
└── backend/
    ├── src/
    │   ├── config/              settings, read from backend/.env
    │   ├── interfaces/          TypeScript types: NSE responses, snapshots, analysis, repository
    │   ├── db/
    │   │   ├── connection.ts    MySQL pool; applies pending DDL scripts on start
    │   │   ├── ddl/             numbered DDL scripts (001_create_snapshots.sql, …)
    │   │   └── setup/           one-time admin script: database + app user
    │   ├── repositories/        MySQL implementation of the repository interface (all SQL)
    │   ├── services/            NSE client, option-chain normalising, buildup, comparison
    │   ├── jobs/                collector loop and market-hours scheduling
    │   ├── controllers/         HTTP handlers
    │   ├── routes/              Express routers
    │   ├── utils/               IST time helpers, logger, HTTP helpers
    │   ├── cli/                 command-line entry point and table renderer
    │   ├── app.ts               Express app factory
    │   └── server.ts            API entry point
    ├── test/                    mirrors src/ (node:test)
    └── .env.example             copy to .env
```

## Quick start

Requires **Node.js 22.13+** and **MySQL 8**.

**1. Create the database and app user (once).** Open [`backend/src/db/setup/000_create_database_and_user.sql`](backend/src/db/setup/000_create_database_and_user.sql), replace `CHANGE_ME` with a password, and run it as a MySQL admin (for example in MySQL Workbench). It creates `oi_tracker`, `oi_tracker_test` and a user `oi_tracker` that can access only those two.

**2. Configure.** Copy `backend/.env.example` to `backend/.env` and set `MYSQL_PASSWORD` to the same password.

**3. Run.** Tables are created automatically on first start from `backend/src/db/ddl/`.

```powershell
npm install
npm run once        # fetch one snapshot now and save it
npm run collect     # poll during market hours (Ctrl+C to stop)
npm run report      # changes between the two latest snapshots
npm run api         # REST API on http://127.0.0.1:4000/api
npm test            # unit tests + MySQL integration tests on oi_tracker_test
```

### CLI options

```powershell
npm run collect -- --interval 5 --strikes 8
npm run report -- --from-open          # compare with the session's first snapshot
npm run report -- --expiry 15-Dec-2026
```

| Option | Meaning | Default |
|---|---|---|
| `--symbol` | Underlying | `NIFTY` |
| `--interval` | Minutes between snapshots | `3` |
| `--strikes` | Strikes either side of ATM in reports | `10` |
| `--expiry` | Expiry (`DD-Mon-YYYY`) | nearest |
| `--from-open` | `report`: compare with the session's first snapshot | off |
| `--ignore-hours` | `collect`: fetch outside market hours (testing) | off |

Settings live in `backend/.env`: `MYSQL_*` connection details, plus optional `OI_SYMBOL`, `OI_INTERVAL_MINUTES`, `OI_API_PORT`, `NSE_BASE_URL`.

### Sample report

```
NIFTY 08-Dec-2026  |  2026-12-02 15:37:00 → 15:40:00 IST  (3.0 min)
Spot 25670.00 (-12.00)   ATM 25650

                 CALLS                                             PUTS
Bld   ΔOI   ΔVol     OI     LTP   ΔLTP   STRIKE   ΔLTP     LTP     OI   ΔVol   ΔOI  Bld
 SB  +454   9.4K  57.4K  224.00  -2.00    25600  +1.00  166.00  75.7K  10.3K  +491   LB
 SB  +528  11.2K  45.0K  198.15  -1.00  ▶25650◀  +2.00  189.35  27.6K  12.1K  +565   LB
     -298  13.0K  1.18L  174.85      0    25700  -2.00  215.65  87.4K  13.9K  -261   LU
```

## REST API

All endpoints are `GET`, under `http://127.0.0.1:4000/api`. `symbol` defaults to `NIFTY` and `expiry` to the latest expiry with data.

| Endpoint | Returns |
|---|---|
| `/health` | Status and snapshot count |
| `/snapshots/expiries?symbol=` | Expiries with stored data |
| `/snapshots?symbol=&expiry=&date=YYYY-MM-DD` | Snapshot summaries for one IST day (default: latest day) |
| `/snapshots/latest?symbol=&expiry=` | Latest snapshot with all quotes |
| `/analysis/changes?symbol=&expiry=&base=previous\|open&strikes=10` | Per-strike ΔOI, ΔVolume, ΔPremium, rates, buildup and bias |

Errors are JSON `{ "error": "…" }`: 400 for bad parameters, 404 for no data, 409 when only one snapshot exists so there is nothing to compare yet.

## Data model

MySQL 8, InnoDB. See [`backend/src/db/ddl/001_create_snapshots.sql`](backend/src/db/ddl/001_create_snapshots.sql).

- `snapshots`: one row per distinct NSE data time. `UNIQUE (symbol, expiry, nse_time)` makes re-fetching unchanged data a no-op.
- `quotes`: one row per strike and side (`ENUM('CE','PE')`) with OI, change in OI, cumulative volume, LTP, IV, best bid/ask and total buy/sell quantity. Foreign key to `snapshots` with `ON DELETE CASCADE`.
- `schema_migrations`: which DDL scripts have run.

Times are stored in UTC; prices are `DECIMAL`; OI and volume are in **contracts**, matching the NSE website.

Services and controllers depend on a `SnapshotRepository` interface, not on MySQL. Unit tests use an in-memory implementation; the MySQL implementation has its own integration tests against `oi_tracker_test`.

## Buildup reference

| Premium | OI | Buildup | Calls imply | Puts imply |
|---|---|---|---|---|
| ↑ | ↑ | Long buildup (LB) | bullish | bearish |
| ↓ | ↑ | Short buildup (SB) | bearish | bullish |
| ↑ | ↓ | Short covering (SC) | bullish | bearish |
| ↓ | ↓ | Long unwinding (LU) | bearish | bullish |

## Roadmap

- [x] Collector, storage, ΔOI/ΔVolume comparison, buildup, CLI report, REST API
- [ ] Momentum score (−100 to +100) from buildup, writing pressure, intraday PCR, support/resistance shifts and spot confirmation
- [ ] ATM straddle tracker
- [ ] Frontend dashboard (`frontend/`)
- [ ] Backtest: does the score predict ATM premium changes 5/15/30 minutes later? (`research/`, pandas)
