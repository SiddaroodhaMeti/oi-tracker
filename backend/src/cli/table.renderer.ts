import type { Comparison, LegChange } from '../interfaces/index.ts';
import { BUILDUP_SHORT } from '../services/buildup.service.ts';
import { formatIst, formatIstTime } from '../utils/time.ts';

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code: number) => (s: string) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const green = paint(32);
const red = paint(31);
const dim = paint(2);
const bold = paint(1);

/** Indian-style compact numbers: 950, 12.3K, 4.56L (lakh), 1.20Cr. */
export function compact(n: number, signed = false): string {
  const sign = n > 0 && signed ? '+' : n < 0 ? '-' : '';
  const a = Math.abs(n);
  let body: string;
  if (a >= 1e7) body = `${(a / 1e7).toFixed(2)}Cr`;
  else if (a >= 1e5) body = `${(a / 1e5).toFixed(2)}L`;
  else if (a >= 1e3) body = `${(a / 1e3).toFixed(1)}K`;
  else body = Number.isInteger(a) ? String(a) : a.toFixed(2);
  return sign + body;
}

const signedPrice = (n: number) => (n === 0 ? '0' : `${n > 0 ? '+' : ''}${n.toFixed(2)}`);

function colorBySign(text: string, n: number): string {
  return n > 0 ? green(text) : n < 0 ? red(text) : text;
}

type Cell = { text: string; color?: (s: string) => string };

function legCells(leg: LegChange | undefined): Cell[] {
  if (!leg) return [{ text: '' }, { text: '' }, { text: '' }, { text: '' }, { text: '' }, { text: '' }];
  const { bias } = leg;
  const biasColor = bias > 0 ? green : bias < 0 ? red : undefined;
  return [
    { text: BUILDUP_SHORT[leg.buildup], color: biasColor },
    { text: compact(leg.dOi, true), color: (s) => colorBySign(s, leg.dOi) },
    { text: compact(leg.dVolume) },
    { text: compact(leg.oi) },
    { text: leg.ltp.toFixed(2) },
    { text: signedPrice(leg.dLtp), color: (s) => colorBySign(s, leg.dLtp) },
  ];
}

/** Render a comparison as a CE | strike | PE table. */
export function renderComparison(c: Comparison): string {
  const ceHead = ['Bld', 'ΔOI', 'ΔVol', 'OI', 'LTP', 'ΔLTP'];
  const peHead = [...ceHead].reverse();
  const header = [...ceHead, 'STRIKE', ...peHead];

  const rows: Cell[][] = c.strikes.map((s) => [
    ...legCells(s.CE),
    { text: s.isAtm ? `▶${s.strike}◀` : String(s.strike), color: s.isAtm ? bold : undefined },
    ...legCells(s.PE).reverse(),
  ]);

  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]?.text.length ?? 0)));
  const line = (cells: Cell[]) =>
    cells
      .map((cell, i) => {
        const padded = cell.text.padStart(widths[i] ?? 0);
        return cell.color ? cell.color(padded) : padded;
      })
      .join('  ');

  const ceWidth = widths.slice(0, 6).reduce((a, b) => a + b + 2, 0);
  const banner = `${'CALLS'.padStart(Math.floor(ceWidth / 2) + 2).padEnd(ceWidth)}${' '.repeat((widths[6] ?? 0) + 2)}${'PUTS'.padStart(Math.floor(ceWidth / 2) + 2)}`;

  const { CE, PE } = c.totals;
  const writing = PE.dOi - CE.dOi;
  const out = [
    bold(`${c.symbol} ${c.expiry}  |  ${formatIst(new Date(c.fromTime))} → ${formatIstTime(new Date(c.toTime))} IST  (${c.minutes.toFixed(1)} min)`),
    `Spot ${c.underlying.toFixed(2)} (${colorBySign(signedPrice(c.dUnderlying), c.dUnderlying)})   ATM ${c.atmStrike}`,
    '',
    dim(banner),
    dim(line(header.map((text) => ({ text })))),
    ...rows.map(line),
    '',
    `Shown strikes:  CE ΔOI ${colorBySign(compact(CE.dOi, true), -CE.dOi)}  ΔVol ${compact(CE.dVolume)}   |   PE ΔOI ${colorBySign(compact(PE.dOi, true), PE.dOi)}  ΔVol ${compact(PE.dVolume)}`,
    `PE ΔOI − CE ΔOI: ${colorBySign(compact(writing, true), writing)}  ${dim('(positive = more put writing than call writing)')}`,
    dim('Bld: LB long buildup, SB short buildup, SC short covering, LU long unwinding. Green = bullish for spot, red = bearish.'),
  ];
  return out.join('\n');
}
