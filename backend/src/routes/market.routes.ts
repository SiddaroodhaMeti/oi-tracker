import { Router } from 'express';
import type { MarketController } from '../controllers/market.controller.ts';

export function marketRoutes(controller: MarketController): Router {
  const router = Router();
  router.get('/chart', controller.chart);
  return router;
}
