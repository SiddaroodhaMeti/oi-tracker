import { MARKET_CLOSE_MIN, MARKET_OPEN_MIN } from '../config/index.ts';
import type { Candle, ChartResponse, RawIndexChart } from '../interfaces/index.ts';
import { isMarketHours } from '../jobs/schedule.ts';
import type { NseClient } from './nse-client.service.ts';

const MINUTE_MS = 60_000;
const IST_OFFSET_MS = 330 * MINUTE_MS;

export const CHART_INTERVALS = [1, 3, 5, 15] as const;
export type ChartInterval = (typeof CHART_INTERVALS)[number];

/**
 * Turn NSE's per-second ticks into OHLC candles for the regular session (09:15–15:30 IST).
 * NSE writes IST wall-clock time as if it were UTC, so ticks are shifted back by 5:30.
 */
export function toCandles(raw: RawIndexChart, intervalMinutes: number): Candle[] {
  const candles: Candle[] = [];
  let current: Candle | null = null;
  let currentBucket = -1;
  for (const [istMs, price, flag] of raw.grapthData) {
    if (flag !== 'NM' || !Number.isFinite(price)) continue;
    const minuteOfDay = Math.floor((istMs % (24 * 60 * MINUTE_MS)) / MINUTE_MS);
    if (minuteOfDay < MARKET_OPEN_MIN || minuteOfDay >= MARKET_CLOSE_MIN) continue;
    const bucket = Math.floor((minuteOfDay - MARKET_OPEN_MIN) / intervalMinutes);
    if (bucket !== currentBucket || !current) {
      const dayStartIst = istMs - (istMs % (24 * 60 * MINUTE_MS));
      const bucketStartIst = dayStartIst + (MARKET_OPEN_MIN + bucket * intervalMinutes) * MINUTE_MS;
      current = { time: new Date(bucketStartIst - IST_OFFSET_MS).toISOString(), open: price, high: price, low: price, close: price };
      candles.push(current);
      currentBucket = bucket;
    } else {
      current.high = Math.max(current.high, price);
      current.low = Math.min(current.low, price);
      current.close = price;
    }
  }
  return candles;
}

export function buildChart(raw: RawIndexChart, index: string, intervalMinutes: number): ChartResponse {
  const candles = toCandles(raw, intervalMinutes);
  const last = candles.at(-1)?.close ?? raw.closePrice;
  const round2 = (v: number) => Math.round(v * 100) / 100;
  return {
    index,
    interval: intervalMinutes,
    prevClose: raw.closePrice,
    last,
    change: round2(last - raw.closePrice),
    dayHigh: candles.length ? Math.max(...candles.map((c) => c.high)) : last,
    dayLow: candles.length ? Math.min(...candles.map((c) => c.low)) : last,
    candles,
  };
}

/**
 * Fetches the index chart from NSE on demand and caches the raw ticks: for a minute
 * during market hours, for 30 minutes otherwise (the data doesn't change then).
 */
export class MarketChartService {
  private cache: { raw: RawIndexChart; fetchedAt: number } | null = null;
  private inflight: Promise<RawIndexChart> | null = null;

  constructor(
    private readonly client: NseClient,
    readonly index = 'NIFTY 50',
  ) {}

  async chart(intervalMinutes: number, now = new Date()): Promise<ChartResponse> {
    return buildChart(await this.raw(now), this.index, intervalMinutes);
  }

  private async raw(now: Date): Promise<RawIndexChart> {
    const ttl = isMarketHours(now) ? MINUTE_MS : 30 * MINUTE_MS;
    if (this.cache && now.getTime() - this.cache.fetchedAt < ttl) return this.cache.raw;
    // One NSE request at a time, even if several dashboard tabs ask together.
    this.inflight ??= this.client
      .getIndexChart(this.index)
      .then((raw) => {
        this.cache = { raw, fetchedAt: Date.now() };
        return raw;
      })
      .finally(() => {
        this.inflight = null;
      });
    return this.inflight;
  }
}
