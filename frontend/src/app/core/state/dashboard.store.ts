import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import type {
  ChangesResponse,
  ComparisonBase,
  LatestSnapshotResponse,
  LevelsResponse,
  MomentumResponse,
  NotEnoughDataResponse,
  StraddleResponse,
} from '@oi-tracker/shared';
import { Observable, Subject, catchError, combineLatest, forkJoin, map, merge, of, switchMap, timer } from 'rxjs';
import { AnalysisApiService } from '../api/analysis-api.service';

/** How often the dashboard re-reads the local API. New NSE data arrives every few minutes. */
export const REFRESH_MS = 60_000;

export type LoadStatus = 'loading' | 'ready' | 'empty' | 'error';

interface DashboardData {
  latest: LatestSnapshotResponse | null;
  changes: ChangesResponse | null;
  changesNote: string | null;
  levels: LevelsResponse | null;
  momentum: MomentumResponse | null;
  straddle: StraddleResponse | null;
}

/** One request; a 404/409 (no data yet) becomes `null` instead of failing the whole refresh. */
function orNull<T>(source: Observable<T>): Observable<T | null> {
  return source.pipe(
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse && (err.status === 404 || err.status === 409)) return of(null);
      throw err;
    }),
  );
}

/**
 * All dashboard data, refreshed on a timer, when the user presses refresh, and
 * when the comparison settings change. Exposed as signals for the components.
 */
@Injectable({ providedIn: 'root' })
export class DashboardStore {
  private readonly api = inject(AnalysisApiService);
  private readonly manualRefresh = new Subject<void>();

  /** User settings. */
  readonly base = signal<ComparisonBase>('previous');
  readonly strikes = signal(10);

  /** Loaded state. */
  readonly status = signal<LoadStatus>('loading');
  readonly error = signal<string | null>(null);
  readonly refreshing = signal(false);
  readonly lastUpdated = signal<Date | null>(null);
  readonly latest = signal<LatestSnapshotResponse | null>(null);
  readonly changes = signal<ChangesResponse | null>(null);
  readonly changesNote = signal<string | null>(null);
  readonly levels = signal<LevelsResponse | null>(null);
  readonly momentum = signal<MomentumResponse | null>(null);
  readonly straddle = signal<StraddleResponse | null>(null);

  /** Derived values. */
  readonly spot = computed(() => this.latest()?.underlying ?? null);
  readonly spotChange = computed(() => this.changes()?.dUnderlying ?? null);
  readonly latestMomentum = computed(() => this.momentum()?.latest ?? null);

  constructor() {
    combineLatest([toObservable(this.base), toObservable(this.strikes)])
      .pipe(
        switchMap(([base, strikes]) =>
          merge(timer(0, REFRESH_MS), this.manualRefresh).pipe(
            // switchMap cancels a slow request if the next refresh starts first.
            switchMap(() => {
              this.refreshing.set(true);
              return this.load(base, strikes).pipe(
                map((data) => ({ data, error: null as string | null })),
                catchError((err: unknown) => of({ data: null, error: describeError(err) })),
              );
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe(({ data, error }) => {
        this.refreshing.set(false);
        if (error || !data) {
          this.error.set(error);
          this.status.set('error');
          return;
        }
        this.error.set(null);
        this.latest.set(data.latest);
        this.changes.set(data.changes);
        this.changesNote.set(data.changesNote);
        this.levels.set(data.levels);
        this.momentum.set(data.momentum);
        this.straddle.set(data.straddle);
        this.lastUpdated.set(new Date());
        this.status.set(data.latest ? 'ready' : 'empty');
      });
  }

  refresh(): void {
    this.manualRefresh.next();
  }

  private load(base: ComparisonBase, strikes: number): Observable<DashboardData> {
    const changes = this.api.changes(base, strikes).pipe(
      map((c) => ({ changes: c as ChangesResponse | null, note: null as string | null })),
      catchError((err: unknown) => {
        if (err instanceof HttpErrorResponse && (err.status === 409 || err.status === 404)) {
          const body = err.error as NotEnoughDataResponse | null;
          return of({ changes: null, note: body?.error ?? 'No data to compare yet.' });
        }
        throw err;
      }),
    );
    return forkJoin({
      latest: orNull(this.api.latestSnapshot()),
      changes,
      levels: orNull(this.api.levels(strikes)),
      momentum: orNull(this.api.momentum(strikes)),
      straddle: orNull(this.api.straddle()),
    }).pipe(
      map((r) => ({
        latest: r.latest,
        changes: r.changes.changes,
        changesNote: r.changes.note,
        levels: r.levels,
        momentum: r.momentum,
        straddle: r.straddle,
      })),
    );
  }
}

function describeError(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0 || err.status === 502 || err.status === 504) {
      return 'Cannot reach the API. Is it running? Start it with: npm run api';
    }
    const body = err.error as { error?: string } | null;
    return `API error ${err.status}: ${body?.error ?? err.message}`;
  }
  return err instanceof Error ? err.message : String(err);
}
