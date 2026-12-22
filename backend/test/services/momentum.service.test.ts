import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Quote, Side } from '../../src/interfaces/index.ts';
import { maxOiStrike } from '../../src/services/levels.service.ts';
import { labelFor, momentumSeries, scoreInterval } from '../../src/services/momentum.service.ts';
import { quote, snapshot } from '../helpers.ts';

const STRIKES = [25450, 25500, 25550, 25600, 25650, 25700, 25750];
type Over = (strike: number, side: Side) => Partial<Quote>;
const chain = (time: string, spot: number, over: Over = () => ({})) =>
  snapshot(
    time,
    spot,
    STRIKES.flatMap((k) => (['CE', 'PE'] as const).map((side) => quote(k, side, over(k, side)))),
  );

const T0 = '2026-12-02T04:00:00.000Z';
const T1 = '2026-12-02T04:03:00.000Z';
const T2 = '2026-12-02T04:06:00.000Z';
const T3 = '2026-12-02T04:09:00.000Z';

// Before: spot 25600 (ATM 25600). Support (max put OI) 25500, resistance (max call OI) 25700.
const before = chain(T0, 25600, (k, side) => ({
  oi: (side === 'PE' && k === 25500) || (side === 'CE' && k === 25700) ? 2000 : 1000,
}));

// Bullish: put writing (PE OI up, premium down), call short covering (CE OI down, premium up),
// support and resistance both move up a strike, spot +20.
const bullish = chain(T1, 25620, (k, side) =>
  side === 'PE'
    ? { oi: k === 25550 ? 3000 : 1500, ltp: 95 }
    : { oi: k === 25750 ? 3000 : 700, ltp: 105 },
);

// Bearish mirror: call writing, put short covering, levels down a strike, spot -20.
const bearish = chain(T1, 25580, (k, side) =>
  side === 'CE'
    ? { oi: k === 25650 ? 3000 : 1500, ltp: 95 }
    : { oi: k === 25450 ? 3000 : 700, ltp: 105 },
);

const opts = { strikesAround: 3 };

test('maxOiStrike finds support and resistance', () => {
  assert.equal(maxOiStrike(before, 'PE', 3), 25500);
  assert.equal(maxOiStrike(before, 'CE', 3), 25700);
});

test('a clearly bullish interval scores +100 with every part at +1', () => {
  const s = scoreInterval(before, bullish, before, opts);
  assert.deepEqual(s.components, { buildup: 1, oiFlow: 1, sessionFlow: 1, levels: 1, spot: 1 });
  assert.equal(Math.round(s.raw), 100);
  assert.equal(s.support, 25550);
  assert.equal(s.resistance, 25750);
});

test('the mirror-image bearish interval scores -100', () => {
  const s = scoreInterval(before, bearish, before, opts);
  assert.deepEqual(s.components, { buildup: -1, oiFlow: -1, sessionFlow: -1, levels: -1, spot: -1 });
  assert.equal(Math.round(s.raw), -100);
});

test('momentumSeries ignores pre-open snapshots, where every price is still 0', () => {
  const preOpen = chain('2026-12-02T03:44:00.000Z', 25600, () => ({ ltp: 0, volume: 0 }));
  const later = { ...bullish, nseTime: T2 };
  assert.deepEqual(momentumSeries([preOpen, before, bullish, later], opts), momentumSeries([before, bullish, later], opts));
  assert.deepEqual(momentumSeries([preOpen, before], opts), []); // nothing to compare yet
});

test('momentumSeries smooths over the last 3 intervals', () => {
  // After the bullish move nothing changes: only session flow (since open) stays bullish.
  const flat1 = { ...bullish, nseTime: T2 };
  const flat2 = { ...bullish, nseTime: T3 };
  const series = momentumSeries([before, bullish, flat1, flat2], opts);

  assert.deepEqual(series.map((p) => p.raw), [100, 15, 15]);
  assert.deepEqual(series.map((p) => p.score), [100, 57.5, 43.3]);
  assert.deepEqual(series.map((p) => p.label), ['strong-bullish', 'bullish', 'bullish']);
  assert.equal(series[0]?.time, T1);
});

test('spot falling against bullish OI lowers confidence', () => {
  const fallingSpot = { ...bullish, underlying: 25585 };
  const [p] = momentumSeries([before, fallingSpot], opts);
  assert.equal(p?.components.spot, -1);
  assert.equal(p?.confidence, 'low');
  assert.equal(p?.raw, 80);
});

test('labels follow the thresholds, and "mixed" only below strong', () => {
  assert.equal(labelFor(70, false), 'strong-bullish');
  assert.equal(labelFor(-65, true), 'strong-bearish');
  assert.equal(labelFor(30, true), 'mixed');
  assert.equal(labelFor(30, false), 'bullish');
  assert.equal(labelFor(-30, false), 'bearish');
  assert.equal(labelFor(10, false), 'neutral');
});

test('a session with one snapshot has no momentum points', () => {
  assert.deepEqual(momentumSeries([before], opts), []);
  assert.deepEqual(momentumSeries([], opts), []);
});
