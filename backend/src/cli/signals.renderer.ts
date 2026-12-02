import type { Levels, MomentumLabel, MomentumPoint, StraddleSummary } from '../interfaces/index.ts';

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code: number) => (s: string) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const green = paint(32);
const red = paint(31);
const yellow = paint(33);
const dim = paint(2);
const bold = paint(1);

const signed = (n: number, dp = 0) => `${n > 0 ? '+' : ''}${n.toFixed(dp)}`;
const bySign = (text: string, n: number) => (n > 0 ? green(text) : n < 0 ? red(text) : text);

const LABEL_TEXT: Record<MomentumLabel, string> = {
  'strong-bullish': 'STRONG BULLISH',
  bullish: 'BULLISH',
  neutral: 'NEUTRAL',
  bearish: 'BEARISH',
  'strong-bearish': 'STRONG BEARISH',
  mixed: 'MIXED (signals disagree)',
};

/** A 21-character bar from -100 to +100 with a marker at the score. */
function gauge(score: number): string {
  const pos = Math.round(((Math.max(-100, Math.min(100, score)) + 100) / 200) * 20);
  const cells: string[] = Array.from({ length: 21 }, (_, i) => (i === 10 ? '|' : '·'));
  cells[pos] = '●';
  return `-100 ${cells.join('')} +100`;
}

export function renderMomentum(p: MomentumPoint): string {
  const c = p.components;
  const part = (name: string, v: number) => `${name} ${bySign(signed(v, 2), v)}`;
  const label = LABEL_TEXT[p.label];
  const labelText = p.label === 'mixed' || p.label === 'neutral' ? yellow(label) : bySign(label, p.score);
  return [
    bold(`Momentum  ${bySign(signed(p.score), p.score)}  ${labelText}`) +
      dim(`   (this interval ${signed(p.raw)}${p.confidence === 'low' ? ', LOW confidence: spot moved against OI' : ''})`),
    `          ${gauge(p.score)}`,
    `  Parts:  ${[
      part('Buildup', c.buildup),
      part('OI flow', c.oiFlow),
      part('Session flow', c.sessionFlow),
      part('Levels', c.levels),
      part('Spot', c.spot),
    ].join('  ')}`,
    `  Support ${p.support} ${dim('(max put OI)')}   Resistance ${p.resistance} ${dim('(max call OI)')}`,
  ].join('\n');
}

export function renderStraddle(s: StraddleSummary): string {
  const l = s.latest;
  const change = (label: string, v: number | null) => (v === null ? '' : `  ${label} ${bySign(signed(v, 2), -v)}`);
  const fixed =
    l.fixedStraddle !== null && l.fixedStrike !== l.atmStrike
      ? dim(`\n          At opening ATM ${l.fixedStrike}: ${l.fixedStraddle.toFixed(2)}`) +
        change('since open', s.fixedChangeFromOpen)
      : '';
  return (
    bold(`Straddle  ATM ${l.atmStrike}: ${l.straddle.toFixed(2)}`) +
    dim(` (CE ${l.ceLtp.toFixed(2)} + PE ${l.peLtp.toFixed(2)}, IV ${l.atmIv.toFixed(1)}%)`) +
    change('vs prev', s.changeFromPrevious) +
    change('since open', s.changeFromOpen) +
    fixed +
    dim('\n          Falling straddle = time decay / IV falling; rising = IV expanding or a strong move.')
  );
}

export function renderLevels(l: Levels): string {
  const ranges = l.ranges.map(
    (r) =>
      `          ${r.label.padEnd(14)} ${r.lower.toFixed(0)} – ${r.upper.toFixed(0)}  ${dim(`(±${r.move.toFixed(0)})`)}`,
  );
  return [
    bold('Levels') +
      `    Immediate: support ${green(String(l.immediateSupport))}  resistance ${red(String(l.immediateResistance))}` +
      dim('   (within 3 strikes of spot)'),
    `          Wider:     support ${green(String(l.support))}  resistance ${red(String(l.resistance))}` +
      dim('   (max put OI below / call OI above spot)') +
      (l.pcr !== null ? `   PCR ${l.pcr.toFixed(2)}` : ''),
    bold('Ranges') + dim(`    1σ from ATM IV ${l.atmIv?.toFixed(1) ?? '–'}%: price stays inside about 68% of the time`),
    ...ranges,
  ].join('\n');
}
