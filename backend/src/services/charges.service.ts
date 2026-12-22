import type { Charges } from '../interfaces/index.ts';

/**
 * Costs of buying and then selling NIFTY options, as rates on premium value (premium × quantity).
 * Source: zerodha.com/charges, read December 2026; STT is 0.15% since 1 April 2026.
 * Your own broker's brokerage may differ; the taxes and exchange fees are the same everywhere.
 */
export const OPTION_RATES = {
  brokeragePerOrder: 20,
  sttOnSell: 0.0015,
  exchange: 0.0003553,
  sebi: 0.000001, // ₹10 per crore
  stampOnBuy: 0.00003,
  gst: 0.18, // on brokerage + exchange + SEBI fees
  validFrom: '2026-04-01',
};

export function optionCharges(buyValue: number, sellValue: number): Charges {
  const r = OPTION_RATES;
  const turnover = buyValue + sellValue;
  const brokerage = 2 * r.brokeragePerOrder;
  const exchange = turnover * r.exchange;
  const sebi = turnover * r.sebi;
  const stt = sellValue * r.sttOnSell;
  const stamp = buyValue * r.stampOnBuy;
  const gst = (brokerage + exchange + sebi) * r.gst;
  return { brokerage, stt, exchange, sebi, stamp, gst, total: brokerage + stt + exchange + sebi + stamp + gst };
}

/** What must be in the account to buy: the premium plus the charges due on the buy order. */
export function buyCost(buyValue: number): number {
  const r = OPTION_RATES;
  const fees = r.brokeragePerOrder + buyValue * (r.exchange + r.sebi);
  return buyValue * (1 + r.stampOnBuy) + fees * (1 + r.gst);
}

/** NIFTY lot sizes, newest first. */
const NIFTY_LOTS = [{ from: '2026-01-01', size: 65 }];

export function lotSize(symbol: string, date: string): number {
  const lot = symbol === 'NIFTY' ? NIFTY_LOTS.find((l) => date >= l.from) : undefined;
  if (!lot) throw new Error(`No lot size known for ${symbol} on ${date}`);
  return lot.size;
}
