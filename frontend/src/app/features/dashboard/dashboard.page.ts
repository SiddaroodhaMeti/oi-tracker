import { Component, inject } from '@angular/core';
import { DashboardStore, REFRESH_MS } from '../../core/state/dashboard.store';
import { ThemeService } from '../../core/theme/theme.service';
import { ChangesTableComponent } from '../changes/changes-table.component';
import { JournalPanelComponent } from '../journal/journal-panel.component';
import { LevelsPanelComponent } from '../levels/levels-panel.component';
import { MomentumCardComponent } from '../momentum/momentum-card.component';
import { MomentumChartComponent } from '../momentum/momentum-chart.component';
import { NiftyChartComponent } from '../nifty-chart/nifty-chart.component';
import { OiByStrikeComponent } from '../oi-chart/oi-by-strike.component';
import { StraddlePanelComponent } from '../straddle/straddle-panel.component';
import { StatusBarComponent } from './status-bar.component';

/** The single page: reads everything from DashboardStore and lays out the panels. */
@Component({
  selector: 'app-dashboard-page',
  imports: [
    StatusBarComponent,
    NiftyChartComponent,
    LevelsPanelComponent,
    MomentumCardComponent,
    MomentumChartComponent,
    ChangesTableComponent,
    StraddlePanelComponent,
    OiByStrikeComponent,
    JournalPanelComponent,
  ],
  templateUrl: './dashboard.page.html',
})
export class DashboardPage {
  protected readonly store = inject(DashboardStore);
  protected readonly theme = inject(ThemeService);
  protected readonly refreshSeconds = REFRESH_MS / 1000;
}
