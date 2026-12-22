import type { Pool, RowDataPacket } from 'mysql2/promise';
import { MARKET_CLOSE_MIN, MARKET_OPEN_MIN } from '../config/index.ts';
import type { Candle, CandleRepository, OptionContract, SavedDay } from '../interfaces/index.ts';
import { isoToSqlDateTime, nseDateToSql, sqlDateTimeToIso, sqlDateToNse } from '../utils/time.ts';

const REPLACE_PRICES = 'ON DUPLICATE KEY UPDATE open = VALUES(open), high = VALUES(high), low = VALUES(low), close = VALUES(close)';

const toCandle = (r: RowDataPacket): Candle => ({
  time: sqlDateTimeToIso(r.candle_time as string),
  open: r.open as number,
  high: r.high as number,
  low: r.low as number,
  close: r.close as number,
});

/** MySQL implementation of CandleRepository. Each save is one statement, so it is stored whole or not at all. */
export class MySqlCandleRepository implements CandleRepository {
  constructor(private readonly pool: Pool) {}

  async saveIndex(symbol: string, candles: Candle[]): Promise<void> {
    if (!candles.length) return;
    const rows = candles.map((c) => [symbol, isoToSqlDateTime(c.time), c.open, c.high, c.low, c.close]);
    await this.pool.query(`INSERT INTO index_candles (symbol, candle_time, open, high, low, close) VALUES ? ${REPLACE_PRICES}`, [rows]);
  }

  async saveOption(k: OptionContract, candles: Candle[]): Promise<void> {
    if (!candles.length) return;
    const expiry = nseDateToSql(k.expiry);
    const rows = candles.map((c) => [k.symbol, expiry, k.strike, k.side, isoToSqlDateTime(c.time), c.open, c.high, c.low, c.close]);
    await this.pool.query(
      `INSERT INTO option_candles (symbol, expiry, strike, side, candle_time, open, high, low, close) VALUES ? ${REPLACE_PRICES}`,
      [rows],
    );
  }

  async index(symbol: string, fromIso: string, toIso: string): Promise<Candle[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT candle_time, open, high, low, close FROM index_candles
       WHERE symbol = ? AND candle_time >= ? AND candle_time < ? ORDER BY candle_time`,
      [symbol, isoToSqlDateTime(fromIso), isoToSqlDateTime(toIso)],
    );
    return rows.map(toCandle);
  }

  async callExpiries(symbol: string, fromIso: string, toIso: string): Promise<string[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT DISTINCT expiry FROM option_candles
       WHERE symbol = ? AND side = 'CE' AND candle_time >= ? AND candle_time < ? ORDER BY expiry`,
      [symbol, isoToSqlDateTime(fromIso), isoToSqlDateTime(toIso)],
    );
    return rows.map((r) => sqlDateToNse(r.expiry as string));
  }

  async savedDays(symbol: string): Promise<SavedDay[]> {
    // candle_time is UTC; the whole session falls on the same UTC and IST date.
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT i.d, i.n, COALESCE(o.contracts, 0) AS contracts, COALESCE(o.complete, 0) AS complete
       FROM (SELECT DATE(candle_time) AS d, COUNT(*) AS n FROM index_candles WHERE symbol = ? GROUP BY d) i
       LEFT JOIN (
         SELECT d, COUNT(*) AS contracts, SUM(n = ?) AS complete
         FROM (SELECT DATE(candle_time) AS d, COUNT(*) AS n FROM option_candles
               WHERE symbol = ? GROUP BY d, expiry, strike, side) c
         GROUP BY d
       ) o ON o.d = i.d
       ORDER BY i.d`,
      [symbol, MARKET_CLOSE_MIN - MARKET_OPEN_MIN, symbol],
    );
    return rows.map((r) => ({
      date: r.d as string,
      indexMinutes: Number(r.n),
      contracts: Number(r.contracts),
      completeContracts: Number(r.complete),
    }));
  }

  async option(k: OptionContract, fromIso: string, toIso: string): Promise<Candle[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT candle_time, open, high, low, close FROM option_candles
       WHERE symbol = ? AND expiry = ? AND strike = ? AND side = ? AND candle_time >= ? AND candle_time < ? ORDER BY candle_time`,
      [k.symbol, nseDateToSql(k.expiry), k.strike, k.side, isoToSqlDateTime(fromIso), isoToSqlDateTime(toIso)],
    );
    return rows.map(toCandle);
  }
}
