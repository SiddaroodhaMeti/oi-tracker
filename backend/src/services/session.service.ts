import type { Snapshot, SnapshotRepository } from '../interfaces/index.ts';
import { istDayRangeIso } from '../utils/time.ts';

export interface Session {
  symbol: string;
  expiry: string;
  /** IST date, YYYY-MM-DD. */
  date: string;
  /** All snapshots of that IST day, oldest first. */
  snapshots: Snapshot[];
}

/**
 * Load one trading day's snapshots. `date` is an IST date (YYYY-MM-DD);
 * by default the day of the latest stored snapshot. Returns null if there is no data.
 */
export async function loadSession(
  repo: SnapshotRepository,
  symbol: string,
  expiry: string,
  date?: string,
): Promise<Session | null> {
  const anchor = date ?? (await repo.latest(symbol, expiry, 1))[0]?.nseTime;
  if (!anchor) return null;
  const range = istDayRangeIso(anchor);
  if (!range) throw new Error(`Invalid date "${anchor}"`);
  const snapshots = await repo.between(symbol, expiry, range.from, range.to);
  if (!snapshots.length) return null;
  // The IST date of the range start (+05:30 shifts 18:30Z back to midnight IST).
  const istDate = new Date(Date.parse(range.from) + 330 * 60_000).toISOString().slice(0, 10);
  return { symbol, expiry, date: istDate, snapshots };
}
