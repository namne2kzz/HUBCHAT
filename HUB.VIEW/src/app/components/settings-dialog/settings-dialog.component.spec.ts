import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { SettingsDialogComponent } from './settings-dialog.component';

/**
 * Covers the settings dialog that holds everything the sidebar no longer shows:
 * it closes on Escape and renders the notification / appearance / about groups.
 */
describe('SettingsDialogComponent', () => {
  let fixture: ComponentFixture<SettingsDialogComponent>;
  let component: SettingsDialogComponent;

  beforeEach(() => {
    // UserSettingsService reaches RealtimeService -> AuthService -> HttpClient.
    TestBed.configureTestingModule({
      imports: [SettingsDialogComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(SettingsDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('closes on Escape', () => {
    // Real keydown, not a call to the handler: the point is the @HostListener binding.
    let closed = 0;
    component.close.subscribe(() => closed++);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();

    expect(closed).toBe(1);
  });

  it('closes when the backdrop is clicked', () => {
    let closed = 0;
    component.close.subscribe(() => closed++);

    (fixture.nativeElement.querySelector('.sd-backdrop') as HTMLElement).click();
    fixture.detectChanges();

    expect(closed).toBe(1);
  });

  it('shows the settings moved out of the sidebar', () => {
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Quiet hours');
    expect(text).toContain('Pause notifications');
    expect(text).toContain('Theme');
    expect(text).toContain('Connection');
  });

  it('offers light and dark as two buttons, with the active one marked', () => {
    // Sun/moon pair, not a "Dark theme" switch: both choices are visible at once.
    // Array.from, not spread: this tsconfig does not have downlevelIteration for NodeList.
    const opts = Array.from(fixture.nativeElement.querySelectorAll('.theme-opt')) as HTMLButtonElement[];
    expect(opts.length).toBe(2);

    const selected = () => opts.filter(o => o.classList.contains('is-selected')).length;
    expect(selected()).toBe(1);

    const other = opts.find(o => !o.classList.contains('is-selected'))!;
    other.click();
    fixture.detectChanges();

    expect(other.classList).toContain('is-selected');
    expect(selected()).toBe(1);
  });
});
