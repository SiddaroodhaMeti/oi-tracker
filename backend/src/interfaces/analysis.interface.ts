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

/**
 * The five parts of the momentum score, each scaled to -1 (bearish) .. +1 (bullish).
 *   buildup     - buildup at each strike near ATM, weighted by |ΔOI| and closeness to ATM
 *   oiFlow      - put ΔOI vs call ΔOI near ATM in the last interval (put writing = bullish)
 *   sessionFlow - the same since the session's first snapshot
 *   levels      - support (max put OI) and resistance (max call OI) moving up or down
 *   spot        - the underlying's own move in the interval
 */
export interface MomentumComponents {
  buildup: number;
  oiFlow: number;
  sessionFlow: number;
  levels: number;
  spot: number;
}

export type MomentumWeights = MomentumComponents;

export type MomentumLabel = 'strong-bullish' | 'bullish' | 'neutral' | 'bearish' | 'strong-bearish' | 'mixed';

export interface MomentumPoint {
  time: string;
  spot: number;
  /** This interval's score, -100..+100. */
  raw: number;
  /** Average of the last few raw scores, -100..+100. Labels use this. */
  score: number;
  label: MomentumLabel;
  /** "low" when spot moved against what OI suggests. */
  confidence: 'normal' | 'low';
  components: MomentumComponents;
  support: number;
  resistance: number;
}

export interface StraddlePoint {
  time: string;
  spot: number;
  /** ATM strike at this snapshot, and its CE + PE premium. */
  atmStrike: number;
  ceLtp: number;
  peLtp: number;
  straddle: number;
  /** Straddle at the session's opening ATM strike, so strike changes don't cause jumps. */
  fixedStrike: number;
  fixedStraddle: number | null;
  /** Average of ATM CE and PE implied volatility, %. */
  atmIv: number;
}

export interface StraddleSummary {
  latest: StraddlePoint;
  changeFromPrevious: number | null;
  changeFromOpen: number;
  /** Change in the fixed-strike straddle since open (decay + IV, without strike jumps). */
  fixedChangeFromOpen: number | null;
}
