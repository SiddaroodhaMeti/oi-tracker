import { pickExpiry } from '../core/state/dashboard.store';
import { breakEvenWinRate, compact, expiryDateKey, istTime, price, riskReward, signed, toneClass } from './format';

describe('format', () => {
  it('compact uses K, lakh and crore', () => {
    expect(compact(950)).toBe('950');
    expect(compact(12_345)).toBe('12.3K');
    expect(compact(456_000)).toBe('4.56L');
    expect(compact(12_000_000)).toBe('1.20Cr');
    expect(compact(-1500, true)).toBe('-1.5K');
    expect(compact(1500, true)).toBe('+1.5K');
    expect(compact(null)).toBe('–');
  });

  it('signed adds + only to positives', () => {
    expect(signed(3.5)).toBe('+3.50');
    expect(signed(-3)).toBe('-3.00');
    expect(signed(0, 0)).toBe('0');
  });

  it('istTime converts UTC to IST', () => {
    expect(istTime('2026-12-02T10:10:00.000Z')).toBe('15:40');
    expect(istTime('2026-12-02T10:10:05.000Z', true)).toBe('15:40:05');
    expect(istTime('nonsense')).toBe('–');
  });

  it('toneClass colours by sign', () => {
    expect(toneClass(2)).toContain('emerald');
    expect(toneClass(-2)).toContain('rose');
    expect(toneClass(0)).toContain('slate');
  });
});


describe('expiries', () => {
  it('expiryDateKey sorts NSE dates', () => {
    expect(expiryDateKey('08-Dec-2026')).toBe(20261208);
    expect(expiryDateKey('05-Jan-2027')).toBeGreaterThan(expiryDateKey('29-Dec-2026'));
  });

  it('pickExpiry keeps the selection, else takes the nearest that has not passed', () => {
    const list = ['01-Dec-2026', '08-Dec-2026', '15-Dec-2026'];
    expect(pickExpiry(list, '15-Dec-2026', 20261202)).toBe('15-Dec-2026');
    expect(pickExpiry(list, null, 20261202)).toBe('08-Dec-2026');
    expect(pickExpiry(list, 'gone', 20261208)).toBe('08-Dec-2026'); // expiry day still counts
    expect(pickExpiry(list, null, 20261220)).toBe('15-Dec-2026'); // all passed: latest
    expect(pickExpiry([], null)).toBeNull();
  });

  it('riskReward quotes risk as 1, and breakEvenWinRate = risk / (risk + reward)', () => {
    expect(riskReward(50, 100)).toBe('1 : 2.0');
    expect(riskReward(133, 67)).toBe('1 : 0.50');
    expect(riskReward(0, 100)).toBe('–');
    expect(breakEvenWinRate(100, 100)).toBe(0.5);
    expect(breakEvenWinRate(50, 100)).toBeCloseTo(0.333, 3);
    expect(breakEvenWinRate(133, 67)).toBeCloseTo(0.665, 3);
    expect(breakEvenWinRate(100, 0)).toBeNull();
  });

  it('price groups digits the Indian way', () => {
    expect(price(2567045.6)).toBe('25,67,046');
    expect(price(25670)).toBe('25,670');
  });
});
