import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atmStrike, compareSnapshots, latestChanges } from '../../src/services/comparison.service.ts';
import { InMemorySnapshotRepository, quote, snapshot } from '../helpers.ts';

const strikes = [25500, 25550, 25600, 25650, 25700];
const legs = (over: (s: number, side: 'CE' | 'PE') => object = () => ({})) =>
  strikes.flatMap((s) => [quote(s, 'CE', over(s, 'CE')), quote(s, 'PE', over(s, 'PE'))]);

test('atmStrike picks the strike nearest spot', () => {
  assert.equal(atmStrike(strikes, 25618), 25600);
  assert.equal(atmStrike(strikes, 25630), 25650);
});

test('compareSnapshots computes deltas, rates and buildup', () => {
  const prev = snapshot('2026-12-02T04:00:00.000Z', 25610, legs());
  const curr = snapshot(
    '2026-12-02T04:05:00.000Z',
    25590,
    legs((s, side) =>
      s === 25600 && side === 'CE'
        ? { oi: 1600, volume: 7000, ltp: 90 } // premium down, OI up: call writing
        : s === 25600 && side === 'PE'
          ? { oi: 900, volume: 6000, ltp: 110 } // premium up, OI down: put short covering
          : {},
    ),
  );

  const c = compareSnapshots(prev, curr, 1);
  assert.equal(c.minutes, 5);
  assert.equal(c.atmStrike, 25600);
  assert.equal(c.dUnderlying, -20);
  assert.deepEqual(c.strikes.map((s) => s.strike), [25550, 25600, 25650]);

  const atm = c.strikes[1]!;
  assert.equal(atm.isAtm, true);
  assert.equal(atm.CE?.dOi, 600);
  assert.equal(atm.CE?.dVolume, 2000);
  assert.equal(atm.CE?.dOiPerMin, 120);
  assert.equal(atm.CE?.buildup, 'short-buildup');
  assert.equal(atm.PE?.dOi, -100);
  assert.equal(atm.PE?.buildup, 'short-covering');
  assert.equal(atm.CE?.bias, -1); // call writing: bearish
  assert.equal(atm.PE?.bias, -1); // put short covering: bearish

  assert.deepEqual(c.totals.CE, { dOi: 600, dVolume: 2000 });
  assert.deepEqual(c.totals.PE, { dOi: -100, dVolume: 1000 });
});

test('a new strike with no earlier data shows zero change', () => {
  const prev = snapshot('2026-12-02T04:00:00.000Z', 25600, [quote(25600, 'CE')]);
  const curr = snapshot('2026-12-02T04:03:00.000Z', 25600, [quote(25600, 'CE'), quote(25650, 'CE', { oi: 500 })]);
  const c = compareSnapshots(prev, curr, 5);
  assert.equal(c.strikes.find((s) => s.strike === 25650)?.CE?.dOi, 0);
});

test('latestChanges handles no data, one snapshot, and the open baseline', async () => {
  const repo = new InMemorySnapshotRepository();
  assert.deepEqual(await latestChanges(repo, 'NIFTY', '08-Dec-2026', 'previous', 5), { ok: false, reason: 'no-data' });

  await repo.save(snapshot('2026-12-02T03:48:00.000Z', 25600, legs())); // 09:18 IST
  assert.equal((await latestChanges(repo, 'NIFTY', '08-Dec-2026', 'previous', 5)).ok, false);

  await repo.save(snapshot('2026-12-02T03:51:00.000Z', 25600, legs(() => ({ oi: 1100 }))));
  await repo.save(snapshot('2026-12-02T03:54:00.000Z', 25600, legs(() => ({ oi: 1300 }))));
  const prev = await latestChanges(repo, 'NIFTY', '08-Dec-2026', 'previous', 0);
  const open = await latestChanges(repo, 'NIFTY', '08-Dec-2026', 'open', 0);
  assert.ok(prev.ok && open.ok);
  assert.equal(prev.comparison.strikes[0]?.CE?.dOi, 200);
  assert.equal(open.comparison.strikes[0]?.CE?.dOi, 300);
  assert.equal(open.comparison.minutes, 6);
});

test('an option that has not traded yet shows its OI change but no premium change or buildup', () => {
  const prev = snapshot('2026-12-02T03:47:00.000Z', 25600, legs((s, side) => (s === 25600 && side === 'CE' ? { ltp: 0, volume: 0 } : {})));
  const curr = snapshot('2026-12-02T03:50:00.000Z', 25600, legs(() => ({ oi: 1500, ltp: 110 })));
  const atm = compareSnapshots(prev, curr, 0).strikes[0]!;
  assert.deepEqual([atm.CE?.dOi, atm.CE?.dLtp, atm.CE?.buildup, atm.CE?.bias], [500, 0, 'none', 0]);
  assert.deepEqual([atm.PE?.dOi, atm.PE?.dLtp, atm.PE?.buildup], [500, 10, 'long-buildup']);
  // The other way round (yesterday's close against a pre-open snapshot) is not a fall to 0 either.
  assert.equal(compareSnapshots(curr, prev, 0).strikes[0]?.CE?.dLtp, 0);
});

test('"since open" starts at the first traded snapshot, not a pre-open one', async () => {
  const repo = new InMemorySnapshotRepository();
  await repo.save(snapshot('2026-12-02T03:44:00.000Z', 25600, legs(() => ({ ltp: 0, volume: 0 })))); // 09:14 IST
  assert.equal((await latestChanges(repo, 'NIFTY', '08-Dec-2026', 'open', 0)).ok, false);
  await repo.save(snapshot('2026-12-02T03:47:00.000Z', 25600, legs(() => ({ oi: 1100 }))));
  await repo.save(snapshot('2026-12-02T03:50:00.000Z', 25600, legs(() => ({ oi: 1300, ltp: 95 }))));
  const open = await latestChanges(repo, 'NIFTY', '08-Dec-2026', 'open', 0);
  assert.ok(open.ok);
  assert.equal(open.comparison.minutes, 3);
  assert.equal(open.comparison.strikes[0]?.CE?.dOi, 200);
  assert.equal(open.comparison.strikes[0]?.CE?.buildup, 'short-buildup');
});

test('rejects snapshots from different expiries', () => {
  const a = snapshot('2026-12-02T04:00:00.000Z', 25600, [quote(25600, 'CE')]);
  assert.throws(() => compareSnapshots(a, { ...a, expiry: '15-Dec-2026' }, 5));
});
