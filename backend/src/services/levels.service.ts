import { MARKET_CLOSE_MIN, MARKET_OPEN_MIN } from '../config/index.ts';
import type { Levels, PriceRange, Side, Snapshot } from '../interfaces/index.ts';
import { istParts } from '../utils/time.ts';
import { atmStrike } from './comparison.service.ts';

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Trading minutes in a year (252 sessions × 375 minutes), for scaling annual IV to a time window. */
const MINUTES_PER_YEAR = 252 * (MARKET_CLOSE_MIN - MARKET_OPEN_MIN);
/** Strikes either side of spot that count as "immediate" levels. */
const IMMEDIATE_STRIKES = 3;

/** Sorted strikes within `n` strikes of ATM. */
function strikeWindow(s: Snapshot, n: number): { atm: number; strikes: number[] } | null {
  const all = [...new Set(s.quotes.map((q) => q.strike))].sort((a, b) => a - b);
  if (!all.length) return null;
  const atm = atmStrike(all, s.underlying);
  const i = all.indexOf(atm);
  return { atm, strikes: all.slice(Math.max(0, i - n), i + n + 1) };
}

/**
 * Support: the strike at or below spot with the most put OI.
 * Resistance: the strike at or above spot with the most call OI.
 * Both within `n` strikes of ATM; falls back to ATM if nothing qualifies.
 */
export function maxOiStrike(s: Snapshot, side: Side, n: number): number {
  const w = strikeWindow(s, n);
  if (!w) throw new Error('Snapshot has no quotes');
  const eligible = new Set(w.strikes.filter((k) => (side === 'PE' ? k <= s.underlying : k >= s.underlying)));
  let best = w.atm;
  let bestOi = -1;
  for (const q of s.quotes) {
    if (q.side === side && eligible.has(q.strike) && q.oi > bestOi) {
      best = q.strike;
      bestOi = q.oi;
    }
  }
  return best;
}

/** 1-standard-deviation move for `minutes` of trading at an annual IV (in %). */
export function ivMove(spot: number, ivPercent: number, minutes: number): number {
  return spot * (ivPercent / 100) * Math.sqrt(minutes / MINUTES_PER_YEAR);
}

function range(key: PriceRange['key'], label: string, center: number, move: number, minutes: number | null): PriceRange {
  return { key, label, minutes, move: round2(move), lower: round2(center - move), upper: round2(center + move) };
}

/**
 * Key levels from a single snapshot, so they are available before any comparison:
 * - support / resistance: biggest put OI below spot and call OI above spot (ATM ± n strikes)
 * - immediate support / resistance: the same within 3 strikes of spot
 * - ranges: 1-σ moves from ATM IV for the next hour and the rest of the session (about 68% of
 *   the time price stays inside), plus ATM ± straddle, the move priced in by expiry
 * - PCR: total put OI / call OI over the same strikes
 */
export function computeLevels(s: Snapshot, strikesAround: number): Levels | null {
  const w = strikeWindow(s, strikesAround);
  if (!w) return null;

  const ce = s.quotes.find((q) => q.strike === w.atm && q.side === 'CE');
  const pe = s.quotes.find((q) => q.strike === w.atm && q.side === 'PE');
  const straddle = ce && pe && ce.ltp > 0 && pe.ltp > 0 ? round2(ce.ltp + pe.ltp) : null;
  const ivs = [ce?.iv, pe?.iv].filter((v): v is number => typeof v === 'number' && v > 0);
  const atmIv = ivs.length ? round2(ivs.reduce((a, b) => a + b, 0) / ivs.length) : null;

  const inWindow = new Set(w.strikes);
  let callOi = 0;
  let putOi = 0;
  for (const q of s.quotes) {
    if (!inWindow.has(q.strike)) continue;
    if (q.side === 'CE') callOi += q.oi;
    else putOi += q.oi;
  }

  // Minutes left in the session at the snapshot's time; outside the session, a full next session.
  const minute = istParts(new Date(s.nseTime)).minuteOfDay;
  const inSession = minute >= MARKET_OPEN_MIN && minute < MARKET_CLOSE_MIN;
  const restMinutes = inSession ? MARKET_CLOSE_MIN - minute : MARKET_CLOSE_MIN - MARKET_OPEN_MIN;
  const hourMinutes = Math.min(60, restMinutes);

  const ranges: PriceRange[] = [];
  if (atmIv !== null) {
    ranges.push(
      range('next-hour', inSession ? 'Next hour' : 'First hour', s.underlying, ivMove(s.underlying, atmIv, hourMinutes), hourMinutes),
      range('session', inSession ? 'Rest of today' : 'Next session', s.underlying, ivMove(s.underlying, atmIv, restMinutes), restMinutes),
    );
  }
  if (straddle !== null) ranges.push(range('expiry', 'To expiry', w.atm, straddle, null));

  return {
    time: s.nseTime,
    spot: s.underlying,
    atmStrike: w.atm,
    atmIv,
    support: maxOiStrike(s, 'PE', strikesAround),
    resistance: maxOiStrike(s, 'CE', strikesAround),
    immediateSupport: maxOiStrike(s, 'PE', IMMEDIATE_STRIKES),
    immediateResistance: maxOiStrike(s, 'CE', IMMEDIATE_STRIKES),
    expectedRange:
      straddle === null ? null : { lower: round2(w.atm - straddle), upper: round2(w.atm + straddle), straddle },
    ranges,
    pcr: callOi > 0 ? round2(putOi / callOi) : null,
    callOi,
    putOi,
  };
}
