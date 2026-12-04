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

test("normalizeOptionChain skips NSE's empty placeholder legs (strikePrice 0) instead of storing strike 0 twice", () => {
  // Seen live on 22-Dec-2026: far strikes with no call contract carry an all-zero CE leg.
  const placeholder = { ...raw.records.data[0]!.CE!, strikePrice: 0, openInterest: 0, lastPrice: 0, totalTradedVolume: 0, identifier: null, expiryDate: null };
  const realPut = raw.records.data[0]!.PE!;
  const withPlaceholders = {
    ...raw,
    records: {
      ...raw.records,
      data: [
        ...raw.records.data,
        { strikePrice: 28300, expiryDates: '08-Dec-2026', CE: placeholder, PE: { ...realPut, strikePrice: 28300 } },
        { strikePrice: 28350, expiryDates: '08-Dec-2026', CE: placeholder, PE: { ...realPut, strikePrice: 0 } }, // leg strike wrong: row wins
      ],
    },
  } as unknown as RawOptionChain;

  const s = normalizeOptionChain(withPlaceholders, 'NIFTY', '08-Dec-2026');
  assert.equal(s.quotes.length, 12); // 10 real + 2 extra puts, no placeholder calls
  assert.equal(s.quotes.filter((q) => q.strike === 0).length, 0);
  assert.deepEqual(
    s.quotes.filter((q) => q.strike >= 28300).map((q) => `${q.strike} ${q.side}`),
    ['28300 PE', '28350 PE'],
  );
  const keys = s.quotes.map((q) => `${q.strike}:${q.side}`);
  assert.equal(new Set(keys).size, keys.length);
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
