import { MARKET_CLOSE_MIN, MARKET_OPEN_MIN } from '../config/index.ts';
import { istParts } from '../utils/time.ts';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const IST_OFFSET_MS = 330 * MINUTE_MS;

const isWeekday = (weekday: number) => weekday >= 1 && weekday <= 5;

/** True on weekdays between 09:15 and 15:30 IST (inclusive). Exchange holidays are handled separately. */
export function isMarketHours(now: Date = new Date()): boolean {
  const p = istParts(now);
  return isWeekday(p.weekday) && p.minuteOfDay >= MARKET_OPEN_MIN && p.minuteOfDay <= MARKET_CLOSE_MIN;
}

/** Epoch ms of 00:00 IST on the IST day containing `ms`. */
function istMidnight(ms: number): number {
  return Math.floor((ms + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
}

/**
 * The next fetch time. Fetches are aligned to the market open
 * (09:15, 09:18, 09:21 ... for a 3-minute interval), plus a small offset so
 * NSE has published the data. Skips nights and weekends.
 */
export function nextTick(now: Date, intervalMinutes: number, offsetSeconds: number): Date {
  const nowMs = now.getTime();
  const intervalMs = intervalMinutes * MINUTE_MS;
  const offsetMs = offsetSeconds * 1000;

  for (let dayStart = istMidnight(nowMs); ; dayStart += DAY_MS) {
    if (!isWeekday(istParts(new Date(dayStart + 12 * 60 * MINUTE_MS)).weekday)) continue;
    const open = dayStart + MARKET_OPEN_MIN * MINUTE_MS;
    const close = dayStart + MARKET_CLOSE_MIN * MINUTE_MS;
    let t = open + offsetMs;
    if (t <= nowMs) t += Math.ceil((nowMs - t + 1) / intervalMs) * intervalMs;
    // Always include one fetch just after the close to capture the final numbers.
    if (t <= close + offsetMs) return new Date(t);
    if (nowMs < close + offsetMs) return new Date(close + offsetMs);
  }
}
