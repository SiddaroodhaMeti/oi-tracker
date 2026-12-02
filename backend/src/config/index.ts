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
  mysql: mysqlConfig(),
  apiHost: '127.0.0.1',
  apiPort: Number(env.OI_API_PORT ?? 4000),
};

/** Regular F&O session in IST, as minutes after midnight. */
export const MARKET_OPEN_MIN = 9 * 60 + 15;
export const MARKET_CLOSE_MIN = 15 * 60 + 30;
