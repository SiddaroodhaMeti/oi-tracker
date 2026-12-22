import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { defaultConfig, type Config } from '../config/index.ts';
import { openDatabase } from '../db/connection.ts';
import type { ComparisonBase, SnapshotRepository } from '../interfaces/index.ts';
import { runCollector } from '../jobs/collector.job.ts';
import { MySqlCandleRepository } from '../repositories/mysql-candle.repository.ts';
import { MySqlSnapshotRepository } from '../repositories/mysql-snapshot.repository.ts';
import { runBacktest, summarizeBacktest, type OptionMarket } from '../services/backtest.service.ts';
import { latestChanges } from '../services/comparison.service.ts';
import { saveDay } from '../services/day-saver.service.ts';
import { combineDays, evaluateDay, pickDailySessions } from '../services/evaluation.service.ts';
import { computeLevels } from '../services/levels.service.ts';
import { momentumSeries } from '../services/momentum.service.ts';
import { NseClient } from '../services/nse-client.service.ts';
import { fetchSnapshot, nearestExpiries } from '../services/option-chain.service.ts';
import { loadSession } from '../services/session.service.ts';
import { straddleSeries, straddleSummary } from '../services/straddle.service.ts';
import { DomainError } from '../utils/errors.ts';
import { createLogger, log } from '../utils/logger.ts';
import { formatIst, formatIstTime, istDayRangeIso } from '../utils/time.ts';
import { renderNotes, renderSummaries, renderTrades, tradesCsv } from './backtest.renderer.ts';
import { renderDaySave, renderSavedDays } from './day-save.renderer.ts';
import { renderDay, renderTotals } from './evaluation.renderer.ts';
import { renderLevels, renderMomentum, renderStraddle } from './signals.renderer.ts';
import { renderComparison } from './table.renderer.ts';

/** oi-tracker/reports, git-ignored. */
const REPORTS_DIR = fileURLToPath(new URL('../../../reports', import.meta.url));

const USAGE = `Usage: npm run <command> -- [options]

Commands
  collect   Poll NSE during market hours and save snapshots (Ctrl+C to stop)
  once      Fetch and save a single snapshot now, then show changes
  report    Show changes between the two latest saved snapshots, plus momentum and straddle
  evaluate  Check every collected day's signals against what happened next, plus totals
  save-day  After the close: save today's 1-minute NIFTY and call-option candles for backtesting
  saved-days  List the sessions saved so far
  backtest  Replay the call-buying strategy over the saved sessions and write the trades to CSV

Options
  --symbol <SYM>          Underlying (default ${defaultConfig.symbol})
  --interval <min>        Minutes between snapshots (default ${defaultConfig.intervalMinutes})
  --strikes <n>           Strikes either side of ATM to show (default ${defaultConfig.strikesAround})
  --expiry <DD-Mon-YYYY>  Expiry to fetch or report on (default: nearest / latest with data)
  --from-open             report: compare with the session's first snapshot instead of the previous one
  --ignore-hours          collect: fetch even outside market hours (for testing)
  --days <n>              evaluate: only the last n trading days (default: all)
  --json                  evaluate: print the results as JSON
  --capital <₹>           backtest: starting capital (default 100000)
  --slippage <points>     backtest: premium points lost on each side (default 0.5)
  --bearish-exit          backtest: also exit when DEMA 9 crosses below DEMA 20
  --avoid-expiry-day      backtest: on expiry day buy next week's contract`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    symbol: { type: 'string' },
    interval: { type: 'string' },
    strikes: { type: 'string' },
    expiry: { type: 'string' },
    'from-open': { type: 'boolean', default: false },
    'ignore-hours': { type: 'boolean', default: false },
    days: { type: 'string' },
    json: { type: 'boolean', default: false },
    capital: { type: 'string' },
    slippage: { type: 'string' },
    'bearish-exit': { type: 'boolean', default: false },
    'avoid-expiry-day': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

function positiveNumber(name: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`--${name} must be a positive number`);
  return n;
}

const cfg: Config = {
  ...defaultConfig,
  symbol: values.symbol?.toUpperCase() ?? defaultConfig.symbol,
  intervalMinutes: positiveNumber('interval', values.interval, defaultConfig.intervalMinutes),
  strikesAround: Math.floor(positiveNumber('strikes', values.strikes, defaultConfig.strikesAround)),
};

async function showChanges(repo: SnapshotRepository, expiry: string, base: ComparisonBase): Promise<void> {
  const result = await latestChanges(repo, cfg.symbol, expiry, base, cfg.strikesAround);
  if (result.ok) {
    console.log(renderComparison(result.comparison));
    const session = await loadSession(repo, cfg.symbol, expiry);
    if (session) {
      const momentum = momentumSeries(session.snapshots, { strikesAround: cfg.strikesAround }).at(-1);
      const straddle = straddleSummary(straddleSeries(session.snapshots));
      console.log();
      if (momentum) console.log(renderMomentum(momentum));
      if (straddle) console.log(renderStraddle(straddle));
    }
  } else if (result.reason === 'no-data') {
    console.log(`No snapshots saved yet for ${cfg.symbol} ${expiry}.`);
  } else {
    const t = formatIstTime(new Date(result.latest!.nseTime));
    console.log(
      `Only one snapshot so far (${cfg.symbol} ${expiry}, NSE time ${t} IST). Changes appear once NSE publishes newer data.`,
    );
  }
  // Levels need only the latest snapshot, so show them even before there is anything to compare.
  const [latest] = await repo.latest(cfg.symbol, expiry, 1);
  const levels = latest ? computeLevels(latest, cfg.strikesAround) : null;
  if (levels) console.log(`
${renderLevels(levels)}`);
}

async function main(): Promise<void> {
  const command = positionals[0];
  if (values.help || !command) {
    console.log(USAGE);
    return;
  }
  const pool = await openDatabase(cfg.mysql);
  const repo = new MySqlSnapshotRepository(pool);
  process.on('SIGINT', () => {
    log('stopping');
    void pool.end().finally(() => process.exit(0));
  });

  try {
    switch (command) {
      case 'collect':
        await runCollector(cfg, repo, {
          ignoreHours: values['ignore-hours'],
          onSaved: async (snap) => {
            console.log();
            await showChanges(repo, snap.expiry, 'previous');
            console.log();
          },
        });
        break;

      case 'once': {
        const client = new NseClient({ baseUrl: cfg.baseUrl, log: createLogger('nse') });
        const expiries = values.expiry
          ? [values.expiry]
          : nearestExpiries((await client.getContractInfo(cfg.symbol)).expiryDates, cfg.expiriesToTrack);
        for (const expiry of expiries) {
          const snap = await fetchSnapshot(client, cfg, expiry);
          const id = await repo.save(snap);
          const t = formatIstTime(new Date(snap.nseTime));
          log(
            id === null
              ? `${expiry}: NSE data unchanged since the last saved snapshot (${t} IST); nothing new saved`
              : `${expiry}: saved snapshot #${id}, spot ${snap.underlying} @ ${t} IST, ${snap.quotes.length} quotes`,
          );
        }
        await showChanges(repo, expiries[0]!, 'previous');
        break;
      }

      case 'save-day': {
        const client = new NseClient({ baseUrl: cfg.baseUrl, log: createLogger('nse') });
        const result = await saveDay({ client, candles: new MySqlCandleRepository(pool), symbol: cfg.symbol, log });
        console.log(renderDaySave(result));
        if (result.failed.length || result.indexMissing.length) process.exitCode = 1;
        break;
      }

      case 'backtest': {
        const candles = new MySqlCandleRepository(pool);
        const index = await candles.index(cfg.symbol, '2000-01-01T00:00:00.000Z', '2100-01-01T00:00:00.000Z');
        if (!index.length) {
          console.log('No saved sessions to test yet. Run "npm run save-day" after 15:45 IST.');
          break;
        }
        const market: OptionMarket = {
          expiries: (date) => candles.callExpiries(cfg.symbol, istDayRangeIso(date)!.from, istDayRangeIso(date)!.to),
          candles: (contract, date) => candles.option(contract, istDayRangeIso(date)!.from, istDayRangeIso(date)!.to),
        };
        const slippage = values.slippage === undefined ? 0.5 : Number(values.slippage);
        if (!Number.isFinite(slippage) || slippage < 0) throw new Error('--slippage must be 0 or more');
        const base = {
          symbol: cfg.symbol,
          capital: positiveNumber('capital', values.capital, 100_000),
          slippage,
          bearishExit: values['bearish-exit'],
          avoidExpiryDay: values['avoid-expiry-day'],
        };
        const oneLot = await runBacktest(index, market, { ...base, lots: 1 });
        const full = await runBacktest(index, market, { ...base, lots: 'max' });

        console.log(`Sessions: ${oneLot.sessions.length} (${oneLot.sessions[0]} to ${oneLot.sessions.at(-1)}), bullish crossovers: ${oneLot.signals}\n`);
        console.log(renderTrades(oneLot));
        if (oneLot.skipped.length) {
          console.log(`\n  Signals not traded:\n${oneLot.skipped.map((s) => `    ${formatIst(new Date(s.time)).slice(0, 16)}  ${s.reason}`).join('\n')}`);
        }
        console.log(`\n${renderSummaries([
          { title: '1 lot', s: summarizeBacktest(oneLot.trades, base.capital) },
          { title: 'All capital', s: summarizeBacktest(full.trades, base.capital) },
        ])}\n`);
        console.log(renderNotes(oneLot));

        const dir = join(REPORTS_DIR, 'backtest');
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'trades-1-lot.csv'), `\uFEFF${tradesCsv(oneLot.trades)}`);
        writeFileSync(join(dir, 'trades-all-capital.csv'), `\uFEFF${tradesCsv(full.trades)}`);
        console.log(`\n  Trade logs: ${dir}`);
        break;
      }

      case 'saved-days':
        console.log(renderSavedDays(await new MySqlCandleRepository(pool).savedDays(cfg.symbol)));
        break;

      case 'report': {
        const expiry = values.expiry ?? (await repo.expiries(cfg.symbol))[0];
        if (!expiry) console.log(`No snapshots saved yet for ${cfg.symbol}. Run "npm run once" or "npm run collect" first.`);
        else await showChanges(repo, expiry, values['from-open'] ? 'open' : 'previous');
        break;
      }

      case 'evaluate': {
        // Each day is checked on its nearest expiry (unless --expiry is given), like the dashboard's default.
        let sessions = pickDailySessions(await repo.sessionIndex(cfg.symbol), values.expiry);
        if (values.days) sessions = sessions.slice(-Math.floor(positiveNumber('days', values.days, 1)));
        const days = [];
        for (const session of sessions) {
          const from = new Date(`${session.date}T00:00:00+05:30`).toISOString();
          const to = new Date(Date.parse(from) + 24 * 3600_000).toISOString();
          const day = evaluateDay(await repo.between(cfg.symbol, session.expiry, from, to), session.date, cfg.strikesAround);
          if (day) days.push(day);
        }
        if (!days.length) {
          console.log(`No day with at least two snapshots yet for ${cfg.symbol}. Run "npm run collect" during market hours.`);
          break;
        }
        const totals = combineDays(days);
        if (values.json) {
          console.log(JSON.stringify({ days, totals }, null, 2));
        } else {
          for (const day of days) console.log(`${renderDay(day)}\n`);
          console.log(renderTotals(totals));
        }
        break;
      }

      default:
        console.error(`Unknown command "${command}".\n`);
        console.log(USAGE);
        process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}

main().catch((err: Error) => {
  console.error(`Error: ${err.message}`);
  // 2 = nothing wrong, just not possible right now (e.g. save-day while the session is running).
  process.exitCode = err instanceof DomainError && err.kind === 'conflict' ? 2 : 1;
});
