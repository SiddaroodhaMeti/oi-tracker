import { Component, computed, inject, input } from '@angular/core';
import type { Comparison, LatestSnapshotResponse, Levels } from '@oi-tracker/shared';
import type { EChartsCoreOption } from 'echarts/core';
import { NgxEchartsDirective } from 'ngx-echarts';
import { ThemeService } from '../../core/theme/theme.service';
import { compact } from '../../shared/format';
import { PanelComponent } from '../../shared/ui/panel.component';

const fmt = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 0 });

interface StrikeRow {
  strike: number;
  ceOi: number;
  peOi: number;
  ceDOi: number | null;
  peDOi: number | null;
}

/**
 * Call and put OI per strike around ATM, with ATM, support and resistance marked and the
 * expected range (ATM ± straddle) shaded. Levels come from the latest snapshot alone.
 */
@Component({
  selector: 'app-oi-by-strike',
  imports: [PanelComponent, NgxEchartsDirective],
  template: `
    <app-panel title="Open interest by strike" [subtitle]="subtitle()">
      @if (rows().length) {
        <div echarts [options]="options()" class="h-80 w-full"></div>
      } @else {
        <p class="py-8 text-center text-sm text-slate-500 dark:text-slate-400">No data yet.</p>
      }
    </app-panel>
  `,
})
export class OiByStrikeComponent {
  readonly snapshot = input<LatestSnapshotResponse | null>(null);
  readonly comparison = input<Comparison | null>(null);
  readonly levels = input<Levels | null>(null);
  readonly strikesAround = input(10);
  private readonly theme = inject(ThemeService);

  private readonly atm = computed(() => {
    const s = this.snapshot();
    if (!s?.quotes.length) return null;
    const strikes = [...new Set(s.quotes.map((q) => q.strike))].sort((a, b) => a - b);
    return strikes.reduce((best, k) => (Math.abs(k - s.underlying) < Math.abs(best - s.underlying) ? k : best));
  });

  protected readonly rows = computed<StrikeRow[]>(() => {
    const s = this.snapshot();
    const atm = this.atm();
    if (!s || atm === null) return [];
    const strikes = [...new Set(s.quotes.map((q) => q.strike))].sort((a, b) => a - b);
    const i = strikes.indexOf(atm);
    const n = this.strikesAround();
    const shown = strikes.slice(Math.max(0, i - n), i + n + 1);
    const delta = new Map(this.comparison()?.strikes.map((r) => [r.strike, r]) ?? []);
    return shown.map((strike) => {
      const ce = s.quotes.find((q) => q.strike === strike && q.side === 'CE');
      const pe = s.quotes.find((q) => q.strike === strike && q.side === 'PE');
      const d = delta.get(strike);
      return {
        strike,
        ceOi: ce?.oi ?? 0,
        peOi: pe?.oi ?? 0,
        ceDOi: d?.CE?.dOi ?? null,
        peDOi: d?.PE?.dOi ?? null,
      };
    });
  });

  protected readonly subtitle = computed(() => {
    const l = this.levels();
    const atm = this.atm();
    const parts = [atm !== null ? `ATM ${atm}` : null];
    if (l) {
      parts.push(`support ${l.immediateSupport}`, `resistance ${l.immediateResistance}`);
      const today = l.ranges.find((r) => r.key === 'session');
      if (today) parts.push(`${today.label.toLowerCase()} ${fmt(today.lower)} – ${fmt(today.upper)}`);
      if (l.pcr !== null) parts.push(`PCR ${l.pcr.toFixed(2)}`);
    }
    return parts.filter(Boolean).join(' · ');
  });

  /** Nearest shown strike to a price, so the range can be drawn on the category axis. */
  private nearestShown(price: number): number | null {
    const rows = this.rows();
    if (!rows.length) return null;
    return rows.reduce((best, r) => (Math.abs(r.strike - price) < Math.abs(best - price) ? r.strike : best), rows[0]!.strike);
  }

  protected readonly options = computed<EChartsCoreOption>(() => {
    const c = this.theme.palette();
    const rows = this.rows();
    const l = this.levels();
    const atm = this.atm();
    // Support/resistance labels sit at the top of their lines, ATM's in the middle,
    // so they don't overlap when ATM is next to a wall.
    const marker = (strike: number | null | undefined, name: string, color: string, position = 'end') =>
      strike === null || strike === undefined || !rows.some((r) => r.strike === strike)
        ? null
        : {
            xAxis: String(strike),
            name,
            lineStyle: { color, type: 'dashed', width: 1.5 },
            label: { formatter: name, color, position, backgroundColor: c.tooltipBg, padding: [2, 4], borderRadius: 3 },
          };
    const lines = [
      marker(atm, 'ATM', c.accent, 'middle'),
      marker(l?.immediateSupport, 'Support', c.put),
      marker(l?.immediateResistance, 'Resistance', c.call),
      l && l.support !== l.immediateSupport ? marker(l.support, 'Wider support', c.put) : null,
      l && l.resistance !== l.immediateResistance ? marker(l.resistance, 'Wider resistance', c.call) : null,
    ].filter((x) => x !== null);

    // Shade today's expected range; edges snap to the nearest shown strikes (clamped at the chart ends).
    const range = l?.ranges.find((r) => r.key === 'session') ?? null;
    const lo = range ? this.nearestShown(range.lower) : null;
    const hi = range ? this.nearestShown(range.upper) : null;
    const rangeArea =
      range && lo !== null && hi !== null
        ? {
            silent: true,
            itemStyle: { color: c.accent, opacity: 0.08 },
            label: { show: true, position: 'insideTopLeft', color: c.muted, fontSize: 11, formatter: `${range.label} range ${fmt(range.lower)} – ${fmt(range.upper)}` },
            data: [[{ xAxis: String(lo) }, { xAxis: String(hi) }]],
          }
        : undefined;

    return {
      animation: false,
      textStyle: { color: c.text },
      grid: { left: 56, right: 16, top: 36, bottom: 40 },
      legend: { top: 0, textStyle: { color: c.muted }, itemHeight: 8 },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: c.tooltipBg,
        borderColor: c.grid,
        textStyle: { color: c.text },
        formatter: (params: Array<{ dataIndex: number }>) => {
          const r = rows[params[0]?.dataIndex ?? -1];
          if (!r) return '';
          const d = (v: number | null) => (v === null ? '' : ` (Δ ${compact(v, true)})`);
          return `<b>${r.strike}</b><br/>Call OI ${compact(r.ceOi)}${d(r.ceDOi)}<br/>Put OI ${compact(r.peOi)}${d(r.peDOi)}`;
        },
      },
      xAxis: {
        type: 'category',
        data: rows.map((r) => String(r.strike)),
        axisLine: { lineStyle: { color: c.grid } },
        axisLabel: { color: c.muted, rotate: 45 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: c.grid } },
        axisLabel: { color: c.muted, formatter: (v: number) => compact(v) },
      },
      series: [
        {
          name: 'Call OI',
          type: 'bar',
          data: rows.map((r) => r.ceOi),
          itemStyle: { color: c.call, borderRadius: [2, 2, 0, 0] },
          barGap: '10%',
          markLine: { symbol: 'none', silent: true, data: lines },
          markArea: rangeArea,
        },
        {
          name: 'Put OI',
          type: 'bar',
          data: rows.map((r) => r.peOi),
          itemStyle: { color: c.put, borderRadius: [2, 2, 0, 0] },
        },
      ],
    };
  });
}
