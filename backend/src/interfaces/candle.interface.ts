import type { Candle, Side } from '@oi-tracker/shared';

export interface OptionContract {
  symbol: string;
  /** NSE format, e.g. "29-Dec-2026". */
  expiry: string;
  strike: number;
  side: Side;
}

/** Storage for 1-minute candles. Ranges are fromIso <= candle time < toIso, results oldest first. */
export interface CandleRepository {
  /** Insert candles, replacing any already stored for the same minute. */
  saveIndex(symbol: string, candles: Candle[]): Promise<void>;
  saveOption(contract: OptionContract, candles: Candle[]): Promise<void>;
  index(symbol: string, fromIso: string, toIso: string): Promise<Candle[]>;
  option(contract: OptionContract, fromIso: string, toIso: string): Promise<Candle[]>;
}
