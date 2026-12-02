import type { Config } from '../config/index.ts';
import type { Quote, RawLeg, RawOptionChain, Side, Snapshot } from '../interfaces/index.ts';
import { istParts, nseDateKey, parseNseTimestamp } from '../utils/time.ts';
import type { NseClient } from './nse-client.service.ts';

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function toQuote(leg: RawLeg, side: Side): Quote {
  return {
    strike: num(leg.strikePrice),
    side,
    oi: num(leg.openInterest),
    chgOi: num(leg.changeinOpenInterest),
    volume: num(leg.totalTradedVolume),
    ltp: num(leg.lastPrice),
    chg: num(leg.change),
    iv: num(leg.impliedVolatility),
    bidPrice: num(leg.buyPrice1),
    bidQty: num(leg.buyQuantity1),
    askPrice: num(leg.sellPrice1),
    askQty: num(leg.sellQuantity1),
    totalBuyQty: num(leg.totalBuyQuantity),
    totalSellQty: num(leg.totalSellQuantity),
  };
}

/** Convert NSE's option-chain response into a Snapshot for one expiry. */
export function normalizeOptionChain(
  raw: RawOptionChain,
  symbol: string,
  expiry: string,
  fetchedAt: Date = new Date(),
): Snapshot {
  if (!raw?.records?.data || !raw.records.timestamp) {
    throw new Error('Option chain response is missing records.data or records.timestamp');
  }
  const quotes: Quote[] = [];
  for (const row of raw.records.data) {
    if (row.expiryDates && row.expiryDates !== expiry) continue;
    if (row.CE) quotes.push(toQuote(row.CE, 'CE'));
    if (row.PE) quotes.push(toQuote(row.PE, 'PE'));
  }
  return {
    symbol,
    expiry,
    nseTime: parseNseTimestamp(raw.records.timestamp).toISOString(),
    fetchedAt: fetchedAt.toISOString(),
    underlying: num(raw.records.underlyingValue),
    quotes,
  };
}

/** The `count` nearest expiries that have not passed yet (today's expiry counts until it ends), soonest first. */
export function nearestExpiries(expiries: string[], count: number, now: Date = new Date()): string[] {
  const today = istParts(now).dateKey;
  const upcoming = expiries
    .map((e) => ({ e, key: nseDateKey(e) }))
    .filter((x) => x.key >= today)
    .sort((a, b) => a.key - b.key)
    .slice(0, count)
    .map((x) => x.e);
  if (!upcoming.length) throw new Error('No upcoming expiry in contract info');
  return upcoming;
}

/** The nearest expiry that has not passed yet. */
export function nearestExpiry(expiries: string[], now: Date = new Date()): string {
  return nearestExpiries(expiries, 1, now)[0]!;
}

/** Fetch one option-chain snapshot from NSE. Uses the nearest expiry unless one is given. */
export async function fetchSnapshot(client: NseClient, cfg: Config, expiry?: string): Promise<Snapshot> {
  const exp = expiry ?? nearestExpiry((await client.getContractInfo(cfg.symbol)).expiryDates);
  const raw = await client.getOptionChain(cfg.instrumentType, cfg.symbol, exp);
  return normalizeOptionChain(raw, cfg.symbol, exp);
}
