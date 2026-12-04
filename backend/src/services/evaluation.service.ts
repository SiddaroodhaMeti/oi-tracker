import { momentumSettings } from '../config/index.ts';
import type {
  CorrelationSums,
  DayEvaluation,
  EvaluationTotals,
  MomentumCheck,
  MomentumLabel,
  SessionIndexEntry,
  Snapshot,
} from '../interfaces/index.ts';
import { nseDateKey } from '../utils/time.ts';
import { computeLevels } from './levels.service.ts';
import { momentumSeries } from './momentum.service.ts';
import { straddleSeries } from './straddle.service.ts';

const MINUTE_MS = 60_000;
/** Spot this close to a level counts as "testing" it. */
export const LEVEL_TEST_PTS = 30;
/** Beyond the level by this much counts as a break. */
export const LEVEL_BREAK_PTS = 10;
export const MOMENTUM_HORIZONS = [15, 30];

const round2 = (v: number) => Math.round(v * 100) / 100;
const t = (s: { nseTime: string }) => Date.parse(s.nseTime);

function emptyCorr(): CorrelationSums {
  return { n: 0, sumX: 0, sumY: 0, sumXY: 0, sumX2: 0, sumY2: 0 };
}

function addCorr(c: CorrelationSums, x: number, y: number): void {
  c.n++;
  c.sumX += x;
  c.sumY += y;
  c.sumXY += x * y;
  c.sumX2 += x * x;
  c.sumY2 += y * y;
}

/** Pearson correlation from running sums; null when undefined (fewer than 3 pairs or no variation). */
export function correlation(c: CorrelationSums): number | null {
  if (c.n < 3) return null;
  const cov = c.sumXY - (c.sumX * c.sumY) / c.n;
  const vx = c.sumX2 - (c.sumX * c.sumX) / c.n;
  const vy = c.sumY2 - (c.sumY * c.sumY) / c.n;
  return vx > 0 && vy > 0 ? cov / Math.sqrt(vx * vy) : null;
}

/** Half-width of a 95% interval around a measured rate, from sample size alone (worst case p = 0.5). */
export function margin95(n: number): number | null {
  return n > 0 ? 1.96 * Math.sqrt(0.25 / n) : null;
}

/** For each trading day, the nearest expiry that still had time to run (the one the dashboard defaults to). */
export function pickDailySessions(index: SessionIndexEntry[], expiry?: string): SessionIndexEntry[] {
  const byDate = new Map<string, SessionIndexEntry[]>();
  for (const e of index) {
    if (expiry && e.expiry !== expiry) continue;
    const day = Number(e.date.replaceAll('-', ''));
    if (nseDateKey(e.expiry) < day) continue;
    byDate.set(e.date, [...(byDate.get(e.date) ?? []), e]);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, list]) => list.sort((a, b) => nseDateKey(a.expiry) - nseDateKey(b.expiry))[0]!);
}

/**
 * Check one session's signals against what happened next:
 * how often NSE data changed, whether the next-hour range held, whether immediate
 * support/resistance held, whether the momentum score's direction matched the next
 * 15/30 minutes, how fast the straddle decayed, and where OI was added.
 * `snapshots` must be one day of one expiry, oldest first.
 */
export function evaluateDay(snapshots: Snapshot[], date: string, strikesAround: number): DayEvaluation | null {
  const first = snapshots[0];
  const last = snapshots.at(-1);
  if (!first || !last || snapshots.length < 2) return null;

  // 1. Gaps between NSE data updates.
  const updateGaps: Record<number, number> = {};
  for (let i = 1; i < snapshots.length; i++) {
    const g = Math.round((t(snapshots[i]!) - t(snapshots[i - 1]!)) / MINUTE_MS);
    updateGaps[g] = (updateGaps[g] ?? 0) + 1;
  }

  const levels = snapshots.map((s) => computeLevels(s, strikesAround));
  const within = (from: number, minutes: number) =>
    snapshots.filter((x) => t(x) > from && t(x) <= from + minutes * MINUTE_MS);

  // 2. Next-hour range.
  const nextHour = { tested: 0, endInside: 0, neverLeft: 0, firstMove: null as number | null };
  // 3. Immediate support / resistance.
  const support = { tests: 0, broke: 0 };
  const resistance = { tests: 0, broke: 0 };

  snapshots.forEach((s, i) => {
    const l = levels[i];
    if (!l) return;
    const band = l.ranges.find((r) => r.key === 'next-hour');
    if (band) {
      nextHour.firstMove ??= round2(band.move);
      const hour = within(t(s), 60);
      if (hour.length && t(hour.at(-1)!) >= t(s) + 55 * MINUTE_MS) {
        nextHour.tested++;
        const end = hour.at(-1)!.underlying;
        if (end >= band.lower && end <= band.upper) nextHour.endInside++;
        if (hour.every((x) => x.underlying >= band.lower && x.underlying <= band.upper)) nextHour.neverLeft++;
      }
    }
    const half = within(t(s), 30);
    if (!half.length || t(half.at(-1)!) < t(s) + 25 * MINUTE_MS) return;
    if (s.underlying - l.immediateSupport <= LEVEL_TEST_PTS) {
      support.tests++;
      if (half.some((x) => x.underlying < l.immediateSupport - LEVEL_BREAK_PTS)) support.broke++;
    }
    if (l.immediateResistance - s.underlying <= LEVEL_TEST_PTS) {
      resistance.tests++;
      if (half.some((x) => x.underlying > l.immediateResistance + LEVEL_BREAK_PTS)) resistance.broke++;
    }
  });

  // 4. Momentum direction vs the move that followed.
  const series = momentumSeries(snapshots, { strikesAround });
  const momentum: MomentumCheck[] = MOMENTUM_HORIZONS.map((minutes) => {
    const check: MomentumCheck = { minutes, n: 0, agree: 0, strongN: 0, strongAgree: 0, corr: emptyCorr() };
    for (const p of series) {
      const target = Date.parse(p.time) + minutes * MINUTE_MS;
      // The first snapshot at (or a minute before) the horizon, and not after a long gap.
      const later = snapshots.find((x) => t(x) >= target - MINUTE_MS);
      if (!later || t(later) > target + 5 * MINUTE_MS) continue;
      const move = later.underlying - p.spot;
      addCorr(check.corr, p.score, move);
      if (p.score === 0 || move === 0) continue;
      const agrees = Math.sign(p.score) === Math.sign(move);
      check.n++;
      if (agrees) check.agree++;
      if (Math.abs(p.score) >= momentumSettings.threshold) {
        check.strongN++;
        if (agrees) check.strongAgree++;
      }
    }
    return check;
  });
  const labels: Partial<Record<MomentumLabel, number>> = {};
  for (const p of series) labels[p.label] = (labels[p.label] ?? 0) + 1;

  // 5. Straddle at the opening strike.
  const st = straddleSeries(snapshots);
  const s0 = st[0];
  const s1 = st.at(-1);
  const hours = (t(last) - t(first)) / (60 * MINUTE_MS);
  const straddle =
    s0 && s1 && s0.fixedStraddle !== null && s1.fixedStraddle !== null && hours > 0
      ? {
          strike: s0.fixedStrike,
          first: s0.fixedStraddle,
          last: s1.fixedStraddle,
          perHour: round2((s1.fixedStraddle - s0.fixedStraddle) / hours),
          ivFirst: s0.atmIv,
          ivLast: s1.atmIv,
        }
      : null;

  // 6. Where OI was added over the session.
  const topAdded = (side: 'CE' | 'PE') => {
    const before = new Map(first.quotes.filter((q) => q.side === side).map((q) => [q.strike, q.oi]));
    return last.quotes
      .filter((q) => q.side === side && before.has(q.strike))
      .map((q) => ({ strike: q.strike, added: q.oi - before.get(q.strike)! }))
      .sort((a, b) => b.added - a.added)
      .slice(0, 3);
  };

  return {
    date,
    expiry: first.expiry,
    snapshots: snapshots.length,
    firstTime: first.nseTime,
    lastTime: last.nseTime,
    spotFirst: first.underlying,
    spotLast: last.underlying,
    updateGaps,
    nextHour,
    support,
    resistance,
    momentum,
    labels,
    straddle,
    oiAdded: { calls: topAdded('CE'), puts: topAdded('PE') },
  };
}

/** Pool all days: counts are summed, correlations combined from their running sums. */
export function combineDays(days: DayEvaluation[]): EvaluationTotals {
  const totals: EvaluationTotals = {
    days: days.length,
    snapshots: 0,
    updateGaps: {},
    nextHour: { tested: 0, endInside: 0, neverLeft: 0 },
    support: { tests: 0, broke: 0 },
    resistance: { tests: 0, broke: 0 },
    momentum: MOMENTUM_HORIZONS.map((minutes) => ({ minutes, n: 0, agree: 0, strongN: 0, strongAgree: 0, corr: emptyCorr() })),
    labels: {},
    straddlePerHour: null,
  };
  let decay = 0;
  let decayDays = 0;
  for (const d of days) {
    totals.snapshots += d.snapshots;
    for (const [g, n] of Object.entries(d.updateGaps)) totals.updateGaps[Number(g)] = (totals.updateGaps[Number(g)] ?? 0) + n;
    totals.nextHour.tested += d.nextHour.tested;
    totals.nextHour.endInside += d.nextHour.endInside;
    totals.nextHour.neverLeft += d.nextHour.neverLeft;
    totals.support.tests += d.support.tests;
    totals.support.broke += d.support.broke;
    totals.resistance.tests += d.resistance.tests;
    totals.resistance.broke += d.resistance.broke;
    d.momentum.forEach((m, i) => {
      const t0 = totals.momentum[i]!;
      t0.n += m.n;
      t0.agree += m.agree;
      t0.strongN += m.strongN;
      t0.strongAgree += m.strongAgree;
      for (const k of Object.keys(t0.corr) as Array<keyof CorrelationSums>) t0.corr[k] += m.corr[k];
    });
    for (const [label, n] of Object.entries(d.labels)) {
      const key = label as MomentumLabel;
      totals.labels[key] = (totals.labels[key] ?? 0) + (n ?? 0);
    }
    if (d.straddle) {
      decay += d.straddle.perHour;
      decayDays++;
    }
  }
  totals.straddlePerHour = decayDays ? round2(decay / decayDays) : null;
  return totals;
}
