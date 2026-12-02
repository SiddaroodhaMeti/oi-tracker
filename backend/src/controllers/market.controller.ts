import type { Request, Response } from 'express';
import type { ChartResponse } from '../interfaces/index.ts';
import { CHART_INTERVALS, type ChartInterval, type MarketChartService } from '../services/market-chart.service.ts';
import { HttpError, queryString } from '../utils/http.ts';

/** Live market data fetched from NSE on demand (not stored). */
export class MarketController {
  constructor(private readonly charts: MarketChartService | null) {}

  /** GET /api/market/chart?interval=1|3|5|15  (NIFTY 50 candles for the latest session) */
  chart = async (req: Request, res: Response): Promise<void> => {
    if (!this.charts) throw new HttpError(503, 'Market chart is not available');
    const raw = queryString(req, 'interval') ?? '3';
    const interval = Number(raw) as ChartInterval;
    if (!CHART_INTERVALS.includes(interval)) {
      throw new HttpError(400, `"interval" must be one of: ${CHART_INTERVALS.join(', ')}`);
    }
    try {
      res.json((await this.charts.chart(interval)) satisfies ChartResponse);
    } catch (err) {
      throw new HttpError(502, `Could not load the chart from NSE: ${(err as Error).message}`);
    }
  };
}
