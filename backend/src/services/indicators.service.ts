/**
 * Technical indicators for the backtester. Every function takes a series (oldest first) and returns
 * one value per input, with `null` until there is enough history. The value at index i uses only
 * inputs 0..i, so an indicator can never see the future.
 */

export type Series = Array<number | null>;

export interface BollingerPoint {
  middle: number;
  upper: number;
  lower: number;
}

export type Cross = 'bullish' | 'bearish' | null;

/** Differences smaller than this are rounding noise, not a real gap between two lines. */
const EPSILON = 1e-9;

function assertPeriod(period: number): void {
  if (!Number.isInteger(period) || period < 1) throw new Error(`Indicator period must be a positive whole number, got ${period}`);
}

/**
 * Exponential moving average. The first value is the plain average of the first `period` inputs;
 * after that each new input gets the weight 2 / (period + 1).
 * Leading nulls are skipped, so an EMA can be taken of another indicator.
 */
export function ema(values: Series, period: number): Series {
  assertPeriod(period);
  const k = 2 / (period + 1);
  const out: Series = [];
  let seen = 0;
  let sum = 0;
  let prev: number | null = null;
  for (const v of values) {
    if (v === null) {
      if (seen > 0) throw new Error('A series may only have nulls at its start');
      out.push(null);
      continue;
    }
    seen++;
    if (prev !== null) prev = v * k + prev * (1 - k);
    else {
      sum += v;
      if (seen === period) prev = sum / period;
    }
    out.push(prev);
  }
  return out;
}

/**
 * Double EMA = 2 × EMA − EMA of that EMA. It follows price with less lag than a plain EMA.
 * First value at input number 2 × period − 1 (17th for DEMA 9, 39th for DEMA 20).
 */
export function dema(values: Series, period: number): Series {
  const first = ema(values, period);
  const second = ema(first, period);
  return first.map((e, i) => {
    const e2 = second[i];
    return e === null || e2 === null || e2 === undefined ? null : 2 * e - e2;
  });
}

/**
 * Bollinger Bands: the average of the last `period` inputs, ± `width` standard deviations.
 * Uses the population standard deviation (divide by n), as charting platforms do.
 */
export function bollinger(values: number[], period = 20, width = 2): Array<BollingerPoint | null> {
  assertPeriod(period);
  return values.map((_, i) => {
    if (i < period - 1) return null;
    const window = values.slice(i - period + 1, i + 1);
    const middle = window.reduce((a, b) => a + b, 0) / period;
    const sd = Math.sqrt(window.reduce((a, b) => a + (b - middle) ** 2, 0) / period);
    return { middle, upper: middle + width * sd, lower: middle - width * sd };
  });
}

/**
 * Where `fast` crosses `slow`. Bullish at i: fast is above slow at i and was at or below it at i − 1.
 * Bearish is the mirror image. No cross is reported until both lines have two values.
 */
export function crossovers(fast: Series, slow: Series): Cross[] {
  if (fast.length !== slow.length) throw new Error('Both lines must have the same length');
  const sideAt = (i: number): number | null => {
    const f = fast[i];
    const s = slow[i];
    if (f === null || f === undefined || s === null || s === undefined) return null;
    return Math.abs(f - s) < EPSILON ? 0 : Math.sign(f - s);
  };
  return fast.map((_, i) => {
    const now = sideAt(i);
    const before = i > 0 ? sideAt(i - 1) : null;
    if (now === null || before === null) return null;
    if (now > 0 && before <= 0) return 'bullish';
    if (now < 0 && before >= 0) return 'bearish';
    return null;
  });
}
