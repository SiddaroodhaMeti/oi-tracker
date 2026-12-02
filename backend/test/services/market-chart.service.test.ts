import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RawIndexChart } from '../../src/interfaces/index.ts';
import { buildChart, toCandles } from '../../src/services/market-chart.service.ts';

// NSE writes IST wall-clock as if it were UTC: "2026-12-02T09:15:00Z" here means 09:15 IST.
const t = (hhmmss: string) => Date.parse(`2026-12-02T${hhmmss}Z`);
const raw: RawIndexChart = {
  closePrice: 25893.25,
  identifier: null,
  name: null,
  grapthData: [
    [t('09:00:00'), 25893.25, 'PO'], // pre-open: ignored
    [t('09:14:59'), 25700, 'NM'], // before 09:15: ignored
    [t('09:15:00'), 25800, 'NM'],
    [t('09:16:30'), 25810, 'NM'],
    [t('09:17:59'), 25790, 'NM'],
    [t('09:18:00'), 25780, 'NM'], // next 3-minute candle
    [t('09:19:00'), 25760, 'NM'],
    [t('15:30:00'), 25000, 'NM'], // after the close: ignored
  ],
};

test('toCandles builds session candles from ticks, in real UTC time', () => {
  const candles = toCandles(raw, 3);
  assert.deepEqual(candles, [
    { time: '2026-12-02T03:45:00.000Z', open: 25800, high: 25810, low: 25790, close: 25790 },
    { time: '2026-12-02T03:48:00.000Z', open: 25780, high: 25780, low: 25760, close: 25760 },
  ]);
  assert.equal(toCandles(raw, 1).length, 5); // ticks in 09:15, :16, :17, :18 and :19
});

test('buildChart summarises the day', () => {
  const c = buildChart(raw, 'NIFTY 50', 3);
  assert.equal(c.prevClose, 25893.25);
  assert.equal(c.last, 25760);
  assert.equal(c.change, -133.25);
  assert.equal(c.dayHigh, 25810);
  assert.equal(c.dayLow, 25760);
});
