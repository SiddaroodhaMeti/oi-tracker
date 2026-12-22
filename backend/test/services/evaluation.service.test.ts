import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Quote, Snapshot } from '../../src/interfaces/index.ts';
import {
  combineDays,
  correlation,
  evaluateDay,
  marginByDay,
  pickDailySessions,
} from '../../src/services/evaluation.service.ts';
import { quote, snapshot } from '../helpers.ts';

const STRIKES = [25400, 25450, 25500, 25550, 25600, 25650, 25700, 25750, 25800];

/**
 * A 2-hour session, one snapshot every 3 minutes (41 snapshots, 09:30–11:30 IST):
 * - spot 25520 for the first 5 snapshots (12 min), then 25480 to the end
 * - biggest put OI at 25500 (support), biggest call OI at 25700 (resistance)
 * - every premium falls 0.5 per snapshot, so the straddle loses 1 point every 3 minutes
 * - call OI at 25600 starts highest near spot and grows 500 per snapshot; put OI at 25450 grows 100 per snapshot
 */
function session(): Snapshot[] {
  const start = Date.parse('2026-12-03T09:30:00+05:30');
  return Array.from({ length: 41 }, (_, i) => {
    const spot = i < 5 ? 25520 : 25480;
    const quotes: Quote[] = STRIKES.flatMap((k) => [
      quote(k, 'CE', { oi: (k === 25700 ? 9000 : 1000) + (k === 25600 ? 1000 + 500 * i : 0), ltp: 150 - 0.5 * i, iv: 15 }),
      quote(k, 'PE', { oi: (k === 25500 ? 9000 : 1000) + (k === 25450 ? 100 * i : 0), ltp: 150 - 0.5 * i, iv: 15 }),
    ]);
    return snapshot(new Date(start + i * 180_000).toISOString(), spot, quotes);
  });
}

test('evaluateDay: update gaps, range, levels, straddle decay and OI added', () => {
  const d = evaluateDay(session(), '2026-12-03', 4)!;
  assert.equal(d.snapshots, 41);
  assert.deepEqual(d.updateGaps, { 3: 40 });

  // Snapshots at 0…63 min have at least 55 minutes of data after them (22 of them);
  // a 40-pt move stays inside a ~±96 band.
  assert.equal(d.nextHour.tested, 22);
  assert.equal(d.nextHour.endInside, 22);
  assert.equal(d.nextHour.neverLeft, 22);
  assert.equal(Math.round(d.nextHour.firstMove!), 96);

  // The first 5 snapshots sit 20 pts above support 25500, then spot drops to 25480: 20 pts through, so broken.
  // From then on support is 25450 (more put OI than 25400), 30 pts below spot, and it holds: 27 more tests
  // (snapshots up to minute 93, the last with 25+ minutes of data after them).
  assert.deepEqual(d.support, { tests: 32, broke: 5 });
  assert.deepEqual(d.resistance, { tests: 0, broke: 0 }); // immediate resistance 25600 is 80+ pts away

  // Straddle at the opening ATM (25500): 300 → 260 over 2 hours.
  assert.deepEqual(d.straddle, { strike: 25500, first: 300, last: 260, perHour: -20, ivFirst: 15, ivLast: 15 });

  assert.deepEqual(d.oiAdded.calls[0], { strike: 25600, added: 20000 });
  assert.deepEqual(d.oiAdded.puts[0], { strike: 25450, added: 4000 });

  assert.deepEqual(d.momentum.map((m) => m.minutes), [15, 30]);
  for (const m of d.momentum) assert.ok(m.agree <= m.n && m.strongAgree <= m.strongN);
});

test('evaluateDay times the straddle from the first traded prices', () => {
  const s = session();
  const start = Date.parse(s[0]!.nseTime);
  const preOpen = snapshot(new Date(start - 3600_000).toISOString(), 25520, s[0]!.quotes.map((q) => ({ ...q, ltp: 0 })));
  const d = evaluateDay([preOpen, ...s], '2026-12-03', 4)!;
  assert.deepEqual(d.straddle, { strike: 25500, first: 300, last: 260, perHour: -20, ivFirst: 15, ivLast: 15 });
});

test('evaluateDay needs at least two snapshots', () => {
  assert.equal(evaluateDay(session().slice(0, 1), '2026-12-03', 4), null);
});

test('combineDays sums counts and pools correlations', () => {
  const d = evaluateDay(session(), '2026-12-03', 4)!;
  const t = combineDays([d, d]);
  assert.equal(t.days, 2);
  assert.equal(t.snapshots, 82);
  assert.deepEqual(t.updateGaps, { 3: 80 });
  assert.deepEqual(t.support, { tests: 64, broke: 10 });
  assert.equal(t.nextHour.tested, 44);
  assert.equal(t.momentum[0]!.n, 2 * d.momentum[0]!.n);
  assert.equal(t.momentum[0]!.corr.n, 2 * d.momentum[0]!.corr.n);
  assert.equal(t.straddlePerHour, -20);
});

test('correlation', () => {
  const sums = (pairs: Array<[number, number]>) =>
    pairs.reduce(
      (c, [x, y]) => ({ n: c.n + 1, sumX: c.sumX + x, sumY: c.sumY + y, sumXY: c.sumXY + x * y, sumX2: c.sumX2 + x * x, sumY2: c.sumY2 + y * y }),
      { n: 0, sumX: 0, sumY: 0, sumXY: 0, sumX2: 0, sumY2: 0 },
    );
  assert.equal(correlation(sums([[1, 2], [2, 4], [3, 6]])), 1);
  assert.equal(correlation(sums([[1, 3], [2, 2], [3, 1]])), -1);
  assert.equal(correlation(sums([[1, 5], [2, 5], [3, 5]])), null); // no variation in y
  assert.equal(correlation(sums([[1, 2]])), null);
});

const near = (actual: number | null, expected: number) =>
  assert.ok(actual !== null && Math.abs(actual - expected) < 1e-3, `${actual} is not ${expected}`);

test('marginByDay: worked out from how much the days differ', () => {
  // Rate 0.5; the days are off by +30, −30, +10, −10 hits: √(4/3 × 2000) / 400 = 0.1291, × t(3) 3.182.
  const days = [80, 20, 60, 40].map((hits) => ({ hits, n: 100 }));
  near(marginByDay(days), 0.4108);
  // Days without readings don't count as evidence.
  near(marginByDay([...days, { hits: 0, n: 0 }]), 0.4108);
});

test('marginByDay: repeating the same readings more often does not make the rate more certain', () => {
  const days = [80, 20, 60, 40].map((hits) => ({ hits, n: 100 }));
  near(marginByDay(days.map((d) => ({ hits: d.hits * 10, n: d.n * 10 }))), marginByDay(days)!);
});

test('marginByDay: days that happen to agree never beat independent readings', () => {
  // No day-to-day spread at all: √(0.25 / 300) × t(2) 4.303.
  near(marginByDay([60, 60, 60].map((hits) => ({ hits, n: 100 }))), 0.1242);
});

test('marginByDay: needs two days, and never exceeds 100 points', () => {
  assert.equal(marginByDay([]), null);
  assert.equal(marginByDay([{ hits: 90, n: 100 }]), null);
  assert.equal(marginByDay([{ hits: 100, n: 100 }, { hits: 0, n: 100 }]), 1);
});

test('combineDays gives each rate the margin of its own daily counts', () => {
  const d = evaluateDay(session(), '2026-12-03', 4)!;
  const worse = { ...d, support: { tests: 32, broke: 25 } };
  const { margins } = combineDays([d, worse, d]);
  const held = [27, 7, 27].map((hits) => ({ hits, n: 32 }));
  near(margins.supportHeld, marginByDay(held)!);
  assert.equal(margins.resistanceHeld, null); // never tested
  near(margins.nextHourEndInside, marginByDay([22, 22, 22].map((hits) => ({ hits, n: 22 })))!);
  assert.equal(margins.momentum.length, d.momentum.length);
  assert.equal(combineDays([d]).margins.supportHeld, null);
});

test('pickDailySessions takes each day’s nearest unexpired expiry, or the one asked for', () => {
  const index = [
    { date: '2026-12-03', expiry: '15-Dec-2026', snapshots: 77 },
    { date: '2026-12-03', expiry: '08-Dec-2026', snapshots: 82 },
    { date: '2026-12-09', expiry: '08-Dec-2026', snapshots: 3 }, // expired by then: skipped
    { date: '2026-12-09', expiry: '15-Dec-2026', snapshots: 90 },
  ];
  assert.deepEqual(
    pickDailySessions(index).map((s) => `${s.date} ${s.expiry}`),
    ['2026-12-03 08-Dec-2026', '2026-12-09 15-Dec-2026'],
  );
  assert.deepEqual(
    pickDailySessions(index, '15-Dec-2026').map((s) => s.date),
    ['2026-12-03', '2026-12-09'],
  );
});
