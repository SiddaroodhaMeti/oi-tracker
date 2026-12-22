import assert from 'node:assert/strict';
import { test } from 'node:test';
import { straddleSeries, straddleSummary } from '../../src/services/straddle.service.ts';
import { quote, snapshot } from '../helpers.ts';

const strikes = [25550, 25600, 25650, 25700];
const legs = (ltp: (k: number, side: 'CE' | 'PE') => number) =>
  strikes.flatMap((k) => [quote(k, 'CE', { ltp: ltp(k, 'CE') }), quote(k, 'PE', { ltp: ltp(k, 'PE') })]);

test('tracks the ATM straddle and the opening-strike straddle', () => {
  const s0 = snapshot('2026-12-02T03:48:00.000Z', 25600, legs(() => 100)); // ATM 25600: 200
  const s1 = snapshot(
    '2026-12-02T03:51:00.000Z',
    25660, // ATM moves to 25650
    legs((k, side) => {
      if (k === 25650) return side === 'CE' ? 90 : 95; // new ATM straddle 185
      if (k === 25600) return side === 'CE' ? 120 : 70; // opening strike straddle 190
      return 100;
    }),
  );

  const series = straddleSeries([s0, s1]);
  assert.deepEqual(
    series.map((p) => [p.atmStrike, p.straddle, p.fixedStrike, p.fixedStraddle]),
    [
      [25600, 200, 25600, 200],
      [25650, 185, 25600, 190],
    ],
  );
  assert.equal(series[1]?.atmIv, 12);

  const summary = straddleSummary(series);
  assert.equal(summary?.changeFromPrevious, -15);
  assert.equal(summary?.changeFromOpen, -15);
  assert.equal(summary?.fixedChangeFromOpen, -10);
});

test('starts at the first traded prices, not at a pre-open snapshot priced 0', () => {
  const preOpen = snapshot('2026-12-02T03:44:00.000Z', 25700, legs(() => 0));
  const s1 = snapshot('2026-12-02T03:47:00.000Z', 25600, legs(() => 100));
  const s2 = snapshot('2026-12-02T03:50:00.000Z', 25600, legs(() => 95));
  const series = straddleSeries([preOpen, s1, s2]);
  assert.deepEqual(series.map((p) => [p.time, p.fixedStrike, p.straddle, p.fixedStraddle]), [
    [s1.nseTime, 25600, 200, 200],
    [s2.nseTime, 25600, 190, 190],
  ]);
  assert.equal(straddleSummary(series)?.changeFromOpen, -10);
  assert.deepEqual(straddleSeries([preOpen]), []);
});

test('one unpriced leg gives no straddle, and a missing IV is not averaged in as 0', () => {
  const s0 = snapshot('2026-12-02T03:47:00.000Z', 25600, legs(() => 100));
  const noFixed = snapshot('2026-12-02T03:50:00.000Z', 25650, legs((k, side) => (k === 25600 && side === 'CE' ? 0 : 100)));
  const noIv = snapshot('2026-12-02T03:53:00.000Z', 25600, [quote(25600, 'CE', { ltp: 20, iv: 0 }), quote(25600, 'PE', { ltp: 10, iv: 14 })]);
  const series = straddleSeries([s0, noFixed, noIv]);
  assert.deepEqual(series.map((p) => p.fixedStraddle), [200, null, 30]);
  assert.equal(series[2]?.atmIv, 14);
});

test('a single snapshot has no previous change; no snapshots, no summary', () => {
  const s0 = snapshot('2026-12-02T03:48:00.000Z', 25600, legs(() => 100));
  assert.equal(straddleSummary(straddleSeries([s0]))?.changeFromPrevious, null);
  assert.equal(straddleSummary([]), null);
});
