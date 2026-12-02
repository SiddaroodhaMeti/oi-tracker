import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  ChangesResponse,
  ComparisonBase,
  HealthResponse,
  LatestSnapshotResponse,
  LevelsResponse,
  MomentumResponse,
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

  latestSnapshot(): Observable<LatestSnapshotResponse> {
    return this.http.get<LatestSnapshotResponse>('/api/snapshots/latest');
  }

  /** Answers 409 when only one snapshot exists (nothing to compare yet). */
  changes(base: ComparisonBase, strikes: number): Observable<ChangesResponse> {
    const params = new HttpParams().set('base', base).set('strikes', strikes);
    return this.http.get<ChangesResponse>('/api/analysis/changes', { params });
  }

  /** Support, resistance, expected range and PCR from the latest snapshot alone. */
  levels(strikes: number): Observable<LevelsResponse> {
    return this.http.get<LevelsResponse>('/api/analysis/levels', { params: { strikes } });
  }

  momentum(strikes: number): Observable<MomentumResponse> {
    return this.http.get<MomentumResponse>('/api/analysis/momentum', { params: { strikes } });
  }

  straddle(): Observable<StraddleResponse> {
    return this.http.get<StraddleResponse>('/api/analysis/straddle');
  }
}
