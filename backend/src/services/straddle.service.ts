import type { Snapshot, StraddlePoint, StraddleSummary } from '../interfaces/index.ts';
import { atmStrike } from './comparison.service.ts';

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Average IV of the legs NSE gives one for (it reports 0 when it can't work one out); 0 if neither has one. */
function averageIv(ce: number, pe: number): number {
  const known = [ce, pe].filter((iv) => iv > 0);
  return known.length ? round2(known.reduce((a, b) => a + b, 0) / known.length) : 0;
}

/** Call and put at a strike; null unless both have a price (0 means not traded yet, e.g. before 09:15). */
function legsAt(s: Snapshot, strike: number) {
  const ce = s.quotes.find((q) => q.strike === strike && q.side === 'CE');
  const pe = s.quotes.find((q) => q.strike === strike && q.side === 'PE');
  return ce && pe && ce.ltp > 0 && pe.ltp > 0 ? { ce, pe } : null;
}

/**
 * ATM straddle (ATM call + ATM put premium) for each snapshot, oldest first.
 * Also tracks the straddle at the session's opening ATM strike: the ATM strike
 * changes as spot moves, which makes the ATM series jump, while the fixed-strike
 * series shows pure time decay and IV change at one strike.
 * Snapshots without ATM prices are left out, so the session opens at the first traded straddle.
 */
export function straddleSeries(snapshots: Snapshot[]): StraddlePoint[] {
  let fixedStrike: number | null = null;
  const points: StraddlePoint[] = [];
  for (const s of snapshots) {
    const strikes = [...new Set(s.quotes.map((q) => q.strike))];
    if (!strikes.length) continue;
    const atm = atmStrike(strikes, s.underlying);
    const legs = legsAt(s, atm);
    if (!legs) continue;
    fixedStrike ??= atm;
    const fixed = legsAt(s, fixedStrike);
    points.push({
      time: s.nseTime,
      spot: s.underlying,
      atmStrike: atm,
      ceLtp: legs.ce.ltp,
      peLtp: legs.pe.ltp,
      straddle: round2(legs.ce.ltp + legs.pe.ltp),
      fixedStrike,
      fixedStraddle: fixed ? round2(fixed.ce.ltp + fixed.pe.ltp) : null,
      atmIv: averageIv(legs.ce.iv, legs.pe.iv),
    });
  }
  return points;
}

/** Latest straddle with its change since the previous snapshot and since the open. */
export function straddleSummary(series: StraddlePoint[]): StraddleSummary | null {
  const latest = series.at(-1);
  const first = series[0];
  if (!latest || !first) return null;
  const previous = series.at(-2);
  return {
    latest,
    changeFromPrevious: previous ? round2(latest.straddle - previous.straddle) : null,
    changeFromOpen: round2(latest.straddle - first.straddle),
    fixedChangeFromOpen:
      latest.fixedStraddle !== null && first.fixedStraddle !== null
        ? round2(latest.fixedStraddle - first.fixedStraddle)
        : null,
  };
}
