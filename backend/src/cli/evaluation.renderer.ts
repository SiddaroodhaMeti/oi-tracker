import type { DayEvaluation, EvaluationTotals, MomentumCheck } from '../interfaces/index.ts';
import { correlation, margin95 } from '../services/evaluation.service.ts';
import { formatIstTime } from '../utils/time.ts';
import { compact } from './table.renderer.ts';

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code: number) => (s: string) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const green = paint(32);
const red = paint(31);
const yellow = paint(33);
const dim = paint(2);
const bold = paint(1);

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Below this many cases a rate is too uncertain to act on. */
const MIN_SAMPLE = 100;
/** Share of the time spot should end inside a 1σ band. */
const ONE_SIGMA = 0.68;

const pct = (num: number, den: number) => (den ? `${Math.round((100 * num) / den)}%` : '–');
const frac = (num: number, den: number) => `${num}/${den} (${pct(num, den)})`;
const time = (iso: string) => formatIstTime(new Date(iso)).slice(0, 5);
const signed = (v: number, dp = 2) => `${v > 0 ? '+' : ''}${v.toFixed(dp)}`;
const corrText = (m: MomentumCheck) => {
  const c = correlation(m.corr);
  return c === null ? '–' : c.toFixed(2);
};

function gaps(g: Record<number, number>): string {
  return Object.entries(g)
    .sort(([a], [b]) => Number(b === '3') - Number(a === '3') || Number(a) - Number(b))
    .map(([min, n]) => `${min}m×${n}`)
    .join('  ');
}

export function renderDay(d: DayEvaluation): string {
  const weekday = WEEKDAYS[new Date(`${d.date}T12:00:00Z`).getUTCDay()];
  const move = d.spotLast - d.spotFirst;
  const lines = [
    bold(`${weekday} ${d.date}  ${d.expiry}`) +
      `  ${d.snapshots} snapshots ${time(d.firstTime)}–${time(d.lastTime)} IST  spot ${d.spotFirst.toFixed(2)} → ${d.spotLast.toFixed(2)} ` +
      (move >= 0 ? green(signed(move)) : red(signed(move))),
    `  NSE updates       ${gaps(d.updateGaps)}`,
    d.nextHour.tested
      ? `  Next-hour range   ended inside ${frac(d.nextHour.endInside, d.nextHour.tested)} · never left ${frac(d.nextHour.neverLeft, d.nextHour.tested)}` +
        dim(`   (±${d.nextHour.firstMove?.toFixed(0) ?? '–'} at start; theory ≈68% end inside)`)
      : dim('  Next-hour range   not enough data (needs an hour after a snapshot)'),
    `  Levels held       support ${frac(d.support.tests - d.support.broke, d.support.tests)} · resistance ${frac(d.resistance.tests - d.resistance.broke, d.resistance.tests)}` +
      dim(`   (spot within 30 pts; "broken" = 10+ pts through within 30 min)`),
    ...d.momentum.map(
      (m) =>
        `  Momentum ${String(m.minutes).padStart(2)} min   direction matched ${frac(m.agree, m.n)} · strong (|score|≥25) ${frac(m.strongAgree, m.strongN)} · correlation ${corrText(m)}`,
    ),
    `  Momentum labels   ${Object.entries(d.labels).map(([k, n]) => `${k} ${n}`).join(', ') || '–'}`,
    d.straddle
      ? `  Straddle ${d.straddle.strike}    ${d.straddle.first.toFixed(2)} → ${d.straddle.last.toFixed(2)} (${signed(d.straddle.perHour, 1)}/hour) · ATM IV ${d.straddle.ivFirst.toFixed(1)}% → ${d.straddle.ivLast.toFixed(1)}%`
      : dim('  Straddle          –'),
    `  OI added          calls ${d.oiAdded.calls.map((x) => `${x.strike} ${compact(x.added, true)}`).join(', ')}` +
      `  |  puts ${d.oiAdded.puts.map((x) => `${x.strike} ${compact(x.added, true)}`).join(', ')}`,
  ];
  return lines.join('\n');
}

/** What a measured rate says, given its sample size. */
function verdictVsChance(hits: number, n: number): string {
  const m = margin95(n);
  if (!n || m === null) return dim('no data');
  const rate = hits / n;
  const note = n < MIN_SAMPLE ? dim(` · only ${n} cases; ~${MIN_SAMPLE} needed`) : '';
  if (rate - m > 0.5) return green('better than a coin flip') + note;
  if (rate + m < 0.5) return red('worse than a coin flip') + note;
  return yellow('no clear edge (coin flip = 50%)') + note;
}

function verdictVsSigma(inside: number, n: number): string {
  const m = margin95(n);
  if (!n || m === null) return dim('no data');
  const rate = inside / n;
  const note = n < MIN_SAMPLE ? dim(` · only ${n} cases`) : '';
  if (rate - m > ONE_SIGMA) return yellow('band wider than the moves that happened') + note;
  if (rate + m < ONE_SIGMA) return yellow('band narrower than the moves that happened') + note;
  return green('about as expected (68%)') + note;
}

export function renderTotals(t: EvaluationTotals): string {
  const row = (check: string, result: string, n: number, verdict: string) =>
    `  ${check.padEnd(32)}${result.padStart(6)}  ${String(n).padStart(6)}  ${(margin95(n) === null ? '–' : `±${Math.round(margin95(n)! * 100)}%`).padStart(6)}   ${verdict}`;
  const lines = [
    bold(`ALL DAYS  ${t.days} day${t.days === 1 ? '' : 's'}, ${t.snapshots} snapshots`) + dim(`   NSE updates: ${gaps(t.updateGaps)}`),
    dim(`  ${'Check'.padEnd(32)}${'Rate'.padStart(6)}  ${'Cases'.padStart(6)}  ${'±95%'.padStart(6)}   Reading`),
    row('Next-hour range: ended inside', pct(t.nextHour.endInside, t.nextHour.tested), t.nextHour.tested, verdictVsSigma(t.nextHour.endInside, t.nextHour.tested)),
    row('Immediate support held', pct(t.support.tests - t.support.broke, t.support.tests), t.support.tests, dim('higher = more reliable as a level')),
    row('Immediate resistance held', pct(t.resistance.tests - t.resistance.broke, t.resistance.tests), t.resistance.tests, dim('higher = more reliable as a level')),
  ];
  for (const m of t.momentum) {
    lines.push(row(`Momentum → next ${m.minutes} min (all)`, pct(m.agree, m.n), m.n, verdictVsChance(m.agree, m.n)));
    lines.push(
      row(`Momentum → next ${m.minutes} min (strong)`, pct(m.strongAgree, m.strongN), m.strongN, verdictVsChance(m.strongAgree, m.strongN)) +
        dim(`   correlation ${corrText(m)}`),
    );
  }
  if (t.straddlePerHour !== null) {
    lines.push(`  Average straddle change: ${signed(t.straddlePerHour, 1)} points/hour at each day's opening strike`);
  }
  lines.push(
    dim('  ±95% is how far the true rate could be from the measured one by chance alone; it shrinks as days are added.'),
  );
  return lines.join('\n');
}
