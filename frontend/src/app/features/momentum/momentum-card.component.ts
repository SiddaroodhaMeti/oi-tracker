import { Component, computed, input } from '@angular/core';
import type { MomentumComponents, MomentumLabel, MomentumPoint } from '@oi-tracker/shared';
import { signed, toneClass } from '../../shared/format';
import { IstTimePipe } from '../../shared/pipes/format.pipes';
import { PanelComponent } from '../../shared/ui/panel.component';

const LABELS: Record<MomentumLabel, string> = {
  'strong-bullish': 'Strong bullish',
  bullish: 'Bullish',
  neutral: 'Neutral',
  bearish: 'Bearish',
  'strong-bearish': 'Strong bearish',
  mixed: 'Mixed',
};

const PARTS: Array<{ key: keyof MomentumComponents; name: string; weight: number; hint: string }> = [
  { key: 'buildup', name: 'Buildup', weight: 35, hint: 'Buildup at each strike near ATM, weighted by ΔOI and closeness to ATM' },
  { key: 'oiFlow', name: 'OI flow', weight: 25, hint: 'Put ΔOI vs call ΔOI near ATM this interval (put writing = bullish)' },
  { key: 'sessionFlow', name: 'Session flow', weight: 15, hint: 'The same, since the first snapshot of the day' },
  { key: 'levels', name: 'Levels', weight: 15, hint: 'Support (max put OI) and resistance (max call OI) moving up or down' },
  { key: 'spot', name: 'Spot', weight: 10, hint: "NIFTY's own move in the interval" },
];

/** The current momentum score: big number, label, gauge, and its five parts. */
@Component({
  selector: 'app-momentum-card',
  imports: [PanelComponent, IstTimePipe],
  templateUrl: './momentum-card.component.html',
})
export class MomentumCardComponent {
  readonly point = input<MomentumPoint | null>(null);

  protected readonly label = computed(() => {
    const p = this.point();
    return p ? LABELS[p.label] : '';
  });

  protected readonly scoreText = computed(() => signed(this.point()?.score ?? 0, 0));

  protected readonly scoreTone = computed(() => {
    const p = this.point();
    if (!p || p.label === 'mixed' || p.label === 'neutral') return 'text-amber-600 dark:text-amber-400';
    return toneClass(p.score);
  });

  /** Gauge marker position, 0% (−100) to 100% (+100). */
  protected readonly gaugePos = computed(() => (Math.max(-100, Math.min(100, this.point()?.score ?? 0)) + 100) / 2);

  protected readonly parts = computed(() => {
    const c = this.point()?.components;
    if (!c) return [];
    return PARTS.map((p) => {
      const v = c[p.key];
      return {
        ...p,
        value: signed(v, 2),
        tone: toneClass(v),
        // Bar grows from the centre: right for bullish, left for bearish, up to half the width.
        width: `${Math.abs(v) * 50}%`,
        left: v >= 0 ? '50%' : `${50 - Math.abs(v) * 50}%`,
        barClass: v >= 0 ? 'bg-emerald-500' : 'bg-rose-500',
      };
    });
  });
}
