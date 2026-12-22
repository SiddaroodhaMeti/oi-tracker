import { MARKET_CLOSE_MIN, MARKET_OPEN_MIN, type Config } from '../config/index.ts';
import type {
  JournalRepository,
  JournalResponse,
  JournalSummary,
  NewPaperTrade,
  PaperTrade,
  PaperTradeInput,
  PricePoint,
  SnapshotRepository,
  TradeOutcome,
} from '../interfaces/index.ts';
import { isMarketHours } from '../jobs/schedule.ts';
import { DomainError } from '../utils/errors.ts';
import { istParts } from '../utils/time.ts';
import { hasTraded } from './comparison.service.ts';
import { computeLevels } from './levels.service.ts';
import { momentumSeries } from './momentum.service.ts';
import { loadSession } from './session.service.ts';

const MINUTE_MS = 60_000;
const IST_OFFSET_MS = 330 * MINUTE_MS;
/** If no new snapshot arrives this long after a trade's horizon ends (collector stopped), close it anyway. */
const STALE_GRACE_MS = 15 * MINUTE_MS;
export const MIN_HORIZON = 5;
export const MAX_HORIZON = MARKET_CLOSE_MIN - MARKET_OPEN_MIN;

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Tracking runs from when the trade was logged until its horizon ends, never past that day's 15:30 IST close. */
export function trackingEnd(createdAt: string, horizonMinutes: number): string {
  const created = Date.parse(createdAt);
  const p = istParts(new Date(created));
  const close = Date.UTC(p.year, p.month - 1, p.day) - IST_OFFSET_MS + MARKET_CLOSE_MIN * MINUTE_MS;
  return new Date(Math.min(created + horizonMinutes * MINUTE_MS, close)).toISOString();
}

/**
 * Work out where a trade stands from the spot (and premium) at each snapshot after it was logged.
 * The first snapshot at or beyond the target or the stop decides it. If neither is reached by the
 * end of the horizon, it is "expired" at the last snapshot inside the horizon.
 *
 * Note: snapshots are every few minutes, so a level touched only briefly between two snapshots is missed.
 *
 * @param dataUntil time of the newest stored snapshot for this expiry (tells whether the horizon is covered)
 */
export function evaluateTrade(trade: PaperTrade, path: PricePoint[], dataUntil: string | null, now: Date): TradeOutcome {
  const start = trade.createdAt;
  const end = trackingEnd(trade.createdAt, trade.horizonMinutes);
  const sign = trade.direction === 'bullish' ? 1 : -1;

  let mfe: number | null = null;
  let mae: number | null = null;
  let last: PricePoint | null = null;
  for (const p of path) {
    if (p.time <= start || p.time > end) continue;
    const favourable = sign * (p.spot - trade.entrySpot);
    mfe = Math.max(mfe ?? 0, favourable);
    mae = Math.min(mae ?? 0, favourable);
    const exit = { exitTime: p.time, exitSpot: p.spot, exitPremium: p.premium, mfe: round2(mfe), mae: round2(mae) };
    if (sign * (p.spot - trade.target) >= 0) return { status: 'target', ...exit };
    if (sign * (p.spot - trade.stop) <= 0) return { status: 'stop', ...exit };
    last = p;
  }

  const horizonCovered = (dataUntil !== null && dataUntil >= end) || now.getTime() >= Date.parse(end) + STALE_GRACE_MS;
  if (horizonCovered) {
    return {
      status: 'expired',
      exitTime: last?.time ?? end,
      exitSpot: last?.spot ?? trade.entrySpot,
      exitPremium: last ? last.premium : (trade.option?.entryPremium ?? null),
      mfe: round2(mfe ?? 0),
      mae: round2(mae ?? 0),
    };
  }
  return {
    status: 'open',
    exitTime: null,
    exitSpot: null,
    exitPremium: null,
    mfe: mfe === null ? null : round2(mfe),
    mae: mae === null ? null : round2(mae),
  };
}

export function summarize(trades: PaperTrade[]): JournalSummary {
  const closed = trades.filter((t) => t.status !== 'open');
  const count = (s: PaperTrade['status']) => trades.filter((t) => t.status === s).length;
  const withOption = closed.filter((t) => t.option && t.exitPremium !== null);
  const avg = (xs: number[]) => (xs.length ? round2(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  return {
    total: trades.length,
    open: count('open'),
    target: count('target'),
    stop: count('stop'),
    expired: count('expired'),
    hitRate: closed.length ? round2(count('target') / closed.length) : null,
    avgPoints: avg(closed.map((t) => t.points ?? 0)),
    optionPremiumChange: withOption.length
      ? round2(withOption.reduce((a, t) => a + (t.exitPremium! - t.option!.entryPremium), 0))
      : null,
  };
}

/** Check a POST body; returns a clean input or throws DomainError('invalid'). */
export function parseTradeInput(body: unknown): PaperTradeInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const fail = (msg: string): never => {
    throw new DomainError('invalid', msg);
  };
  const num = (k: string) => (typeof b[k] === 'number' && Number.isFinite(b[k]) ? (b[k] as number) : fail(`"${k}" must be a number`));

  if (typeof b.expiry !== 'string' || !/^\d{1,2}-[A-Za-z]{3}-\d{4}$/.test(b.expiry)) fail('"expiry" must look like 08-Dec-2026');
  if (b.direction !== 'bullish' && b.direction !== 'bearish') fail('"direction" must be "bullish" or "bearish"');
  const horizon = num('horizonMinutes');
  if (!Number.isInteger(horizon) || horizon < MIN_HORIZON || horizon > MAX_HORIZON) {
    fail(`"horizonMinutes" must be a whole number from ${MIN_HORIZON} to ${MAX_HORIZON}`);
  }
  const reason = b.reason === undefined ? '' : typeof b.reason === 'string' ? b.reason.trim() : fail('"reason" must be text');
  if (reason.length > 500) fail('"reason" must be at most 500 characters');

  let option: PaperTradeInput['option'] = null;
  if (b.option !== undefined && b.option !== null) {
    const o = b.option as Record<string, unknown>;
    if (o.side !== 'CE' && o.side !== 'PE') fail('"option.side" must be "CE" or "PE"');
    if (typeof o.strike !== 'number' || !Number.isFinite(o.strike)) fail('"option.strike" must be a number');
    option = { side: o.side as 'CE' | 'PE', strike: o.strike as number };
  }

  return {
    expiry: b.expiry as string,
    direction: b.direction as PaperTradeInput['direction'],
    target: num('target'),
    stop: num('stop'),
    horizonMinutes: horizon,
    reason,
    option,
  };
}

/** Logs paper trades with the signals of the moment and keeps their outcomes up to date. */
export class JournalService {
  constructor(
    private readonly snapshots: SnapshotRepository,
    private readonly journal: JournalRepository,
    private readonly cfg: Config,
  ) {}

  /** Log a trade at the latest snapshot. Only during market hours, so entry prices are live. */
  async create(body: unknown, now = new Date()): Promise<PaperTrade> {
    const input = parseTradeInput(body);
    if (!isMarketHours(now)) {
      throw new DomainError('conflict', 'Paper trades can be logged during market hours (09:15–15:30 IST, Mon–Fri).');
    }
    const symbol = this.cfg.symbol;
    const [latest] = await this.snapshots.latest(symbol, input.expiry, 1);
    if (!latest) throw new DomainError('not-found', `No snapshots for ${symbol} ${input.expiry} yet`);
    if (now.getTime() - Date.parse(latest.nseTime) > 15 * MINUTE_MS) {
      throw new DomainError('conflict', 'The latest snapshot is over 15 minutes old. Is "npm run collect" running?');
    }
    if (!hasTraded(latest)) {
      throw new DomainError('conflict', 'The latest snapshot is from before the open. Try again in a few minutes, when the first one with live prices arrives.');
    }

    const entry = latest.underlying;
    const sign = input.direction === 'bullish' ? 1 : -1;
    if (sign * (input.target - entry) <= 0) {
      throw new DomainError('invalid', `For a ${input.direction} trade the target must be ${sign > 0 ? 'above' : 'below'} spot (${entry})`);
    }
    if (sign * (input.stop - entry) >= 0) {
      throw new DomainError('invalid', `For a ${input.direction} trade the stop must be ${sign > 0 ? 'below' : 'above'} spot (${entry})`);
    }

    let option: PaperTrade['option'] = null;
    if (input.option) {
      const q = latest.quotes.find((x) => x.side === input.option!.side && x.strike === input.option!.strike);
      if (!q || q.ltp <= 0) throw new DomainError('invalid', `No ${input.option.strike} ${input.option.side} premium in the latest snapshot`);
      option = { ...input.option, entryPremium: q.ltp };
    }

    const levels = computeLevels(latest, this.cfg.strikesAround);
    const session = await loadSession(this.snapshots, symbol, input.expiry);
    const momentum = session ? momentumSeries(session.snapshots, { strikesAround: this.cfg.strikesAround }).at(-1) : undefined;
    const rangeMove = (key: string) => levels?.ranges.find((r) => r.key === key)?.move ?? null;

    const trade: NewPaperTrade = {
      createdAt: now.toISOString(),
      symbol,
      expiry: input.expiry,
      direction: input.direction,
      entryTime: latest.nseTime,
      entrySpot: entry,
      target: input.target,
      stop: input.stop,
      horizonMinutes: input.horizonMinutes,
      reason: input.reason ?? '',
      option,
      context: {
        momentumScore: momentum?.score ?? null,
        momentumLabel: momentum?.label ?? null,
        immediateSupport: levels?.immediateSupport ?? null,
        immediateResistance: levels?.immediateResistance ?? null,
        nextHourMove: rangeMove('next-hour'),
        sessionMove: rangeMove('session'),
        atmIv: levels?.atmIv ?? null,
        straddle: levels?.expectedRange?.straddle ?? null,
        pcr: levels?.pcr ?? null,
      },
    };
    const id = await this.journal.create(trade);
    return (await this.journal.get(id))!;
  }

  /** Trades in a time range (all when omitted), with open ones brought up to date first. */
  async list(range: { from: string; to: string } | null, now = new Date()): Promise<JournalResponse> {
    const trades = await this.journal.list(range?.from, range?.to);
    const updated: PaperTrade[] = [];
    for (const t of trades) {
      if (t.status !== 'open') {
        updated.push(t);
        continue;
      }
      const end = trackingEnd(t.createdAt, t.horizonMinutes);
      const path = await this.snapshots.pricePath(t.symbol, t.expiry, t.createdAt, end, t.option);
      const newest = (await this.snapshots.latest(t.symbol, t.expiry, 1))[0]?.nseTime ?? null;
      const outcome = evaluateTrade(t, path, newest, now);
      if (outcome.mfe !== t.mfe || outcome.mae !== t.mae || outcome.status !== t.status) {
        await this.journal.updateOutcome(t.id, outcome);
      }
      const sign = t.direction === 'bullish' ? 1 : -1;
      updated.push({
        ...t,
        ...outcome,
        points: outcome.exitSpot === null ? null : round2(sign * (outcome.exitSpot - t.entrySpot)),
      });
    }
    return { trades: updated, summary: summarize(updated) };
  }

  async remove(id: number): Promise<void> {
    if (!(await this.journal.delete(id))) throw new DomainError('not-found', `No paper trade #${id}`);
  }
}
