/** Raw shapes of the NSE API responses we use (only the fields we read). */

export interface RawLeg {
  strikePrice: number;
  expiryDate: string;
  openInterest: number;
  changeinOpenInterest: number;
  pchangeinOpenInterest: number;
  totalTradedVolume: number;
  impliedVolatility: number;
  lastPrice: number;
  change: number;
  buyPrice1: number;
  buyQuantity1: number;
  sellPrice1: number;
  sellQuantity1: number;
  totalBuyQuantity: number;
  totalSellQuantity: number;
  underlyingValue: number;
}

export interface RawRow {
  strikePrice: number;
  expiryDates: string;
  CE?: RawLeg;
  PE?: RawLeg;
}

export interface RawOptionChain {
  records: {
    data: RawRow[];
    timestamp: string;
    underlyingValue: number;
    expiryDates?: string[];
    strikePrices?: number[];
  };
  filtered?: {
    data: RawRow[];
    CE?: { totOI: number; totVol: number };
    PE?: { totOI: number; totVol: number };
  };
}

export interface RawContractInfo {
  expiryDates: string[];
  strikePrice: string[];
}

export interface RawMarketStatus {
  marketState: Array<{ market?: string; marketStatus?: string; tradeDate?: string }>;
}

/** GET /api/chart-databyindex-dynamic?index=NIFTY%2050&type=index
 *  grapthData rows are [time, price, flag]: time is IST wall-clock written as if it were UTC (epoch ms),
 *  flag "PO" = pre-open, "NM" = normal market. closePrice is the previous session's close. */
export interface RawIndexChart {
  closePrice: number;
  grapthData: Array<[number, number, string]>;
  identifier: string | null;
  name: string | null;
}

/** GET /api/chart-databyindex?index=OPTIDXNIFTY29-12-2026CE25450.00 — times as in RawIndexChart.
 *  An expired or unknown contract answers without prices. */
export interface RawContractChart {
  grapthData?: Array<[number, number]>;
}
