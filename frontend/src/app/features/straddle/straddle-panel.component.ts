import { Component, computed, inject, input } from '@angular/core';
import type { Levels, StraddleResponse } from '@oi-tracker/shared';
import type { EChartsCoreOption } from 'echarts/core';
import { NgxEchartsDirective } from 'ngx-echarts';
import { ThemeService } from '../../core/theme/theme.service';
import { istTime, toneClass } from '../../shared/format';
import { SignedPipe } from '../../shared/pipes/format.pipes';
import { PanelComponent } from '../../shared/ui/panel.component';

/** ATM straddle (ATM call + put premium): latest value, changes, and a chart through the day. */
@Component({
  selector: 'app-straddle-panel',
  imports: [PanelComponent, NgxEchartsDirective, SignedPipe],
  template: `
    <app-panel title="ATM straddle" subtitle="ATM call + put premium">
      @if (data()?.summary; as s) {
        <div class="flex items-end justify-between gap-3">
          <div>
            <div class="font-mono text-3xl font-bold">{{ s.latest.straddle.toFixed(2) }}</div>
            <div class="mt-1 text-xs text-slate-500 dark:text-slate-400">
              ATM {{ s.latest.atmStrike }} · CE {{ s.latest.ceLtp.toFixed(2) }} + PE {{ s.latest.peLtp.toFixed(2) }} · IV {{ s.latest.atmIv.toFixed(1) }}%
            </div>
          </div>
          <div class="text-right font-mono text-xs">
            <div>vs prev <b [class]="changeTone(s.changeFromPrevious)">{{ s.changeFromPrevious | signed }}</b></div>
            <div>since open <b [class]="changeTone(s.changeFromOpen)">{{ s.changeFromOpen | signed }}</b></div>
            @if (s.fixedChangeFromOpen !== null && s.latest.fixedStrike !== s.latest.atmStrike) {
              <div class="text-slate-500">at {{ s.latest.fixedStrike }} <b [class]="changeTone(s.fixedChangeFromOpen)">{{ s.fixedChangeFromOpen | signed }}</b></div>
            }
          </div>
        </div>
        @if (levels()?.expectedRange; as r) {
          <div class="mt-3 rounded-md bg-sky-50 px-3 py-2 text-xs dark:bg-sky-950/50">
            <span class="text-slate-500 dark:text-slate-400">Expected range by expiry</span>
            <div class="mt-0.5 font-mono text-sm font-semibold text-sky-800 dark:text-sky-300">
              {{ fmt(r.lower) }} – {{ fmt(r.upper) }}
              <span class="font-normal text-slate-500 dark:text-slate-400">(ATM {{ levels()!.atmStrike }} ± {{ r.straddle.toFixed(2) }})</span>
            </div>
          </div>
        }
        @if ((data()?.series?.length ?? 0) > 1) {
          <div echarts [options]="options()" class="mt-3 h-48 w-full"></div>
        }
        <p class="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
          Falling: time decay or IV falling (helps sellers). Rising: IV expanding or a strong move (helps buyers).
        </p>
      } @else {
        <p class="py-8 text-center text-sm text-slate-500 dark:text-slate-400">No data yet.</p>
      }
    </app-panel>
  `,
})
export class StraddlePanelComponent {
  readonly data = input<StraddleResponse | null>(null);
  readonly levels = input<Levels | null>(null);

  protected fmt(v: number): string {
    return v.toLocaleString('en-IN', { maximumFractionDigits: 0 });
  }
  private readonly theme = inject(ThemeService);

  /** A falling straddle is shown red (premium lost), rising green. */
  protected changeTone(v: number | null): string {
    return toneClass(v);
  }

  protected readonly options = computed<EChartsCoreOption>(() => {
    const c = this.theme.palette();
    const series = this.data()?.series ?? [];
    const fixedStrike = series[0]?.fixedStrike;
    return {
      animation: false,
      textStyle: { color: c.text },
      grid: { left: 48, right: 12, top: 28, bottom: 24 },
      legend: { top: 0, textStyle: { color: c.muted }, itemHeight: 8 },
      tooltip: { trigger: 'axis', backgroundColor: c.tooltipBg, borderColor: c.grid, textStyle: { color: c.text } },
      xAxis: {
        type: 'category',
        data: series.map((p) => istTime(p.time)),
        axisLine: { lineStyle: { color: c.grid } },
        axisLabel: { color: c.muted },
      },
      yAxis: { type: 'value', scale: true, splitLine: { lineStyle: { color: c.grid } }, axisLabel: { color: c.muted } },
      series: [
        {
          name: 'ATM straddle',
          type: 'line',
          data: series.map((p) => p.straddle),
          showSymbol: false,
          lineStyle: { width: 2, color: c.accent },
          itemStyle: { color: c.accent },
        },
        {
          name: `At ${fixedStrike ?? 'opening ATM'}`,
          type: 'line',
          data: series.map((p) => p.fixedStraddle),
          showSymbol: false,
          lineStyle: { width: 1.5, type: 'dashed', color: c.accentSoft },
          itemStyle: { color: c.accentSoft },
        },
      ],
    };
  });
}
