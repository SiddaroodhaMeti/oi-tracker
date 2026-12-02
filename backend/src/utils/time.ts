/**
 * IST helpers. India has no daylight saving, so IST is always UTC+05:30
 * and we can avoid a timezone library.
 */
const IST_OFFSET_MS = 330 * 60 * 1000;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface IstParts {
  year: number;
  month: number; // 1-12
  day: number;
  weekday: number; // 0 = Sunday
  minuteOfDay: number;
  /** yyyymmdd as a number, handy for date comparisons. */
  dateKey: number;
}

export function istParts(date: Date = new Date()): IstParts {
  const t = new Date(date.getTime() + IST_OFFSET_MS);
  const year = t.getUTCFullYear();
  const month = t.getUTCMonth() + 1;
  const day = t.getUTCDate();
  return {
    year,
    month,
    day,
    weekday: t.getUTCDay(),
    minuteOfDay: t.getUTCHours() * 60 + t.getUTCMinutes(),
    dateKey: year * 10000 + month * 100 + day,
  };
}

function monthIndex(mon: string): number {
  const i = MONTHS.findIndex((m) => m.toLowerCase() === mon.toLowerCase());
  if (i < 0) throw new Error(`Unknown month "${mon}"`);
  return i + 1;
}

/** "08-Dec-2026" -> 20261208 */
export function nseDateKey(nseDate: string): number {
  const [d, mon, y] = nseDate.split('-');
  if (!d || !mon || !y) throw new Error(`Bad NSE date "${nseDate}"`);
  return Number(y) * 10000 + monthIndex(mon) * 100 + Number(d);
}

/** "08-Dec-2026" -> "2026-12-08" (SQL DATE). */
export function nseDateToSql(nseDate: string): string {
  const k = String(nseDateKey(nseDate));
  return `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6, 8)}`;
}

/** "2026-12-08" (SQL DATE) -> "08-Dec-2026". */
export function sqlDateToNse(sqlDate: string): string {
  const [y, m, d] = sqlDate.slice(0, 10).split('-');
  const mon = MONTHS[Number(m) - 1];
  if (!y || !mon || !d) throw new Error(`Bad SQL date "${sqlDate}"`);
  return `${d}-${mon}-${y}`;
}

/** ISO UTC "2026-12-02T10:10:00.000Z" -> SQL DATETIME "2026-12-02 10:10:00.000" (UTC). */
export function isoToSqlDateTime(iso: string): string {
  return new Date(iso).toISOString().slice(0, 23).replace('T', ' ');
}

/** SQL DATETIME "2026-12-02 10:10:00[.fff]" (UTC) -> ISO "2026-12-02T10:10:00.000Z". */
export function sqlDateTimeToIso(sql: string): string {
  return new Date(`${sql.replace(' ', 'T')}Z`).toISOString();
}

/** "02-Dec-2026 15:40:00" -> Date (the time is IST). */
export function parseNseTimestamp(ts: string): Date {
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2})(?::(\d{2}))?$/.exec(ts.trim());
  if (!m) throw new Error(`Bad NSE timestamp "${ts}"`);
  const [, d, mon, y, hh, mm, ss] = m;
  const utc = Date.UTC(Number(y), monthIndex(mon!) - 1, Number(d), Number(hh), Number(mm), Number(ss ?? 0));
  return new Date(utc - IST_OFFSET_MS);
}

/** Format a Date as "HH:MM:SS" in IST. */
export function formatIstTime(date: Date): string {
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(11, 19);
}

/** 09:00 IST on the IST day of the given ISO time: the start of that trading session. */
export function sessionStartIso(iso: string): string {
  const p = istParts(new Date(iso));
  return new Date(Date.UTC(p.year, p.month - 1, p.day, 9, 0) - IST_OFFSET_MS).toISOString();
}

/**
 * The IST calendar day containing `dateOrIso` as a UTC ISO range [from, to).
 * Accepts "YYYY-MM-DD" (an IST date) or a full ISO timestamp. Returns null if invalid.
 */
export function istDayRangeIso(dateOrIso: string): { from: string; to: string } | null {
  let y: number, m: number, d: number;
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOrIso);
  if (plain) {
    [y, m, d] = [Number(plain[1]), Number(plain[2]), Number(plain[3])];
  } else {
    // Only full ISO timestamps; JS's loose parsing would read "02-12-2026" as 12 Feb.
    if (!/^\d{4}-\d{2}-\d{2}T/.test(dateOrIso)) return null;
    const t = new Date(dateOrIso);
    if (Number.isNaN(t.getTime())) return null;
    const p = istParts(t);
    [y, m, d] = [p.year, p.month, p.day];
  }
  const from = Date.UTC(y, m - 1, d) - IST_OFFSET_MS;
  if (Number.isNaN(from) || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { from: new Date(from).toISOString(), to: new Date(from + 24 * 3600_000).toISOString() };
}

/** Format a Date as "YYYY-MM-DD HH:MM:SS" in IST. */
export function formatIst(date: Date): string {
  const s = new Date(date.getTime() + IST_OFFSET_MS).toISOString();
  return `${s.slice(0, 10)} ${s.slice(11, 19)}`;
}
