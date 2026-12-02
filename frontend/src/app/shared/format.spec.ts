import { compact, istTime, signed, toneClass } from './format';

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
