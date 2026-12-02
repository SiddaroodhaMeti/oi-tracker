/**
 * Integration tests against a real MySQL database (MYSQL_TEST_DATABASE). Skipped, with the reason,
 * when MySQL isn't configured. Test files run one at a time (--test-concurrency=1), since they share it.
 */
import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import type { Pool } from 'mysql2/promise';
import type { NewPaperTrade } from '../../src/interfaces/index.ts';
import { MySqlJournalRepository } from '../../src/repositories/mysql-journal.repository.ts';
import { MySqlSnapshotRepository } from '../../src/repositories/mysql-snapshot.repository.ts';
import { mysqlTestPool, quote, snapshot } from '../helpers.ts';

const setup = await mysqlTestPool();
const skip = typeof setup === 'string' ? setup : false;

const trade: NewPaperTrade = {
  createdAt: '2026-12-03T04:30:00.123Z',
  symbol: 'NIFTY',
  expiry: '08-Dec-2026',
  direction: 'bearish',
  entryTime: '2026-12-03T04:27:00.000Z',
  entrySpot: 25650.45,
  target: 25550,
  stop: 25700,
  horizonMinutes: 45,
  reason: 'Rejected at 25700 call wall',
  option: { side: 'PE', strike: 25650, entryPremium: 142.35 },
  context: {
    momentumScore: -32.5,
    momentumLabel: 'bearish',
    immediateSupport: 25550,
    immediateResistance: 25700,
    nextHourMove: 95.2,
    sessionMove: 210,
    atmIv: 14.7,
    straddle: 387.5,
    pcr: 0.85,
  },
};

describe('MySqlJournalRepository', { skip }, () => {
  const pool = setup as Pool;
  const repo = new MySqlJournalRepository(pool);
  after(async () => {
    await pool?.end();
  });

  test('round-trips a trade, including its JSON context and option leg', async () => {
    const id = await repo.create(trade);
    const back = await repo.get(id);
    assert.deepEqual(back, {
      ...trade,
      id,
      status: 'open',
      exitTime: null,
      exitSpot: null,
      exitPremium: null,
      mfe: null,
      mae: null,
      points: null,
    });
  });

  test('updateOutcome stores the result and points are worked out in the trade direction', async () => {
    const [t] = await repo.list();
    await repo.updateOutcome(t!.id, {
      status: 'target',
      exitTime: '2026-12-03T04:48:00.000Z',
      exitSpot: 25545.2,
      exitPremium: 198.4,
      mfe: 105.25,
      mae: -12,
    });
    const back = await repo.get(t!.id);
    assert.equal(back?.status, 'target');
    assert.equal(back?.points, 105.25); // bearish: 25650.45 − 25545.20
    assert.equal(back?.exitPremium, 198.4);
  });

  test('list filters by time; delete removes', async () => {
    const id2 = await repo.create({ ...trade, createdAt: '2026-12-04T04:30:00.000Z' });
    assert.equal((await repo.list()).length, 2);
    assert.equal((await repo.list('2026-12-03T00:00:00.000Z', '2026-12-04T00:00:00.000Z')).length, 1);
    assert.equal(await repo.delete(id2), true);
    assert.equal(await repo.delete(id2), false);
  });

  test('pricePath returns spot and the option leg premium after a time', async () => {
    const snaps = new MySqlSnapshotRepository(pool);
    await snaps.save(snapshot('2026-12-03T04:27:00.000Z', 25650, [quote(25650, 'PE', { ltp: 140 })]));
    await snaps.save(snapshot('2026-12-03T04:30:00.000Z', 25640, [quote(25650, 'PE', { ltp: 146.5 })]));
    await snaps.save(snapshot('2026-12-03T04:33:00.000Z', 25630, [quote(25650, 'CE', { ltp: 90 })]));
    const path = await snaps.pricePath('NIFTY', '08-Dec-2026', '2026-12-03T04:27:00.000Z', '2026-12-03T05:00:00.000Z', {
      side: 'PE',
      strike: 25650,
    });
    assert.deepEqual(path, [
      { time: '2026-12-03T04:30:00.000Z', spot: 25640, premium: 146.5 },
      { time: '2026-12-03T04:33:00.000Z', spot: 25630, premium: null }, // no PE 25650 quote in that snapshot
    ]);
    const spotOnly = await snaps.pricePath('NIFTY', '08-Dec-2026', '2026-12-03T04:00:00.000Z', '2026-12-03T05:00:00.000Z');
    assert.deepEqual(spotOnly.map((p) => p.premium), [null, null, null]);
  });
});
