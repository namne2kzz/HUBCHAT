import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { AvatarMenuComponent } from './avatar-menu.component';
import { UserSettingsService } from '../../services/user-settings.service';

/**
 * The menu holds only what is about you right now: identity, status, presence and sign-out.
 * A row that does not fire — or a menu that cannot be closed — strands the user.
 */
describe('AvatarMenuComponent', () => {
  let fixture: ComponentFixture<AvatarMenuComponent>;
  let component: AvatarMenuComponent;
  let settings: UserSettingsService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AvatarMenuComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(AvatarMenuComponent);
    component = fixture.componentInstance;
    settings = TestBed.inject(UserSettingsService);
    fixture.componentRef.setInput('userName', 'Admin User');
    fixture.componentRef.setInput('userEmail', 'admin@dashboard.local');
    fixture.detectChanges();
  });

  /** Reaches the protected handlers the template drives. */
  const inner = () => component as unknown as {
    onEscape(): void;
    onKeydown(e: KeyboardEvent): void;
    pickPresence(s: 'Active' | 'Away' | 'DoNotDisturb'): void;
    goToStatus(): void;
    goToSettings(tab: 'notifications' | 'appearance' | 'time' | 'about'): void;
  };

  const rows = () =>
    Array.from(fixture.nativeElement.querySelectorAll('.am-row')) as HTMLButtonElement[];

  it('closes on Escape', () => {
    let closed = 0;
    component.closed.subscribe(() => closed++);
    inner().onEscape();
    expect(closed).toBe(1);
  });

  it('closes when the backdrop itself is clicked, but not the menu', () => {
    let closed = 0;
    component.closed.subscribe(() => closed++);

    const backdrop = fixture.nativeElement.querySelector('.am-backdrop') as HTMLElement;
    backdrop.click();
    expect(closed).toBe(1);

    (fixture.nativeElement.querySelector('.am-menu') as HTMLElement).click();
    expect(closed).toBe(1);   // a click inside must not dismiss it
  });

  it('moves focus down the rows with ArrowDown, wrapping at the end', () => {
    const all = rows();
    expect(all.length).toBeGreaterThan(1);

    inner().onKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(document.activeElement).toBe(all[0]);

    inner().onKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(document.activeElement).toBe(all[1]);

    // From the last row, down wraps to the first rather than trapping focus.
    all[all.length - 1].focus();
    inner().onKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(document.activeElement).toBe(all[0]);
  });

  it('moves focus up with ArrowUp, wrapping to the last row', () => {
    const all = rows();
    all[0].focus();
    inner().onKeydown(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    expect(document.activeElement).toBe(all[all.length - 1]);
  });

  it('ignores keys that are not arrows, so typing is unaffected', () => {
    const all = rows();
    all[1].focus();
    inner().onKeydown(new KeyboardEvent('keydown', { key: 'a' }));
    expect(document.activeElement).toBe(all[1]);
  });

  it('sets presence through the service when an option is picked', () => {
    const spy = spyOn(settings, 'setStatus');
    inner().pickPresence('Away');
    expect(spy).toHaveBeenCalledWith('Away');
  });

  it('marks exactly one presence option as checked', () => {
    const checked = Array.from(
      fixture.nativeElement.querySelectorAll('.am-presence-opt[aria-checked="true"]'),
    );
    expect(checked.length).toBe(1);
  });

  it('gives every presence option a text label, not just a colour', () => {
    const opts = Array.from(
      fixture.nativeElement.querySelectorAll('.am-presence-opt'),
    ) as HTMLElement[];
    expect(opts.length).toBe(3);
    opts.forEach(o => {
      expect(o.textContent!.trim().length).toBeGreaterThan(0);
      expect(o.getAttribute('aria-label')).toBeTruthy();
    });
  });

  it('asks for the status pane and closes behind itself', () => {
    let asked = 0;
    let closed = 0;
    component.setStatusRequested.subscribe(() => asked++);
    component.closed.subscribe(() => closed++);

    inner().goToStatus();
    expect(asked).toBe(1);
    expect(closed).toBe(1);
  });

  it('keeps the settings groups out of the way of the desktop menu', () => {
    // The rows exist for the mobile "You" tab (spec page 10, note 5), but this menu is a
    // popover beside a rail on desktop, where Settings has its own entry. CSS decides which:
    // the group is display:none until the phone breakpoint.
    const group = fixture.nativeElement.querySelector('.am-settings') as HTMLElement;
    expect(group).withContext('settings group should be in the DOM').not.toBeNull();

    const labels = Array.from(group.querySelectorAll('.am-row-label'), el => el.textContent?.trim());
    expect(labels).toEqual(['Notifications', 'Appearance', 'Time & date', 'About']);
  });

  it('asks for one settings pane by name, and closes behind itself', () => {
    // A row that opened the wrong pane would be worse than no row: the user taps "Appearance"
    // and lands somewhere else, with no clue why.
    const asked: string[] = [];
    let closed = 0;
    component.settingsRequested.subscribe(t => asked.push(t));
    component.closed.subscribe(() => closed++);

    inner().goToSettings('appearance');
    expect(asked).toEqual(['appearance']);
    expect(closed).toBe(1);
  });

  it('shows the name and email it was given', () => {
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Admin User');
    expect(text).toContain('admin@dashboard.local');
  });

  it('reads "No status" when none is set, and the status text when one is', () => {
    // The row is labelled by what it shows, not by what clicking it does: "Set a status" named
    // the action but never answered "what is my status?".
    expect(fixture.nativeElement.textContent).toContain('No status');

    fixture.componentRef.setInput('customStatusText', 'In a meeting');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('In a meeting');
  });
});
