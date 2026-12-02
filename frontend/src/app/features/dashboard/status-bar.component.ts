import { DatePipe } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import type { Theme } from '../../core/theme/theme.service';
import { toneClass } from '../../shared/format';
import { IstTimePipe, SignedPipe } from '../../shared/pipes/format.pipes';

/** Top bar: what is shown, spot, data time, refresh state, theme toggle. */
@Component({
  selector: 'app-status-bar',
  imports: [DatePipe, IstTimePipe, SignedPipe],
  template: `
    <header class="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div class="flex items-baseline gap-3">
        <h1 class="text-lg font-bold tracking-tight">OI Tracker</h1>
        @if (symbol()) {
          <span class="text-sm text-slate-500 dark:text-slate-400">{{ symbol() }}</span>
        }
        @if (expiries().length) {
          <label class="flex items-center gap-1.5 text-sm text-slate-500 dark:text-slate-400">
            expiry
            <select
              class="rounded-md border border-slate-300 bg-white px-2 py-0.5 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              [value]="expiry()"
              (change)="expiryChange.emit($any($event.target).value)"
            >
              @for (e of expiries(); track e) {
                <option [value]="e" [selected]="e === expiry()">{{ e }}</option>
              }
            </select>
          </label>
        }
      </div>

      <div class="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        @if (spot() !== null) {
          <div>
            <span class="text-slate-500 dark:text-slate-400">NIFTY 50</span>
            <span class="ml-1.5 font-mono text-base font-semibold">{{ spot()!.toFixed(2) }}</span>
            @if (spotChange() !== null) {
              <span class="ml-1.5 font-mono" [class]="spotTone()">{{ spotChange() | signed }}</span>
            }
          </div>
        }
        @if (nseTime()) {
          <div>
            <span class="text-slate-500 dark:text-slate-400">NSE data</span>
            <span class="ml-1.5 font-mono">{{ nseTime() | istTime: true }} IST</span>
          </div>
        }
        <div class="flex items-center gap-2 text-slate-500 dark:text-slate-400">
          <span
            class="inline-block size-2 rounded-full"
            [class]="refreshing() ? 'animate-pulse bg-sky-400' : error() ? 'bg-rose-500' : 'bg-emerald-500'"
          ></span>
          @if (lastUpdated()) {
            <span>updated {{ lastUpdated() | date: 'HH:mm:ss' }} · every {{ refreshSeconds() }}s</span>
          } @else {
            <span>loading…</span>
          }
        </div>
        <div class="flex gap-2">
          <button type="button" (click)="refresh.emit()" [disabled]="refreshing()" [class]="buttonClass">Refresh</button>
          <button type="button" (click)="toggleTheme.emit()" [class]="buttonClass" [attr.aria-label]="'Switch to ' + otherTheme() + ' theme'">
            {{ theme() === 'dark' ? 'Light' : 'Dark' }} mode
          </button>
        </div>
      </div>
    </header>
  `,
})
export class StatusBarComponent {
  readonly symbol = input<string | null>(null);
  readonly expiry = input<string | null>(null);
  readonly expiries = input<string[]>([]);
  readonly spot = input<number | null>(null);
  readonly spotChange = input<number | null>(null);
  readonly nseTime = input<string | null>(null);
  readonly lastUpdated = input<Date | null>(null);
  readonly refreshing = input(false);
  readonly error = input<string | null>(null);
  readonly refreshSeconds = input(60);
  readonly theme = input<Theme>('dark');

  readonly refresh = output<void>();
  readonly expiryChange = output<string>();
  readonly toggleTheme = output<void>();

  protected readonly spotTone = computed(() => toneClass(this.spotChange()));
  protected readonly otherTheme = computed(() => (this.theme() === 'dark' ? 'light' : 'dark'));
  protected readonly buttonClass =
    'rounded-md border border-slate-300 px-3 py-1 text-xs font-medium hover:bg-slate-200 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800';
}
