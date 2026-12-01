import { ComponentFixture, TestBed } from '@angular/core/testing';
import { UserAvatarComponent } from './user-avatar.component';

/**
 * The fallback chain is the whole point of this component: picture, then colour plus initial,
 * and a dead URL must not leave an empty box.
 */
describe('UserAvatarComponent', () => {
  let fixture: ComponentFixture<UserAvatarComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [UserAvatarComponent] }).compileComponents();
    fixture = TestBed.createComponent(UserAvatarComponent);
  });

  const host = (): HTMLElement => fixture.nativeElement as HTMLElement;

  const mount = (name: string, avatarUrl: string | null, avatarClass = 'bg-teal-600'): void => {
    fixture.componentRef.setInput('name', name);
    fixture.componentRef.setInput('avatarUrl', avatarUrl);
    fixture.componentRef.setInput('avatarClass', avatarClass);
    fixture.detectChanges();
  };

  it('shows the uploaded picture when there is one', () => {
    mount('Dev User', 'https://files/avatar.png');

    const img = host().querySelector('img');
    expect(img?.getAttribute('src')).toBe('https://files/avatar.png');
    expect(host().querySelector('.ua-initial')).toBeNull();
  });

  it('falls back to the initial on the chosen colour when there is no picture', () => {
    mount('Dev User', null);

    const initial = host().querySelector('.ua-initial');
    expect(initial?.textContent?.trim()).toBe('D');
    // The colour the person picked in DASHBOARD, not a colour invented here.
    expect(initial?.classList).toContain('bg-teal-600');
  });

  it('treats an empty url as no picture', () => {
    mount('Dev User', '');

    expect(host().querySelector('img')).toBeNull();
    expect(host().querySelector('.ua-initial')?.textContent?.trim()).toBe('D');
  });

  it('falls back when the picture fails to load', () => {
    mount('Dev User', 'https://files/gone.png');
    host().querySelector('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    // A deleted file in storage must not leave a blank circle.
    expect(host().querySelector('img')).toBeNull();
    expect(host().querySelector('.ua-initial')?.textContent?.trim()).toBe('D');
  });

  it('uppercases the initial whatever the name case', () => {
    mount('  dev user', null);
    expect(host().querySelector('.ua-initial')?.textContent?.trim()).toBe('D');
  });

  it('renders nothing readable rather than crashing on an empty name', () => {
    mount('', null);
    expect(host().querySelector('.ua-initial')?.textContent?.trim()).toBe('');
  });
});
