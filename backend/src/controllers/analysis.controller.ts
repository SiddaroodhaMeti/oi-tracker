import type { Request, Response } from 'express';
import type { Config } from '../config/index.ts';
import type { ComparisonBase, SnapshotRepository } from '../interfaces/index.ts';
import { latestChanges } from '../services/comparison.service.ts';
import { HttpError, queryEnum, queryInt, queryString } from '../utils/http.ts';

const BASES: readonly ComparisonBase[] = ['previous', 'open'];

/** Analysis computed from stored snapshots. */
export class AnalysisController {
  constructor(
    private readonly repo: SnapshotRepository,
    private readonly cfg: Config,
  ) {}

  /** GET /api/analysis/changes?symbol=&expiry=&base=previous|open&strikes=10 */
  changes = async (req: Request, res: Response): Promise<void> => {
    const symbol = (queryString(req, 'symbol') ?? this.cfg.symbol).toUpperCase();
    const expiry = queryString(req, 'expiry') ?? (await this.repo.expiries(symbol))[0];
    if (!expiry) throw new HttpError(404, `No snapshots saved for ${symbol}`);
    const base = queryEnum(req, 'base', BASES, 'previous');
    const strikes = queryInt(req, 'strikes', this.cfg.strikesAround, 50);

    const result = await latestChanges(this.repo, symbol, expiry, base, strikes);
    if (result.ok) {
      res.json(result.comparison);
      return;
    }
    if (result.reason === 'no-data') throw new HttpError(404, `No snapshots saved for ${symbol} ${expiry}`);
    // Only one snapshot: not an error, just nothing to compare yet.
    res.status(409).json({
      error: 'Only one snapshot so far; changes appear once NSE publishes newer data',
      latestNseTime: result.latest?.nseTime,
    });
  };
}
