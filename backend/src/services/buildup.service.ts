import type { Bias, Buildup, Side } from '../interfaces/index.ts';

export const BUILDUP_SHORT: Record<Buildup, string> = {
  'long-buildup': 'LB',
  'short-buildup': 'SB',
  'short-covering': 'SC',
  'long-unwinding': 'LU',
  none: '',
};

/** Buildup type from the change in premium and the change in OI over the same window. */
export function classifyBuildup(dPremium: number, dOi: number): Buildup {
  if (dOi === 0 || dPremium === 0) return 'none';
  if (dOi > 0) return dPremium > 0 ? 'long-buildup' : 'short-buildup';
  return dPremium > 0 ? 'short-covering' : 'long-unwinding';
}

const CALL_BIAS: Record<Buildup, Bias> = {
  'long-buildup': 1,
  'short-covering': 1,
  'short-buildup': -1,
  'long-unwinding': -1,
  none: 0,
};

/**
 * What a buildup implies for the underlying: +1 bullish, -1 bearish, 0 neutral.
 * Calls gain when the market rises and puts gain when it falls, so the same
 * buildup type points in opposite directions on the two sides.
 */
export function marketBias(side: Side, buildup: Buildup): Bias {
  const b = CALL_BIAS[buildup];
  if (side === 'CE' || b === 0) return b;
  return b === 1 ? -1 : 1;
}
