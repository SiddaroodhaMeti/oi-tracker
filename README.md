# OI Tracker

A local tool that snapshots the **NSE NIFTY weekly option chain** every few minutes during market hours and analyses **how open interest (OI) and volume change** between snapshots: per-strike ΔOI and ΔVolume, per-minute rates, and buildup classification (long buildup, short buildup, short covering, long unwinding).

It runs entirely on your own machine. Nothing is deployed, and the API listens on `127.0.0.1` only.

> This is a personal analysis tool, not trading advice. It uses NSE's public website data through an unofficial endpoint, which can change without notice. Keep the polling interval reasonable (2–5 minutes).

## How it works

```
 ┌──────────────┐  every N min   ┌───────────────┐      ┌──────────────┐      ┌────────────────┐
 │ Collector    │ ─────────────▶ │ NSE client    │ ───▶ │ MySQL        │ ◀─── │ REST API       │ ◀── Angular dashboard
 │ (09:15–15:30 │                │ (session +    │      │ snapshots +  │      │ /api/...       │
 │  IST, Mon–Fri)│               │  retries)     │      │ quotes       │      ├────────────────┤
 └──────────────┘                └───────────────┘      └──────────────┘ ◀─── │ CLI report     │
                                                                               └────────────────┘
```

- The **collector** fetches the full option chain of the **3 nearest weekly expiries** (`OI_EXPIRIES`) on a fixed grid (09:15, 09:18, … for a 3-minute interval), detects exchange holidays, and stores each new snapshot once. Snapshots are keyed on NSE's own data time, so repeated fetches of unchanged data are ignored.
- **Analysis** compares any two snapshots: ΔOI, ΔVolume (volume is cumulative, so the change per interval is derived), ΔPremium, per-minute rates, and the buildup type with its implied bias for spot.
- The **API** and the **CLI** read the same database. The collector and the API are separate processes, so either can restart without affecting the other.

## Project structure

```
oi-tracker/
├── package.json                 npm workspaces root
├── shared/                      types shared by backend and frontend (API contract)
├── frontend/                    Angular dashboard (see below)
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
npm run report      # changes, momentum score and ATM straddle
npm run evaluate    # check every collected day's signals against what happened next
npm run save-day    # after 15:45: save the day's 1-minute candles for backtesting
npm run saved-days  # list the saved sessions and any weekdays without data
npm run backtest    # replay the call-buying strategy over the saved sessions
npm run schedule    # automatic daily save: status, or `-- install` / `-- remove`
npm run api         # REST API on http://127.0.0.1:4000/api
npm run web         # dashboard on http://localhost:4200 (run alongside `npm run api`)
npm test            # backend (incl. MySQL integration on oi_tracker_test) + frontend tests
```

### CLI options

```powershell
npm run collect -- --interval 5 --strikes 8
npm run report -- --from-open          # compare with the session's first traded snapshot
npm run report -- --expiry 15-Dec-2026
```

| Option | Meaning | Default |
|---|---|---|
| `--symbol` | Underlying | `NIFTY` |
| `--interval` | Minutes between snapshots | `3` |
| `--strikes` | Strikes either side of ATM in reports | `10` |
| `--expiry` | Expiry (`DD-Mon-YYYY`) | nearest |
| `--from-open` | `report`: compare with the session's first traded snapshot | off |
| `--ignore-hours` | `collect`: fetch outside market hours (testing) | off |

Settings live in `backend/.env`: `MYSQL_*` connection details, plus optional `OI_SYMBOL`, `OI_INTERVAL_MINUTES`, `OI_EXPIRIES`, `OI_API_PORT`, `NSE_BASE_URL`.

### Sample report

```
NIFTY 08-Dec-2026  |  2026-12-02 15:37:00 → 15:40:00 IST  (3.0 min)
Spot 25670.00 (-12.00)   ATM 25650

                 CALLS                                             PUTS
Bld   ΔOI   ΔVol     OI     LTP   ΔLTP   STRIKE   ΔLTP     LTP     OI   ΔVol   ΔOI  Bld
 SB  +454   9.4K  57.4K  224.00  -2.00    25600  +1.00  166.00  75.7K  10.3K  +491   LB
 SB  +528  11.2K  45.0K  198.15  -1.00  ▶25650◀  +2.00  189.35  27.6K  12.1K  +565   LB
     -298  13.0K  1.18L  174.85      0    25700  -2.00  215.65  87.4K  13.9K  -261   LU

Momentum  +85  STRONG BULLISH   (this interval +85)
          -100 ··········|········●· +100
  Parts:  Buildup +1.00  OI flow +1.00  Session flow +1.00  Levels 0.00  Spot +1.00
  Support 25700 (max put OI)   Resistance 26000 (max call OI)
Straddle  ATM 25700: 391.50 (CE 181.85 + PE 209.65, IV 14.9%)  vs prev +4.00  since open +4.00
```

## Dashboard

An Angular app in `frontend/` that reads the local API and refreshes every 60 seconds. Run `npm run api` and `npm run web`, then open http://localhost:4200.

- **NIFTY 50**: session candlesticks (1/3/5/15 min) with previous close, immediate and wider support/resistance, and the next-hour and rest-of-day ranges shaded on the price.
- **Levels & ranges**: immediate support/resistance (within 3 strikes of spot), wider walls, and the next-hour / rest-of-day / to-expiry ranges.
- **Expiry selector**: switch between the collected expiries.
- **Paper-trade journal**: log a hypothetical trade (direction, target, stop, time limit, optional option leg, reason). The API records the entry spot and the signals at that moment, then works out the outcome from the snapshots that follow: target, stop, or expired, plus points, best/worst move and option premium change. Summary: hit rate, average points.
- **Momentum**: the current score with its label, a −100…+100 gauge, its five parts, and support/resistance.
- **Momentum through the day**: the score (with the ±25/±60 levels) and spot on one chart.
- **OI & volume changes**: the calls | strike | puts table, comparing with the previous snapshot or the session's first.
- **ATM straddle**: latest value, changes, and the straddle through the day, including at the opening ATM strike.
- **Open interest by strike**: call and put OI around ATM with ATM, support and resistance marked.
- Dark theme by default, with a light-mode toggle remembered per browser.

| Part | Choice |
|---|---|
| Framework | Angular 22: standalone components, signals, `@if`/`@for` control flow |
| Data | `HttpClient` + RxJS polling in a signal-based store; the dev server proxies `/api` to the backend |
| Charts | Apache ECharts via `ngx-echarts` (trimmed build) |
| Styling | Tailwind CSS 4 |
| Types | `@oi-tracker/shared`: the backend's response types, so the two can't drift apart |
| Tests | Vitest via `ng test` |

```
frontend/src/app/
  core/        api client, polling store, theme, ECharts setup
  features/    dashboard page, momentum, changes, straddle, oi-chart
  shared/      formatting helpers and pipes, panel component
```

## REST API

Endpoints are `GET` unless shown otherwise, under `http://127.0.0.1:4000/api`. `symbol` defaults to `NIFTY` and `expiry` to the latest expiry with data.

| Endpoint | Returns |
|---|---|
| `/health` | Status and snapshot count |
| `/snapshots/expiries?symbol=` | Expiries with stored data |
| `/snapshots?symbol=&expiry=&date=YYYY-MM-DD` | Snapshot summaries for one IST day (default: latest day) |
| `/snapshots/latest?symbol=&expiry=` | Latest snapshot with all quotes |
| `/analysis/changes?symbol=&expiry=&base=previous\|open&strikes=10` | Per-strike ΔOI, ΔVolume, ΔPremium, rates, buildup and bias |
| `/analysis/momentum?symbol=&expiry=&date=YYYY-MM-DD&strikes=10` | Momentum score for every interval of the day, with its five parts, support and resistance |
| `/analysis/levels?symbol=&expiry=&strikes=10` | From the latest snapshot alone: immediate and wider support/resistance, next-hour / rest-of-day / to-expiry ranges, ATM IV and PCR |
| `GET /journal?date=YYYY-MM-DD\|all` | Paper trades with outcomes brought up to date, plus a summary |
| `POST /journal` | Log a paper trade (market hours only); entry and context come from the latest snapshot |
| `DELETE /journal/:id` | Delete a paper trade |
| `/market/chart?interval=1\|3\|5\|15` | NIFTY 50 candles for the latest session (fetched from NSE on demand, cached 1 min in market hours) |
| `/analysis/straddle?symbol=&expiry=&date=YYYY-MM-DD` | ATM straddle for every snapshot of the day, plus changes since the previous snapshot and the open |

Errors are JSON `{ "error": "…" }`: 400 for bad parameters, 404 for no data, 409 when only one snapshot exists so there is nothing to compare yet.

## Data model

MySQL 8, InnoDB. See [`backend/src/db/ddl/001_create_snapshots.sql`](backend/src/db/ddl/001_create_snapshots.sql).

- `snapshots`: one row per distinct NSE data time. `UNIQUE (symbol, expiry, nse_time)` makes re-fetching unchanged data a no-op.
- `quotes`: one row per strike and side (`ENUM('CE','PE')`) with OI, change in OI, cumulative volume, LTP, IV, best bid/ask and total buy/sell quantity. Foreign key to `snapshots` with `ON DELETE CASCADE`.
- `paper_trades`: the journal: entry, target, stop, time limit, optional option leg, the signals at entry (JSON), and the outcome (`002_create_paper_trades.sql`).
- `index_candles`, `option_candles`: 1-minute candles saved by `npm run save-day` (`003_create_candles.sql`).
- `schema_migrations`: which DDL scripts have run.

Times are stored in UTC; prices are `DECIMAL`; OI and volume are in **contracts**, matching the NSE website.

Services and controllers depend on a `SnapshotRepository` interface, not on MySQL. Unit tests use an in-memory implementation; the MySQL implementation has its own integration tests against `oi_tracker_test`.

## Evaluating the signals

`npm run evaluate` checks each collected trading day (on that day's nearest expiry) against what actually happened afterwards, then pools all days:

| Check | Question it answers |
|---|---|
| NSE updates | How often does NSE's data really change? (sets the useful polling interval) |
| Next-hour range | Did spot end the following hour inside the 1σ band? Theory says about 68% |
| Levels held | When spot came within 30 pts of immediate support/resistance, did it break 10+ pts through within 30 min? |
| Momentum → 15 / 30 min | Did the score's sign match the next move? All readings, and strong ones (\|score\| ≥ 25), plus correlation |
| Straddle | Points per hour lost or gained at the opening ATM strike, and ATM IV |
| OI added | Strikes where writers added the most positions over the session |

Each pooled rate shows its number of readings and a ±95% margin. The margin comes from how much the rate differs **from day to day**, not from the number of readings: two readings 3 minutes apart look at almost the same next half hour, so they are near-copies, not separate evidence. (Technically: a cluster-robust standard error with one cluster per day and Student's t.) Only more days shrink it, and below about 20 days even the margins are rough.

Options: `--days 10` (last 10 days only), `--expiry 15-Dec-2026`, `--json`.

## CE-buying backtester

Goal: test buying ATM NIFTY calls when DEMA 9 crosses above DEMA 20 on the 5-minute NIFTY chart, and selling when a 1-minute NIFTY candle closes above the upper Bollinger Band (20, 2).

Done so far, in `services/candles.service.ts` and `services/indicators.service.ts`:

- **5-minute candles** are built from 1-minute candles, counted from 09:15 IST. Each carries `closedAt`, the first moment it may be acted on, and `complete: false` if minutes are missing.
- **EMA** starts as the plain average of the first *n* closes; after that `EMA = close × k + previous EMA × (1 − k)` with `k = 2 ÷ (n + 1)`.
- **DEMA** `= 2 × EMA − EMA(EMA)`. The first value needs `2n − 1` candles, so DEMA 20 needs 39 five-minute candles (3 h 15 min). Backtests must therefore load earlier sessions first.
- **Bollinger Bands** are the 20-candle average ± 2 population standard deviations.
- **Crossover**: the fast line is above the slow one now and was at or below it one candle earlier.

### Saving each day's candles

`npm run save-day` stores the finished session as 1-minute candles: NIFTY, plus every call strike within the day's range ± 250 points for the two nearest expiries. NSE serves only the current session, so **run it after 15:45 on each trading day, before the next session starts**; a missed day cannot be recovered. It is safe to run again: complete contracts are skipped and the rest retried.

**Automatic (Windows):** `npm run schedule -- install` adds a scheduled task that runs it every day at 15:50 IST, with catch-up runs at 20:30 and 08:30 IST. The times are fixed in UTC, so the PC's time zone and daylight saving don't matter. It needs you to be signed in to Windows, the PC awake and MySQL running; a run missed while the PC was off or asleep starts once it is back. Each run is written to `logs/save-day.log`, and a problem shows a Windows notification. `npm run schedule` shows the last and next run, and `npm run schedule -- remove` removes the task.

Limits of this data: prices are sampled about every 10 seconds (a very brief spike can be missed), there is no volume or bid/ask, and the feed is unofficial. Missing minutes are reported, never filled in.

### Running the backtest

`npm run backtest` replays the strategy over every saved session, once with 1 lot and once with all the capital, and writes each trade to `reports/backtest/*.csv`.

| Rule | How it is simulated |
|---|---|
| Entry | Open of the first minute after the 5-minute crossover candle closes |
| Contract | ATM call from that candle's close; nearest expiry, including on expiry day |
| Exit | Open of the minute after a 1-minute NIFTY close above the upper band, else 15:29 |
| Positions | One at a time; signals during a trade are listed as skipped |
| Slippage | ₹0.50 per side (an assumption; the data has no bid/ask) |
| Charges | ₹20 per order, STT 0.15% on the sale, exchange 0.03553%, SEBI, stamp duty, GST (Zerodha's published rates, December 2026) |
| Lot size | 65 |

Options: `--capital`, `--slippage`, `--bearish-exit` (also exit when DEMA 9 crosses back below DEMA 20; off by default), `--avoid-expiry-day`.

There is **no stop-loss** in the baseline, so each trade also reports its worst premium drop while held. Signals without honest data (missing minutes, contract not saved, no price at entry) are skipped with a reason. The all-capital column assumes any quantity fills at the same price, so it overstates large orders. Drawdown is measured between closed trades.

Not built yet: charts and strategy comparisons.

## Momentum score

Each interval gets a score from **−100 (strongly bearish) to +100 (strongly bullish)**, built from five parts that are each scaled to −1..+1 and shown separately, so you can always see *why*:

| Part | Weight | What it measures |
|---|---|---|
| Buildup | 35% | Buildup at each strike near ATM (table below), weighted by \|ΔOI\| and closeness to ATM |
| OI flow | 25% | Put ΔOI vs call ΔOI within 5 strikes of ATM this interval; more put writing = bullish |
| Session flow | 15% | The same since the session's first traded snapshot |
| Levels | 15% | Support (max put OI) and resistance (max call OI) moving up or down |
| Spot | 10% | The underlying's own move (a 0.05% move in one interval counts as full) |

- The displayed score averages the **last 3 intervals**, so one noisy reading doesn't flip it.
- Labels: ±25 bullish/bearish, ±60 strong. **Mixed** when the parts point in opposite directions (agreement below 30%).
- **Low confidence** when spot moves against what OI suggests.
- The weights are a starting point, kept in `backend/src/config/index.ts`. The plan is to tune them once enough data is collected (see Roadmap).

## Levels and ranges

Computed from the latest snapshot alone, so they are available before the open:

- **Support / resistance**: the strike **at or below spot** with the most put OI, and **at or above spot** with the most call OI. *Immediate* levels look within 3 strikes of spot; *wider* levels within ATM ± 10.
- **Ranges** (about 68% of the time price stays inside):
  - *Next hour* and *rest of today*: a 1-σ move from ATM IV scaled to the time left, `spot × IV × √(minutes ÷ (252 × 375))`. Outside market hours: the first hour and the whole next session.
  - *To expiry*: ATM strike ± ATM straddle.

## ATM straddle

The ATM call + put premium at every snapshot. A falling straddle means time decay or falling IV (good for sellers, bad for buyers); a rising one means IV expanding or a strong move. Because the ATM strike changes as spot moves, the straddle at the **session's opening ATM strike** is tracked too, which shows decay and IV change without strike jumps.

## Before the first trades

The collector's first snapshot can come from just before 09:15, when open interest is known but no option has a price. A price of 0 means "not traded yet", never a real price:

- Momentum, the ATM straddle, "since open" changes and `npm run evaluate` start at the first snapshot with prices.
- An option without a price at either end of a comparison shows its OI change, but no premium change and no buildup label.
- Paper trades can be logged once the first snapshot with prices has arrived.

## Buildup reference

| Premium | OI | Buildup | Calls imply | Puts imply |
|---|---|---|---|---|
| ↑ | ↑ | Long buildup (LB) | bullish | bearish |
| ↓ | ↑ | Short buildup (SB) | bearish | bullish |
| ↑ | ↓ | Short covering (SC) | bullish | bearish |
| ↓ | ↓ | Long unwinding (LU) | bearish | bullish |

## Roadmap

- [x] Collector, storage, ΔOI/ΔVolume comparison, buildup, CLI report, REST API
- [x] Momentum score (−100 to +100) from buildup, OI flow, session flow, support/resistance shifts and spot
- [x] ATM straddle tracker
- [x] Angular dashboard (`frontend/`)
- [ ] Backtest: does the score predict ATM premium changes 5/15/30 minutes later? (`research/`, pandas)
