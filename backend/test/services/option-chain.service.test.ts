import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { nearestExpiries, nearestExpiry, normalizeOptionChain } from '../../src/services/option-chain.service.ts';
import type { RawOptionChain } from '../../src/interfaces/index.ts';

const raw = JSON.parse(
  readFileSync(new URL('../fixtures/option-chain-nifty.json', import.meta.url), 'utf8'),
) as RawOptionChain;

test('normalizeOptionChain maps a real NSE response', () => {
  const s = normalizeOptionChain(raw, 'NIFTY', '08-Dec-2026', new Date('2026-12-02T10:15:00Z'));
  assert.equal(s.nseTime, '2026-12-02T10:10:00.000Z');
  assert.equal(s.underlying, 25670);
  assert.equal(s.quotes.length, 10); // 5 strikes x CE/PE
  const ce = s.quotes.find((q) => q.strike === 25700 && q.side === 'CE');
  assert.ok(ce);
  assert.ok(ce.oi > 0 && ce.volume > 0 && ce.ltp > 0);
});

test('normalizeOptionChain skips rows of other expiries', () => {
  const s = normalizeOptionChain(raw, 'NIFTY', '15-Dec-2026');
  assert.equal(s.quotes.length, 0);
});

test('nearestExpiry picks today until it passes, then the next one', () => {
  const expiries = ['15-Dec-2026', '08-Dec-2026', '29-Dec-2026'];
  assert.equal(nearestExpiry(expiries, new Date('2026-12-02T05:00:00Z')), '08-Dec-2026');
  assert.equal(nearestExpiry(expiries, new Date('2026-12-08T09:00:00Z')), '08-Dec-2026'); // expiry day
  assert.equal(nearestExpiry(expiries, new Date('2026-12-09T05:00:00Z')), '15-Dec-2026');
});

test('nearestExpiries returns this week and the next ones, soonest first', () => {
  const expiries = ['29-Dec-2026', '15-Dec-2026', '01-Dec-2026', '08-Dec-2026', '22-Dec-2026'];
  assert.deepEqual(nearestExpiries(expiries, 3, new Date('2026-12-02T05:00:00Z')), ['08-Dec-2026', '15-Dec-2026', '22-Dec-2026']);
  assert.deepEqual(nearestExpiries(expiries, 10, new Date('2026-12-23T05:00:00Z')), ['29-Dec-2026']);
});
