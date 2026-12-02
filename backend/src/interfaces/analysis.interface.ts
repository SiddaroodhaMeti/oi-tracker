import type { Side } from './snapshot.interface.ts';

/**
 * Buildup type from the direction of an option's premium and its OI over the same window.
 *   premium up,   OI up   -> long buildup   (fresh buying)
 *   premium down, OI up   -> short buildup  (fresh writing)
 *   premium up,   OI down -> short covering (writers exiting)
 *   premium down, OI down -> long unwinding (buyers exiting)
 */
export type Buildup = 'long-buildup' | 'short-buildup' | 'short-covering' | 'long-unwinding' | 'none';

/** +1 bullish for the underlying, -1 bearish, 0 neutral. */
export type Bias = -1 | 0 | 1;

export interface LegChange {
  oi: number;
  ltp: number;
  dOi: number;
  dVolume: number;
  dLtp: number;
  /** Per-minute rates, so different intervals are comparable. */
  dOiPerMin: number;
  dVolumePerMin: number;
  buildup: Buildup;
  bias: Bias;
}

export interface StrikeChange {
  strike: number;
  isAtm: boolean;
  CE?: LegChange;
  PE?: LegChange;
}

export interface SideTotals {
  dOi: number;
  dVolume: number;
}

export interface Comparison {
  symbol: string;
  expiry: string;
  fromTime: string;
  toTime: string;
  minutes: number;
  underlying: number;
  dUnderlying: number;
  atmStrike: number;
  strikes: StrikeChange[];
  /** Totals over the strikes shown (ATM ± N). */
  totals: Record<Side, SideTotals>;
}

/** What to compare the latest snapshot against. */
export type ComparisonBase = 'previous' | 'open';
