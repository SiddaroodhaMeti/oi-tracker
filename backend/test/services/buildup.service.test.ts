import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyBuildup, marketBias } from '../../src/services/buildup.service.ts';

test('classifyBuildup covers all four quadrants', () => {
  assert.equal(classifyBuildup(+5, +100), 'long-buildup');
  assert.equal(classifyBuildup(-5, +100), 'short-buildup');
  assert.equal(classifyBuildup(+5, -100), 'short-covering');
  assert.equal(classifyBuildup(-5, -100), 'long-unwinding');
  assert.equal(classifyBuildup(0, +100), 'none');
  assert.equal(classifyBuildup(+5, 0), 'none');
});

test('marketBias: call writing is bearish, put writing is bullish', () => {
  assert.equal(marketBias('CE', 'short-buildup'), -1);
  assert.equal(marketBias('PE', 'short-buildup'), 1);
  assert.equal(marketBias('CE', 'short-covering'), 1);
  assert.equal(marketBias('PE', 'short-covering'), -1);
  assert.equal(marketBias('CE', 'long-buildup'), 1);
  assert.equal(marketBias('PE', 'long-buildup'), -1);
  assert.equal(marketBias('PE', 'none'), 0);
});
