import { Component, computed, input } from '@angular/core';
import type { Levels } from '@oi-tracker/shared';
import { price } from '../../shared/format';
import { IstTimePipe } from '../../shared/pipes/format.pipes';
import { PanelComponent } from '../../shared/ui/panel.component';

/** Immediate and wider support/resistance, and the price ranges for the next hour, today and expiry. */
@Component({
  selector: 'app-levels-panel',
  imports: [PanelComponent, IstTimePipe],
  template: `
    <app-panel title="Levels & ranges" [subtitle]="subtitle()">
      @if (levels(); as l) {
        <div class="grid grid-cols-2 gap-2">
          <div class="rounded-md bg-emerald-50 px-3 py-2 dark:bg-emerald-950/50">
            <div class="text-xs text-slate-500 dark:text-slate-400">Immediate support</div>
            <div class="font-mono text-xl font-bold text-emerald-700 dark:text-emerald-400">{{ l.immediateSupport }}</div>
            <div class="text-[11px] text-slate-500 dark:text-slate-400">{{ pts(l.spot - l.immediateSupport) }} below · wider {{ l.support }}</div>
          </div>
          <div class="rounded-md bg-rose-50 px-3 py-2 dark:bg-rose-950/50">
            <div class="text-xs text-slate-500 dark:text-slate-400">Immediate resistance</div>
            <div class="font-mono text-xl font-bold text-rose-700 dark:text-rose-400">{{ l.immediateResistance }}</div>
            <div class="text-[11px] text-slate-500 dark:text-slate-400">{{ pts(l.immediateResistance - l.spot) }} above · wider {{ l.resistance }}</div>
          </div>
        </div>

        <table class="mt-4 w-full text-sm">
          <thead>
            <tr class="text-left text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
              <th class="pb-1 font-medium">Range</th>
              <th class="pb-1 text-right font-medium">Low – High</th>
              <th class="pb-1 text-right font-medium">±</th>
            </tr>
          </thead>
          <tbody class="font-mono">
            @for (r of l.ranges; track r.key) {
              <tr class="border-t border-slate-100 dark:border-slate-800" [class]="r.key === 'expiry' ? 'text-slate-500 dark:text-slate-400' : ''">
                <td class="py-1.5 font-sans">{{ r.label }}</td>
                <td class="py-1.5 text-right">{{ fmt(r.lower) }} – {{ fmt(r.upper) }}</td>
                <td class="py-1.5 text-right">{{ r.move.toFixed(0) }}</td>
              </tr>
            }
          </tbody>
        </table>
        <p class="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
          Next hour and today: 1σ moves from ATM IV {{ l.atmIv?.toFixed(1) ?? '–' }}% (price stays inside about 68% of the time).
          To expiry: ATM ± straddle. Support/resistance: most put OI below spot and call OI above;
          immediate = within 3 strikes.
        </p>
        <div class="mt-3 flex justify-between border-t border-slate-100 pt-2 text-xs dark:border-slate-800">
          <span>PCR <b class="font-mono">{{ l.pcr?.toFixed(2) ?? '–' }}</b> <span class="text-slate-500">(put OI ÷ call OI near ATM)</span></span>
          <span class="text-slate-500">at {{ l.time | istTime }} IST</span>
        </div>
      } @else {
        <p class="py-8 text-center text-sm text-slate-500 dark:text-slate-400">No data yet.</p>
      }
    </app-panel>
  `,
})
export class LevelsPanelComponent {
  readonly levels = input<Levels | null>(null);

  protected readonly subtitle = computed(() => {
    const l = this.levels();
    return l ? `From the option chain · spot ${l.spot.toFixed(2)}` : 'From the option chain';
  });

  protected fmt(v: number): string {
    return price(v);
  }

  protected pts(v: number): string {
    return `${Math.abs(v).toFixed(0)} pts`;
  }
}
