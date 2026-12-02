/** Our normalised option-chain data model. */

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
