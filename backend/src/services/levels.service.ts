import type { Levels, Side, Snapshot } from '../interfaces/index.ts';
import { atmStrike } from './comparison.service.ts';

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Sorted strikes within `n` strikes of ATM. */
function strikeWindow(s: Snapshot, n: number): { atm: number; strikes: number[] } | null {
  const all = [...new Set(s.quotes.map((q) => q.strike))].sort((a, b) => a - b);
  if (!all.length) return null;
  const atm = atmStrike(all, s.underlying);
  const i = all.indexOf(atm);
  return { atm, strikes: all.slice(Math.max(0, i - n), i + n + 1) };
}

/** Strike with the highest OI on one side, within `n` strikes of ATM. */
export function maxOiStrike(s: Snapshot, side: Side, n: number): number {
  const w = strikeWindow(s, n);
  if (!w) throw new Error('Snapshot has no quotes');
  const inWindow = new Set(w.strikes);
  let best = w.atm;
  let bestOi = -1;
  for (const q of s.quotes) {
    if (q.side === side && inWindow.has(q.strike) && q.oi > bestOi) {
      best = q.strike;
      bestOi = q.oi;
    }
  }
  return best;
}

/**
 * Key levels from a single snapshot, so they are available before any comparison:
 * - support / resistance: the strikes with the most put / call OI near ATM
 * - expected range: ATM strike ± ATM straddle, the move the options market is pricing in by expiry
 * - PCR: total put OI / call OI over the same strikes
 */
export function computeLevels(s: Snapshot, strikesAround: number): Levels | null {
  const w = strikeWindow(s, strikesAround);
  if (!w) return null;

  const ce = s.quotes.find((q) => q.strike === w.atm && q.side === 'CE');
  const pe = s.quotes.find((q) => q.strike === w.atm && q.side === 'PE');
  const straddle = ce && pe && ce.ltp > 0 && pe.ltp > 0 ? round2(ce.ltp + pe.ltp) : null;

  const inWindow = new Set(w.strikes);
  let callOi = 0;
  let putOi = 0;
  for (const q of s.quotes) {
    if (!inWindow.has(q.strike)) continue;
    if (q.side === 'CE') callOi += q.oi;
    else putOi += q.oi;
  }

  return {
    time: s.nseTime,
    spot: s.underlying,
    atmStrike: w.atm,
    support: maxOiStrike(s, 'PE', strikesAround),
    resistance: maxOiStrike(s, 'CE', strikesAround),
    expectedRange:
      straddle === null ? null : { lower: round2(w.atm - straddle), upper: round2(w.atm + straddle), straddle },
    pcr: callOi > 0 ? round2(putOi / callOi) : null,
    callOi,
    putOi,
  };
}
