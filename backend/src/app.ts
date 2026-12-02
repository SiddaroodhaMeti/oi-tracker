import express, { type Express } from 'express';
import type { Config } from './config/index.ts';
import type { SnapshotRepository } from './interfaces/index.ts';
import { apiRoutes } from './routes/index.ts';
import type { MarketChartService } from './services/market-chart.service.ts';
import { errorHandler, notFoundHandler } from './utils/http.ts';

/** Build the Express app. Kept separate from server.ts so tests can run it without a real port. */
export function createApp(repo: SnapshotRepository, cfg: Config, charts: MarketChartService | null = null): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());
  app.use('/api', apiRoutes(repo, cfg, charts));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
