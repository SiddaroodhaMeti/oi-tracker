import { MARKET_CLOSE_MIN, MARKET_OPEN_MIN } from '../config/index.ts';
import type { Candle } from '../interfaces/index.ts';
import { istParts } from '../utils/time.ts';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const IST_OFFSET_MS = 330 * MINUTE_MS;

/** A price from NSE's chart feeds. NSE writes IST wall-clock time as if it were UTC (epoch ms). */
export type NseTick = readonly [istMs: number, price: number, ...rest: unknown[]];

/**
 * Turn NSE chart ticks into OHLC candles for the regular session (09:15–15:30 IST),
 * shifting NSE's IST-as-UTC times to real UTC.
 */
export function ticksToCandles(ticks: readonly NseTick[], intervalMinutes: number): Candle[] {
  const candles: Candle[] = [];
  let current: Candle | null = null;
  let currentStart = NaN;
  for (const [istMs, price] of ticks) {
    if (!Number.isFinite(price) || price <= 0) continue;
    const minuteOfDay = Math.floor((istMs % DAY_MS) / MINUTE_MS);
    if (minuteOfDay < MARKET_OPEN_MIN || minuteOfDay >= MARKET_CLOSE_MIN) continue;
    const bucket = Math.floor((minuteOfDay - MARKET_OPEN_MIN) / intervalMinutes);
    const start = istMs - (istMs % DAY_MS) + (MARKET_OPEN_MIN + bucket * intervalMinutes) * MINUTE_MS;
    if (start !== currentStart || !current) {
      current = { time: new Date(start - IST_OFFSET_MS).toISOString(), open: price, high: price, low: price, close: price };
      candles.push(current);
      currentStart = start;
    } else {
      current.high = Math.max(current.high, price);
      current.low = Math.min(current.low, price);
      current.close = price;
    }
  }
  return candles;
}

/** A candle built from 1-minute candles. */
export interface AggregatedCandle extends Candle {
  /** When the candle is finished (ISO UTC). Nothing may act on it before this moment. */
  closedAt: string;
  /** How many 1-minute candles it was built from; fewer than expected means data is missing. */
  minutes: number;
  complete: boolean;
}

/**
 * Build N-minute candles from 1-minute candles, counted from the 09:15 IST open of each day
 * (09:15, 09:20, 09:25 ... for 5 minutes), so a candle never mixes two sessions.
 * Candles outside 09:15–15:30 are ignored. Missing minutes are not invented: the candle is
 * built from what exists and marked `complete: false`.
 */
export function aggregateCandles(candles: Candle[], intervalMinutes: number): AggregatedCandle[] {
  const session = MARKET_CLOSE_MIN - MARKET_OPEN_MIN;
  if (!Number.isInteger(intervalMinutes) || intervalMinutes < 1 || session % intervalMinutes !== 0) {
    throw new Error(`Interval must divide the ${session}-minute session evenly, got ${intervalMinutes}`);
  }
  const out: AggregatedCandle[] = [];
  let currentStart = NaN;
  let previous = -Infinity;
  for (const c of candles) {
    const t = Date.parse(c.time);
    if (Number.isNaN(t) || t % MINUTE_MS !== 0) throw new Error(`Not a 1-minute candle time: "${c.time}"`);
    if (t <= previous) throw new Error(`Candles must be in time order without duplicates (at ${c.time})`);
    previous = t;

    const minute = istParts(new Date(t)).minuteOfDay;
    if (minute < MARKET_OPEN_MIN || minute >= MARKET_CLOSE_MIN) continue;
    const start = t - ((minute - MARKET_OPEN_MIN) % intervalMinutes) * MINUTE_MS;
    const current = out.at(-1);
    if (start !== currentStart || !current) {
      currentStart = start;
      out.push({
        time: new Date(start).toISOString(),
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        closedAt: new Date(start + intervalMinutes * MINUTE_MS).toISOString(),
        minutes: 1,
        complete: intervalMinutes === 1,
      });
    } else {
      current.high = Math.max(current.high, c.high);
      current.low = Math.min(current.low, c.low);
      current.close = c.close;
      current.minutes++;
      current.complete = current.minutes === intervalMinutes;
    }
  }
  return out;
}
