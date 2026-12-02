import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import type {
  ChangesResponse,
  ChartResponse,
  JournalResponse,
  ComparisonBase,
  LatestSnapshotResponse,
  LevelsResponse,
  MomentumResponse,
  NotEnoughDataResponse,
  PaperTrade,
  PaperTradeInput,
  StraddleResponse,
} from '@oi-tracker/shared';
import { Observable, Subject, catchError, combineLatest, forkJoin, map, merge, of, switchMap, timer } from 'rxjs';
import { expiryDateKey, istDateKey, istDateString } from '../../shared/format';
import { AnalysisApiService } from '../api/analysis-api.service';

/** How often the dashboard re-reads the local API. New NSE data arrives every few minutes. */
export const REFRESH_MS = 60_000;

export const CHART_INTERVALS = [1, 3, 5, 15] as const;

export type LoadStatus = 'loading' | 'ready' | 'empty' | 'error';

interface DashboardData {
  expiries: string[];
  expiry: string | null;
  latest: LatestSnapshotResponse | null;
  changes: ChangesResponse | null;
  changesNote: string | null;
  levels: LevelsResponse | null;
  momentum: MomentumResponse | null;
  straddle: StraddleResponse | null;
  chart: ChartResponse | null;
  chartError: string | null;
  journal: JournalResponse | null;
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

/** The selected expiry if it still has data, else the nearest one that hasn't passed, else the latest. */
export function pickExpiry(expiries: string[], selected: string | null, today = istDateKey(new Date())): string | null {
  if (selected && expiries.includes(selected)) return selected;
  return expiries.find((e) => expiryDateKey(e) >= today) ?? expiries.at(-1) ?? null;
}

/**
 * All dashboard data, refreshed on a timer, when the user presses refresh, and
 * when a setting changes (expiry, comparison base, chart interval). Exposed as signals.
 */
@Injectable({ providedIn: 'root' })
export class DashboardStore {
  private readonly api = inject(AnalysisApiService);
  private readonly manualRefresh = new Subject<void>();

  /** User settings. `selectedExpiry` null = automatic (nearest). */
  readonly selectedExpiry = signal<string | null>(null);
  readonly base = signal<ComparisonBase>('previous');
  readonly strikes = signal(10);
  readonly chartInterval = signal<number>(3);
  /** Journal list: today's trades or all of them. */
  readonly journalScope = signal<'today' | 'all'>('today');

  /** Loaded state. */
  readonly status = signal<LoadStatus>('loading');
  readonly error = signal<string | null>(null);
  readonly refreshing = signal(false);
  readonly lastUpdated = signal<Date | null>(null);
  readonly expiries = signal<string[]>([]);
  readonly expiry = signal<string | null>(null);
  readonly latest = signal<LatestSnapshotResponse | null>(null);
  readonly changes = signal<ChangesResponse | null>(null);
  readonly changesNote = signal<string | null>(null);
  readonly levels = signal<LevelsResponse | null>(null);
  readonly momentum = signal<MomentumResponse | null>(null);
  readonly straddle = signal<StraddleResponse | null>(null);
  readonly chart = signal<ChartResponse | null>(null);
  readonly chartError = signal<string | null>(null);
  readonly journal = signal<JournalResponse | null>(null);

  /** Derived values. */
  readonly spot = computed(() => this.chart()?.last ?? this.latest()?.underlying ?? null);
  readonly spotChange = computed(() => this.chart()?.change ?? null);
  readonly latestMomentum = computed(() => this.momentum()?.latest ?? null);

  constructor() {
    combineLatest([
      toObservable(this.selectedExpiry),
      toObservable(this.base),
      toObservable(this.strikes),
      toObservable(this.chartInterval),
      toObservable(this.journalScope),
    ])
      .pipe(
        switchMap(([selected, base, strikes, interval, scope]) =>
          merge(timer(0, REFRESH_MS), this.manualRefresh).pipe(
            // switchMap cancels a slow request if the next refresh starts first.
            switchMap(() => {
              this.refreshing.set(true);
              return this.load(selected, base, strikes, interval, scope).pipe(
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
        this.expiries.set(data.expiries);
        this.expiry.set(data.expiry);
        this.latest.set(data.latest);
        this.changes.set(data.changes);
        this.changesNote.set(data.changesNote);
        this.levels.set(data.levels);
        this.momentum.set(data.momentum);
        this.straddle.set(data.straddle);
        this.chart.set(data.chart);
        this.chartError.set(data.chartError);
        this.journal.set(data.journal);
        this.lastUpdated.set(new Date());
        this.status.set(data.latest ? 'ready' : 'empty');
      });
  }

  refresh(): void {
    this.manualRefresh.next();
  }

  /** Log a paper trade, then reload so it shows in the journal. */
  logTrade(input: PaperTradeInput): Observable<PaperTrade> {
    return this.api.createTrade(input).pipe(
      map((trade) => {
        this.refresh();
        return trade;
      }),
    );
  }

  deleteTrade(id: number): Observable<void> {
    return this.api.deleteTrade(id).pipe(map(() => this.refresh()));
  }

  private load(
    selected: string | null,
    base: ComparisonBase,
    strikes: number,
    interval: number,
    scope: 'today' | 'all',
  ): Observable<DashboardData> {
    // The NIFTY chart comes from NSE via the backend; if it fails the rest of the dashboard still loads.
    const chart = this.api.chart(interval).pipe(
      map((c) => ({ chart: c as ChartResponse | null, chartError: null as string | null })),
      catchError((err: unknown) => {
        const body = err instanceof HttpErrorResponse ? (err.error as { error?: string } | null) : null;
        return of({ chart: null, chartError: body?.error ?? 'Chart unavailable.' });
      }),
    );

    // The journal is optional too: an older API without it shouldn't break the dashboard.
    const journal = this.api.journal(scope === 'all' ? 'all' : istDateString(new Date())).pipe(catchError(() => of(null)));

    return this.api.expiries().pipe(
      switchMap(({ expiries: raw }) => {
        const expiries = [...raw].sort((a, b) => expiryDateKey(a) - expiryDateKey(b));
        const expiry = pickExpiry(expiries, selected);
        if (!expiry) {
          return forkJoin({ c: chart, journal }).pipe(map(({ c, journal: j }) => ({ ...emptyData(expiries), ...c, journal: j })));
        }
        const changes = this.api.changes(expiry, base, strikes).pipe(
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
          latest: orNull(this.api.latestSnapshot(expiry)),
          changes,
          levels: orNull(this.api.levels(expiry, strikes)),
          momentum: orNull(this.api.momentum(expiry, strikes)),
          straddle: orNull(this.api.straddle(expiry)),
          chart,
          journal,
        }).pipe(
          map((r) => ({
            expiries,
            expiry,
            latest: r.latest,
            changes: r.changes.changes,
            changesNote: r.changes.note,
            levels: r.levels,
            momentum: r.momentum,
            straddle: r.straddle,
            chart: r.chart.chart,
            chartError: r.chart.chartError,
            journal: r.journal,
          })),
        );
      }),
    );
  }
}

function emptyData(expiries: string[]): Omit<DashboardData, 'chart' | 'chartError' | 'journal'> {
  return { expiries, expiry: null, latest: null, changes: null, changesNote: null, levels: null, momentum: null, straddle: null };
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
