import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Candle, CandleRepository, OptionContract } from '../../src/interfaces/index.ts';
import { contractIdentifier, saveDay } from '../../src/services/day-saver.service.ts';
import { DomainError } from '../../src/utils/errors.ts';

/** Ticks for every session minute, in NSE's IST-as-UTC times: price rises 0.1 a minute. */
const ticks = (base: number, date = '2026-12-22', skip: number[] = []): Array<[number, number]> =>
  Array.from({ length: 375 }, (_, i) => i)
    .filter((i) => !skip.includes(i))
    .map((i) => [Date.parse(`${date}T09:15:00Z`) + i * 60_000, base + i * 0.1]);

class MemoryCandles implements CandleRepository {
  readonly data = new Map<string, Candle[]>();
  private key = (k: OptionContract) => `${k.expiry} ${k.strike} ${k.side}`;
  async saveIndex(symbol: string, c: Candle[]) { this.data.set(symbol, c); }
  async saveOption(k: OptionContract, c: Candle[]) { this.data.set(this.key(k), c); }
  async index(symbol: string) { return this.data.get(symbol) ?? []; }
  async savedDays() { return []; }
  async callExpiries() { return []; }
  async option(k: OptionContract) { return this.data.get(this.key(k)) ?? []; }
}

function fakeNse(over: Record<string, () => Array<[number, number]>> = {}, indexDate = '2026-12-22') {
  const asked: string[] = [];
  return {
    asked,
    getIndexChart: async () => ({
      closePrice: 0, identifier: null, name: null,
      grapthData: ticks(25_400, indexDate).map(([t, p]): [number, number, string] => [t, p, 'NM']),
    }),
    getContractInfo: async () => ({
      expiryDates: ['15-Dec-2026', '05-Jan-2027', '22-Dec-2026', '29-Dec-2026'],
      strikePrice: ['25100', '25150', '25400', '25650', '25700'],
    }),
    getContractChart: async (id: string) => {
      asked.push(id);
      return { grapthData: (over[id] ?? (() => ticks(100)))() };
    },
  };
}
const EVENING = new Date('2026-12-22T21:00:00+05:30');
const base = { symbol: 'NIFTY', now: EVENING, pauseMs: 0 };

test('contractIdentifier builds NSE’s name for a contract', () => {
  assert.equal(contractIdentifier({ symbol: 'NIFTY', expiry: '05-Jan-2027', strike: 25450, side: 'CE' }), 'OPTIDXNIFTY05-01-2027CE25450.00');
});

test('saves NIFTY and nearby calls for the two nearest expiries, including one expiring that day', async () => {
  const nse = fakeNse();
  const candles = new MemoryCandles();
  const r = await saveDay({ ...base, client: nse, candles });
  assert.equal(r.date, '2026-12-22');
  assert.deepEqual(r.expiries, ['22-Dec-2026', '29-Dec-2026']);
  // Day range 25400–25437.4, ± 250 points: 25100 and 25700 are out of reach.
  assert.deepEqual(r.strikes, [25150, 25400, 25650]);
  assert.equal(r.saved, 6);
  assert.deepEqual([r.indexMissing, r.incomplete, r.noData, r.failed], [[], [], [], []]);
  const c = candles.data.get('29-Dec-2026 25400 CE')!;
  assert.equal(c.length, 375);
  assert.equal(c[0]!.time, '2026-12-22T03:45:00.000Z'); // 09:15 IST
});

test('gaps, missing contracts, stale days and failures are reported; a second run retries only those', async () => {
  const id = (expiry: string, strike: number) => contractIdentifier({ symbol: 'NIFTY', expiry, strike, side: 'CE' });
  const trouble = {
    [id('22-Dec-2026', 25150)]: () => ticks(100, '2026-12-22', [10, 11]),
    [id('22-Dec-2026', 25400)]: () => [],
    [id('22-Dec-2026', 25650)]: () => ticks(100, '2026-12-21'), // yesterday's prices must not be stored as today's
    [id('29-Dec-2026', 25150)]: () => { throw new Error('HTTP 403'); },
  };
  const candles = new MemoryCandles();
  const r = await saveDay({ ...base, client: fakeNse(trouble), candles });
  assert.equal(r.saved, 3);
  assert.deepEqual(r.incomplete, [{ contract: '22-Dec-2026 25150 CE', missing: 2 }]);
  assert.deepEqual(r.noData, ['22-Dec-2026 25400 CE', '22-Dec-2026 25650 CE']);
  assert.deepEqual(r.failed, [{ contract: '29-Dec-2026 25150 CE', error: 'HTTP 403' }]);

  const nse = fakeNse();
  const again = await saveDay({ ...base, client: nse, candles });
  assert.equal(again.alreadySaved, 2);
  assert.equal(nse.asked.length, 4);
  assert.equal(again.saved, 4);
});

test('refuses while the session is still running, and accepts it the next morning before the open', async () => {
  const run = (now: string) => saveDay({ ...base, client: fakeNse(), candles: new MemoryCandles(), now: new Date(now) });
  await assert.rejects(run('2026-12-22T15:29:00+05:30'), (e: unknown) => e instanceof DomainError && /isn't finished/.test(e.message));
  assert.equal((await run('2026-12-23T08:00:00+05:30')).date, '2026-12-22');
});
