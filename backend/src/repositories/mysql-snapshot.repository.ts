import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type {
  PricePoint,
  Quote,
  SessionIndexEntry,
  Side,
  Snapshot,
  SnapshotRepository,
  SnapshotSummary,
} from '../interfaces/index.ts';
import { isoToSqlDateTime, nseDateToSql, sqlDateTimeToIso, sqlDateToNse } from '../utils/time.ts';

interface SnapshotRow extends RowDataPacket {
  id: number;
  symbol: string;
  expiry: string; // YYYY-MM-DD
  nse_time: string; // YYYY-MM-DD HH:MM:SS (UTC)
  fetched_at: string;
  underlying: number;
}

interface QuoteRow extends RowDataPacket {
  snapshot_id: number;
  strike: number;
  side: Side;
  oi: number;
  chg_oi: number;
  volume: number;
  ltp: number;
  chg: number;
  iv: number;
  bid_price: number;
  bid_qty: number;
  ask_price: number;
  ask_qty: number;
  total_buy_qty: number;
  total_sell_qty: number;
}

const SNAPSHOT_COLUMNS = 'id, symbol, expiry, nse_time, fetched_at, underlying';

const QUOTE_COLUMNS = [
  'snapshot_id', 'strike', 'side', 'oi', 'chg_oi', 'volume', 'ltp', 'chg', 'iv',
  'bid_price', 'bid_qty', 'ask_price', 'ask_qty', 'total_buy_qty', 'total_sell_qty',
] as const;

const toSummary = (r: SnapshotRow): SnapshotSummary => ({
  id: r.id,
  symbol: r.symbol,
  expiry: sqlDateToNse(r.expiry),
  nseTime: sqlDateTimeToIso(r.nse_time),
  fetchedAt: sqlDateTimeToIso(r.fetched_at),
  underlying: r.underlying,
});

const toQuote = (q: QuoteRow): Quote => ({
  strike: q.strike,
  side: q.side,
  oi: q.oi,
  chgOi: q.chg_oi,
  volume: q.volume,
  ltp: q.ltp,
  chg: q.chg,
  iv: q.iv,
  bidPrice: q.bid_price,
  bidQty: q.bid_qty,
  askPrice: q.ask_price,
  askQty: q.ask_qty,
  totalBuyQty: q.total_buy_qty,
  totalSellQty: q.total_sell_qty,
});

/** MySQL implementation of SnapshotRepository. All SQL lives here. */
export class MySqlSnapshotRepository implements SnapshotRepository {
  constructor(private readonly pool: Pool) {}

  async save(s: Snapshot): Promise<number | null> {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const [res] = await conn.execute<ResultSetHeader>(
        `INSERT IGNORE INTO snapshots (symbol, expiry, nse_time, fetched_at, underlying)
         VALUES (?, ?, ?, ?, ?)`,
        [s.symbol, nseDateToSql(s.expiry), isoToSqlDateTime(s.nseTime), isoToSqlDateTime(s.fetchedAt), s.underlying],
      );
      if (res.affectedRows === 0) {
        await conn.rollback();
        return null;
      }
      const id = res.insertId;
      if (s.quotes.length) {
        const values = s.quotes.map((q) => [
          id, q.strike, q.side, q.oi, q.chgOi, q.volume, q.ltp, q.chg, q.iv,
          q.bidPrice, q.bidQty, q.askPrice, q.askQty, q.totalBuyQty, q.totalSellQty,
        ]);
        await conn.query(`INSERT INTO quotes (${QUOTE_COLUMNS.join(', ')}) VALUES ?`, [values]);
      }
      await conn.commit();
      return id;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async latest(symbol: string, expiry: string, count: number): Promise<Snapshot[]> {
    const [rows] = await this.pool.query<SnapshotRow[]>(
      `SELECT ${SNAPSHOT_COLUMNS} FROM snapshots
       WHERE symbol = ? AND expiry = ? ORDER BY nse_time DESC LIMIT ?`,
      [symbol, nseDateToSql(expiry), count],
    );
    return this.withQuotes(rows);
  }

  async firstTradedSince(symbol: string, expiry: string, sinceIso: string): Promise<Snapshot | null> {
    const [rows] = await this.pool.query<SnapshotRow[]>(
      `SELECT ${SNAPSHOT_COLUMNS} FROM snapshots
       WHERE symbol = ? AND expiry = ? AND nse_time >= ?
         AND EXISTS (SELECT 1 FROM quotes q WHERE q.snapshot_id = snapshots.id AND q.ltp > 0)
       ORDER BY nse_time ASC LIMIT 1`,
      [symbol, nseDateToSql(expiry), isoToSqlDateTime(sinceIso)],
    );
    return (await this.withQuotes(rows))[0] ?? null;
  }

  async between(symbol: string, expiry: string, fromIso: string, toIso: string): Promise<Snapshot[]> {
    const [rows] = await this.pool.query<SnapshotRow[]>(
      `SELECT ${SNAPSHOT_COLUMNS} FROM snapshots
       WHERE symbol = ? AND expiry = ? AND nse_time >= ? AND nse_time < ? ORDER BY nse_time ASC`,
      [symbol, nseDateToSql(expiry), isoToSqlDateTime(fromIso), isoToSqlDateTime(toIso)],
    );
    return this.withQuotes(rows);
  }

  async pricePath(
    symbol: string,
    expiry: string,
    fromIso: string,
    toIso: string,
    option?: { side: Side; strike: number } | null,
  ): Promise<PricePoint[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT s.nse_time, s.underlying, q.ltp
       FROM snapshots s
       LEFT JOIN quotes q ON q.snapshot_id = s.id AND q.side = ? AND q.strike = ?
       WHERE s.symbol = ? AND s.expiry = ? AND s.nse_time > ? AND s.nse_time <= ?
       ORDER BY s.nse_time ASC`,
      [
        option?.side ?? 'CE',
        option?.strike ?? -1, // no leg: matches nothing, premium stays null
        symbol,
        nseDateToSql(expiry),
        isoToSqlDateTime(fromIso),
        isoToSqlDateTime(toIso),
      ],
    );
    return rows.map((r) => ({
      time: sqlDateTimeToIso(r.nse_time as string),
      spot: r.underlying as number,
      premium: (r.ltp as number | null) ?? null,
    }));
  }

  async listBetween(symbol: string, expiry: string, fromIso: string, toIso: string): Promise<SnapshotSummary[]> {
    const [rows] = await this.pool.query<SnapshotRow[]>(
      `SELECT ${SNAPSHOT_COLUMNS} FROM snapshots
       WHERE symbol = ? AND expiry = ? AND nse_time >= ? AND nse_time < ? ORDER BY nse_time ASC`,
      [symbol, nseDateToSql(expiry), isoToSqlDateTime(fromIso), isoToSqlDateTime(toIso)],
    );
    return rows.map(toSummary);
  }

  async sessionIndex(symbol: string): Promise<SessionIndexEntry[]> {
    // nse_time is UTC; shift by +05:30 to group by the IST trading day.
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT DATE_FORMAT(DATE_ADD(nse_time, INTERVAL 330 MINUTE), '%Y-%m-%d') AS ist_date, expiry, COUNT(*) AS n
       FROM snapshots WHERE symbol = ?
       GROUP BY ist_date, expiry ORDER BY ist_date, expiry`,
      [symbol],
    );
    return rows.map((r) => ({ date: r.ist_date as string, expiry: sqlDateToNse(r.expiry as string), snapshots: Number(r.n) }));
  }

  async expiries(symbol: string): Promise<string[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      'SELECT expiry FROM snapshots WHERE symbol = ? GROUP BY expiry ORDER BY MAX(nse_time) DESC',
      [symbol],
    );
    return rows.map((r) => sqlDateToNse(r.expiry as string));
  }

  async count(): Promise<number> {
    const [rows] = await this.pool.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM snapshots');
    return Number(rows[0]?.n ?? 0);
  }

  /** Attach quotes to snapshot rows with a single query. */
  private async withQuotes(rows: SnapshotRow[]): Promise<Snapshot[]> {
    if (!rows.length) return [];
    const [quotes] = await this.pool.query<QuoteRow[]>(
      `SELECT ${QUOTE_COLUMNS.join(', ')} FROM quotes
       WHERE snapshot_id IN (?) ORDER BY snapshot_id, strike, side`,
      [rows.map((r) => r.id)],
    );
    const bySnapshot = new Map<number, Quote[]>();
    for (const q of quotes) {
      const list = bySnapshot.get(q.snapshot_id) ?? [];
      list.push(toQuote(q));
      bySnapshot.set(q.snapshot_id, list);
    }
    return rows.map((r) => ({ ...toSummary(r), quotes: bySnapshot.get(r.id) ?? [] }));
  }
}
