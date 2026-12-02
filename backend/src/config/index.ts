import type { MomentumWeights } from '../interfaces/index.ts';

/**
 * Settings, read from environment variables. `npm run ...` scripts load
 * backend/.env automatically (see .env.example).
 */

export interface MySqlConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  /** CA certificate for TLS. Required for non-local hosts; optional on localhost. */
  sslCaPath?: string;
}

export interface Config {
  /** NSE base URL. nseindia.in and nseindia.com serve the same API. */
  baseUrl: string;
  /** Underlying symbol, e.g. NIFTY. */
  symbol: string;
  /** "Indices" for NIFTY/BANKNIFTY, "Equity" for stock options. */
  instrumentType: 'Indices' | 'Equity';
  /** Minutes between snapshots. NSE refreshes OI roughly every few minutes. */
  intervalMinutes: number;
  /** Seconds after each interval boundary to fetch, giving NSE time to publish. */
  fetchOffsetSeconds: number;
  /** Strikes on each side of ATM shown in reports. */
  strikesAround: number;
  /** How many of the nearest expiries to collect (e.g. 3 = this week and the next two). */
  expiriesToTrack: number;
  mysql: MySqlConfig;
  /** Local API: bound to localhost only, never exposed to the network. */
  apiHost: string;
  apiPort: number;
}

const env = process.env;

export function mysqlConfig(database = env.MYSQL_DATABASE ?? 'oi_tracker'): MySqlConfig {
  return {
    host: env.MYSQL_HOST ?? '127.0.0.1',
    port: Number(env.MYSQL_PORT ?? 3306),
    user: env.MYSQL_USER ?? 'oi_tracker',
    password: env.MYSQL_PASSWORD ?? '',
    database,
    sslCaPath: env.MYSQL_SSL_CA || undefined,
  };
}

export const defaultConfig: Config = {
  baseUrl: env.NSE_BASE_URL ?? 'https://www.nseindia.in',
  symbol: env.OI_SYMBOL ?? 'NIFTY',
  instrumentType: 'Indices',
  intervalMinutes: Number(env.OI_INTERVAL_MINUTES ?? 3),
  fetchOffsetSeconds: 15,
  strikesAround: 10,
  expiriesToTrack: Number(env.OI_EXPIRIES ?? 3),
  mysql: mysqlConfig(),
  apiHost: '127.0.0.1',
  apiPort: Number(env.OI_API_PORT ?? 4000),
};

/**
 * Momentum score settings. The weights are a starting point, to be tuned once
 * there is enough collected data to test which parts actually predict moves.
 */
export const momentumSettings = {
  weights: { buildup: 0.35, oiFlow: 0.25, sessionFlow: 0.15, levels: 0.15, spot: 0.1 } satisfies MomentumWeights,
  /** Strikes either side of ATM used for the interval OI flow. */
  flowStrikes: 5,
  /** A spot move of this fraction of spot in one interval counts as a full +1/-1. */
  fullSpotMove: 0.0005,
  /** Number of interval scores averaged into the displayed score. */
  smoothing: 3,
  /** |score| at or above these gives "bullish"/"bearish" and "strong-...". */
  threshold: 25,
  strongThreshold: 60,
  /** Below this agreement (|Σ w·c| / Σ w·|c|) the parts disagree too much to call a side. */
  minAgreement: 0.3,
};

/** Regular F&O session in IST, as minutes after midnight. */
export const MARKET_OPEN_MIN = 9 * 60 + 15;
export const MARKET_CLOSE_MIN = 15 * 60 + 30;
