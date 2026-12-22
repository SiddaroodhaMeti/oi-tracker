import type { MomentumLabel } from '@oi-tracker/shared';

/** Running sums for a correlation, so days can be pooled without keeping every pair. */
export interface CorrelationSums {
  n: number;
  sumX: number;
  sumY: number;
  sumXY: number;
  sumX2: number;
  sumY2: number;
}

/** Did the momentum score's sign match the spot move over the next `minutes`? */
export interface MomentumCheck {
  minutes: number;
  /** Readings with a non-zero score and a non-zero move. */
  n: number;
  agree: number;
  /** The same for |score| ≥ the "bullish/bearish" threshold. */
  strongN: number;
  strongAgree: number;
  corr: CorrelationSums;
}

export interface DayEvaluation {
  /** IST date, YYYY-MM-DD. */
  date: string;
  expiry: string;
  snapshots: number;
  firstTime: string;
  lastTime: string;
  spotFirst: number;
  spotLast: number;
  /** Minutes between consecutive NSE data times → how often that gap occurred. */
  updateGaps: Record<number, number>;
  /** Next-hour 1σ band: was spot inside 1 hour later, and did it never leave? */
  nextHour: { tested: number; endInside: number; neverLeft: number; firstMove: number | null };
  /** Spot within 30 pts of the immediate level; broken by > 10 pts within 30 minutes? */
  support: { tests: number; broke: number };
  resistance: { tests: number; broke: number };
  momentum: MomentumCheck[];
  labels: Partial<Record<MomentumLabel, number>>;
  /** Straddle at the session's opening ATM strike, first → last snapshot. */
  straddle: { strike: number; first: number; last: number; perHour: number; ivFirst: number; ivLast: number } | null;
  /** Strikes where the most OI was added over the session (first → last snapshot). */
  oiAdded: { calls: Array<{ strike: number; added: number }>; puts: Array<{ strike: number; added: number }> };
}

/** One day's share of a pooled rate. */
export interface DayRate {
  hits: number;
  n: number;
}

/** 95% half-widths of the pooled rates (0.05 = ±5 points); null when there are fewer than two days. */
export interface RateMargins {
  nextHourEndInside: number | null;
  supportHeld: number | null;
  resistanceHeld: number | null;
  /** In the order of `momentum`. */
  momentum: Array<{ all: number | null; strong: number | null }>;
}

export interface EvaluationTotals {
  days: number;
  snapshots: number;
  updateGaps: Record<number, number>;
  nextHour: { tested: number; endInside: number; neverLeft: number };
  support: { tests: number; broke: number };
  resistance: { tests: number; broke: number };
  momentum: MomentumCheck[];
  labels: Partial<Record<MomentumLabel, number>>;
  straddlePerHour: number | null;
  margins: RateMargins;
}

/** One trading day's data for one expiry. */
export interface SessionIndexEntry {
  /** IST date, YYYY-MM-DD. */
  date: string;
  expiry: string;
  snapshots: number;
}
