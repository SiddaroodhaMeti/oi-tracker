import type { Pool } from 'mysql2/promise';
import { mysqlConfig } from '../src/config/index.ts';
import { openDatabase } from '../src/db/connection.ts';
import type {
  JournalRepository,
  NewPaperTrade,
  PaperTrade,
  PricePoint,
  Quote,
  Side,
  Snapshot,
  SnapshotRepository,
  SnapshotSummary,
  TradeOutcome,
} from '../src/interfaces/index.ts';

export function quote(strike: number, side: Side, over: Partial<Quote> = {}): Quote {
  return {
    strike,
    side,
    oi: 1000,
    chgOi: 0,
    volume: 5000,
    ltp: 100,
    chg: 0,
    iv: 12,
    bidPrice: 99.5,
    bidQty: 75,
    askPrice: 100.5,
    askQty: 75,
    totalBuyQty: 1000,
    totalSellQty: 1000,
    ...over,
  };
}

export function snapshot(nseTime: string, underlying: number, quotes: Quote[]): Snapshot {
  return { symbol: 'NIFTY', expiry: '08-Dec-2026', nseTime, fetchedAt: nseTime, underlying, quotes };
}

/**
 * In-memory SnapshotRepository for unit tests of services, controllers and routes,
 * so they run without a database. The MySQL repository has its own integration tests.
 */
export class InMemorySnapshotRepository implements SnapshotRepository {
  private rows: Array<Snapshot & { id: number }> = [];

  async save(s: Snapshot): Promise<number | null> {
    if (this.rows.some((r) => r.symbol === s.symbol && r.expiry === s.expiry && r.nseTime === s.nseTime)) return null;
    const id = this.rows.length + 1;
    this.rows.push({ ...s, id });
    return id;
  }

  private select(symbol: string, expiry: string) {
    return this.rows
      .filter((r) => r.symbol === symbol && r.expiry === expiry)
      .sort((a, b) => a.nseTime.localeCompare(b.nseTime));
  }

  async latest(symbol: string, expiry: string, count: number): Promise<Snapshot[]> {
    return this.select(symbol, expiry).reverse().slice(0, count);
  }

  async firstTradedSince(symbol: string, expiry: string, sinceIso: string): Promise<Snapshot | null> {
    return this.select(symbol, expiry).find((r) => r.nseTime >= sinceIso && r.quotes.some((q) => q.ltp > 0)) ?? null;
  }

  async between(symbol: string, expiry: string, fromIso: string, toIso: string): Promise<Snapshot[]> {
    return this.select(symbol, expiry).filter((r) => r.nseTime >= fromIso && r.nseTime < toIso);
  }

  async pricePath(
    symbol: string,
    expiry: string,
    fromIso: string,
    toIso: string,
    option?: { side: Side; strike: number } | null,
  ): Promise<PricePoint[]> {
    return this.select(symbol, expiry)
      .filter((r) => r.nseTime > fromIso && r.nseTime <= toIso)
      .map((r) => ({
        time: r.nseTime,
        spot: r.underlying,
        premium: option ? (r.quotes.find((q) => q.side === option.side && q.strike === option.strike)?.ltp ?? null) : null,
      }));
  }

  async listBetween(symbol: string, expiry: string, fromIso: string, toIso: string): Promise<SnapshotSummary[]> {
    return this.select(symbol, expiry)
      .filter((r) => r.nseTime >= fromIso && r.nseTime < toIso)
      .map(({ quotes: _q, ...summary }) => summary);
  }

  async sessionIndex(symbol: string) {
    const counts = new Map<string, { date: string; expiry: string; snapshots: number }>();
    for (const r of this.rows.filter((x) => x.symbol === symbol)) {
      const date = new Date(Date.parse(r.nseTime) + 330 * 60_000).toISOString().slice(0, 10);
      const key = `${date}|${r.expiry}`;
      const e = counts.get(key) ?? { date, expiry: r.expiry, snapshots: 0 };
      e.snapshots++;
      counts.set(key, e);
    }
    return [...counts.values()].sort((a, b) => a.date.localeCompare(b.date) || a.expiry.localeCompare(b.expiry));
  }

  async expiries(symbol: string): Promise<string[]> {
    const latestByExpiry = new Map<string, string>();
    for (const r of this.rows.filter((x) => x.symbol === symbol)) {
      if ((latestByExpiry.get(r.expiry) ?? '') < r.nseTime) latestByExpiry.set(r.expiry, r.nseTime);
    }
    return [...latestByExpiry].sort((a, b) => b[1].localeCompare(a[1])).map(([e]) => e);
  }

  async count(): Promise<number> {
    return this.rows.length;
  }
}

/**
 * A pool on the MySQL test database (MYSQL_TEST_DATABASE) with migrations applied
 * and tables emptied, or a reason string if MySQL isn't configured or reachable.
 */
export async function mysqlTestPool(): Promise<Pool | string> {
  const name = process.env.MYSQL_TEST_DATABASE;
  if (!name) return 'MYSQL_TEST_DATABASE is not set in backend/.env';
  if (!name.endsWith('_test')) return `refusing to use "${name}": the test database name must end in _test`;
  const cfg = mysqlConfig(name);
  try {
    const pool = await openDatabase(cfg);
    await pool.query('DELETE FROM snapshots'); // quotes cascade
    await pool.query('DELETE FROM paper_trades');
    await pool.query('DELETE FROM index_candles');
    await pool.query('DELETE FROM option_candles');
    return pool;
  } catch (err) {
    return `MySQL test database unavailable: ${(err as Error).message}`;
  }
}

/** In-memory JournalRepository for unit tests. */
export class InMemoryJournalRepository implements JournalRepository {
  private trades: PaperTrade[] = [];

  async create(t: NewPaperTrade): Promise<number> {
    const id = this.trades.length + 1;
    this.trades.push({ ...t, id, status: 'open', exitTime: null, exitSpot: null, exitPremium: null, mfe: null, mae: null, points: null });
    return id;
  }

  async get(id: number): Promise<PaperTrade | null> {
    return this.trades.find((t) => t.id === id) ?? null;
  }

  async list(fromIso?: string, toIso?: string): Promise<PaperTrade[]> {
    return this.trades
      .filter((t) => !fromIso || !toIso || (t.createdAt >= fromIso && t.createdAt < toIso))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
  }

  async updateOutcome(id: number, o: TradeOutcome): Promise<void> {
    const t = this.trades.find((x) => x.id === id);
    if (!t) return;
    const sign = t.direction === 'bullish' ? 1 : -1;
    Object.assign(t, o, { points: o.exitSpot === null ? null : Math.round(sign * (o.exitSpot - t.entrySpot) * 100) / 100 });
  }

  async delete(id: number): Promise<boolean> {
    const before = this.trades.length;
    this.trades = this.trades.filter((t) => t.id !== id);
    return this.trades.length < before;
  }
}
