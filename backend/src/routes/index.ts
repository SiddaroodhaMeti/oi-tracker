import { Router } from 'express';
import type { Config } from '../config/index.ts';
import type { HealthResponse, SnapshotRepository } from '../interfaces/index.ts';
import { AnalysisController } from '../controllers/analysis.controller.ts';
import { MarketController } from '../controllers/market.controller.ts';
import { SnapshotController } from '../controllers/snapshot.controller.ts';
import type { MarketChartService } from '../services/market-chart.service.ts';
import { analysisRoutes } from './analysis.routes.ts';
import { marketRoutes } from './market.routes.ts';
import { snapshotRoutes } from './snapshot.routes.ts';

/** All API routes, mounted under /api. */
export function apiRoutes(repo: SnapshotRepository, cfg: Config, charts: MarketChartService | null): Router {
  const router = Router();
  router.get('/health', async (_req, res) => {
    res.json({ status: 'ok', snapshots: await repo.count() } satisfies HealthResponse);
  });
  router.use('/snapshots', snapshotRoutes(new SnapshotController(repo, cfg)));
  router.use('/analysis', analysisRoutes(new AnalysisController(repo, cfg)));
  router.use('/market', marketRoutes(new MarketController(charts)));
  return router;
}
