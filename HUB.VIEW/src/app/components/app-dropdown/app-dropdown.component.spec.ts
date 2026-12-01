import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AppDropdownComponent } from './app-dropdown.component';
import { DropdownOption } from '../../models/dropdown.model';

/**
 * This replaces a native `<select>`, so it has to carry the keyboard and ARIA behaviour the
 * native control gave for free. A dropdown that cannot be driven from the keyboard locks out
 * anyone not using a mouse.
 */
describe('AppDropdownComponent', () => {
  let fixture: ComponentFixture<AppDropdownComponent>;
  let component: AppDropdownComponent;

  const OPTIONS: DropdownOption[] = [
    { value: null, label: 'No reminder' },
    { value: 0,    label: 'At start time' },
    { value: 15,   label: '15 minutes before' },
    { value: 60,   label: '1 hour before' },
  ];

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [AppDropdownComponent] }).compileComponents();
    fixture = TestBed.createComponent(AppDropdownComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('options', OPTIONS);
    fixture.componentRef.setInput('value', 15);
    fixture.detectChanges();
  });

  /** Reaches the protected state the template drives. */
  const inner = () => component as unknown as {
    open: { (): boolean; set(v: boolean): void };
    activeIndex: { (): number; set(v: number): void };
    toggle(): void;
    close(restoreFocus?: boolean): void;
    onKeydown(e: KeyboardEvent): void;
    selectedLabel(): string;
  };

  const trigger = () => fixture.nativeElement.querySelector('.dd-trigger') as HTMLButtonElement;
  const list = () => fixture.nativeElement.querySelector('.dd-list') as HTMLElement | null;
  const options = () =>
    Array.from(fixture.nativeElement.querySelectorAll('.dd-option')) as HTMLElement[];

  const key = (k: string) => {
    const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    inner().onKeydown(e);
    fixture.detectChanges();
    return e;
  };

  it('shows the selected option label on the trigger', () => {
    expect(inner().selectedLabel()).toBe('15 minutes before');
    expect(trigger().textContent).toContain('15 minutes before');
  });

  it('renders no list until it is opened', () => {
    // Not merely hidden: a closed listbox left in the DOM is still read out by screen readers.
    expect(list()).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('opens on click and marks exactly one option selected', () => {
    inner().toggle();
    fixture.detectChanges();

    expect(list()).not.toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    const selected = options().filter(o => o.getAttribute('aria-selected') === 'true');
    expect(selected.length).toBe(1);
    expect(selected[0].textContent).toContain('15 minutes before');
  });

  it('opens parked on the current selection, not at the top', () => {
    inner().toggle();
    fixture.detectChanges();
    // Arrowing from the top would make the user walk past options they already passed.
    expect(inner().activeIndex()).toBe(2);
  });

  it('moves down and up with the arrow keys', () => {
    inner().toggle(); fixture.detectChanges();
    key('ArrowDown');
    expect(inner().activeIndex()).toBe(3);
    key('ArrowUp');
    expect(inner().activeIndex()).toBe(2);
  });

  it('stops at the ends rather than wrapping', () => {
    inner().toggle(); fixture.detectChanges();
    key('End');
    expect(inner().activeIndex()).toBe(3);
    key('ArrowDown');
    expect(inner().activeIndex()).toBe(3);

    key('Home');
    expect(inner().activeIndex()).toBe(0);
    key('ArrowUp');
    expect(inner().activeIndex()).toBe(0);
  });

  it('emits the active option on Enter and closes', () => {
    const emitted: (number | null)[] = [];
    component.valueChange.subscribe(v => emitted.push(v));

    inner().toggle(); fixture.detectChanges();
    key('ArrowDown');     // 15 → 60
    key('Enter');

    expect(emitted).toEqual([60]);
    expect(inner().open()).toBeFalse();
  });

  it('emits null for an option whose value is null', () => {
    const emitted: (number | null)[] = [];
    component.valueChange.subscribe(v => emitted.push(v));

    inner().toggle(); fixture.detectChanges();
    key('Home');          // "No reminder"
    key('Enter');

    // null is a real choice here, not "nothing picked".
    expect(emitted).toEqual([null]);
  });

  it('emits on click of an option', () => {
    const emitted: (number | null)[] = [];
    component.valueChange.subscribe(v => emitted.push(v));

    inner().toggle(); fixture.detectChanges();
    options()[1].click();
    fixture.detectChanges();

    expect(emitted).toEqual([0]);
    expect(inner().open()).toBeFalse();
  });

  it('closes on Escape without emitting', () => {
    const emitted: (number | null)[] = [];
    component.valueChange.subscribe(v => emitted.push(v));

    inner().toggle(); fixture.detectChanges();
    key('Escape');

    expect(inner().open()).toBeFalse();
    expect(emitted).toEqual([]);
    expect(list()).toBeNull();
  });

  it('opens from the keyboard when closed', () => {
    key('ArrowDown');
    expect(inner().open()).toBeTrue();
  });

  it('closes when a pointer lands outside it', () => {
    inner().toggle(); fixture.detectChanges();

    document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    fixture.detectChanges();

    expect(inner().open()).toBeFalse();
  });

  /**
   * The component used to close on any scroll while also repositioning on it. Whichever listener
   * ran first decided, and inserting a fixed element can itself provoke a scroll — so the list
   * could vanish in the frame it appeared, which reads as a dropdown that will not open.
   */
  it('stays open when something on the page scrolls', () => {
    inner().toggle(); fixture.detectChanges();
    expect(inner().open()).toBeTrue();

    window.dispatchEvent(new Event('scroll'));
    document.dispatchEvent(new Event('scroll', { bubbles: true }));
    fixture.detectChanges();

    expect(inner().open()).toBeTrue();
    expect(list()).not.toBeNull();
  });

  it('stays open when the window resizes', () => {
    inner().toggle(); fixture.detectChanges();

    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();

    // It re-measures instead: a list pinned to a stale rect is the thing to avoid, not an open list.
    expect(inner().open()).toBeTrue();
  });
});
