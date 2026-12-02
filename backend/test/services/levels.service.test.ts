import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeLevels } from '../../src/services/levels.service.ts';
import { quote, snapshot } from '../helpers.ts';

const strikes = [25500, 25550, 25600, 25650, 25700, 25750, 25800];

test('computeLevels finds the walls, the expected range and PCR from one snapshot', () => {
  const s = snapshot(
    '2026-12-02T10:10:00.000Z',
    25670, // ATM 25650
    strikes.flatMap((k) => [
      quote(k, 'CE', { oi: k === 25800 ? 9000 : 1000, ltp: k === 25650 ? 198.15 : 50 }),
      quote(k, 'PE', { oi: k === 25550 ? 7000 : 1000, ltp: k === 25650 ? 189.35 : 50 }),
    ]),
  );
  const l = computeLevels(s, 3);
  assert.ok(l);
  assert.equal(l.atmStrike, 25650);
  assert.equal(l.support, 25550);
  assert.equal(l.resistance, 25800);
  assert.deepEqual(l.expectedRange, { lower: 25262.5, upper: 26037.5, straddle: 387.5 });
  // 7 strikes in the window: puts 6×1000 + 7000, calls 6×1000 + 9000
  assert.equal(l.putOi, 13000);
  assert.equal(l.callOi, 15000);
  assert.equal(l.pcr, 0.87);
});

test('the window limits which strikes count', () => {
  const s = snapshot(
    '2026-12-02T10:10:00.000Z',
    25650,
    strikes.flatMap((k) => [quote(k, 'CE', { oi: k === 25800 ? 9000 : 1000 }), quote(k, 'PE')]),
  );
  // 1 strike either side of ATM: 25800's big call OI is outside the window.
  assert.notEqual(computeLevels(s, 1)?.resistance, 25800);
  assert.equal(computeLevels(s, 1)?.callOi, 3000);
});

test('no expected range when an ATM premium is missing; null for an empty snapshot', () => {
  const s = snapshot('2026-12-02T10:10:00.000Z', 25650, [quote(25650, 'CE', { ltp: 0 }), quote(25650, 'PE')]);
  assert.equal(computeLevels(s, 3)?.expectedRange, null);
  assert.equal(computeLevels(snapshot('2026-12-02T10:10:00.000Z', 25650, []), 3), null);
});

test('support is below spot, resistance above; immediate levels stay within 3 strikes', () => {
  const ks = [25400, 25450, 25500, 25550, 25600, 25650, 25700, 25750, 25800, 25850, 25900];
  const putOi: Record<number, number> = { 25400: 9000, 25550: 5000, 25700: 8000 }; // 25700 is above spot: never support
  const callOi: Record<number, number> = { 25600: 9000, 25750: 4000, 25900: 7000 }; // 25600 is below spot: never resistance
  const s = snapshot(
    '2026-12-02T05:30:00.000Z', // 11:00 IST
    25670,
    ks.flatMap((k) => [quote(k, 'CE', { oi: callOi[k] ?? 100 }), quote(k, 'PE', { oi: putOi[k] ?? 100 })]),
  );
  const l = computeLevels(s, 5)!;
  assert.equal(l.support, 25400);
  assert.equal(l.resistance, 25900);
  assert.equal(l.immediateSupport, 25550);
  assert.equal(l.immediateResistance, 25750);
});

test('ranges scale ATM IV to the time left; outside hours they cover the next session', () => {
  const legs = (iv: number) => [quote(25650, 'CE', { iv, ltp: 200 }), quote(25650, 'PE', { iv, ltp: 190 })];
  // 14:30 IST: 60 minutes left, so "next hour" and "rest of today" are the same band.
  const late = computeLevels(snapshot('2026-12-02T09:00:00.000Z', 25650, legs(16)), 3)!;
  const [hour, session, expiry] = late.ranges;
  assert.deepEqual([hour?.label, session?.label, expiry?.label], ['Next hour', 'Rest of today', 'To expiry']);
  assert.equal(hour?.minutes, 60);
  assert.equal(session?.minutes, 60);
  // 25650 × 16% × √(60 / (252 × 375)) ≈ 103.4
  assert.equal(Math.round(hour!.move), 103);
  assert.equal(expiry?.move, 390);

  // After the close: a full 375-minute session, about √(375/60) ≈ 2.5× the hourly move.
  // 25650 × 16% × √(375 / 94500) ≈ 258.5
  const closed = computeLevels(snapshot('2026-12-02T10:10:00.000Z', 25650, legs(16)), 3)!;
  assert.deepEqual(closed.ranges.map((r) => r.label), ['First hour', 'Next session', 'To expiry']);
  assert.equal(Math.round(closed.ranges[1]!.move), 259);
  assert.equal(closed.atmIv, 16);
});
