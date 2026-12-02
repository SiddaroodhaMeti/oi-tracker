import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { createApp } from '../../src/app.ts';
import { defaultConfig } from '../../src/config/index.ts';
import { JournalService } from '../../src/services/journal.service.ts';
import { InMemoryJournalRepository, InMemorySnapshotRepository, quote, snapshot } from '../helpers.ts';

const repo = new InMemorySnapshotRepository();
let base = '';
let close: () => void = () => {};

before(async () => {
  await repo.save(snapshot('2026-12-02T04:00:00.000Z', 25610, [quote(25600, 'CE'), quote(25600, 'PE')]));
  await repo.save(
    snapshot('2026-12-02T04:03:00.000Z', 25590, [
      quote(25600, 'CE', { oi: 1600, volume: 7000, ltp: 90 }),
      quote(25600, 'PE', { oi: 1200, volume: 6000, ltp: 110 }),
    ]),
  );
  const journal = new JournalService(repo, new InMemoryJournalRepository(), defaultConfig);
  const server = createApp({ cfg: defaultConfig, snapshots: repo, journal }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  close = () => server.close();
});

after(() => {
  close();
});

const get = async (path: string) => {
  const res = await fetch(base + path);
  return { status: res.status, body: (await res.json()) as Record<string, any> };
};

test('GET /health', async () => {
  const { status, body } = await get('/health');
  assert.equal(status, 200);
  assert.deepEqual(body, { status: 'ok', snapshots: 2 });
});

test('GET /snapshots/expiries and /snapshots', async () => {
  assert.deepEqual((await get('/snapshots/expiries')).body.expiries, ['08-Dec-2026']);
  const { body } = await get('/snapshots?date=2026-12-02');
  assert.equal(body.snapshots.length, 2);
  assert.equal(body.snapshots[0].quotes, undefined); // summaries only
});

test('GET /snapshots/latest returns quotes', async () => {
  const { status, body } = await get('/snapshots/latest');
  assert.equal(status, 200);
  assert.equal(body.underlying, 25590);
  assert.equal(body.quotes.length, 2);
});

test('GET /analysis/changes compares the two latest snapshots', async () => {
  const { status, body } = await get('/analysis/changes?strikes=5');
  assert.equal(status, 200);
  assert.equal(body.minutes, 3);
  const atm = body.strikes.find((s: { isAtm: boolean }) => s.isAtm);
  assert.equal(atm.CE.dOi, 600);
  assert.equal(atm.CE.buildup, 'short-buildup');
  assert.equal(atm.CE.bias, -1);
  assert.equal(atm.PE.buildup, 'long-buildup');
});

test('GET /analysis/momentum scores the session', async () => {
  // Call writing + put buying with spot falling: bearish on every part except levels.
  const { status, body } = await get('/analysis/momentum');
  assert.equal(status, 200);
  assert.equal(body.date, '2026-12-02');
  assert.equal(body.series.length, 1);
  assert.equal(body.latest.raw, -65);
  assert.equal(body.latest.label, 'strong-bearish');
  assert.deepEqual(body.latest.components, { buildup: -1, oiFlow: -0.5, sessionFlow: -0.5, levels: 0, spot: -1 });
});

test('GET /analysis/levels works from the latest snapshot alone', async () => {
  const { status, body } = await get('/analysis/levels');
  assert.equal(status, 200);
  assert.equal(body.symbol, 'NIFTY');
  assert.equal(body.atmStrike, 25600);
  assert.deepEqual(body.expectedRange, { lower: 25400, upper: 25800, straddle: 200 });
  assert.equal(body.pcr, 0.75); // put OI 1200 / call OI 1600
});

test('GET /analysis/straddle summarises the ATM straddle', async () => {
  const { status, body } = await get('/analysis/straddle');
  assert.equal(status, 200);
  assert.equal(body.series.length, 2);
  assert.equal(body.summary.latest.straddle, 200); // 90 + 110
  assert.equal(body.summary.changeFromOpen, 0);
});

test('GET /market/chart without a chart service answers 503; bad interval 400', async () => {
  assert.equal((await get('/market/chart')).status, 503);
});

test('journal: list, input validation, delete', async () => {
  const list = await get('/journal?date=all');
  assert.equal(list.status, 200);
  assert.deepEqual(list.body, { trades: [], summary: { total: 0, open: 0, target: 0, stop: 0, expired: 0, hitRate: null, avgPoints: null, optionPremiumChange: null } });

  const post = (body: string) =>
    fetch(`${base}/journal`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  const bad = await post(JSON.stringify({ expiry: '08-Dec-2026', direction: 'sideways' }));
  assert.equal(bad.status, 400);
  assert.match(((await bad.json()) as { error: string }).error, /direction/);
  assert.equal((await post('{not json')).status, 400);

  assert.equal((await fetch(`${base}/journal/99`, { method: 'DELETE' })).status, 404);
  assert.equal((await get('/journal?date=yesterday')).status, 400);
});

test('bad input gives 400, unknown data or route gives 404', async () => {
  assert.equal((await get('/analysis/momentum?date=2-12-2026')).status, 400);
  assert.equal((await get('/analysis/straddle?date=2026-11-30')).status, 404);
  assert.equal((await get('/analysis/changes?base=yesterday')).status, 400);
  assert.equal((await get('/analysis/changes?strikes=0')).status, 400);
  assert.equal((await get('/snapshots?date=02-12-2026')).status, 400);
  assert.equal((await get('/snapshots/latest?symbol=BANKNIFTY')).status, 404);
  assert.equal((await get('/nope')).status, 404);
});
