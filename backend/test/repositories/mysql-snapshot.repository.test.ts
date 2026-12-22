/**
 * Integration tests against a real MySQL database (MYSQL_TEST_DATABASE, e.g. oi_tracker_test).
 * Skipped, with the reason, when MySQL isn't configured. The test database is emptied first.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { MySqlSnapshotRepository } from '../../src/repositories/mysql-snapshot.repository.ts';
import { mysqlTestPool, quote, snapshot } from '../helpers.ts';

const setup = await mysqlTestPool();
const skip = typeof setup === 'string' ? setup : false;

describe('MySqlSnapshotRepository', { skip }, () => {
  let pool: Pool;
  let repo: MySqlSnapshotRepository;

  before(async () => {
    pool = setup as Pool;
    repo = new MySqlSnapshotRepository(pool);
  });

  after(async () => {
    await pool?.end();
  });

  test('DDL scripts are recorded in schema_migrations', async () => {
    const [rows] = await pool.query<RowDataPacket[]>('SELECT name FROM schema_migrations ORDER BY name');
    assert.deepEqual(rows.map((r) => r.name), ['001_create_snapshots.sql', '002_create_paper_trades.sql', '003_create_candles.sql']);
  });

  test('round-trips a snapshot exactly (dates, times, decimals)', async () => {
    const s = snapshot('2026-12-02T10:10:00.000Z', 25670.45, [
      quote(25650, 'CE', { oi: 45_012, volume: 1_234_567, ltp: 198.15, iv: 11.9, chgOi: -320 }),
      quote(25650, 'PE', { ltp: 189.35 }),
    ]);
    const id = await repo.save({ ...s, fetchedAt: '2026-12-02T10:10:15.518Z' });
    assert.ok(id);

    const [back] = await repo.latest('NIFTY', '08-Dec-2026', 1);
    assert.equal(back?.id, id);
    assert.equal(back?.expiry, '08-Dec-2026');
    assert.equal(back?.nseTime, '2026-12-02T10:10:00.000Z');
    assert.equal(back?.fetchedAt, '2026-12-02T10:10:15.518Z');
    assert.equal(back?.underlying, 25670.45);
    assert.deepEqual(back?.quotes, s.quotes);
  });

  test('the same NSE data time is stored only once', async () => {
    const s = snapshot('2026-12-02T10:10:00.000Z', 1, [quote(25650, 'CE')]);
    assert.equal(await repo.save(s), null);
    assert.equal(await repo.count(), 1);
  });

  test('latest, firstTradedSince, listBetween and expiries select correctly', async () => {
    await repo.save(snapshot('2026-12-01T09:50:00.000Z', 25500, [quote(25500, 'CE')])); // previous day
    await repo.save(snapshot('2026-12-02T03:48:00.000Z', 25600, [quote(25600, 'CE')])); // 09:18 IST
    await repo.save({ ...snapshot('2026-12-02T04:00:00.000Z', 25700, [quote(25700, 'CE')]), expiry: '15-Dec-2026' });

    const two = await repo.latest('NIFTY', '08-Dec-2026', 2);
    assert.deepEqual(two.map((s) => s.underlying), [25670.45, 25600]);
    assert.equal((await repo.firstTradedSince('NIFTY', '08-Dec-2026', '2026-12-02T03:30:00.000Z'))?.underlying, 25600);
    // A pre-open snapshot (every price 0) is not the session's first traded one.
    await repo.save(snapshot('2026-12-03T03:44:00.000Z', 25610, [quote(25600, 'CE', { ltp: 0 }), quote(25600, 'PE', { ltp: 0 })]));
    assert.equal(await repo.firstTradedSince('NIFTY', '08-Dec-2026', '2026-12-03T03:30:00.000Z'), null);
    await repo.save(snapshot('2026-12-03T03:47:00.000Z', 25620, [quote(25600, 'CE', { ltp: 0 }), quote(25600, 'PE')]));
    assert.equal((await repo.firstTradedSince('NIFTY', '08-Dec-2026', '2026-12-03T03:30:00.000Z'))?.underlying, 25620);

    const full = await repo.between('NIFTY', '08-Dec-2026', '2026-12-01T18:30:00.000Z', '2026-12-02T18:30:00.000Z');
    assert.deepEqual(full.map((s) => [s.underlying, s.quotes.length]), [[25600, 1], [25670.45, 2]]);

    const day = await repo.listBetween('NIFTY', '08-Dec-2026', '2026-12-01T18:30:00.000Z', '2026-12-02T18:30:00.000Z');
    assert.deepEqual(day.map((s) => s.underlying), [25600, 25670.45]);
    assert.deepEqual(await repo.expiries('NIFTY'), ['08-Dec-2026', '15-Dec-2026']);
  });

  test('deleting a snapshot removes its quotes', async () => {
    await pool.query('DELETE FROM snapshots');
    const [rows] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM quotes');
    assert.equal(Number(rows[0]?.n), 0);
  });
});
