import type { Candle, Side } from '@oi-tracker/shared';

export interface OptionContract {
  symbol: string;
  /** NSE format, e.g. "29-Dec-2026". */
  expiry: string;
  strike: number;
  side: Side;
}

/** One saved session. */
export interface SavedDay {
  /** IST date, YYYY-MM-DD. */
  date: string;
  /** NIFTY minutes stored, out of 375. */
  indexMinutes: number;
  contracts: number;
  /** Contracts with every minute stored. */
  completeContracts: number;
}

/** Storage for 1-minute candles. Ranges are fromIso <= candle time < toIso, results oldest first. */
export interface CandleRepository {
  /** Insert candles, replacing any already stored for the same minute. */
  saveIndex(symbol: string, candles: Candle[]): Promise<void>;
  saveOption(contract: OptionContract, candles: Candle[]): Promise<void>;
  index(symbol: string, fromIso: string, toIso: string): Promise<Candle[]>;
  option(contract: OptionContract, fromIso: string, toIso: string): Promise<Candle[]>;
  /** Expiries that have call candles in the range. */
  callExpiries(symbol: string, fromIso: string, toIso: string): Promise<string[]>;
  /** Every saved session, oldest first. */
  savedDays(symbol: string): Promise<SavedDay[]>;
}
