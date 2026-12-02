import { DOCUMENT, Injectable, computed, effect, inject, signal } from '@angular/core';

export type Theme = 'dark' | 'light';

const STORAGE_KEY = 'oi-tracker.theme';

/** Colours the charts need, matching the Tailwind palette used in templates. */
export interface ChartPalette {
  text: string;
  muted: string;
  grid: string;
  bullish: string;
  bearish: string;
  call: string;
  put: string;
  accent: string;
  accentSoft: string;
  tooltipBg: string;
}

const PALETTES: Record<Theme, ChartPalette> = {
  dark: {
    text: '#e2e8f0', // slate-200
    muted: '#94a3b8', // slate-400
    grid: '#1e293b', // slate-800
    bullish: '#34d399', // emerald-400
    bearish: '#fb7185', // rose-400
    call: '#f87171', // red-400   (calls: resistance side)
    put: '#4ade80', // green-400 (puts: support side)
    accent: '#38bdf8', // sky-400
    accentSoft: '#a78bfa', // violet-400
    tooltipBg: '#0f172a', // slate-900
  },
  light: {
    text: '#1e293b',
    muted: '#64748b',
    grid: '#e2e8f0',
    bullish: '#059669',
    bearish: '#e11d48',
    call: '#dc2626',
    put: '#16a34a',
    accent: '#0284c7',
    accentSoft: '#7c3aed',
    tooltipBg: '#ffffff',
  },
};

/** Dark by default (usual for trading screens); the choice is remembered in this browser. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  readonly theme = signal<Theme>(readStoredTheme());
  readonly palette = computed(() => PALETTES[this.theme()]);

  constructor() {
    effect(() => {
      const theme = this.theme();
      this.document.documentElement.classList.toggle('dark', theme === 'dark');
      try {
        localStorage.setItem(STORAGE_KEY, theme);
      } catch {
        /* storage unavailable (private mode): theme still works for this visit */
      }
    });
  }

  toggle(): void {
    this.theme.update((t) => (t === 'dark' ? 'light' : 'dark'));
  }
}

function readStoredTheme(): Theme {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}
