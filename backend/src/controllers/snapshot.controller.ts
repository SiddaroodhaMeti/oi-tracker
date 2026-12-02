import type { Request, Response } from 'express';
import type { Config } from '../config/index.ts';
import type {
  ExpiriesResponse,
  LatestSnapshotResponse,
  SnapshotListResponse,
  SnapshotRepository,
} from '../interfaces/index.ts';
import { HttpError, queryString } from '../utils/http.ts';
import { istDayRangeIso } from '../utils/time.ts';

/** Read-only access to stored snapshots. */
export class SnapshotController {
  constructor(
    private readonly repo: SnapshotRepository,
    private readonly cfg: Config,
  ) {}

  private symbol(req: Request): string {
    return (queryString(req, 'symbol') ?? this.cfg.symbol).toUpperCase();
  }

  private async expiry(req: Request, symbol: string): Promise<string> {
    const expiry = queryString(req, 'expiry') ?? (await this.repo.expiries(symbol))[0];
    if (!expiry) throw new HttpError(404, `No snapshots saved for ${symbol}`);
    return expiry;
  }

  /** GET /api/snapshots/expiries?symbol= */
  expiries = async (req: Request, res: Response): Promise<void> => {
    const symbol = this.symbol(req);
    res.json({ symbol, expiries: await this.repo.expiries(symbol) } satisfies ExpiriesResponse);
  };

  /** GET /api/snapshots?symbol=&expiry=&date=YYYY-MM-DD  (summaries for one IST day, default: latest day) */
  list = async (req: Request, res: Response): Promise<void> => {
    const symbol = this.symbol(req);
    const expiry = await this.expiry(req, symbol);
    const date = queryString(req, 'date') ?? (await this.repo.latest(symbol, expiry, 1))[0]?.nseTime;
    if (!date) {
      res.json({ symbol, expiry, snapshots: [] } satisfies SnapshotListResponse);
      return;
    }
    const range = istDayRangeIso(date);
    if (!range) throw new HttpError(400, '"date" must be YYYY-MM-DD');
    const snapshots = await this.repo.listBetween(symbol, expiry, range.from, range.to);
    res.json({ symbol, expiry, snapshots } satisfies SnapshotListResponse);
  };

  /** GET /api/snapshots/latest?symbol=&expiry=  (full snapshot with quotes) */
  latest = async (req: Request, res: Response): Promise<void> => {
    const symbol = this.symbol(req);
    const expiry = await this.expiry(req, symbol);
    const [snapshot] = await this.repo.latest(symbol, expiry, 1);
    if (!snapshot) throw new HttpError(404, `No snapshots saved for ${symbol} ${expiry}`);
    res.json(snapshot as LatestSnapshotResponse);
  };
}
