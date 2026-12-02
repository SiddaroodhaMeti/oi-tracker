/**
 * Types shared by the backend and the frontend: the data model and the JSON
 * shapes of every REST API response. Type-only: nothing here exists at runtime.
 */


export type Side = 'CE' | 'PE';

export interface Quote {
  strike: number;
  side: Side;
  oi: number;
  /** Change in OI vs the previous day's close, as NSE reports it. */
  chgOi: number;
  /** Cumulative traded volume for the day. */
  volume: number;
  ltp: number;
  chg: number;
  iv: number;
  bidPrice: number;
  bidQty: number;
  askPrice: number;
  askQty: number;
  totalBuyQty: number;
  totalSellQty: number;
}

export interface Snapshot {
  id?: number;
  symbol: string;
  /** NSE format, e.g. "08-Dec-2026". */
  expiry: string;
  /** NSE's own data time (ISO, UTC). Two snapshots with the same value hold the same data. */
  nseTime: string;
  /** When we fetched it (ISO, UTC). */
  fetchedAt: string;
  underlying: number;
  quotes: Quote[];
}

/** A snapshot without its quotes, for listings. */
export type SnapshotSummary = Omit<Snapshot, 'quotes'> & { id: number };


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

/** A price band: 1-σ move from ATM IV over a time window, or ATM ± straddle to expiry. */
export interface PriceRange {
  key: 'next-hour' | 'session' | 'expiry';
  label: string;
  /** Trading minutes the range covers; null for "to expiry". */
  minutes: number | null;
  /** Half-width of the band in points. */
  move: number;
  lower: number;
  upper: number;
}

/** Key levels from one snapshot (no comparison needed). */
export interface Levels {
  time: string;
  spot: number;
  atmStrike: number;
  /** Average of ATM call and put implied volatility, %. */
  atmIv: number | null;
  /** Strike at or below spot with the most put OI (ATM ± N strikes). */
  support: number;
  /** Strike at or above spot with the most call OI (ATM ± N strikes). */
  resistance: number;
  /** The same within 3 strikes of spot: the nearest levels that matter intraday. */
  immediateSupport: number;
  immediateResistance: number;
  /** Next hour and rest-of-session (from ATM IV), and to expiry (from the straddle). */
  ranges: PriceRange[];
  /** ATM strike ± ATM straddle: the move priced in by expiry. Null if ATM premiums are missing. */
  expectedRange: { lower: number; upper: number; straddle: number } | null;
  /** Put OI / call OI over the strikes near ATM. */
  pcr: number | null;
  callOi: number;
  putOi: number;
}

/** One OHLC candle of the index. `time` is the candle's start, ISO UTC. */
export interface Candle {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

/* ---------- REST API responses (GET /api/...) ---------- */

/** Error body for any non-2xx response. */
export interface ApiError {
  error: string;
}

/** GET /api/health */
export interface HealthResponse {
  status: 'ok';
  snapshots: number;
}

/** GET /api/snapshots/expiries */
export interface ExpiriesResponse {
  symbol: string;
  expiries: string[];
}

/** GET /api/snapshots */
export interface SnapshotListResponse {
  symbol: string;
  expiry: string;
  snapshots: SnapshotSummary[];
}

/** GET /api/snapshots/latest */
export type LatestSnapshotResponse = Snapshot & { id: number };

/** GET /api/analysis/changes (200). With only one snapshot it answers 409 with NotEnoughDataResponse. */
export type ChangesResponse = Comparison;

export interface NotEnoughDataResponse extends ApiError {
  latestNseTime?: string;
}

/** GET /api/analysis/momentum */
export interface MomentumResponse {
  symbol: string;
  expiry: string;
  /** IST date, YYYY-MM-DD. */
  date: string;
  latest: MomentumPoint | null;
  series: MomentumPoint[];
}

/** GET /api/analysis/straddle */
export interface StraddleResponse {
  symbol: string;
  expiry: string;
  date: string;
  summary: StraddleSummary | null;
  series: StraddlePoint[];
}

/** GET /api/analysis/levels */
export type LevelsResponse = Levels & { symbol: string; expiry: string };

/** GET /api/market/chart */
export interface ChartResponse {
  index: string;
  /** Candle length in minutes. */
  interval: number;
  /** Previous session's close. */
  prevClose: number;
  last: number;
  change: number;
  dayHigh: number;
  dayLow: number;
  candles: Candle[];
}

/* ---------- Paper-trade journal ---------- */

export type TradeDirection = 'bullish' | 'bearish';

/** open = still running; target / stop = that level was reached first; expired = horizon ended first. */
export type TradeStatus = 'open' | 'target' | 'stop' | 'expired';

/** POST /api/journal body. Entry spot, time and context are filled in by the server from the latest snapshot. */
export interface PaperTradeInput {
  expiry: string;
  direction: TradeDirection;
  target: number;
  stop: number;
  /** 5–375 minutes; capped at the session close (no overnight trades). */
  horizonMinutes: number;
  reason?: string;
  /** Optional option leg whose premium is tracked too. */
  option?: { side: Side; strike: number } | null;
}

/** What the dashboard showed when the trade was logged. */
export interface PaperTradeContext {
  momentumScore: number | null;
  momentumLabel: MomentumLabel | null;
  immediateSupport: number | null;
  immediateResistance: number | null;
  nextHourMove: number | null;
  sessionMove: number | null;
  atmIv: number | null;
  straddle: number | null;
  pcr: number | null;
}

export interface PaperTrade {
  id: number;
  createdAt: string;
  symbol: string;
  expiry: string;
  direction: TradeDirection;
  entryTime: string;
  entrySpot: number;
  target: number;
  stop: number;
  horizonMinutes: number;
  reason: string;
  option: { side: Side; strike: number; entryPremium: number } | null;
  context: PaperTradeContext;
  status: TradeStatus;
  exitTime: string | null;
  exitSpot: number | null;
  exitPremium: number | null;
  /** Best and worst move in the trade's favour so far, in points (mae is ≤ 0). */
  mfe: number | null;
  mae: number | null;
  /** Points won (+) or lost (−) on spot at exit, in the trade's direction. */
  points: number | null;
}

export interface JournalSummary {
  total: number;
  open: number;
  target: number;
  stop: number;
  expired: number;
  /** Targets ÷ closed trades (target + stop + expired); null with no closed trades. */
  hitRate: number | null;
  /** Average points per closed trade. */
  avgPoints: number | null;
  /** Sum of premium change (exit − entry) over closed trades with an option leg, per unit. */
  optionPremiumChange: number | null;
}

/** GET /api/journal */
export interface JournalResponse {
  trades: PaperTrade[];
  summary: JournalSummary;
}
