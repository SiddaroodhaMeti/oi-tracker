import { Router } from 'express';
import type { AppDeps } from '../app.ts';
import { AnalysisController } from '../controllers/analysis.controller.ts';
import { JournalController } from '../controllers/journal.controller.ts';
import { MarketController } from '../controllers/market.controller.ts';
import { SnapshotController } from '../controllers/snapshot.controller.ts';
import type { HealthResponse } from '../interfaces/index.ts';
import { analysisRoutes } from './analysis.routes.ts';
import { journalRoutes } from './journal.routes.ts';
import { marketRoutes } from './market.routes.ts';
import { snapshotRoutes } from './snapshot.routes.ts';

/** All API routes, mounted under /api. */
export function apiRoutes({ cfg, snapshots, charts = null, journal = null }: AppDeps): Router {
  const router = Router();
  router.get('/health', async (_req, res) => {
    res.json({ status: 'ok', snapshots: await snapshots.count() } satisfies HealthResponse);
  });
  router.use('/snapshots', snapshotRoutes(new SnapshotController(snapshots, cfg)));
  router.use('/analysis', analysisRoutes(new AnalysisController(snapshots, cfg)));
  router.use('/market', marketRoutes(new MarketController(charts)));
  router.use('/journal', journalRoutes(new JournalController(journal)));
  return router;
}
