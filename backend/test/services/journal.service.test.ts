import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultConfig } from '../../src/config/index.ts';
import type { PaperTrade, PricePoint } from '../../src/interfaces/index.ts';
import { DomainError } from '../../src/utils/errors.ts';
import { JournalService, evaluateTrade, parseTradeInput, summarize, trackingEnd } from '../../src/services/journal.service.ts';
import { InMemoryJournalRepository, InMemorySnapshotRepository, quote, snapshot } from '../helpers.ts';

// 10:00 IST = 04:30 UTC
const at = (hhmm: string) => new Date(`2026-12-03T${hhmm}:00+05:30`).toISOString();

const baseTrade: PaperTrade = {
  id: 1,
  createdAt: at('10:00'),
  symbol: 'NIFTY',
  expiry: '08-Dec-2026',
  direction: 'bullish',
  entryTime: at('09:57'),
  entrySpot: 25600,
  target: 25680,
  stop: 25560,
  horizonMinutes: 60,
  reason: '',
  option: { side: 'CE', strike: 25600, entryPremium: 150 },
  context: {
    momentumScore: 40,
    momentumLabel: 'bullish',
    immediateSupport: 25550,
    immediateResistance: 25700,
    nextHourMove: 95,
    sessionMove: 200,
    atmIv: 14,
    straddle: 300,
    pcr: 1.1,
  },
  status: 'open',
  exitTime: null,
  exitSpot: null,
  exitPremium: null,
  mfe: null,
  mae: null,
  points: null,
};
const pt = (hhmm: string, spot: number, premium: number | null = null): PricePoint => ({ time: at(hhmm), spot, premium });

test('trackingEnd stops at the horizon or the 15:30 close, whichever is first', () => {
  assert.equal(trackingEnd(at('10:00'), 60), at('11:00'));
  assert.equal(trackingEnd(at('15:00'), 60), at('15:30'));
});

test('a bullish trade hits its target first', () => {
  const path = [pt('10:03', 25590, 145), pt('10:06', 25640, 170), pt('10:09', 25685, 195), pt('10:12', 25500, 90)];
  const o = evaluateTrade(baseTrade, path, at('10:12'), new Date(at('10:12')));
  assert.deepEqual(o, { status: 'target', exitTime: at('10:09'), exitSpot: 25685, exitPremium: 195, mfe: 85, mae: -10 });
});

test('a bearish trade hits its stop first', () => {
  const bearish = { ...baseTrade, direction: 'bearish' as const, target: 25500, stop: 25650 };
  const o = evaluateTrade(bearish, [pt('10:03', 25580), pt('10:06', 25655), pt('10:09', 25450)], at('10:09'), new Date(at('10:09')));
  assert.equal(o.status, 'stop');
  assert.equal(o.exitSpot, 25655);
  assert.equal(o.mfe, 20); // fell to 25580 first: 20 points in favour
  assert.equal(o.mae, -55);
});

test('neither level by the horizon: expired at the last snapshot inside it; still running: open', () => {
  const path = [pt('10:30', 25620, 160), pt('10:57', 25630, 162), pt('11:03', 25700, 210)]; // 11:03 is after the horizon
  const expired = evaluateTrade(baseTrade, path, at('11:03'), new Date(at('11:03')));
  assert.deepEqual(expired, { status: 'expired', exitTime: at('10:57'), exitSpot: 25630, exitPremium: 162, mfe: 30, mae: 0 });

  const open = evaluateTrade(baseTrade, path.slice(0, 1), at('10:30'), new Date(at('10:31')));
  assert.deepEqual(open, { status: 'open', exitTime: null, exitSpot: null, exitPremium: null, mfe: 20, mae: 0 });
});

test('snapshots stopped arriving: the trade closes 15 minutes after its horizon', () => {
  const o = evaluateTrade(baseTrade, [pt('10:03', 25610)], at('10:03'), new Date(at('11:16')));
  assert.equal(o.status, 'expired');
  assert.equal(o.exitSpot, 25610);
});

test('parseTradeInput rejects bad input with clear messages', () => {
  const ok = { expiry: '08-Dec-2026', direction: 'bullish', target: 1, stop: 0, horizonMinutes: 30 };
  assert.equal(parseTradeInput(ok).horizonMinutes, 30);
  const bad = (body: object, match: RegExp) =>
    assert.throws(() => parseTradeInput({ ...ok, ...body }), (e: unknown) => e instanceof DomainError && match.test(e.message));
  bad({ direction: 'up' }, /direction/);
  bad({ horizonMinutes: 2 }, /horizonMinutes/);
  bad({ target: '25700' }, /target/);
  bad({ option: { side: 'XX', strike: 25600 } }, /option.side/);
  bad({ reason: 'x'.repeat(501) }, /500/);
});

test('summarize counts outcomes, hit rate, average points and premium change', () => {
  const closed = (status: PaperTrade['status'], points: number, exitPremium: number | null) =>
    ({ ...baseTrade, status, points, exitPremium, option: exitPremium === null ? null : baseTrade.option }) as PaperTrade;
  const s = summarize([closed('target', 80, 190), closed('stop', -40, 120), closed('expired', 10, null), baseTrade]);
  assert.deepEqual(s, {
    total: 4, open: 1, target: 1, stop: 1, expired: 1,
    hitRate: 0.33, avgPoints: 16.67, optionPremiumChange: 10, // (190-150) + (120-150)
  });
});

test('JournalService logs a trade with entry and context from the latest snapshot, then tracks it', async () => {
  const snapshots = new InMemorySnapshotRepository();
  const legs = (ltp: number) => [quote(25600, 'CE', { ltp, iv: 14 }), quote(25600, 'PE', { ltp: 140, iv: 14 })];
  await snapshots.save(snapshot(at('09:57'), 25600, legs(150)));
  const journal = new JournalService(snapshots, new InMemoryJournalRepository(), defaultConfig);

  const input = { expiry: '08-Dec-2026', direction: 'bullish', target: 25680, stop: 25560, horizonMinutes: 60, option: { side: 'CE', strike: 25600 } };
  const trade = await journal.create(input, new Date(at('10:00')));
  assert.equal(trade.entrySpot, 25600);
  assert.equal(trade.option?.entryPremium, 150);
  assert.equal(trade.context.straddle, 290);
  assert.equal(trade.context.atmIv, 14);

  await snapshots.save(snapshot(at('10:03'), 25650, legs(175)));
  let list = await journal.list(null, new Date(at('10:04')));
  assert.equal(list.trades[0]?.status, 'open');
  assert.equal(list.trades[0]?.mfe, 50);

  await snapshots.save(snapshot(at('10:06'), 25690, legs(200)));
  list = await journal.list(null, new Date(at('10:07')));
  assert.equal(list.trades[0]?.status, 'target');
  assert.equal(list.trades[0]?.points, 90);
  assert.equal(list.summary.hitRate, 1);
});

test('JournalService refuses a trade until the first snapshot with live prices', async () => {
  const snapshots = new InMemorySnapshotRepository();
  const journal = new JournalService(snapshots, new InMemoryJournalRepository(), defaultConfig);
  const input = { expiry: '08-Dec-2026', direction: 'bullish', target: 25680, stop: 25560, horizonMinutes: 60 };
  await snapshots.save(snapshot(at('09:14'), 25600, [quote(25600, 'CE', { ltp: 0 })]));
  await assert.rejects(journal.create(input, new Date(at('09:16'))), (e: unknown) => e instanceof DomainError && /before the open/.test(e.message));
  await snapshots.save(snapshot(at('09:17'), 25610, [quote(25600, 'CE')]));
  assert.equal((await journal.create(input, new Date(at('09:18')))).entrySpot, 25610);
});

test('JournalService refuses trades outside market hours, on stale data, or with levels on the wrong side', async () => {
  const snapshots = new InMemorySnapshotRepository();
  await snapshots.save(snapshot(at('09:57'), 25600, [quote(25600, 'CE')]));
  const journal = new JournalService(snapshots, new InMemoryJournalRepository(), defaultConfig);
  const input = { expiry: '08-Dec-2026', direction: 'bullish', target: 25680, stop: 25560, horizonMinutes: 60 };
  const kind = (k: string) => (e: unknown) => e instanceof DomainError && e.kind === k;

  await assert.rejects(journal.create(input, new Date(at('16:00'))), kind('conflict')); // after the close
  await assert.rejects(journal.create(input, new Date(at('10:30'))), kind('conflict')); // snapshot 33 min old
  await assert.rejects(journal.create({ ...input, target: 25590 }, new Date(at('10:00'))), kind('invalid'));
  await assert.rejects(journal.create({ ...input, stop: 25610 }, new Date(at('10:00'))), kind('invalid'));
  await assert.rejects(journal.create({ ...input, expiry: '15-Dec-2026' }, new Date(at('10:00'))), kind('not-found'));
});
