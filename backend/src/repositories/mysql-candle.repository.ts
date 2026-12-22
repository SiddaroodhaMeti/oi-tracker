import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { Candle, CandleRepository, OptionContract } from '../interfaces/index.ts';
import { isoToSqlDateTime, nseDateToSql, sqlDateTimeToIso } from '../utils/time.ts';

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

  async option(k: OptionContract, fromIso: string, toIso: string): Promise<Candle[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT candle_time, open, high, low, close FROM option_candles
       WHERE symbol = ? AND expiry = ? AND strike = ? AND side = ? AND candle_time >= ? AND candle_time < ? ORDER BY candle_time`,
      [k.symbol, nseDateToSql(k.expiry), k.strike, k.side, isoToSqlDateTime(fromIso), isoToSqlDateTime(toIso)],
    );
    return rows.map(toCandle);
  }
}
