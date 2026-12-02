import type { Config } from '../config/index.ts';
import type { Snapshot, SnapshotRepository } from '../interfaces/index.ts';
import { NseClient } from '../services/nse-client.service.ts';
import { fetchSnapshot, nearestExpiries } from '../services/option-chain.service.ts';
import { createLogger, log } from '../utils/logger.ts';
import { formatIst, formatIstTime, istParts } from '../utils/time.ts';
import { isMarketHours, nextTick } from './schedule.ts';

export interface CollectorOptions {
  /** Fetch even outside market hours (for testing). */
  ignoreHours?: boolean;
  /** Called after each new snapshot is saved. */
  onSaved?: (snapshot: Snapshot) => void | Promise<void>;
}

/** Poll NSE on a fixed schedule during market hours and save every new snapshot. */
export async function runCollector(cfg: Config, repo: SnapshotRepository, opts: CollectorOptions = {}): Promise<never> {
  const client = new NseClient({ baseUrl: cfg.baseUrl, log: createLogger('nse') });
  let expiries: { day: number; values: string[] } | null = null;
  let closedDay: number | null = null; // a day NSE reported as closed (holiday)

  const tick = async () => {
    const now = new Date();
    const today = istParts(now);
    if (!opts.ignoreHours) {
      if (!isMarketHours(now) || closedDay === today.dateKey) return;
      // After 09:20 the cash market must be open; if not, it's an exchange holiday.
      if (today.minuteOfDay >= 9 * 60 + 20) {
        const status = await client.getMarketStatus();
        const cm = status.marketState.find((m) => m.market === 'Capital Market');
        if (cm?.marketStatus && cm.marketStatus.toLowerCase() !== 'open') {
          closedDay = today.dateKey;
          log(`NSE reports the market as "${cm.marketStatus}" today; pausing until the next session`);
          return;
        }
      }
    }
    if (expiries?.day !== today.dateKey) {
      const info = await client.getContractInfo(cfg.symbol);
      expiries = { day: today.dateKey, values: nearestExpiries(info.expiryDates, cfg.expiriesToTrack, now) };
      log(`tracking ${cfg.symbol} expiries ${expiries.values.join(', ')}`);
    }
    // One request per expiry; a failure on one expiry doesn't stop the others.
    for (const [i, expiry] of expiries.values.entries()) {
      try {
        const snap = await fetchSnapshot(client, cfg, expiry);
        const id = await repo.save(snap);
        const dataTime = formatIstTime(new Date(snap.nseTime));
        if (id === null) {
          log(`${expiry}: no new data from NSE (still ${dataTime})`);
        } else {
          log(`${expiry}: saved snapshot #${id}, ${cfg.symbol} ${snap.underlying} @ ${dataTime}, ${snap.quotes.length} quotes`);
          if (i === 0) await opts.onSaved?.({ ...snap, id }); // report on the nearest expiry
        }
      } catch (err) {
        log(`${expiry}: fetch failed: ${(err as Error).message}`);
      }
    }
  };

  log(`collector started: ${cfg.symbol}, every ${cfg.intervalMinutes} min, MySQL database ${cfg.mysql.database}`);
  for (;;) {
    try {
      await tick();
    } catch (err) {
      log(`fetch failed: ${(err as Error).message}`);
    }
    const now = new Date();
    const next = opts.ignoreHours
      ? new Date(now.getTime() + cfg.intervalMinutes * 60_000)
      : nextTick(now, cfg.intervalMinutes, cfg.fetchOffsetSeconds);
    if (!opts.ignoreHours && !isMarketHours(next)) log(`market closed; next fetch ${formatIst(next)} IST`);
    await new Promise((r) => setTimeout(r, next.getTime() - now.getTime()));
  }
}
