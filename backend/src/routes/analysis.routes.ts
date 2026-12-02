import { Router } from 'express';
import type { AnalysisController } from '../controllers/analysis.controller.ts';

export function analysisRoutes(controller: AnalysisController): Router {
  const router = Router();
  router.get('/changes', controller.changes);
  router.get('/levels', controller.levels);
  router.get('/momentum', controller.momentum);
  router.get('/straddle', controller.straddle);
  return router;
}
