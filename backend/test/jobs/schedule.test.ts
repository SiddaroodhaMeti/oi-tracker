import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isMarketHours, nextTick } from '../../src/jobs/schedule.ts';
import { formatIst } from '../../src/utils/time.ts';

// Helper: build a Date from an IST wall-clock time.
const ist = (s: string) => new Date(`${s}+05:30`);
const next = (s: string, interval = 3, offset = 15) => formatIst(nextTick(ist(s), interval, offset));

test('isMarketHours: weekdays 09:15-15:30 IST only', () => {
  assert.equal(isMarketHours(ist('2026-12-02T09:14:59')), false);
  assert.equal(isMarketHours(ist('2026-12-02T09:15:00')), true);
  assert.equal(isMarketHours(ist('2026-12-02T15:30:30')), true);
  assert.equal(isMarketHours(ist('2026-12-02T15:31:00')), false);
  assert.equal(isMarketHours(ist('2026-12-05T11:00:00')), false); // Saturday
});

test('nextTick aligns to the open plus offset', () => {
  assert.equal(next('2026-12-02T08:00:00'), '2026-12-02 09:15:15');
  assert.equal(next('2026-12-02T09:15:15'), '2026-12-02 09:18:15');
  assert.equal(next('2026-12-02T09:16:40'), '2026-12-02 09:18:15');
  assert.equal(next('2026-12-02T10:00:00', 5), '2026-12-02 10:00:15');
});

test('nextTick includes one fetch right after the close', () => {
  // 3-minute grid from 09:15 lands on 15:30, so the close fetch is on-grid.
  assert.equal(next('2026-12-02T15:28:00'), '2026-12-02 15:30:15');
  // 4-minute grid misses 15:30 (last grid point 15:27), so an extra close fetch is added.
  assert.equal(next('2026-12-02T15:27:30', 4), '2026-12-02 15:30:15');
});

test('nextTick skips nights and weekends', () => {
  assert.equal(next('2026-12-02T15:31:00'), '2026-12-03 09:15:15'); // Wed -> Thu
  assert.equal(next('2026-12-04T16:00:00'), '2026-12-07 09:15:15'); // Fri -> Mon
});
