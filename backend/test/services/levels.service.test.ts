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
