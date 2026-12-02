import { momentumSettings } from '../config/index.ts';
import type {
  Comparison,
  MomentumComponents,
  MomentumLabel,
  MomentumPoint,
  MomentumWeights,
  Side,
  Snapshot,
} from '../interfaces/index.ts';
import { atmStrike, compareSnapshots } from './comparison.service.ts';

export interface MomentumOptions {
  strikesAround: number;
  weights?: MomentumWeights;
  smoothing?: number;
}

const clamp = (v: number, lo = -1, hi = 1) => Math.min(hi, Math.max(lo, v));
const round = (v: number, dp = 2) => Math.round(v * 10 ** dp) / 10 ** dp;

/** (puts − calls) / (|puts| + |calls|): +1 all put-side OI added, −1 all call-side. */
function flowRatio(putDOi: number, callDOi: number): number {
  const total = Math.abs(putDOi) + Math.abs(callDOi);
  return total === 0 ? 0 : (putDOi - callDOi) / total;
}

/** Index distance of each shown strike from ATM. */
function distances(c: Comparison): Map<number, number> {
  const atmIdx = c.strikes.findIndex((s) => s.isAtm);
  return new Map(c.strikes.map((s, i) => [s.strike, Math.abs(i - atmIdx)]));
}

/**
 * Buildup part: each leg's bullish/bearish bias weighted by |ΔOI| and by closeness
 * to ATM (weight 1 at ATM, 1/2 one strike away, 1/3 two away ...). Legs whose OI
 * changed without a clear buildup (premium unchanged) dilute the result.
 */
function buildupComponent(c: Comparison): number {
  const dist = distances(c);
  let num = 0;
  let den = 0;
  for (const s of c.strikes) {
    const w = 1 / (1 + (dist.get(s.strike) ?? 0));
    for (const leg of [s.CE, s.PE]) {
      if (!leg || leg.dOi === 0) continue;
      num += leg.bias * Math.abs(leg.dOi) * w;
      den += Math.abs(leg.dOi) * w;
    }
  }
  return den === 0 ? 0 : num / den;
}

/** Put ΔOI vs call ΔOI within `n` strikes of ATM. */
function flowComponent(c: Comparison, n: number): number {
  const dist = distances(c);
  const sum: Record<Side, number> = { CE: 0, PE: 0 };
  for (const s of c.strikes) {
    if ((dist.get(s.strike) ?? Infinity) > n) continue;
    sum.CE += s.CE?.dOi ?? 0;
    sum.PE += s.PE?.dOi ?? 0;
  }
  return flowRatio(sum.PE, sum.CE);
}

/** Strike with the highest OI on one side, within `n` strikes of ATM. */
export function maxOiStrike(s: Snapshot, side: Side, n: number): number {
  const strikes = [...new Set(s.quotes.map((q) => q.strike))].sort((a, b) => a - b);
  const atm = atmStrike(strikes, s.underlying);
  const i = strikes.indexOf(atm);
  const window = new Set(strikes.slice(Math.max(0, i - n), i + n + 1));
  let best = atm;
  let bestOi = -1;
  for (const q of s.quotes) {
    if (q.side === side && window.has(q.strike) && q.oi > bestOi) {
      best = q.strike;
      bestOi = q.oi;
    }
  }
  return best;
}

/** Typical gap between strikes near ATM (e.g. 50 for NIFTY). */
function strikeStep(s: Snapshot): number {
  const strikes = [...new Set(s.quotes.map((q) => q.strike))].sort((a, b) => a - b);
  const i = strikes.indexOf(atmStrike(strikes, s.underlying));
  const atm = strikes[i]!;
  const above = strikes[i + 1];
  const below = strikes[i - 1];
  if (above !== undefined) return above - atm;
  if (below !== undefined) return atm - below;
  return 1;
}

export interface IntervalScore {
  raw: number;
  components: MomentumComponents;
  support: number;
  resistance: number;
}

/** Score one interval (prev → curr), using `open` (the session's first snapshot) for session flow. */
export function scoreInterval(prev: Snapshot, curr: Snapshot, open: Snapshot, opts: MomentumOptions): IntervalScore {
  const w = opts.weights ?? momentumSettings.weights;
  const n = opts.strikesAround;
  const interval = compareSnapshots(prev, curr, n);
  const session = compareSnapshots(open, curr, n);

  const support = maxOiStrike(curr, 'PE', n);
  const resistance = maxOiStrike(curr, 'CE', n);
  const step = strikeStep(curr);
  const levelShift =
    (support - maxOiStrike(prev, 'PE', n) + (resistance - maxOiStrike(prev, 'CE', n))) / (2 * step);

  const components: MomentumComponents = {
    buildup: buildupComponent(interval),
    oiFlow: flowComponent(interval, Math.min(momentumSettings.flowStrikes, n)),
    sessionFlow: open === curr ? 0 : flowComponent(session, n),
    levels: clamp(levelShift),
    spot: clamp(interval.dUnderlying / (curr.underlying * momentumSettings.fullSpotMove)),
  };
  const raw =
    100 *
    (w.buildup * components.buildup +
      w.oiFlow * components.oiFlow +
      w.sessionFlow * components.sessionFlow +
      w.levels * components.levels +
      w.spot * components.spot);

  return {
    raw,
    components: {
      buildup: round(components.buildup),
      oiFlow: round(components.oiFlow),
      sessionFlow: round(components.sessionFlow),
      levels: round(components.levels),
      spot: round(components.spot),
    },
    support,
    resistance,
  };
}

/** How much the weighted parts agree: 1 = all point the same way, 0 = they cancel out. */
function agreement(c: MomentumComponents, w: MomentumWeights): { agreement: number; strength: number } {
  const keys = Object.keys(c) as Array<keyof MomentumComponents>;
  const net = keys.reduce((a, k) => a + w[k] * c[k], 0);
  const strength = keys.reduce((a, k) => a + w[k] * Math.abs(c[k]), 0);
  return { agreement: strength === 0 ? 1 : Math.abs(net) / strength, strength };
}

export function labelFor(score: number, mixed: boolean): MomentumLabel {
  const { threshold, strongThreshold } = momentumSettings;
  if (score >= strongThreshold) return 'strong-bullish';
  if (score <= -strongThreshold) return 'strong-bearish';
  if (mixed) return 'mixed';
  if (score >= threshold) return 'bullish';
  if (score <= -threshold) return 'bearish';
  return 'neutral';
}

/**
 * Momentum for every snapshot of a session after the first (oldest first in, oldest first out).
 * Each point's `score` averages the last `smoothing` raw scores so one noisy interval
 * doesn't flip the label.
 */
export function momentumSeries(snapshots: Snapshot[], opts: MomentumOptions): MomentumPoint[] {
  const w = opts.weights ?? momentumSettings.weights;
  const k = Math.max(1, opts.smoothing ?? momentumSettings.smoothing);
  const open = snapshots[0];
  if (!open) return [];

  const points: MomentumPoint[] = [];
  const raws: number[] = [];
  for (let i = 1; i < snapshots.length; i++) {
    const prev = snapshots[i - 1]!;
    const curr = snapshots[i]!;
    const s = scoreInterval(prev, curr, open, opts);
    raws.push(s.raw);
    const recent = raws.slice(-k);
    const score = recent.reduce((a, b) => a + b, 0) / recent.length;

    const { agreement: agree, strength } = agreement(s.components, w);
    const mixed = strength >= 0.2 && agree < momentumSettings.minAgreement;
    const oiSide = s.components.buildup + s.components.oiFlow;
    const lowConfidence = Math.abs(s.components.spot) >= 0.2 && Math.abs(oiSide) >= 0.2 && Math.sign(s.components.spot) !== Math.sign(oiSide);

    points.push({
      time: curr.nseTime,
      spot: curr.underlying,
      raw: round(s.raw, 1),
      score: round(score, 1),
      label: labelFor(score, mixed),
      confidence: lowConfidence ? 'low' : 'normal',
      components: s.components,
      support: s.support,
      resistance: s.resistance,
    });
  }
  return points;
}
