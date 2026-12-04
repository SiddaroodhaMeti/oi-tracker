import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import type { JournalResponse, Levels, MomentumPoint, PaperTrade, Side, TradeDirection, TradeStatus } from '@oi-tracker/shared';
import { DashboardStore } from '../../core/state/dashboard.store';
import { breakEvenWinRate, minutesLeftInSession, price, riskReward, signed, toneClass } from '../../shared/format';
import { IstTimePipe } from '../../shared/pipes/format.pipes';
import { PanelComponent } from '../../shared/ui/panel.component';

const HORIZONS = [
  { label: '15 min', minutes: 15 },
  { label: '30 min', minutes: 30 },
  { label: '1 hour', minutes: 60 },
  { label: '2 hours', minutes: 120 },
  { label: 'Rest of day', minutes: 0 }, // 0 = until 15:30
];

const STATUS: Record<TradeStatus, { text: string; cls: string }> = {
  open: { text: 'Open', cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300' },
  target: { text: 'Target', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' },
  stop: { text: 'Stop', cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300' },
  expired: { text: 'Expired', cls: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
};

/**
 * Paper-trade journal: log a hypothetical trade with its target, stop and time limit; the backend
 * records the signals of the moment and works out the outcome from the snapshots that follow.
 */
@Component({
  selector: 'app-journal-panel',
  imports: [PanelComponent, IstTimePipe],
  templateUrl: './journal-panel.component.html',
})
export class JournalPanelComponent {
  readonly journal = input<JournalResponse | null>(null);
  readonly levels = input<Levels | null>(null);
  readonly momentum = input<MomentumPoint | null>(null);
  readonly expiry = input<string | null>(null);

  private readonly store = inject(DashboardStore);
  protected readonly horizons = HORIZONS;
  protected readonly status = STATUS;
  protected readonly scope = this.store.journalScope;
  protected readonly tone = toneClass;
  protected readonly fmt = price;

  /** Form state. */
  protected readonly direction = signal<TradeDirection>('bullish');
  protected readonly target = signal<number | null>(null);
  protected readonly stop = signal<number | null>(null);
  protected readonly horizon = signal(60);
  protected readonly optionSide = signal<Side | ''>('');
  protected readonly optionStrike = signal<number | null>(null);
  protected readonly reason = signal('');
  protected readonly saving = signal(false);
  protected readonly message = signal<{ ok: boolean; text: string } | null>(null);
  protected readonly confirmDelete = signal<number | null>(null);

  constructor() {
    // Pre-fill target/stop from the immediate levels the first time they arrive.
    effect(() => {
      const l = this.levels();
      if (l && this.target() === null && this.stop() === null) this.useLevels();
    });
  }

  /** Bullish: target the immediate resistance, stop below the immediate support. Bearish: the reverse. */
  protected useLevels(): void {
    const l = this.levels();
    if (!l) return;
    if (this.direction() === 'bullish') {
      this.target.set(l.immediateResistance);
      this.stop.set(l.immediateSupport);
    } else {
      this.target.set(l.immediateSupport);
      this.stop.set(l.immediateResistance);
    }
    this.optionStrike.set(l.atmStrike);
  }

  protected setDirection(d: TradeDirection): void {
    this.direction.set(d);
    this.useLevels();
  }

  protected num(event: Event): number | null {
    const v = (event.target as HTMLInputElement).value;
    return v === '' ? null : Number(v);
  }

  /** Live checks shown under the form. */
  protected readonly check = computed(() => {
    const l = this.levels();
    const t = this.target();
    const s = this.stop();
    if (!l || t === null || s === null) return null;
    const sign = this.direction() === 'bullish' ? 1 : -1;
    const reward = sign * (t - l.spot);
    const risk = sign * (l.spot - s);
    const errors: string[] = [];
    if (reward <= 0) errors.push(`Target must be ${sign > 0 ? 'above' : 'below'} spot (${l.spot.toFixed(2)}).`);
    if (risk <= 0) errors.push(`Stop must be ${sign > 0 ? 'below' : 'above'} spot (${l.spot.toFixed(2)}).`);
    const hour = l.ranges.find((r) => r.key === 'next-hour');
    const notes: string[] = [];
    if (!errors.length && hour && reward > hour.move) {
      notes.push(`Target is ${reward.toFixed(0)} pts away, beyond the next-hour range (±${hour.move.toFixed(0)}): a move that size within an hour happens less than about 1 time in 3.`);
    }
    if (!errors.length && risk < 15) notes.push(`Stop is only ${risk.toFixed(0)} pts away: normal noise may hit it.`);
    const breakEven = breakEvenWinRate(risk, reward);
    if (!errors.length && reward < risk && breakEven !== null) {
      notes.push(`Risk is bigger than reward: this only pays if setups like it win more than ${Math.round(breakEven * 100)}% of the time.`);
    }
    return { errors, notes, reward, risk, riskReward: riskReward(risk, reward), breakEven };
  });

  protected readonly canSubmit = computed(() => !!this.expiry() && !!this.check() && this.check()!.errors.length === 0 && !this.saving());

  protected submit(): void {
    const expiry = this.expiry();
    const t = this.target();
    const s = this.stop();
    if (!expiry || t === null || s === null || !this.canSubmit()) return;
    const side = this.optionSide();
    const strike = this.optionStrike();
    this.saving.set(true);
    this.message.set(null);
    this.store
      .logTrade({
        expiry,
        direction: this.direction(),
        target: t,
        stop: s,
        horizonMinutes: this.horizon() || minutesLeftInSession(new Date()),
        reason: this.reason().trim(),
        option: side && strike !== null ? { side, strike } : null,
      })
      .subscribe({
        next: (trade) => {
          this.saving.set(false);
          this.reason.set('');
          this.message.set({ ok: true, text: `Logged #${trade.id}: ${trade.direction} at ${trade.entrySpot.toFixed(2)}.` });
        },
        error: (err: unknown) => {
          this.saving.set(false);
          const body = err instanceof HttpErrorResponse ? (err.error as { error?: string } | null) : null;
          this.message.set({ ok: false, text: body?.error ?? 'Could not log the trade. Is the API running?' });
        },
      });
  }

  /** Two clicks to delete: the first arms it, the second (within a few seconds) deletes. */
  protected remove(t: PaperTrade): void {
    if (this.confirmDelete() !== t.id) {
      this.confirmDelete.set(t.id);
      setTimeout(() => this.confirmDelete.update((id) => (id === t.id ? null : id)), 4000);
      return;
    }
    this.confirmDelete.set(null);
    this.store.deleteTrade(t.id).subscribe();
  }

  /** Risk : reward of a logged trade, from its entry, target and stop. */
  protected tradeRiskReward(t: PaperTrade): string {
    const sign = t.direction === 'bullish' ? 1 : -1;
    return riskReward(sign * (t.entrySpot - t.stop), sign * (t.target - t.entrySpot));
  }

  protected pct(v: number | null): string {
    return v === null ? '–' : `${Math.round(v * 100)}%`;
  }

  protected signedPts(v: number | null): string {
    return v === null ? '–' : signed(v, 0);
  }

  protected premium(t: PaperTrade): string {
    if (!t.option) return '';
    const exit = t.exitPremium ?? null;
    const change = exit === null ? '' : ` → ${exit.toFixed(2)} (${signed(exit - t.option.entryPremium)})`;
    return `${t.option.strike} ${t.option.side} ${t.option.entryPremium.toFixed(2)}${change}`;
  }
}
