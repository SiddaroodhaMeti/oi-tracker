import type { SavedDay } from '../interfaces/index.ts';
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

/** Every saved session, and the weekdays in between that have no data. */
export function renderSavedDays(days: SavedDay[]): string {
  const first = days[0];
  const last = days.at(-1);
  if (!first || !last) return 'No sessions saved yet. Run "npm run save-day" after 15:45 IST.';
  const saved = new Map(days.map((d) => [d.date, d]));
  const lines: string[] = [];
  const end = Date.parse(last.date);
  for (let t = Date.parse(first.date); t <= end; t += 24 * 3600_000) {
    const day = new Date(t);
    const date = day.toISOString().slice(0, 10);
    const label = `  ${day.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })} ${date}`;
    const d = saved.get(date);
    if (d) {
      const whole = d.indexMinutes === 375 && d.contracts > 0 && d.completeContracts === d.contracts;
      lines.push(`${label}  NIFTY ${d.indexMinutes}/375  calls ${d.completeContracts}/${d.contracts} complete${whole ? '' : '  <- gaps'}`);
    } else if (day.getUTCDay() >= 1 && day.getUTCDay() <= 5) {
      lines.push(`${label}  no data (holiday or missed)`);
    }
  }
  return [`${days.length} session${days.length === 1 ? '' : 's'} saved`, ...lines].join('\n');
}
