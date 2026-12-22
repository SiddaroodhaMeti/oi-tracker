import type { BacktestResult, BacktestSummary, BacktestTrade } from '../interfaces/index.ts';
import { formatIst } from '../utils/time.ts';

/** Fewer closed trades than this say almost nothing about the strategy. */
const MEANINGFUL_TRADES = 100;

const when = (iso: string) => formatIst(new Date(iso)).slice(0, 16);
const clock = (iso: string) => when(iso).slice(11);
const rupees = (v: number | null) =>
  v === null ? '-' : `${v < 0 ? '-' : ''}₹${Math.abs(v).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

export function renderTrades(r: BacktestResult): string {
  if (!r.trades.length) return '  No trades.';
  return r.trades
    .map(
      (t) =>
        `  #${String(t.number).padEnd(3)} ${t.date} ${clock(t.entryTime)}-${clock(t.exitTime)}${t.settled ? ' ' : '*'} ${t.strike} CE ${t.expiry}${t.expiryDay ? ' (expiry day)' : ''}  ` +
        `${t.entryPremium.toFixed(2)} -> ${t.exitPremium.toFixed(2)}  NIFTY ${t.spotEntry.toFixed(0)} -> ${t.spotExit.toFixed(0)}  ` +
        `${t.lots} lot${t.lots === 1 ? '' : 's'}  net ${rupees(t.net)} (${t.returnPct.toFixed(1)}%)  ${t.exitReason}  worst ${t.worstDropPct.toFixed(0)}%${t.staleExit ? '  [last known price]' : ''}`,
    )
    .join('\n');
}

export function renderSummaries(columns: Array<{ title: string; s: BacktestSummary }>): string {
  const row = (label: string, value: (s: BacktestSummary) => string) =>
    `  ${label.padEnd(26)}${columns.map((c) => value(c.s).padStart(18)).join('')}`;
  const first = columns[0]!.s;
  return [
    row('', () => '').slice(0, 28) + columns.map((c) => c.title.padStart(18)).join(''),
    row('Trades (won / lost)', (s) => `${s.trades} (${s.wins} / ${s.losses})`),
    row('Win rate', (s) => (s.winRate === null ? '-' : `${s.winRate.toFixed(0)}%`)),
    row('Gross profit', (s) => rupees(s.grossProfit)),
    row('Gross loss', (s) => rupees(s.grossLoss)),
    row('Charges', (s) => rupees(s.charges)),
    row('Net result', (s) => rupees(s.net)),
    row('Average win', (s) => rupees(s.averageWin)),
    row('Average loss', (s) => rupees(s.averageLoss)),
    row('Largest win', (s) => rupees(s.largestWin)),
    row('Largest loss', (s) => rupees(s.largestLoss)),
    row('Profit factor', (s) => (s.profitFactor === null ? '-' : s.profitFactor.toFixed(2))),
    row('Max drawdown', (s) => `${rupees(s.maxDrawdown)} (${s.maxDrawdownPct.toFixed(1)}%)`),
    row('Longest losing run', (s) => String(s.maxLossesInRow)),
    row('Average time in trade', (s) => (s.averageMinutes === null ? '-' : `${s.averageMinutes.toFixed(0)} min`)),
    row('Expiry-day trades (net)', (s) => `${s.expiryDay.trades} (${rupees(s.expiryDay.net)})`),
    row('Ending capital', (s) => rupees(s.endingCapital)),
    ...first.months.map((m) => row(`  ${m.month}`, (s) => rupees(s.months.find((x) => x.month === m.month)?.net ?? 0))),
    `  Exits: ${Object.entries(first.exits).map(([k, n]) => `${k} ${n}`).join(', ') || '-'}`,
  ].join('\n');
}

export function renderNotes(r: BacktestResult): string {
  const c = r.config;
  const notes = [
    `Slippage ₹${c.slippage} each way; bearish-crossover exit ${c.bearishExit ? 'ON' : 'off'}; ${c.avoidExpiryDay ? "next week's contract on expiry day" : 'nearest expiry, including on expiry day'}.`,
  ];
  if (r.trades.some((t) => !t.settled)) notes.push('* DEMA had little history here, so the signal may differ from your chart.');
  if (r.trades.length < MEANINGFUL_TRADES) {
    notes.push(`Only ${r.trades.length} trade${r.trades.length === 1 ? '' : 's'}: too few to judge the strategy (aim for ${MEANINGFUL_TRADES}+, across rising and falling markets).`);
  }
  return notes.map((n) => `  ${n}`).join('\n');
}

const COLUMNS: Array<[string, (t: BacktestTrade) => string | number | boolean | null]> = [
  ['trade', (t) => t.number],
  ['signal_time_ist', (t) => when(t.signalTime)],
  ['entry_time_ist', (t) => when(t.entryTime)],
  ['exit_time_ist', (t) => when(t.exitTime)],
  ['nifty_entry', (t) => t.spotEntry],
  ['nifty_exit', (t) => t.spotExit],
  ['dema9_entry', (t) => t.dema9],
  ['dema20_entry', (t) => t.dema20],
  ['upper_band_exit', (t) => t.upperBand],
  ['strike', (t) => t.strike],
  ['expiry', (t) => t.expiry],
  ['expiry_day', (t) => t.expiryDay],
  ['entry_premium', (t) => t.entryPremium],
  ['exit_premium', (t) => t.exitPremium],
  ['worst_drop_pct', (t) => t.worstDropPct],
  ['lots', (t) => t.lots],
  ['quantity', (t) => t.quantity],
  ['gross', (t) => t.gross],
  ['charges', (t) => Math.round(t.charges.total * 100) / 100],
  ['net', (t) => t.net],
  ['return_pct', (t) => t.returnPct],
  ['capital_after', (t) => t.capitalAfter],
  ['exit_reason', (t) => t.exitReason],
  ['dema_settled', (t) => t.settled],
  ['stale_exit_price', (t) => t.staleExit],
];

export function tradesCsv(trades: BacktestTrade[]): string {
  return [COLUMNS.map(([name]) => name).join(','), ...trades.map((t) => COLUMNS.map(([, get]) => get(t) ?? '').join(','))].join('\r\n') + '\r\n';
}
