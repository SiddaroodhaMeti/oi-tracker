import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatIst,
  istDayRangeIso,
  isoToSqlDateTime,
  istParts,
  nseDateKey,
  nseDateToSql,
  parseNseTimestamp,
  sessionStartIso,
  sqlDateTimeToIso,
  sqlDateToNse,
} from '../../src/utils/time.ts';

test('sessionStartIso gives 09:00 IST of the same day', () => {
  assert.equal(sessionStartIso('2026-12-02T10:10:00.000Z'), '2026-12-02T03:30:00.000Z');
});

test('istDayRangeIso covers one IST calendar day', () => {
  const day = { from: '2026-12-01T18:30:00.000Z', to: '2026-12-02T18:30:00.000Z' };
  assert.deepEqual(istDayRangeIso('2026-12-02'), day);
  assert.deepEqual(istDayRangeIso('2026-12-02T10:10:00.000Z'), day);
  assert.equal(istDayRangeIso('not a date'), null);
});

test('parseNseTimestamp reads the time as IST', () => {
  const d = parseNseTimestamp('02-Dec-2026 15:40:00');
  assert.equal(d.toISOString(), '2026-12-02T10:10:00.000Z');
  assert.equal(formatIst(d), '2026-12-02 15:40:00');
});

test('nseDateKey turns an NSE date into yyyymmdd', () => {
  assert.equal(nseDateKey('08-Dec-2026'), 20261208);
  assert.equal(nseDateKey('5-Jan-2027'), 20270105);
});

test('istParts rolls over to the next day after 18:30 UTC', () => {
  const p = istParts(new Date('2026-12-02T19:00:00Z')); // 00:30 IST on 3 Dec
  assert.equal(p.dateKey, 20261203);
  assert.equal(p.minuteOfDay, 30);
  assert.equal(p.weekday, 4); // Thursday
});

test('SQL date and datetime conversions round-trip', () => {
  assert.equal(nseDateToSql('08-Dec-2026'), '2026-12-08');
  assert.equal(sqlDateToNse('2026-12-08'), '08-Dec-2026');
  assert.equal(sqlDateToNse('2027-01-05'), '05-Jan-2027');
  assert.equal(isoToSqlDateTime('2026-12-02T10:10:15.518Z'), '2026-12-02 10:10:15.518');
  assert.equal(sqlDateTimeToIso('2026-12-02 10:10:15.518'), '2026-12-02T10:10:15.518Z');
  assert.equal(sqlDateTimeToIso('2026-12-02 10:10:00'), '2026-12-02T10:10:00.000Z');
});
