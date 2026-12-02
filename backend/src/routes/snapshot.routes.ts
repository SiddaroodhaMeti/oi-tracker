import { Router } from 'express';
import type { SnapshotController } from '../controllers/snapshot.controller.ts';

export function snapshotRoutes(controller: SnapshotController): Router {
  const router = Router();
  router.get('/', controller.list);
  router.get('/expiries', controller.expiries);
  router.get('/latest', controller.latest);
  return router;
}
