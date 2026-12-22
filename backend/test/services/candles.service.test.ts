import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Candle } from '../../src/interfaces/index.ts';
import { aggregateCandles } from '../../src/services/candles.service.ts';

const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+05:30`).toISOString();
const c = (hhmm: string, open: number, high: number, low: number, close: number, day = '2026-12-21'): Candle => ({
  time: at(day, hhmm),
  open,
  high,
  low,
  close,
});

test('five 1-minute candles become one 5-minute candle, usable only once it has closed', () => {
  const out = aggregateCandles(
    [c('09:15', 100, 104, 99, 103), c('09:16', 103, 108, 102, 107), c('09:17', 107, 107, 95, 96), c('09:18', 96, 98, 96, 97), c('09:19', 97, 101, 97, 100), c('09:20', 100, 102, 100, 101)],
    5,
  );
  assert.deepEqual(out[0], { time: at('2026-12-21', '09:15'), open: 100, high: 108, low: 95, close: 100, closedAt: at('2026-12-21', '09:20'), minutes: 5, complete: true });
  assert.equal(out[1]?.time, at('2026-12-21', '09:20'));
  assert.equal(out[1]?.complete, false); // only its first minute exists
});

test('missing minutes are flagged, not invented', () => {
  const [a] = aggregateCandles([c('09:16', 10, 12, 9, 11), c('09:19', 11, 13, 10, 12)], 5);
  assert.equal(a?.time, at('2026-12-21', '09:15'));
  assert.equal(a?.minutes, 2);
  assert.equal(a?.complete, false);
});

test('sessions never mix, and candles outside 09:15–15:30 are ignored', () => {
  const out = aggregateCandles(
    [c('09:14', 1, 1, 1, 1), c('15:29', 50, 51, 49, 50), c('15:30', 1, 1, 1, 1), c('09:15', 60, 61, 59, 60, '2026-12-22')],
    5,
  );
  assert.deepEqual(out.map((x) => [x.time, x.open]), [[at('2026-12-21', '15:25'), 50], [at('2026-12-22', '09:15'), 60]]);
});

test('a full session gives 75 complete 5-minute candles', () => {
  const start = Date.parse(at('2026-12-21', '09:15'));
  const day = Array.from({ length: 375 }, (_, i) => ({ time: new Date(start + i * 60_000).toISOString(), open: 1, high: 1, low: 1, close: 1 }));
  const out = aggregateCandles(day, 5);
  assert.equal(out.length, 75);
  assert.ok(out.every((x) => x.complete));
});

test('unordered, duplicate or misaligned candles are refused', () => {
  const a = c('09:15', 1, 1, 1, 1);
  assert.throws(() => aggregateCandles([a, a], 5), /time order/);
  assert.throws(() => aggregateCandles([{ ...a, time: '2026-12-21T03:45:30.000Z' }], 5), /1-minute/);
  assert.throws(() => aggregateCandles([a], 7), /divide/);
});
