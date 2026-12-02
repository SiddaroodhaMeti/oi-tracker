import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { DashboardStore } from './core/state/dashboard.store';
import { DashboardPage } from './features/dashboard/dashboard.page';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  it('creates the app and applies the dark theme by default', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    expect(fixture.componentInstance).toBeTruthy();
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('shows a clear message when the API is not running', async () => {
    const fixture = TestBed.createComponent(DashboardPage);
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(DashboardStore);
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 10)); // first refresh runs on a 0 ms timer

    // The first refresh fires five requests; fail one as if the API were down.
    const requests = http.match(() => true);
    expect(requests.length).toBe(5);
    const req = requests[0]!;
    req.error(new ProgressEvent('error'), { status: 0 });
    await fixture.whenStable();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('npm run api');
  });
});
