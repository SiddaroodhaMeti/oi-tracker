import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bollinger, crossovers, dema, ema, type Series } from '../../src/services/indicators.service.ts';

const near = (actual: number | null | undefined, expected: number) =>
  assert.ok(typeof actual === 'number' && Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

test('ema: starts at the plain average, then weights each new value by 2 / (period + 1)', () => {
  // Period 3 → weight 0.5. Average of 2, 4, 6 = 4; then (8+4)/2 = 6; then (4+6)/2 = 5.
  assert.deepEqual(ema([2, 4, 6, 8, 4], 3), [null, null, 4, 6, 5]);
});

test('dema: 2 × EMA − EMA(EMA), worked by hand', () => {
  // Period 3 on 2, 4, 6, 8, 4, 10:
  //   EMA       –  –  4  6  5    7.5
  //   EMA(EMA)  –  –  –  –  5    6.25     (average of 4, 6, 5 = 5; then (7.5 + 5) / 2)
  //   DEMA      –  –  –  –  5    8.75     (2×5 − 5; 2×7.5 − 6.25)
  assert.deepEqual(dema([2, 4, 6, 8, 4, 10], 3), [null, null, null, null, 5, 8.75]);
});

test('dema: first value at input 2 × period − 1, and it has no lag on a straight line', () => {
  const line = Array.from({ length: 60 }, (_, i) => 100 + 2 * i);
  for (const [period, first] of [[9, 17], [20, 39]] as const) {
    const d = dema(line, period);
    assert.equal(d.findIndex((v) => v !== null) + 1, first);
    line.forEach((v, i) => i >= first - 1 && near(d[i], v));
  }
});

test('bollinger: average ± 2 population standard deviations', () => {
  // 2, 4, 4, 4, 5, 5, 7, 9: average 5, population standard deviation exactly 2.
  const b = bollinger([2, 4, 4, 4, 5, 5, 7, 9], 8, 2);
  assert.equal(b[6], null);
  assert.deepEqual(b[7], { middle: 5, upper: 9, lower: 1 });
  // Flat prices: the bands collapse onto the average.
  assert.deepEqual(bollinger(Array(20).fill(100))[19], { middle: 100, upper: 100, lower: 100 });
});

test('crossovers: only on the candle where the side changes', () => {
  const fast: Series = [null, 1, 3, 4, 2, 1];
  const slow: Series = [null, 2, 2, 2, 2, 2];
  assert.deepEqual(crossovers(fast, slow), [null, null, 'bullish', null, null, 'bearish']);
});

test('crossovers: touching counts as not yet crossed; first values and rounding noise are not crosses', () => {
  assert.deepEqual(crossovers([2, 3], [2, 2]), [null, 'bullish']);
  assert.deepEqual(crossovers([null, 5], [null, 2]), [null, null]); // already above when the lines begin
  assert.deepEqual(crossovers([2, 2 + 1e-12, 2 - 1e-12], [2, 2, 2]), [null, null, null]);
});

test('no look-ahead: adding later prices never changes earlier values', () => {
  const prices = Array.from({ length: 120 }, (_, i) => 25_000 + 80 * Math.sin(i / 7) + 25 * Math.cos(i / 3));
  const cross = (p: number[]) => crossovers(dema(p, 9), dema(p, 20));
  assert.ok(cross(prices).includes('bullish') && cross(prices).includes('bearish'));
  for (const n of [40, 77, 119]) {
    const past = prices.slice(0, n);
    assert.deepEqual(dema(past, 20), dema(prices, 20).slice(0, n));
    assert.deepEqual(bollinger(past), bollinger(prices).slice(0, n));
    assert.deepEqual(cross(past), cross(prices).slice(0, n));
  }
});

test('bad input is refused', () => {
  assert.throws(() => ema([1, 2], 0), /period/);
  assert.throws(() => ema([1, null, 2], 1), /nulls/);
  assert.throws(() => crossovers([1], [1, 2]), /same length/);
});
