import type { DaySaveResult } from '../services/day-saver.service.ts';

const list = (items: string[], max = 8) => items.slice(0, max).join(', ') + (items.length > max ? ` and ${items.length - max} more` : '');

export function renderDaySave(r: DaySaveResult): string {
  const lines = [
    '',
    `Session ${r.date}: NIFTY ${r.low.toFixed(2)} – ${r.high.toFixed(2)}`,
    `  NIFTY candles    ${375 - r.indexMissing.length}/375${r.indexMissing.length ? `  MISSING ${list(r.indexMissing)}` : ''}`,
    `  Call contracts   ${r.saved} saved, ${r.alreadySaved} already complete  (${r.expiries.join(', ')}; strikes ${r.strikes[0]}–${r.strikes.at(-1)})`,
  ];
  if (r.incomplete.length) lines.push(`  Gaps             ${list(r.incomplete.map((x) => `${x.contract} (${x.missing} min missing)`))}`);
  if (r.noData.length) lines.push(`  No prices at NSE ${list(r.noData)}`);
  if (r.failed.length) {
    lines.push(`  FAILED           ${list(r.failed.map((x) => x.contract))}`);
    lines.push(`                   ${r.failed[0]!.error}`);
    lines.push('  Run the command again today: it retries only what is missing.');
  }
  return lines.join('\n');
}
