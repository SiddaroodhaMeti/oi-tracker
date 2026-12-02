import express, { type Express } from 'express';
import type { Config } from './config/index.ts';
import type { SnapshotRepository } from './interfaces/index.ts';
import { apiRoutes } from './routes/index.ts';
import type { JournalService } from './services/journal.service.ts';
import type { MarketChartService } from './services/market-chart.service.ts';
import { errorHandler, notFoundHandler } from './utils/http.ts';

/** Everything the API needs. Optional services answer 503 when not provided (e.g. in tests). */
export interface AppDeps {
  cfg: Config;
  snapshots: SnapshotRepository;
  charts?: MarketChartService | null;
  journal?: JournalService | null;
}

/** Build the Express app. Kept separate from server.ts so tests can run it without a real port. */
export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));
  app.use('/api', apiRoutes(deps));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
