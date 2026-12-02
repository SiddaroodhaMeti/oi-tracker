import type { Pool } from 'mysql2/promise';
import { mysqlConfig } from '../src/config/index.ts';
import { openDatabase } from '../src/db/connection.ts';
import type { Quote, Side, Snapshot, SnapshotRepository, SnapshotSummary } from '../src/interfaces/index.ts';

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

  async firstSince(symbol: string, expiry: string, sinceIso: string): Promise<Snapshot | null> {
    return this.select(symbol, expiry).find((r) => r.nseTime >= sinceIso) ?? null;
  }

  async between(symbol: string, expiry: string, fromIso: string, toIso: string): Promise<Snapshot[]> {
    return this.select(symbol, expiry).filter((r) => r.nseTime >= fromIso && r.nseTime < toIso);
  }

  async listBetween(symbol: string, expiry: string, fromIso: string, toIso: string): Promise<SnapshotSummary[]> {
    return this.select(symbol, expiry)
      .filter((r) => r.nseTime >= fromIso && r.nseTime < toIso)
      .map(({ quotes: _q, ...summary }) => summary);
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
    return pool;
  } catch (err) {
    return `MySQL test database unavailable: ${(err as Error).message}`;
  }
}
