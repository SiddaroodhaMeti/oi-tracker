import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  ChangesResponse,
  ChartResponse,
  ComparisonBase,
  ExpiriesResponse,
  HealthResponse,
  JournalResponse,
  LatestSnapshotResponse,
  LevelsResponse,
  MomentumResponse,
  PaperTrade,
  PaperTradeInput,
  StraddleResponse,
} from '@oi-tracker/shared';
import type { Observable } from 'rxjs';

/**
 * Typed client for the backend's REST API. Paths are relative: in development the
 * Angular dev server proxies /api to the backend (see proxy.conf.json).
 * Response types come from @oi-tracker/shared, the same types the backend returns.
 */
@Injectable({ providedIn: 'root' })
export class AnalysisApiService {
  private readonly http = inject(HttpClient);

  health(): Observable<HealthResponse> {
    return this.http.get<HealthResponse>('/api/health');
  }

  /** Expiries that have stored data. */
  expiries(): Observable<ExpiriesResponse> {
    return this.http.get<ExpiriesResponse>('/api/snapshots/expiries');
  }

  latestSnapshot(expiry: string): Observable<LatestSnapshotResponse> {
    return this.http.get<LatestSnapshotResponse>('/api/snapshots/latest', { params: { expiry } });
  }

  /** Answers 409 when only one snapshot exists (nothing to compare yet). */
  changes(expiry: string, base: ComparisonBase, strikes: number): Observable<ChangesResponse> {
    return this.http.get<ChangesResponse>('/api/analysis/changes', { params: { expiry, base, strikes } });
  }

  /** Support, resistance, ranges and PCR from the latest snapshot alone. */
  levels(expiry: string, strikes: number): Observable<LevelsResponse> {
    return this.http.get<LevelsResponse>('/api/analysis/levels', { params: { expiry, strikes } });
  }

  momentum(expiry: string, strikes: number): Observable<MomentumResponse> {
    return this.http.get<MomentumResponse>('/api/analysis/momentum', { params: { expiry, strikes } });
  }

  straddle(expiry: string): Observable<StraddleResponse> {
    return this.http.get<StraddleResponse>('/api/analysis/straddle', { params: { expiry } });
  }

  /** Paper trades logged on an IST date ("YYYY-MM-DD") or "all", with outcomes brought up to date. */
  journal(date: string): Observable<JournalResponse> {
    return this.http.get<JournalResponse>('/api/journal', { params: { date } });
  }

  /** Log a paper trade; the server fills in entry spot, time and the signals of the moment. */
  createTrade(input: PaperTradeInput): Observable<PaperTrade> {
    return this.http.post<PaperTrade>('/api/journal', input);
  }

  deleteTrade(id: number): Observable<void> {
    return this.http.delete<void>(`/api/journal/${id}`);
  }

  /** NIFTY 50 candles for the latest session (fetched from NSE by the backend, cached there). */
  chart(interval: number): Observable<ChartResponse> {
    return this.http.get<ChartResponse>('/api/market/chart', { params: { interval } });
  }
}
