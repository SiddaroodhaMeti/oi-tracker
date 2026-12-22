import type {
  BacktestConfig,
  BacktestResult,
  BacktestSummary,
  BacktestTrade,
  Candle,
  ExitReason,
  OptionContract,
  SkippedSignal,
} from '../interfaces/index.ts';
import { formatIst, nseDateKey } from '../utils/time.ts';
import { aggregateCandles } from './candles.service.ts';
import { buyCost, lotSize, optionCharges } from './charges.service.ts';
import { bollinger, crossovers, dema } from './indicators.service.ts';

const MINUTE_MS = 60_000;
const STRIKE_STEP = 50;
/** Positions are closed at the open of the session's last minute. */
const LAST_EXIT = '15:29';
/** If the option has no price at the intended minute, wait at most this long to buy. */
const MAX_ENTRY_DELAY_MIN = 2;
/** From here on, where the saved data begins moves DEMA 20 by well under a point (39 candles to start + 75 to settle). */
const SETTLED_CANDLES = 114;

/** Where the engine gets option data. It can only ask for one session, so it never sees a later one. */
export interface OptionMarket {
  /** Expiries with saved calls on that IST date. */
  expiries(date: string): Promise<string[]>;
  /** The contract's 1-minute candles for that date, oldest first. */
  candles(contract: OptionContract, date: string): Promise<Candle[]>;
}

const round2 = (v: number) => Math.round(v * 100) / 100;
const dateOf = (iso: string) => formatIst(new Date(iso)).slice(0, 10);
const addMinutes = (iso: string, n: number) => new Date(Date.parse(iso) + n * MINUTE_MS).toISOString();

/** The strike closest to a NIFTY price. */
export function atmStrikeFor(spot: number): number {
  return Math.round(spot / STRIKE_STEP) * STRIKE_STEP;
}

/** The most whole lots the cash can buy, charges included. */
export function affordableLots(cash: number, premium: number, lot: number): number {
  let lots = Math.floor(cash / (premium * lot));
  while (lots > 0 && buyCost(premium * lot * lots) > cash) lots--;
  return lots;
}

/**
 * Replay the call-buying strategy over saved 1-minute NIFTY candles (oldest first).
 *
 * Entry: DEMA 9 crosses above DEMA 20 on a closed 5-minute candle → buy the ATM call at the open of
 * the next minute. ATM is picked from that candle's close, the last price known at the time.
 * Exit: a 1-minute NIFTY candle closes above the upper Bollinger Band (20, 2) → sell at the open of
 * the next minute. Otherwise sell at 15:29. Optionally also on a bearish crossover.
 * One position at a time. Indicators run on across sessions, as they do on a chart.
 */
export async function runBacktest(index: Candle[], market: OptionMarket, config: BacktestConfig): Promise<BacktestResult> {
  const five = aggregateCandles(index, 5);
  const closes5 = five.map((c) => c.close);
  const fast = dema(closes5, 9);
  const slow = dema(closes5, 20);
  const crosses = crossovers(fast, slow);
  const bearishAt = new Set(five.filter((_, i) => crosses[i] === 'bearish').map((c) => c.closedAt));
  const bands = bollinger(index.map((c) => c.close), 20, 2);

  const trades: BacktestTrade[] = [];
  const skipped: SkippedSignal[] = [];
  let signals = 0;
  let cash = config.capital;
  let busyUntil = '';

  for (const [i, candle] of five.entries()) {
    if (crosses[i] !== 'bullish') continue;
    signals++;
    const signalTime = candle.closedAt;
    const date = dateOf(candle.time);
    const eod = new Date(`${date}T${LAST_EXIT}:00+05:30`).toISOString();
    const skip = (reason: string) => skipped.push({ time: signalTime, reason });

    if (!candle.complete) { skip('the 5-minute signal candle has missing minutes'); continue; }
    if (signalTime >= eod) { skip('too close to the end of the session'); continue; }
    if (signalTime < busyUntil) { skip('already in a trade'); continue; }

    // The contract, chosen only from what was known when the signal candle closed.
    const day = Number(date.replaceAll('-', ''));
    const expiry = (await market.expiries(date))
      .filter((e) => (config.avoidExpiryDay ? nseDateKey(e) > day : nseDateKey(e) >= day))
      .sort((a, b) => nseDateKey(a) - nseDateKey(b))[0];
    if (!expiry) { skip('no saved option data for this day'); continue; }
    const strike = atmStrikeFor(candle.close);
    const option = await market.candles({ symbol: config.symbol, expiry, strike, side: 'CE' }, date);
    const entry = option.find((c) => c.time >= signalTime);
    if (!entry || entry.time > addMinutes(signalTime, MAX_ENTRY_DELAY_MIN) || entry.time >= eod) {
      skip(option.length ? 'the option had no price at entry' : `the ${expiry} ${strike} call was not saved`);
      continue;
    }

    // Walk forward one closed NIFTY candle at a time until an exit rule fires.
    let exitTime = eod;
    let exitReason: ExitReason = 'end-of-day';
    let upperBand: number | null = null;
    for (let j = index.findIndex((c) => c.time >= entry.time); j >= 0 && j < index.length; j++) {
      const closed = addMinutes(index[j]!.time, 1);
      if (closed > eod) break;
      const band = bands[j];
      upperBand = band ? round2(band.upper) : null;
      if (band && index[j]!.close > band.upper) {
        exitTime = closed;
        exitReason = 'bollinger';
        break;
      }
      if (config.bearishExit && bearishAt.has(closed)) {
        exitTime = closed;
        exitReason = 'bearish-cross';
        break;
      }
    }

    // Sell at the next available open; if the option never trades again that day, at its last known price.
    const sell = option.find((c) => c.time >= exitTime);
    const sellPrice = sell?.open ?? option.at(-1)!.close;
    const soldAt = sell?.time ?? exitTime;
    const entryPremium = round2(entry.open + config.slippage);
    const exitPremium = round2(Math.max(0.05, sellPrice - config.slippage));

    const lot = lotSize(config.symbol, date);
    const canBuy = affordableLots(cash, entryPremium, lot);
    const lots = config.lots === 'max' ? canBuy : config.lots;
    if (lots < 1 || lots > canBuy) { skip('not enough capital'); continue; }

    const quantity = lots * lot;
    const buyValue = entryPremium * quantity;
    const charges = optionCharges(buyValue, exitPremium * quantity);
    const gross = (exitPremium - entryPremium) * quantity;
    const net = gross - charges.total;
    cash += net;
    busyUntil = soldAt;
    const held = option.filter((c) => c.time >= entry.time && c.time < soldAt);
    const lowestPremium = Math.min(sellPrice, ...held.map((c) => c.low));
    const spotAt = (time: string) => index.find((c) => c.time >= time)?.open ?? index.at(-1)!.close;

    trades.push({
      number: trades.length + 1,
      date,
      signalTime,
      entryTime: entry.time,
      exitTime: soldAt,
      spotEntry: spotAt(entry.time),
      spotExit: spotAt(soldAt),
      dema9: round2(fast[i]!),
      dema20: round2(slow[i]!),
      upperBand,
      strike,
      expiry,
      expiryDay: nseDateKey(expiry) === day,
      entryPremium,
      exitPremium,
      lowestPremium,
      worstDropPct: round2(Math.min(0, (100 * (lowestPremium - entryPremium)) / entryPremium)),
      lots,
      quantity,
      gross: round2(gross),
      charges,
      net: round2(net),
      returnPct: round2((100 * net) / buyValue),
      capitalAfter: round2(cash),
      exitReason,
      settled: i + 1 >= SETTLED_CANDLES,
      staleExit: !sell,
    });
  }

  return { config, sessions: [...new Set(index.map((c) => dateOf(c.time)))], signals, trades, skipped };
}

/** Performance figures. A trade is a win or a loss by its net result, after all charges. */
export function summarizeBacktest(trades: BacktestTrade[], capital: number): BacktestSummary {
  const sum = (xs: number[]) => round2(xs.reduce((a, b) => a + b, 0));
  const nets = trades.map((t) => t.net);
  const wins = nets.filter((n) => n > 0);
  const losses = nets.filter((n) => n <= 0);
  const average = (xs: number[]) => (xs.length ? round2(sum(xs) / xs.length) : null);

  let equity = capital;
  let peak = capital;
  let maxDrawdown = 0;
  let maxDrawdownPct = 0;
  let run = 0;
  let maxLossesInRow = 0;
  const months = new Map<string, { month: string; trades: number; net: number }>();
  const exits: BacktestSummary['exits'] = {};
  for (const t of trades) {
    equity += t.net;
    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, peak - equity);
    maxDrawdownPct = Math.max(maxDrawdownPct, (100 * (peak - equity)) / peak);
    run = t.net > 0 ? 0 : run + 1;
    maxLossesInRow = Math.max(maxLossesInRow, run);
    const month = t.date.slice(0, 7);
    const m = months.get(month) ?? { month, trades: 0, net: 0 };
    m.trades++;
    m.net = round2(m.net + t.net);
    months.set(month, m);
    exits[t.exitReason] = (exits[t.exitReason] ?? 0) + 1;
  }
  const lost = Math.abs(sum(losses));
  const expiry = trades.filter((t) => t.expiryDay);
  return {
    trades: trades.length,
    wins: wins.length,
    losses: losses.length,
    winRate: trades.length ? round2((100 * wins.length) / trades.length) : null,
    grossProfit: sum(trades.filter((t) => t.gross > 0).map((t) => t.gross)),
    grossLoss: sum(trades.filter((t) => t.gross < 0).map((t) => t.gross)),
    charges: sum(trades.map((t) => t.charges.total)),
    net: sum(nets),
    averageWin: average(wins),
    averageLoss: average(losses),
    profitFactor: lost > 0 ? round2(sum(wins) / lost) : null,
    maxDrawdown: round2(maxDrawdown),
    maxDrawdownPct: round2(maxDrawdownPct),
    maxLossesInRow,
    largestWin: wins.length ? Math.max(...wins) : null,
    largestLoss: losses.length ? Math.min(...losses) : null,
    averageMinutes: average(trades.map((t) => (Date.parse(t.exitTime) - Date.parse(t.entryTime)) / MINUTE_MS)),
    endingCapital: round2(equity),
    months: [...months.values()],
    exits,
    expiryDay: { trades: expiry.length, net: sum(expiry.map((t) => t.net)) },
  };
}
