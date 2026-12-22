import { MARKET_CLOSE_MIN, MARKET_OPEN_MIN } from '../config/index.ts';
import type { Candle, CandleRepository, OptionContract } from '../interfaces/index.ts';
import { DomainError } from '../utils/errors.ts';
import { formatIst, istDayRangeIso, istParts, nseDateKey, nseDateToSql } from '../utils/time.ts';
import { ticksToCandles } from './candles.service.ts';
import { toCandles } from './market-chart.service.ts';
import type { NseClient } from './nse-client.service.ts';

/** NSE's chart name for each symbol whose days can be saved. */
const INDEX_NAMES: Record<string, string> = { NIFTY: 'NIFTY 50' };
/** This week's expiry is what the strategy trades; the next one is kept for comparisons. */
const EXPIRIES_TO_SAVE = 2;
/** Strikes are saved from this far below the day's low to this far above its high. */
const STRIKE_MARGIN = 250;
const SESSION_MINUTES = MARKET_CLOSE_MIN - MARKET_OPEN_MIN;

export interface DaySaverDeps {
  client: Pick<NseClient, 'getIndexChart' | 'getContractChart' | 'getContractInfo'>;
  candles: CandleRepository;
  symbol: string;
  log?: (msg: string) => void;
  now?: Date;
  /** Pause between contract requests, to go easy on NSE. */
  pauseMs?: number;
}

export interface DaySaveResult {
  /** IST date of the saved session, YYYY-MM-DD. */
  date: string;
  low: number;
  high: number;
  /** IST minutes ("HH:MM") with no NIFTY candle. */
  indexMissing: string[];
  expiries: string[];
  strikes: number[];
  saved: number;
  /** Already complete from an earlier run, so not fetched again. */
  alreadySaved: number;
  /** Saved, but with minutes missing. */
  incomplete: Array<{ contract: string; missing: number }>;
  /** NSE has no prices for these today (usually no such contract). */
  noData: string[];
  /** The request itself failed; running the command again retries only these. */
  failed: Array<{ contract: string; error: string }>;
}

/** NSE's name for a contract, e.g. OPTIDXNIFTY29-12-2026CE25450.00 */
export function contractIdentifier(k: OptionContract): string {
  const [y, m, d] = nseDateToSql(k.expiry).split('-');
  return `OPTIDX${k.symbol}${d}-${m}-${y}${k.side}${k.strike.toFixed(2)}`;
}

/** Session minutes (09:15 … 15:29) that have no candle, as "HH:MM" IST. */
export function missingMinutes(candles: Candle[]): string[] {
  const have = new Set(candles.map((c) => istParts(new Date(c.time)).minuteOfDay));
  const missing: string[] = [];
  for (let m = MARKET_OPEN_MIN; m < MARKET_CLOSE_MIN; m++) {
    if (!have.has(m)) missing.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  }
  return missing;
}

/**
 * Save the finished session's 1-minute candles: NIFTY, plus every call strike the strategy could
 * have bought (the day's range ± 250 points) for the two nearest expiries. NSE serves only the
 * current session, so a day that isn't saved before the next one starts cannot be recovered.
 * Safe to run again: complete contracts are skipped and the rest are retried.
 */
export async function saveDay({ client, candles, symbol, log = () => {}, now = new Date(), pauseMs = 500 }: DaySaverDeps): Promise<DaySaveResult> {
  const indexName = INDEX_NAMES[symbol];
  if (!indexName) throw new DomainError('invalid', `Saving a day supports ${Object.keys(INDEX_NAMES).join(', ')} only, not ${symbol}`);

  const index = toCandles(await client.getIndexChart(indexName), 1);
  const first = index[0];
  if (!first) throw new DomainError('conflict', 'NSE has no session prices right now. Run this after 15:45 IST on a trading day.');
  const date = formatIst(new Date(first.time)).slice(0, 10);
  const today = istParts(now);
  const session = istParts(new Date(first.time));
  if (session.dateKey === today.dateKey && today.minuteOfDay < MARKET_CLOSE_MIN + 1) {
    throw new DomainError('conflict', "Today's session isn't finished. Run this after 15:45 IST.");
  }
  await candles.saveIndex(symbol, index);
  log(`${date}: saved ${index.length} NIFTY candles`);

  const low = Math.min(...index.map((c) => c.low));
  const high = Math.max(...index.map((c) => c.high));
  const info = await client.getContractInfo(symbol);
  // Relative to the session, not to now: on expiry day the expiring contract still counts.
  const expiries = info.expiryDates
    .filter((e) => nseDateKey(e) >= session.dateKey)
    .sort((a, b) => nseDateKey(a) - nseDateKey(b))
    .slice(0, EXPIRIES_TO_SAVE);
  const strikes = [...new Set(info.strikePrice.map(Number))]
    .filter((k) => k >= low - STRIKE_MARGIN && k <= high + STRIKE_MARGIN)
    .sort((a, b) => a - b);
  if (!expiries.length || !strikes.length) throw new Error('NSE listed no expiries or strikes for this session');

  const result: DaySaveResult = {
    date, low, high, indexMissing: missingMinutes(index), expiries, strikes,
    saved: 0, alreadySaved: 0, incomplete: [], noData: [], failed: [],
  };
  const range = istDayRangeIso(date)!;
  const contracts = expiries.flatMap((expiry) => strikes.map((strike): OptionContract => ({ symbol, expiry, strike, side: 'CE' })));
  log(`fetching ${contracts.length} call contracts (${expiries.join(', ')}; strikes ${strikes[0]}–${strikes.at(-1)})`);

  for (const k of contracts) {
    const name = `${k.expiry} ${k.strike} ${k.side}`;
    if ((await candles.option(k, range.from, range.to)).length === SESSION_MINUTES) {
      result.alreadySaved++;
      continue;
    }
    try {
      const raw = await client.getContractChart(contractIdentifier(k));
      // Keep only this session, in case NSE has already moved on to another day.
      const day = ticksToCandles(raw.grapthData ?? [], 1).filter((c) => c.time >= range.from && c.time < range.to);
      if (!day.length) result.noData.push(name);
      else {
        await candles.saveOption(k, day);
        result.saved++;
        if (day.length < SESSION_MINUTES) result.incomplete.push({ contract: name, missing: SESSION_MINUTES - day.length });
      }
    } catch (err) {
      result.failed.push({ contract: name, error: (err as Error).message });
    }
    if (pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
  }
  return result;
}
