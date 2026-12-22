import type { Candle, ChartResponse, RawIndexChart } from '../interfaces/index.ts';
import { isMarketHours } from '../jobs/schedule.ts';
import { ticksToCandles } from './candles.service.ts';
import type { NseClient } from './nse-client.service.ts';

const MINUTE_MS = 60_000;

export const CHART_INTERVALS = [1, 3, 5, 15] as const;
export type ChartInterval = (typeof CHART_INTERVALS)[number];

/** The index feed marks pre-open ticks "PO"; only normal-market ticks ("NM") make candles. */
export function toCandles(raw: RawIndexChart, intervalMinutes: number): Candle[] {
  return ticksToCandles(raw.grapthData.filter(([, , flag]) => flag === 'NM'), intervalMinutes);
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
