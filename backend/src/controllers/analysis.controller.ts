import type { Request, Response } from 'express';
import type { Config } from '../config/index.ts';
import type {
  ChangesResponse,
  ComparisonBase,
  LevelsResponse,
  MomentumResponse,
  NotEnoughDataResponse,
  SnapshotRepository,
  StraddleResponse,
} from '../interfaces/index.ts';
import { latestChanges } from '../services/comparison.service.ts';
import { computeLevels } from '../services/levels.service.ts';
import { momentumSeries } from '../services/momentum.service.ts';
import { loadSession, type Session } from '../services/session.service.ts';
import { straddleSeries, straddleSummary } from '../services/straddle.service.ts';
import { HttpError, queryEnum, queryInt, queryString } from '../utils/http.ts';

const BASES: readonly ComparisonBase[] = ['previous', 'open'];

/** Analysis computed from stored snapshots. */
export class AnalysisController {
  constructor(
    private readonly repo: SnapshotRepository,
    private readonly cfg: Config,
  ) {}

  private async target(req: Request): Promise<{ symbol: string; expiry: string }> {
    const symbol = (queryString(req, 'symbol') ?? this.cfg.symbol).toUpperCase();
    const expiry = queryString(req, 'expiry') ?? (await this.repo.expiries(symbol))[0];
    if (!expiry) throw new HttpError(404, `No snapshots saved for ${symbol}`);
    return { symbol, expiry };
  }

  /** The session for ?date=YYYY-MM-DD (default: latest day with data). */
  private async session(req: Request): Promise<Session> {
    const { symbol, expiry } = await this.target(req);
    const date = queryString(req, 'date');
    if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, '"date" must be YYYY-MM-DD');
    const session = await loadSession(this.repo, symbol, expiry, date);
    if (!session) throw new HttpError(404, `No snapshots saved for ${symbol} ${expiry}${date ? ` on ${date}` : ''}`);
    return session;
  }

  /** GET /api/analysis/changes?symbol=&expiry=&base=previous|open&strikes=10 */
  changes = async (req: Request, res: Response): Promise<void> => {
    const { symbol, expiry } = await this.target(req);
    const base = queryEnum(req, 'base', BASES, 'previous');
    const strikes = queryInt(req, 'strikes', this.cfg.strikesAround, 50);

    const result = await latestChanges(this.repo, symbol, expiry, base, strikes);
    if (result.ok) {
      res.json(result.comparison satisfies ChangesResponse);
      return;
    }
    if (result.reason === 'no-data') throw new HttpError(404, `No snapshots saved for ${symbol} ${expiry}`);
    // Only one snapshot: not an error, just nothing to compare yet.
    res.status(409).json({
      error: 'Only one snapshot so far; changes appear once NSE publishes newer data',
      latestNseTime: result.latest?.nseTime,
    } satisfies NotEnoughDataResponse);
  };

  /** GET /api/analysis/levels?symbol=&expiry=&strikes=10  (from the latest snapshot alone) */
  levels = async (req: Request, res: Response): Promise<void> => {
    const { symbol, expiry } = await this.target(req);
    const strikes = queryInt(req, 'strikes', this.cfg.strikesAround, 50);
    const [latest] = await this.repo.latest(symbol, expiry, 1);
    const levels = latest ? computeLevels(latest, strikes) : null;
    if (!levels) throw new HttpError(404, `No snapshots saved for ${symbol} ${expiry}`);
    res.json({ symbol, expiry, ...levels } satisfies LevelsResponse);
  };

  /** GET /api/analysis/momentum?symbol=&expiry=&date=YYYY-MM-DD&strikes=10 */
  momentum = async (req: Request, res: Response): Promise<void> => {
    const strikes = queryInt(req, 'strikes', this.cfg.strikesAround, 50);
    const { symbol, expiry, date, snapshots } = await this.session(req);
    const series = momentumSeries(snapshots, { strikesAround: strikes });
    res.json({ symbol, expiry, date, latest: series.at(-1) ?? null, series } satisfies MomentumResponse);
  };

  /** GET /api/analysis/straddle?symbol=&expiry=&date=YYYY-MM-DD */
  straddle = async (req: Request, res: Response): Promise<void> => {
    const { symbol, expiry, date, snapshots } = await this.session(req);
    const series = straddleSeries(snapshots);
    res.json({ symbol, expiry, date, summary: straddleSummary(series), series } satisfies StraddleResponse);
  };
}
