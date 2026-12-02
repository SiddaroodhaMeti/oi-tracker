import { Component, computed, input, output } from '@angular/core';
import type { Buildup, Comparison, ComparisonBase, LegChange } from '@oi-tracker/shared';
import { toneClass } from '../../shared/format';
import { CompactPipe, IstTimePipe, SignedPipe } from '../../shared/pipes/format.pipes';
import { PanelComponent } from '../../shared/ui/panel.component';

const BUILDUP: Record<Buildup, { short: string; name: string }> = {
  'long-buildup': { short: 'LB', name: 'Long buildup: premium ↑, OI ↑ (fresh buying)' },
  'short-buildup': { short: 'SB', name: 'Short buildup: premium ↓, OI ↑ (fresh writing)' },
  'short-covering': { short: 'SC', name: 'Short covering: premium ↑, OI ↓ (writers exiting)' },
  'long-unwinding': { short: 'LU', name: 'Long unwinding: premium ↓, OI ↓ (buyers exiting)' },
  none: { short: '', name: '' },
};

/** Calls | strike | puts table of ΔOI, ΔVolume and premium changes. */
@Component({
  selector: 'app-changes-table',
  imports: [PanelComponent, CompactPipe, SignedPipe, IstTimePipe],
  templateUrl: './changes-table.component.html',
})
export class ChangesTableComponent {
  readonly comparison = input<Comparison | null>(null);
  readonly note = input<string | null>(null);
  readonly base = input<ComparisonBase>('previous');
  readonly baseChange = output<ComparisonBase>();

  protected readonly tone = toneClass;

  protected readonly subtitle = computed(() => {
    const c = this.comparison();
    if (!c) return 'Change in OI, volume and premium per strike';
    return `${c.minutes.toFixed(0)} min window · ATM ${c.atmStrike}`;
  });

  protected buildup(leg: LegChange | undefined) {
    return leg ? BUILDUP[leg.buildup] : BUILDUP.none;
  }

  /** Badge colour follows what the buildup means for spot, not the side. */
  protected badgeClass(leg: LegChange | undefined): string {
    if (!leg || leg.bias === 0) return '';
    return leg.bias > 0
      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
      : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300';
  }
}
