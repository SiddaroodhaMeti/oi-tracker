import { Router } from 'express';
import type { JournalController } from '../controllers/journal.controller.ts';

export function journalRoutes(controller: JournalController): Router {
  const router = Router();
  router.get('/', controller.list);
  router.post('/', controller.create);
  router.delete('/:id', controller.remove);
  return router;
}
