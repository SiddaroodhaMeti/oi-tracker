import type { Request, Response } from 'express';
import type { JournalResponse, PaperTrade } from '../interfaces/index.ts';
import type { JournalService } from '../services/journal.service.ts';
import { HttpError, queryString } from '../utils/http.ts';
import { istDayRangeIso } from '../utils/time.ts';

/** Paper-trade journal: log, list (with outcomes) and delete hypothetical trades. */
export class JournalController {
  constructor(private readonly journal: JournalService | null) {}

  private service(): JournalService {
    if (!this.journal) throw new HttpError(503, 'Journal is not available');
    return this.journal;
  }

  /** GET /api/journal?date=YYYY-MM-DD|all  (default: today, IST) */
  list = async (req: Request, res: Response): Promise<void> => {
    const date = queryString(req, 'date') ?? new Date().toISOString();
    let range: { from: string; to: string } | null = null;
    if (date !== 'all') {
      range = istDayRangeIso(date);
      if (!range) throw new HttpError(400, '"date" must be YYYY-MM-DD or "all"');
    }
    res.json((await this.service().list(range)) satisfies JournalResponse);
  };

  /** POST /api/journal  body: PaperTradeInput */
  create = async (req: Request, res: Response): Promise<void> => {
    const trade = await this.service().create(req.body);
    res.status(201).json(trade satisfies PaperTrade);
  };

  /** DELETE /api/journal/:id */
  remove = async (req: Request, res: Response): Promise<void> => {
    const id = Number(req.params['id']);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Trade id must be a positive whole number');
    await this.service().remove(id);
    res.status(204).end();
  };
}
