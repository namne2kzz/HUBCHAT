import { ComponentFixture, TestBed } from '@angular/core/testing';
import { IncomingCallDialogComponent } from './incoming-call-dialog.component';

/**
 * The prompt is the only thing standing between a ringing call and a missed one, so what is
 * pinned here is that both answers reach the caller and that neither fires on its own.
 */
describe('IncomingCallDialogComponent', () => {
  let fixture: ComponentFixture<IncomingCallDialogComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [IncomingCallDialogComponent] }).compileComponents();
    fixture = TestBed.createComponent(IncomingCallDialogComponent);
    fixture.componentRef.setInput('title', 'Dev User');
    fixture.detectChanges();
  });

  it('shows who is calling', () => {
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Dev User');
    expect(text).toContain('Incoming call');
  });

  it('takes the initial from the name', () => {
    const avatar = (fixture.nativeElement as HTMLElement).querySelector('.ic-avatar');
    expect(avatar?.textContent?.trim()).toBe('D');
  });

  it('shows the caller’s picture when they have one', () => {
    // This used to print an initial and had no way to accept a picture at all, so a caller
    // with an avatar still rang as a coloured letter.
    fixture.componentRef.setInput('avatarUrl', 'https://example.test/dev.png');
    fixture.detectChanges();

    const img = (fixture.nativeElement as HTMLElement).querySelector<HTMLImageElement>('.ic-avatar img');
    expect(img).not.toBeNull();
    expect(img!.getAttribute('src')).toBe('https://example.test/dev.png');
  });

  it('emits accepted when the green button is pressed', () => {
    let accepted = 0;
    fixture.componentInstance.accepted.subscribe(() => accepted++);

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('.ic-round--accept')!.click();

    expect(accepted).toBe(1);
  });

  it('emits declined when the red button is pressed', () => {
    let declined = 0;
    fixture.componentInstance.declined.subscribe(() => declined++);

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('.ic-round--decline')!.click();

    expect(declined).toBe(1);
  });

  it('does nothing until a button is pressed', () => {
    let touched = 0;
    fixture.componentInstance.accepted.subscribe(() => touched++);
    fixture.componentInstance.declined.subscribe(() => touched++);

    fixture.detectChanges();

    // A dialog that answers itself would connect a call nobody agreed to.
    expect(touched).toBe(0);
  });

  it('keeps accept and decline apart in the accessibility tree', () => {
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.ic-round--accept')?.getAttribute('aria-label')).toBe('Accept call');
    expect(host.querySelector('.ic-round--decline')?.getAttribute('aria-label')).toBe('Decline call');
  });
});
