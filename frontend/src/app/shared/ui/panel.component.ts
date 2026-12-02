import { Component, input } from '@angular/core';

/** Card frame used by every dashboard panel: title, optional subtitle, actions slot, content. */
@Component({
  selector: 'app-panel',
  host: { class: 'block' },
  template: `
    <section
      class="flex h-full flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <header class="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 class="text-sm font-semibold text-slate-800 dark:text-slate-100">{{ title() }}</h2>
          @if (subtitle()) {
            <p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{{ subtitle() }}</p>
          }
        </div>
        <ng-content select="[panel-actions]" />
      </header>
      <div class="min-h-0 flex-1"><ng-content /></div>
    </section>
  `,
})
export class PanelComponent {
  readonly title = input.required<string>();
  readonly subtitle = input<string>();
}
