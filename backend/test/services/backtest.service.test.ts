import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BacktestConfig, BacktestTrade, Candle, OptionContract } from '../../src/interfaces/index.ts';
import { affordableLots, atmStrikeFor, runBacktest, summarizeBacktest, type OptionMarket } from '../../src/services/backtest.service.ts';
import { buyCost } from '../../src/services/charges.service.ts';

const config: BacktestConfig = { symbol: 'NIFTY', capital: 100_000, lots: 1, slippage: 0, bearishExit: false, avoidExpiryDay: false };
const at = (date: string, minute: number) => new Date(Date.parse(`${date}T09:15:00+05:30`) + minute * 60_000).toISOString();
const minuteOf = (iso: string, date: string) => (Date.parse(iso) - Date.parse(at(date, 0))) / 60_000;

/** One session from its 375 closing prices; each candle opens at the previous close. */
function session(date: string, closes: number[]): Candle[] {
  return closes.map((close, i) => {
    const open = closes[i - 1] ?? close;
    return { time: at(date, i), open, high: Math.max(open, close), low: Math.min(open, close), close };
  });
}
/** Premium that names its own minute: opens at 100 + minute / 10, so any price shows when it was traded. */
const premium = (date: string): Candle[] =>
  Array.from({ length: 375 }, (_, i) => ({ time: at(date, i), open: 100 + i / 10, high: 101 + i / 10, low: 90 + i / 10, close: 100.05 + i / 10 }));

function market(over: Partial<OptionMarket> = {}): OptionMarket & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    expiries: async () => ['29-Dec-2026', '22-Dec-2026', '05-Jan-2027'],
    candles: async (k: OptionContract, date: string) => {
      asked.push(`${k.expiry} ${k.strike} ${k.side}`);
      return premium(date);
    },
    ...over,
  };
}

const D1 = '2026-12-21';
const D2 = '2026-12-23';
// Falls ever faster, so DEMA 9 stays clearly below DEMA 20 (on a straight line the two would meet).
const drift = Array.from({ length: 375 }, (_, i) => 25_500 - i ** 2 / 2000);
/** Falls until 10:55, then climbs 2 points a minute, which brings one clear bullish cross. */
const climb = Array.from({ length: 375 }, (_, i) => (i < 100 ? 25_430 - i ** 2 / 100 : 25_330 + 2 * (i - 100)));

/** The minute at which the crossover candle closes, then `tail` replaces every price from there on. */
async function withTail(tail: (minutesAfter: number, last: number) => number, date = D2) {
  const found = await runBacktest([...session(D1, drift), ...session(date, climb)], market(), config);
  const s = minuteOf(found.trades[0]!.signalTime, date);
  assert.ok(s > 100, 'the signal must come from the climb');
  const last = climb[s - 1]!;
  const closes = climb.map((p, i) => (i < s ? p : tail(i - s, last)));
  return { s, last, closes, index: [...session(D1, drift), ...session(date, closes)] };
}
/** Slips below the band, then jumps 80 points in the 11th minute. */
const jump = (m: number, last: number) => (m < 10 ? last - 15 : last + 65);
const fade = (m: number, last: number) => last - 15 - m;

test('buys at the first open after the crossover candle closes, sells at the open after a close above the band', async () => {
  const { s, last, index } = await withTail(jump);
  const m = market();
  const r = await runBacktest(index, m, config);
  const t = r.trades[0]!;
  assert.equal(s % 5, 0);
  assert.equal(minuteOf(t.entryTime, D2), s);
  assert.equal(minuteOf(t.exitTime, D2), s + 11); // the jump candle (minute 10) must close first
  assert.equal(t.exitReason, 'bollinger');
  assert.equal(t.entryPremium, Math.round((100 + s / 10) * 100) / 100);
  assert.equal(t.exitPremium, Math.round((100 + (s + 11) / 10) * 100) / 100);
  assert.equal(t.strike, atmStrikeFor(last));
  assert.equal(m.asked[0], `29-Dec-2026 ${atmStrikeFor(last)} CE`);
  assert.ok(t.dema9 > t.dema20);
  assert.equal(t.gross, 71.5); // 1.1 points × 65
  assert.equal(t.net, Math.round((71.5 - t.charges.total) * 100) / 100);
  assert.equal(t.capitalAfter, Math.round((100_000 + 71.5 - t.charges.total) * 100) / 100);
  assert.equal(t.lowestPremium, 90 + s / 10);
});

test('slippage makes the buy dearer and the sale cheaper', async () => {
  const { index } = await withTail(jump);
  const plain = (await runBacktest(index, market(), config)).trades[0]!;
  const slipped = (await runBacktest(index, market(), { ...config, slippage: 0.5 })).trades[0]!;
  assert.equal(slipped.entryPremium, plain.entryPremium + 0.5);
  assert.equal(slipped.exitPremium, plain.exitPremium - 0.5);
  assert.equal(Math.round((plain.gross - slipped.gross) * 100) / 100, 65);
});

test('with no close above the band, the trade is held to 15:29; the bearish exit is off unless asked for', async () => {
  const { index } = await withTail(fade);
  const held = (await runBacktest(index, market(), config)).trades[0]!;
  assert.equal(held.exitReason, 'end-of-day');
  assert.equal(minuteOf(held.exitTime, D2), 374);

  const protectedTrade = (await runBacktest(index, market(), { ...config, bearishExit: true })).trades[0]!;
  assert.equal(protectedTrade.exitReason, 'bearish-cross');
  assert.equal(minuteOf(protectedTrade.exitTime, D2) % 5, 0); // only when a 5-minute candle closes
  assert.ok(protectedTrade.exitTime < held.exitTime && protectedTrade.exitTime > protectedTrade.entryTime);
});

test('no look-ahead: different prices after the exit change nothing', async () => {
  const { index } = await withTail(jump);
  const t = (await runBacktest(index, market(), config)).trades[0]!;
  const cut = index.findIndex((c) => c.time === t.exitTime) + 1;
  assert.deepEqual((await runBacktest(index.slice(0, cut), market(), config)).trades[0], t);
  const crashed = index.map((c, i) => (i < cut ? c : { ...c, open: 20_000, high: 20_000, low: 20_000, close: 20_000 }));
  assert.deepEqual((await runBacktest(crashed, market(), config)).trades[0], t);
});

test('on expiry day it buys the expiring contract, or the next one when told to avoid it', async () => {
  const { index } = await withTail(jump, '2026-12-22');
  const near = (await runBacktest(index, market(), config)).trades[0]!;
  assert.deepEqual([near.expiry, near.expiryDay], ['22-Dec-2026', true]);
  const next = (await runBacktest(index, market(), { ...config, avoidExpiryDay: true })).trades[0]!;
  assert.deepEqual([next.expiry, next.expiryDay], ['29-Dec-2026', false]);
});

test('signals it cannot trade honestly are skipped with a reason', async () => {
  const { s, index } = await withTail(jump);
  const reason = async (i: Candle[], m: OptionMarket, c = config) => {
    const r = await runBacktest(i, m, c);
    assert.ok(!r.trades.some((t) => t.signalTime === at(D2, s)));
    return r.skipped.find((x) => x.time === at(D2, s))!.reason;
  };
  assert.match(await reason(index.filter((c) => c.time !== at(D2, s - 3)), market()), /missing minutes/);
  assert.match(await reason(index, market({ candles: async () => [] })), /was not saved/);
  assert.match(await reason(index, market({ expiries: async () => [] })), /no saved option data/);
  assert.match(await reason(index, market({ candles: async (_k, d) => premium(d).filter((c) => c.time > at(D2, s + 5)) })), /no price at entry/);
  assert.match(await reason(index, market(), { ...config, capital: 5_000 }), /not enough capital/);
});

test('an option that stops trading is closed at its last known price, and marked', async () => {
  const { s, index } = await withTail(jump);
  const t = (await runBacktest(index, market({ candles: async (_k, d) => premium(d).slice(0, s + 4) }), config)).trades[0]!;
  assert.equal(t.staleExit, true);
  assert.equal(t.exitPremium, Math.round((100.05 + (s + 3) / 10) * 100) / 100);
});

test('affordableLots never spends more than the cash, charges included', () => {
  assert.equal(affordableLots(100_000, 200, 65), 7); // 7 × 13,000 = 91,000
  assert.equal(affordableLots(13_000, 200, 65), 0); // the premium fits, the charges don't
  for (const [cash, premium] of [[100_000, 35.25], [54_321, 189.3], [13_030, 200]] as const) {
    const lots = affordableLots(cash, premium, 65);
    assert.ok(buyCost(lots * 65 * premium) <= cash && buyCost((lots + 1) * 65 * premium) > cash);
  }
});

test('on 40 random markets the rules always hold', async () => {
  let seed = 42;
  const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
  const seen = { trades: 0, overlaps: 0, bollinger: 0, eod: 0 };
  for (let n = 0; n < 40; n++) {
    let p = 25_500;
    const dates = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'];
    const index = dates.flatMap((d) => session(d, Array.from({ length: 375 }, () => (p += (random() - 0.5) * 16))));
    const r = await runBacktest(index, market(), { ...config, lots: 'max', slippage: 0.5 });
    assert.equal(r.trades.length + r.skipped.length, r.signals);
    let cash = 100_000;
    r.trades.forEach((t, i) => {
      assert.ok(t.entryTime >= t.signalTime && t.exitTime > t.entryTime);
      assert.ok(minuteOf(t.exitTime, t.date) <= 374 && minuteOf(t.entryTime, t.date) >= 5);
      const before = r.trades[i - 1];
      if (before) assert.ok(t.signalTime >= before.exitTime, 'positions overlap');
      assert.ok(buyCost(t.entryPremium * t.quantity) <= cash + 0.01, 'spent more than the account held');
      cash += t.net;
      assert.ok(Math.abs(t.capitalAfter - cash) < 0.1);
      // Independent re-check of the exit rule on every candle held.
      const from = index.findIndex((c) => c.time === t.entryTime);
      const to = index.findIndex((c) => c.time === t.exitTime);
      for (let j = from; j < to; j++) {
        const w = index.slice(j - 19, j + 1).map((c) => c.close);
        const mean = w.reduce((a, b) => a + b) / 20;
        const upper = mean + 2 * Math.sqrt(w.reduce((a, b) => a + (b - mean) ** 2, 0) / 20);
        assert.equal(index[j]!.close > upper, j === to - 1 && t.exitReason === 'bollinger');
      }
      seen.trades++;
      seen[t.exitReason === 'bollinger' ? 'bollinger' : 'eod']++;
    });
    seen.overlaps += r.skipped.filter((x) => x.reason === 'already in a trade').length;
  }
  assert.ok(seen.trades > 200 && seen.overlaps > 0 && seen.bollinger > 0 && seen.eod > 0, JSON.stringify(seen));
});

test('summary figures, worked by hand', () => {
  const trade = (net: number, date: string, expiryDay = false): BacktestTrade =>
    ({ net, gross: net + 50, charges: { total: 50 }, date, expiryDay, exitReason: 'bollinger', entryTime: at(date, 0), exitTime: at(date, 4) }) as BacktestTrade;
  const s = summarizeBacktest([trade(1000, '2026-12-22', true), trade(-400, '2026-12-23'), trade(-900, '2026-12-24'), trade(600, '2027-01-04')], 100_000);
  assert.equal(s.winRate, 50);
  assert.equal(s.net, 300);
  assert.equal(s.grossProfit, 1700); // 1050 + 650
  assert.equal(s.grossLoss, -1200); // −350 − 850
  assert.equal(s.averageWin, 800);
  assert.equal(s.averageLoss, -650);
  assert.equal(s.profitFactor, 1.23); // 1600 ÷ 1300
  assert.equal(s.maxDrawdown, 1300); // from 1,01,000 down to 99,700
  assert.equal(s.maxDrawdownPct, 1.29);
  assert.equal(s.maxLossesInRow, 2);
  assert.equal(s.endingCapital, 100_300);
  assert.equal(s.averageMinutes, 4);
  assert.deepEqual(s.months, [{ month: '2026-12', trades: 3, net: -300 }, { month: '2027-01', trades: 1, net: 600 }]);
  assert.deepEqual(s.expiryDay, { trades: 1, net: 1000 });
  const none = summarizeBacktest([], 100_000);
  assert.deepEqual([none.winRate, none.profitFactor, none.endingCapital], [null, null, 100_000]);
});
