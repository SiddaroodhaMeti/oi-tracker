import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type {
  JournalRepository,
  NewPaperTrade,
  PaperTrade,
  PaperTradeContext,
  Side,
  TradeDirection,
  TradeOutcome,
  TradeStatus,
} from '../interfaces/index.ts';
import { isoToSqlDateTime, nseDateToSql, sqlDateTimeToIso, sqlDateToNse } from '../utils/time.ts';

interface TradeRow extends RowDataPacket {
  id: number;
  created_at: string;
  symbol: string;
  expiry: string;
  direction: TradeDirection;
  entry_time: string;
  entry_spot: number;
  target: number;
  stop: number;
  horizon_minutes: number;
  reason: string;
  option_side: Side | null;
  option_strike: number | null;
  entry_premium: number | null;
  context: PaperTradeContext | string;
  status: TradeStatus;
  exit_time: string | null;
  exit_spot: number | null;
  exit_premium: number | null;
  mfe: number | null;
  mae: number | null;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

function toTrade(r: TradeRow): PaperTrade {
  const sign = r.direction === 'bullish' ? 1 : -1;
  return {
    id: r.id,
    createdAt: sqlDateTimeToIso(r.created_at),
    symbol: r.symbol,
    expiry: sqlDateToNse(r.expiry),
    direction: r.direction,
    entryTime: sqlDateTimeToIso(r.entry_time),
    entrySpot: r.entry_spot,
    target: r.target,
    stop: r.stop,
    horizonMinutes: r.horizon_minutes,
    reason: r.reason,
    option:
      r.option_side && r.option_strike !== null && r.entry_premium !== null
        ? { side: r.option_side, strike: r.option_strike, entryPremium: r.entry_premium }
        : null,
    context: typeof r.context === 'string' ? (JSON.parse(r.context) as PaperTradeContext) : r.context,
    status: r.status,
    exitTime: r.exit_time ? sqlDateTimeToIso(r.exit_time) : null,
    exitSpot: r.exit_spot,
    exitPremium: r.exit_premium,
    mfe: r.mfe,
    mae: r.mae,
    points: r.exit_spot === null ? null : round2(sign * (r.exit_spot - r.entry_spot)),
  };
}

/** MySQL implementation of JournalRepository. */
export class MySqlJournalRepository implements JournalRepository {
  constructor(private readonly pool: Pool) {}

  async create(t: NewPaperTrade): Promise<number> {
    const [res] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO paper_trades (created_at, symbol, expiry, direction, entry_time, entry_spot, target, stop,
         horizon_minutes, reason, option_side, option_strike, entry_premium, context)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        isoToSqlDateTime(t.createdAt),
        t.symbol,
        nseDateToSql(t.expiry),
        t.direction,
        isoToSqlDateTime(t.entryTime),
        t.entrySpot,
        t.target,
        t.stop,
        t.horizonMinutes,
        t.reason,
        t.option?.side ?? null,
        t.option?.strike ?? null,
        t.option?.entryPremium ?? null,
        JSON.stringify(t.context),
      ],
    );
    return res.insertId;
  }

  async get(id: number): Promise<PaperTrade | null> {
    const [rows] = await this.pool.query<TradeRow[]>('SELECT * FROM paper_trades WHERE id = ?', [id]);
    return rows[0] ? toTrade(rows[0]) : null;
  }

  async list(fromIso?: string, toIso?: string): Promise<PaperTrade[]> {
    const [rows] =
      fromIso && toIso
        ? await this.pool.query<TradeRow[]>(
            'SELECT * FROM paper_trades WHERE created_at >= ? AND created_at < ? ORDER BY created_at DESC, id DESC',
            [isoToSqlDateTime(fromIso), isoToSqlDateTime(toIso)],
          )
        : await this.pool.query<TradeRow[]>('SELECT * FROM paper_trades ORDER BY created_at DESC, id DESC');
    return rows.map(toTrade);
  }

  async updateOutcome(id: number, o: TradeOutcome): Promise<void> {
    await this.pool.execute(
      `UPDATE paper_trades SET status = ?, exit_time = ?, exit_spot = ?, exit_premium = ?, mfe = ?, mae = ? WHERE id = ?`,
      [o.status, o.exitTime ? isoToSqlDateTime(o.exitTime) : null, o.exitSpot, o.exitPremium, o.mfe, o.mae, id],
    );
  }

  async delete(id: number): Promise<boolean> {
    const [res] = await this.pool.execute<ResultSetHeader>('DELETE FROM paper_trades WHERE id = ?', [id]);
    return res.affectedRows > 0;
  }
}
