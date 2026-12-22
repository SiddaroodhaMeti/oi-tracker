import type {
  Comparison,
  ComparisonBase,
  Quote,
  Side,
  SideTotals,
  Snapshot,
  SnapshotRepository,
  StrikeChange,
} from '../interfaces/index.ts';
import { sessionStartIso } from '../utils/time.ts';
import { classifyBuildup, marketBias } from './buildup.service.ts';

const key = (strike: number, side: Side) => `${strike}:${side}`;

/** False for a pre-open snapshot (before 09:15), where no option has a price yet. */
export const hasTraded = (s: Snapshot): boolean => s.quotes.some((q) => q.ltp > 0);

/** Strike nearest the underlying price. */
export function atmStrike(strikes: number[], underlying: number): number {
  let best = strikes[0];
  if (best === undefined) throw new Error('No strikes');
  for (const s of strikes) if (Math.abs(s - underlying) < Math.abs(best - underlying)) best = s;
  return best;
}

/**
 * Compare two snapshots of the same expiry: change in OI, volume and premium
 * per strike, for `strikesAround` strikes either side of the current ATM.
 */
export function compareSnapshots(prev: Snapshot, curr: Snapshot, strikesAround: number): Comparison {
  if (prev.symbol !== curr.symbol || prev.expiry !== curr.expiry) {
    throw new Error('Snapshots are for different symbols or expiries');
  }
  const minutes = (Date.parse(curr.nseTime) - Date.parse(prev.nseTime)) / 60_000;
  const before = new Map<string, Quote>(prev.quotes.map((q) => [key(q.strike, q.side), q]));

  const allStrikes = [...new Set(curr.quotes.map((q) => q.strike))].sort((a, b) => a - b);
  const atm = atmStrike(allStrikes, curr.underlying);
  const atmIdx = allStrikes.indexOf(atm);
  const shown = allStrikes.slice(Math.max(0, atmIdx - strikesAround), atmIdx + strikesAround + 1);
  const shownSet = new Set(shown);

  const byStrike = new Map<number, StrikeChange>(shown.map((s) => [s, { strike: s, isAtm: s === atm }]));
  const totals: Record<Side, SideTotals> = { CE: { dOi: 0, dVolume: 0 }, PE: { dOi: 0, dVolume: 0 } };
  const perMin = (v: number) => (minutes > 0 ? v / minutes : 0);

  for (const q of curr.quotes) {
    if (!shownSet.has(q.strike)) continue;
    const p = before.get(key(q.strike, q.side));
    const dOi = p ? q.oi - p.oi : 0;
    // Volume is cumulative for the day; a drop means a new session started.
    const dVolume = p && q.volume >= p.volume ? q.volume - p.volume : 0;
    // A price of 0 means "not traded yet", so there is no change to measure (and no buildup to name).
    const dLtp = p && p.ltp > 0 && q.ltp > 0 ? q.ltp - p.ltp : 0;
    const buildup = classifyBuildup(dLtp, dOi);
    byStrike.get(q.strike)![q.side] = {
      oi: q.oi,
      ltp: q.ltp,
      dOi,
      dVolume,
      dLtp,
      dOiPerMin: perMin(dOi),
      dVolumePerMin: perMin(dVolume),
      buildup,
      bias: marketBias(q.side, buildup),
    };
    totals[q.side].dOi += dOi;
    totals[q.side].dVolume += dVolume;
  }

  return {
    symbol: curr.symbol,
    expiry: curr.expiry,
    fromTime: prev.nseTime,
    toTime: curr.nseTime,
    minutes,
    underlying: curr.underlying,
    dUnderlying: curr.underlying - prev.underlying,
    atmStrike: atm,
    strikes: shown.map((s) => byStrike.get(s)!),
    totals,
  };
}

export type LatestChangesResult =
  | { ok: true; comparison: Comparison }
  | { ok: false; reason: 'no-data' | 'single-snapshot'; latest?: Snapshot };

/** Compare the latest saved snapshot with the previous one, or with the session's first traded one. */
export async function latestChanges(
  repo: SnapshotRepository,
  symbol: string,
  expiry: string,
  base: ComparisonBase,
  strikesAround: number,
): Promise<LatestChangesResult> {
  const [latest, previous] = await repo.latest(symbol, expiry, 2);
  if (!latest) return { ok: false, reason: 'no-data' };
  const from = base === 'open' ? await repo.firstTradedSince(symbol, expiry, sessionStartIso(latest.nseTime)) : previous;
  if (!from || from.id === latest.id) return { ok: false, reason: 'single-snapshot', latest };
  return { ok: true, comparison: compareSnapshots(from, latest, strikesAround) };
}
