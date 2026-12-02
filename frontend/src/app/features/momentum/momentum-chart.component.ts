import { Component, computed, inject, input } from '@angular/core';
import type { MomentumPoint } from '@oi-tracker/shared';
import type { EChartsCoreOption } from 'echarts/core';
import { NgxEchartsDirective } from 'ngx-echarts';
import { ThemeService } from '../../core/theme/theme.service';
import { istTime } from '../../shared/format';
import { PanelComponent } from '../../shared/ui/panel.component';

/** Momentum score through the day, with spot on a second axis. */
@Component({
  selector: 'app-momentum-chart',
  imports: [PanelComponent, NgxEchartsDirective],
  template: `
    <app-panel title="Momentum through the day" subtitle="Score (left axis) and spot (right axis)">
      @if (series().length) {
        <div echarts [options]="options()" class="h-72 w-full"></div>
      } @else {
        <p class="py-8 text-center text-sm text-slate-500 dark:text-slate-400">The timeline fills in as snapshots arrive.</p>
      }
    </app-panel>
  `,
})
export class MomentumChartComponent {
  readonly series = input<MomentumPoint[]>([]);
  private readonly theme = inject(ThemeService);

  protected readonly options = computed<EChartsCoreOption>(() => {
    const c = this.theme.palette();
    const points = this.series();
    const level = (y: number, color: string) => ({ yAxis: y, lineStyle: { color, type: 'dashed', width: 1, opacity: 0.6 } });
    return {
      animation: false,
      textStyle: { color: c.text },
      grid: { left: 40, right: 56, top: 28, bottom: 28 },
      legend: { top: 0, textStyle: { color: c.muted }, itemHeight: 8 },
      tooltip: { trigger: 'axis', backgroundColor: c.tooltipBg, borderColor: c.grid, textStyle: { color: c.text } },
      xAxis: {
        type: 'category',
        data: points.map((p) => istTime(p.time)),
        axisLine: { lineStyle: { color: c.grid } },
        axisLabel: { color: c.muted },
      },
      yAxis: [
        { type: 'value', min: -100, max: 100, interval: 25, splitLine: { lineStyle: { color: c.grid } }, axisLabel: { color: c.muted } },
        { type: 'value', scale: true, splitLine: { show: false }, axisLabel: { color: c.muted } },
      ],
      series: [
        {
          name: 'Score',
          type: 'line',
          data: points.map((p) => p.score),
          showSymbol: points.length < 40,
          lineStyle: { width: 2.5, color: c.accent },
          itemStyle: { color: c.accent },
          markLine: {
            symbol: 'none',
            silent: true,
            label: { show: false },
            data: [level(60, c.bullish), level(25, c.bullish), level(0, c.muted), level(-25, c.bearish), level(-60, c.bearish)],
          },
        },
        {
          name: 'This interval',
          type: 'line',
          data: points.map((p) => p.raw),
          showSymbol: false,
          lineStyle: { width: 1, type: 'dotted', color: c.muted },
          itemStyle: { color: c.muted },
        },
        {
          name: 'Spot',
          type: 'line',
          yAxisIndex: 1,
          data: points.map((p) => p.spot),
          showSymbol: false,
          lineStyle: { width: 1.5, color: c.accentSoft },
          itemStyle: { color: c.accentSoft },
        },
      ],
    };
  });
}
