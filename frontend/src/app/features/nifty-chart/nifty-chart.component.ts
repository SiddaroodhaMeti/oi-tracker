import { Component, computed, inject, input, output } from '@angular/core';
import type { ChartResponse, Levels } from '@oi-tracker/shared';
import type { EChartsCoreOption } from 'echarts/core';
import { NgxEchartsDirective } from 'ngx-echarts';
import { CHART_INTERVALS } from '../../core/state/dashboard.store';
import { ThemeService } from '../../core/theme/theme.service';
import { istTime, price, signed, toneClass } from '../../shared/format';
import { PanelComponent } from '../../shared/ui/panel.component';

/**
 * NIFTY 50 candlesticks for the session, with the option-derived levels drawn on the price:
 * previous close, immediate and wider support/resistance, and the next-hour / rest-of-day ranges.
 */
@Component({
  selector: 'app-nifty-chart',
  imports: [PanelComponent, NgxEchartsDirective],
  template: `
    <app-panel title="NIFTY 50" [subtitle]="subtitle()">
      <div panel-actions class="flex overflow-hidden rounded-md border border-slate-300 text-xs dark:border-slate-700" role="group" aria-label="Candle length">
        @for (m of intervals; track m) {
          <button
            type="button"
            class="px-2.5 py-1"
            [class]="interval() === m ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'hover:bg-slate-200 dark:hover:bg-slate-800'"
            [attr.aria-pressed]="interval() === m"
            (click)="intervalChange.emit(m)"
          >
            {{ m }}m
          </button>
        }
      </div>

      @if (chart(); as c) {
        <div class="mb-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
          <span class="font-mono text-2xl font-bold">{{ c.last.toFixed(2) }}</span>
          <span class="font-mono" [class]="changeTone()">{{ changeText() }}</span>
          <span class="text-xs text-slate-500 dark:text-slate-400">
            H {{ c.dayHigh.toFixed(2) }} · L {{ c.dayLow.toFixed(2) }} · prev close {{ c.prevClose.toFixed(2) }}
          </span>
        </div>
        @if (c.candles.length) {
          <div echarts [options]="options()" class="h-80 w-full"></div>
        } @else {
          <p class="py-8 text-center text-sm text-slate-500 dark:text-slate-400">No candles for this session yet.</p>
        }
      } @else {
        <p class="py-8 text-center text-sm text-slate-500 dark:text-slate-400">{{ error() ?? 'Loading chart…' }}</p>
      }
    </app-panel>
  `,
})
export class NiftyChartComponent {
  readonly chart = input<ChartResponse | null>(null);
  readonly levels = input<Levels | null>(null);
  readonly interval = input(3);
  readonly error = input<string | null>(null);
  readonly intervalChange = output<number>();

  protected readonly intervals = CHART_INTERVALS;
  private readonly theme = inject(ThemeService);

  protected readonly changeText = computed(() => {
    const c = this.chart();
    if (!c) return '';
    const pct = c.prevClose ? (c.change / c.prevClose) * 100 : 0;
    return `${signed(c.change)} (${signed(pct)}%)`;
  });
  protected readonly changeTone = computed(() => toneClass(this.chart()?.change));

  protected readonly subtitle = computed(() => {
    const l = this.levels();
    if (!l) return 'Candles for the latest session';
    return `Immediate support ${l.immediateSupport} · resistance ${l.immediateResistance} · shaded: next hour and rest-of-day ranges`;
  });

  protected readonly options = computed<EChartsCoreOption>(() => {
    const c = this.theme.palette();
    const chart = this.chart();
    const l = this.levels();
    const candles = chart?.candles ?? [];

    // Horizontal reference lines.
    const hLine = (y: number, name: string, color: string, type: 'solid' | 'dashed' | 'dotted', width = 1.2) => ({
      yAxis: y,
      name,
      lineStyle: { color, type, width },
      label: { formatter: `${name} ${price(y)}`, position: 'insideEndTop', color, fontSize: 10 },
    });
    const lines = [];
    if (chart) lines.push(hLine(chart.prevClose, 'Prev close', c.muted, 'dotted', 1));
    if (l) {
      lines.push(hLine(l.immediateSupport, 'Support', c.put, 'solid', 1.5));
      lines.push(hLine(l.immediateResistance, 'Resistance', c.call, 'solid', 1.5));
      if (l.support !== l.immediateSupport) lines.push(hLine(l.support, 'Wider support', c.put, 'dashed'));
      if (l.resistance !== l.immediateResistance) lines.push(hLine(l.resistance, 'Wider resistance', c.call, 'dashed'));
    }

    // Shaded bands: rest of the session (light) and next hour (a little stronger).
    const band = (key: 'session' | 'next-hour', opacity: number) => {
      const r = l?.ranges.find((x) => x.key === key);
      return r
        ? [
            {
              yAxis: r.lower,
              name: `${r.label} ±${r.move.toFixed(0)}`,
              itemStyle: { color: c.accent, opacity },
              label: { position: 'insideTopLeft', color: c.muted, fontSize: 10 },
            },
            { yAxis: r.upper },
          ]
        : null;
    };
    const bands = [band('session', 0.06), band('next-hour', 0.1)].filter((b) => b !== null);

    // Fit the y-axis to the candles and every level drawn, with a little padding.
    const values = [
      ...candles.flatMap((k) => [k.low, k.high]),
      ...lines.map((x) => x.yAxis),
      ...(l?.ranges.filter((r) => r.key !== 'expiry').flatMap((r) => [r.lower, r.upper]) ?? []),
    ];
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const pad = (hi - lo) * 0.04 || 10;

    return {
      animation: false,
      textStyle: { color: c.text },
      grid: { left: 64, right: 16, top: 12, bottom: 28 },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross' },
        backgroundColor: c.tooltipBg,
        borderColor: c.grid,
        textStyle: { color: c.text },
        formatter: (params: Array<{ dataIndex: number }>) => {
          const k = candles[params[0]?.dataIndex ?? -1];
          if (!k) return '';
          return `<b>${istTime(k.time)} IST</b><br/>O ${k.open.toFixed(2)} &nbsp;H ${k.high.toFixed(2)}<br/>L ${k.low.toFixed(2)} &nbsp;C ${k.close.toFixed(2)}`;
        },
      },
      xAxis: {
        type: 'category',
        data: candles.map((k) => istTime(k.time)),
        axisLine: { lineStyle: { color: c.grid } },
        axisLabel: { color: c.muted },
      },
      yAxis: {
        type: 'value',
        min: Math.floor(lo - pad),
        max: Math.ceil(hi + pad),
        splitLine: { lineStyle: { color: c.grid } },
        axisLabel: { color: c.muted, formatter: (v: number) => price(v) },
      },
      series: [
        {
          name: 'NIFTY 50',
          type: 'candlestick',
          // ECharts order: open, close, low, high
          data: candles.map((k) => [k.open, k.close, k.low, k.high]),
          itemStyle: { color: c.bullish, color0: c.bearish, borderColor: c.bullish, borderColor0: c.bearish },
          markLine: { symbol: 'none', silent: true, data: lines },
          markArea: { silent: true, data: bands },
        },
      ],
    };
  });
}
