/** Integration tests against MYSQL_TEST_DATABASE; skipped, with the reason, when it isn't configured. */
import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import type { Pool } from 'mysql2/promise';
import { MySqlCandleRepository } from '../../src/repositories/mysql-candle.repository.ts';
import { mysqlTestPool } from '../helpers.ts';

const setup = await mysqlTestPool();
const skip = typeof setup === 'string' ? setup : false;
const DAY = ['2026-12-21T18:30:00.000Z', '2026-12-22T18:30:00.000Z'] as const;
const candles = [
  { time: '2026-12-22T03:45:00.000Z', open: 254.9, high: 260.05, low: 250, close: 255.35 },
  { time: '2026-12-22T03:46:00.000Z', open: 255.35, high: 256, low: 251.2, close: 252 },
];

describe('MySqlCandleRepository', { skip }, () => {
  const pool = setup as Pool;
  const repo = new MySqlCandleRepository(pool);
  after(async () => {
    await pool?.end();
  });

  test('index candles come back exactly, and saving a minute again replaces it', async () => {
    await repo.saveIndex('NIFTY', candles);
    assert.deepEqual(await repo.index('NIFTY', ...DAY), candles);
    const fixed = { ...candles[1]!, close: 253.45 };
    await repo.saveIndex('NIFTY', [fixed]);
    assert.deepEqual(await repo.index('NIFTY', ...DAY), [candles[0], fixed]);
  });

  test('savedDays counts NIFTY minutes and complete contracts per session', async () => {
    const full = Array.from({ length: 375 }, (_, i) => ({ ...candles[0]!, time: new Date(Date.parse('2026-12-23T03:45:00Z') + i * 60_000).toISOString() }));
    await repo.saveIndex('NIFTY', full);
    const k = { symbol: 'NIFTY', expiry: '29-Dec-2026', strike: 25000, side: 'CE' } as const;
    await repo.saveOption(k, full);
    await repo.saveOption({ ...k, strike: 25050 }, full.slice(1));
    assert.deepEqual(await repo.savedDays('NIFTY'), [
      { date: '2026-12-22', indexMinutes: 2, contracts: 0, completeContracts: 0 },
      { date: '2026-12-23', indexMinutes: 375, contracts: 2, completeContracts: 1 },
    ]);
  });

  test('option candles are kept apart by expiry, strike and side; the end of a range is excluded', async () => {
    const k = { symbol: 'NIFTY', expiry: '29-Dec-2026', strike: 25450, side: 'CE' } as const;
    await repo.saveOption(k, candles);
    assert.deepEqual(await repo.option(k, ...DAY), candles);
    assert.deepEqual(await repo.option(k, DAY[0], candles[1]!.time), [candles[0]]);
    assert.deepEqual(await repo.callExpiries('NIFTY', ...DAY), ['29-Dec-2026']);
    for (const other of [{ ...k, strike: 25500 }, { ...k, side: 'PE' as const }, { ...k, expiry: '05-Jan-2027' }]) {
      assert.deepEqual(await repo.option(other, ...DAY), []);
    }
  });
});
