import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderSavedDays } from '../../src/cli/day-save.renderer.ts';

const day = (date: string, indexMinutes = 375, completeContracts = 36) => ({ date, indexMinutes, contracts: 36, completeContracts });

test('renderSavedDays lists sessions, flags gaps and shows weekdays without data, but not weekends', () => {
  const text = renderSavedDays([day('2026-12-24'), day('2026-12-28', 370), day('2026-12-30', 375, 35)]);
  assert.deepEqual(text.split('\n').map((l) => l.trim()), [
    '3 sessions saved',
    'Thu 2026-12-24  NIFTY 375/375  calls 36/36 complete',
    'Fri 2026-12-25  no data (holiday or missed)',
    'Mon 2026-12-28  NIFTY 370/375  calls 36/36 complete  <- gaps',
    'Tue 2026-12-29  no data (holiday or missed)',
    'Wed 2026-12-30  NIFTY 375/375  calls 35/36 complete  <- gaps',
  ]);
  assert.match(renderSavedDays([]), /No sessions saved yet/);
});
