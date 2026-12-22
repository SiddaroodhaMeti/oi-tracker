import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buyCost, lotSize, optionCharges } from '../../src/services/charges.service.ts';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test('one lot (65) bought and sold at ₹200, worked by hand', () => {
  // ₹13,000 bought and ₹13,000 sold.
  const c = optionCharges(13_000, 13_000);
  near(c.brokerage, 40); // 2 orders × ₹20
  near(c.stt, 19.5); // 0.15% of the ₹13,000 sold
  near(c.exchange, 9.2378); // 0.03553% of ₹26,000
  near(c.sebi, 0.026); // ₹10 per crore of ₹26,000
  near(c.stamp, 0.39); // 0.003% of the ₹13,000 bought
  near(c.gst, 8.867484); // 18% of (40 + 9.2378 + 0.026)
  near(c.total, 78.021284); // about 1.2 points per unit
});

test('buyCost covers the premium and the buy-side charges only', () => {
  // 13,000 + stamp 0.39 + (20 + 4.6189 + 0.013) × 1.18
  near(buyCost(13_000), 13_000 + 0.39 + 24.6319 * 1.18);
});

test('lot size is 65 in 2026, and unknown periods are refused rather than guessed', () => {
  assert.equal(lotSize('NIFTY', '2026-12-22'), 65);
  assert.throws(() => lotSize('NIFTY', '2025-12-31'), /No lot size/);
  assert.throws(() => lotSize('BANKNIFTY', '2026-12-22'), /No lot size/);
});
