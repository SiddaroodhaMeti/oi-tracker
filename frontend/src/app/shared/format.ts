/** Formatting helpers. Pure functions, so they are easy to test and reuse in pipes and charts. */

const IST_OFFSET_MS = 330 * 60_000;

/** Indian-style compact numbers: 950, 12.3K, 4.56L (lakh), 1.20Cr. */
export function compact(n: number | null | undefined, withSign = false): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  const sign = n < 0 ? '-' : withSign && n > 0 ? '+' : '';
  const a = Math.abs(n);
  let body: string;
  if (a >= 1e7) body = `${(a / 1e7).toFixed(2)}Cr`;
  else if (a >= 1e5) body = `${(a / 1e5).toFixed(2)}L`;
  else if (a >= 1e3) body = `${(a / 1e3).toFixed(1)}K`;
  else body = Number.isInteger(a) ? String(a) : a.toFixed(2);
  return sign + body;
}

/** Number with an explicit + for positives: +12.50, -3.00, 0.00. */
export function signed(n: number | null | undefined, decimals = 2): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  const s = n.toFixed(decimals);
  return n > 0 ? `+${s}` : s;
}

/** ISO time → "HH:MM" (or "HH:MM:SS") in IST. */
export function istTime(iso: string | null | undefined, withSeconds = false): string {
  if (!iso) return '–';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '–';
  return new Date(t + IST_OFFSET_MS).toISOString().slice(11, withSeconds ? 19 : 16);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "08-Dec-2026" → 20261208, for sorting and comparing NSE expiry dates. */
export function expiryDateKey(expiry: string): number {
  const [d, mon, y] = expiry.split('-');
  const m = MONTHS.indexOf(mon ?? '') + 1;
  return Number(y) * 10000 + m * 100 + Number(d);
}

/** Today's date in IST as yyyymmdd. */
export function istDateKey(date: Date): number {
  const s = new Date(date.getTime() + IST_OFFSET_MS).toISOString();
  return Number(s.slice(0, 4)) * 10000 + Number(s.slice(5, 7)) * 100 + Number(s.slice(8, 10));
}

/** Today's date in IST as "YYYY-MM-DD". */
export function istDateString(date: Date): string {
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Minutes of trading left today (IST); a full 375-minute session outside market hours. */
export function minutesLeftInSession(now: Date): number {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const minute = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const open = 9 * 60 + 15;
  const close = 15 * 60 + 30;
  const weekday = ist.getUTCDay() >= 1 && ist.getUTCDay() <= 5;
  return weekday && minute >= open && minute < close ? close - minute : close - open;
}

/** Indian digit grouping without decimals: 25670.4 → "25,670". */
export function price(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  return n.toLocaleString('en-IN', { maximumFractionDigits: 0 });
}

/** Risk : reward as traders quote it, risk normalised to 1: risk 50, reward 100 → "1 : 2.0". */
export function riskReward(risk: number, reward: number): string {
  if (!(risk > 0) || !(reward > 0)) return '–';
  return `1 : ${(reward / risk).toFixed(reward / risk < 1 ? 2 : 1)}`;
}

/** Win rate needed just to break even: risk ÷ (risk + reward). Risk 100, reward 50 → 0.667. */
export function breakEvenWinRate(risk: number, reward: number): number | null {
  if (!(risk > 0) || !(reward > 0)) return null;
  return risk / (risk + reward);
}

/** -1 | 0 | +1 from a number, for colouring. */
export function sign(n: number | null | undefined): -1 | 0 | 1 {
  if (!n) return 0;
  return n > 0 ? 1 : -1;
}

/** Tailwind text colour for a bullish (+) / bearish (−) / neutral value. */
export function toneClass(n: number | null | undefined): string {
  const s = sign(n);
  if (s > 0) return 'text-emerald-600 dark:text-emerald-400';
  if (s < 0) return 'text-rose-600 dark:text-rose-400';
  return 'text-slate-500 dark:text-slate-400';
}
