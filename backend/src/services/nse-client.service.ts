import type { RawContractChart, RawContractInfo, RawIndexChart, RawMarketStatus, RawOptionChain } from '../interfaces/index.ts';

const BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
};

export class NseError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'NseError';
  }
}

export interface NseClientOptions {
  baseUrl: string;
  timeoutMs?: number;
  maxAttempts?: number;
  log?: (msg: string) => void;
}

/**
 * Minimal client for NSE's unofficial JSON API.
 *
 * NSE expects browser-like requests and may require the cookies its HTML
 * pages set. We load the option-chain page once to collect those cookies,
 * send them with every API call, and reload them if NSE starts refusing.
 */
export class NseClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxAttempts: number;
  private readonly log: (msg: string) => void;
  private cookies = new Map<string, string>();
  private bootstrapped = false;

  constructor(opts: NseClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/$/, '');
    this.timeoutMs = opts.timeoutMs ?? 15_000;
    this.maxAttempts = opts.maxAttempts ?? 3;
    this.log = opts.log ?? (() => {});
  }

  getContractInfo(symbol: string): Promise<RawContractInfo> {
    return this.getJson(`/api/option-chain-contract-info?symbol=${encodeURIComponent(symbol)}`);
  }

  getOptionChain(type: 'Indices' | 'Equity', symbol: string, expiry: string): Promise<RawOptionChain> {
    const q = new URLSearchParams({ type, symbol, expiry });
    return this.getJson(`/api/option-chain-v3?${q.toString()}`);
  }

  /** The day's index ticks (about one per second; a few MB). */
  getIndexChart(index: string): Promise<RawIndexChart> {
    const q = new URLSearchParams({ index, type: 'index' });
    return this.getJson(`/api/chart-databyindex-dynamic?${q.toString()}`);
  }

  /** One option contract's prices for the current session only (about one every 10 seconds). */
  getContractChart(identifier: string): Promise<RawContractChart> {
    return this.getJson(`/api/chart-databyindex?index=${encodeURIComponent(identifier)}`);
  }

  getMarketStatus(): Promise<RawMarketStatus> {
    return this.getJson('/api/marketStatus');
  }

  private async bootstrap(): Promise<void> {
    const res = await fetch(`${this.baseUrl}/option-chain`, {
      headers: { ...BROWSER_HEADERS, Accept: 'text/html' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    await res.arrayBuffer(); // drain the body
    this.storeCookies(res);
    this.bootstrapped = true;
    this.log(`session started (HTTP ${res.status}, ${this.cookies.size} cookies)`);
  }

  private storeCookies(res: Response): void {
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';', 1)[0] ?? '';
      const eq = pair.indexOf('=');
      if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }

  private cookieHeader(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  private async getJson<T>(path: string): Promise<T> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      try {
        if (!this.bootstrapped) await this.bootstrap();
        const res = await fetch(`${this.baseUrl}${path}`, {
          headers: {
            ...BROWSER_HEADERS,
            Accept: 'application/json, text/plain, */*',
            Referer: `${this.baseUrl}/option-chain`,
            ...(this.cookies.size ? { Cookie: this.cookieHeader() } : {}),
          },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        this.storeCookies(res);
        const text = await res.text();
        if (!res.ok) throw new NseError(`HTTP ${res.status} for ${path}`, res.status);
        // NSE sometimes answers 200 with an HTML page or an empty body when it
        // dislikes the session, so check that we really got JSON.
        if (!text || text.trimStart()[0] !== '{') throw new NseError(`Non-JSON response for ${path}`, res.status);
        return JSON.parse(text) as T;
      } catch (err) {
        lastError = err;
        if (attempt < this.maxAttempts) {
          const waitMs = 2_000 * attempt;
          this.log(`attempt ${attempt} failed (${(err as Error).message}); new session in ${waitMs / 1000}s`);
          this.bootstrapped = false;
          this.cookies.clear();
          await new Promise((r) => setTimeout(r, waitMs));
        }
      }
    }
    throw lastError instanceof Error ? lastError : new NseError(String(lastError));
  }
}
