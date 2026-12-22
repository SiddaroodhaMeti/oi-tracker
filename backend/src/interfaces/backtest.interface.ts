export interface BacktestConfig {
  symbol: string;
  capital: number;
  /** 'max' = as many whole lots as the money allows; a number = always that many lots. */
  lots: 'max' | number;
  /** Points lost to the bid/ask spread and delay on each side: buy this much higher, sell this much lower. */
  slippage: number;
  /** Also exit when DEMA 9 crosses back below DEMA 20 on a closed 5-minute candle. Off in the baseline. */
  bearishExit: boolean;
  /** On expiry day, buy next week's contract instead of the one expiring that afternoon. */
  avoidExpiryDay: boolean;
}

export type ExitReason = 'bollinger' | 'bearish-cross' | 'end-of-day';

export interface Charges {
  brokerage: number;
  stt: number;
  exchange: number;
  sebi: number;
  stamp: number;
  gst: number;
  total: number;
}

export interface BacktestTrade {
  number: number;
  /** IST date, YYYY-MM-DD. */
  date: string;
  /** When the crossover candle closed; the entry can't be earlier. */
  signalTime: string;
  entryTime: string;
  exitTime: string;
  spotEntry: number;
  spotExit: number;
  dema9: number;
  dema20: number;
  /** Upper band on the last candle closed before the exit. */
  upperBand: number | null;
  strike: number;
  expiry: string;
  expiryDay: boolean;
  /** Premiums actually paid and received, slippage included. */
  entryPremium: number;
  exitPremium: number;
  /** Lowest premium seen while holding, and the loss that would have been from the entry, in %. */
  lowestPremium: number;
  worstDropPct: number;
  lots: number;
  quantity: number;
  gross: number;
  charges: Charges;
  net: number;
  /** Net result as a % of the money put into the trade. */
  returnPct: number;
  capitalAfter: number;
  exitReason: ExitReason;
  /** False while DEMA still depends noticeably on where the saved data happens to begin. */
  settled: boolean;
  /** True if no exit price existed at the exit time and the last known premium was used. */
  staleExit: boolean;
}

export interface SkippedSignal {
  time: string;
  reason: string;
}

export interface BacktestResult {
  config: BacktestConfig;
  sessions: string[];
  /** Bullish crossovers found, whether traded or not. */
  signals: number;
  trades: BacktestTrade[];
  skipped: SkippedSignal[];
}

export interface BacktestSummary {
  trades: number;
  wins: number;
  losses: number;
  winRate: number | null;
  grossProfit: number;
  grossLoss: number;
  charges: number;
  net: number;
  averageWin: number | null;
  averageLoss: number | null;
  /** Net won ÷ net lost; null when nothing was lost. */
  profitFactor: number | null;
  /** Largest fall of the account from an earlier peak, measured after each closed trade. */
  maxDrawdown: number;
  maxDrawdownPct: number;
  maxLossesInRow: number;
  largestWin: number | null;
  largestLoss: number | null;
  averageMinutes: number | null;
  endingCapital: number;
  months: Array<{ month: string; trades: number; net: number }>;
  exits: Partial<Record<ExitReason, number>>;
  expiryDay: { trades: number; net: number };
}
