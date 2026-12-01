import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, computed, inject,
  input, output, signal, viewChild,
} from '@angular/core';
import { DropdownOption } from '../../models/dropdown.model';

/** Space the list keeps from the viewport edge when it has to flip or shrink. */
const EDGE_GAP = 8;

/**
 * A select whose list the app draws itself.
 *
 * A native `<select>` renders its popup in the OS, which ignores the theme entirely — grey panel,
 * blue text, and it escapes the dialog it belongs to. Nothing in CSS reaches it, so the list has
 * to be ours.
 */
@Component({
  selector: 'app-dropdown',
  standalone: true,
  imports: [],
  templateUrl: './app-dropdown.component.html',
  styleUrl: './app-dropdown.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppDropdownComponent {
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly destroyRef = inject(DestroyRef);

  /** The choices offered. */
  readonly options = input.required<readonly DropdownOption[]>();
  /** Currently selected value. */
  readonly value = input<number | null>(null);
  /** Accessible name, since the trigger shows only the current label. */
  readonly ariaLabel = input<string>('');
  /** Id for a label element to point at, when the caller renders its own label. */
  readonly triggerId = input<string>('');

  /** Emitted with the chosen value. */
  readonly valueChange = output<number | null>();

  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');

  /** Whether the list is showing. */
  protected readonly open = signal(false);
  /** Index the keyboard is on; -1 before any movement. */
  protected readonly activeIndex = signal(-1);
  /**
   * Viewport-space box for the list, recomputed each time it opens. Separate numbers rather
   * than a style object: `[style]` with an object left the element with no inline style at all,
   * so the list shrank to its content width.
   */
  protected readonly pos = signal<{
    left: number; width: number; maxHeight: number; top: number | null; bottom: number | null;
  }>({ left: 0, width: 0, maxHeight: 0, top: null, bottom: null });

  /** The label shown on the trigger. */
  protected readonly selectedLabel = computed(() =>
    this.options().find(o => o.value === this.value())?.label ?? '');

  /** Id of the active option, for `aria-activedescendant`. */
  protected readonly activeId = computed(() => {
    const i = this.activeIndex();
    return i >= 0 ? `${this.listId}-opt-${i}` : null;
  });

  /** Unique per instance so several dropdowns on one screen do not share option ids. */
  protected readonly listId = `dd-${Math.random().toString(36).slice(2, 9)}`;

  /** Opens or closes the list. */
  protected toggle(): void {
    if (this.open()) { this.close(); } else { this.openList(); }
  }

  /** Opens the list, parked on the current selection. */
  private openList(): void {
    const current = this.options().findIndex(o => o.value === this.value());
    this.activeIndex.set(current);

    // Measure the trigger BEFORE the list exists, so the first painted frame is already the
    // right width and place. Previously pos started at width:0/maxHeight:0 and was corrected a
    // frame later, so the list appeared as a ~9px square — open, but far too small to read as
    // open. The height still needs the list itself, so position() refines it below.
    const btn = this.trigger()?.nativeElement;
    if (btn) {
      const r = btn.getBoundingClientRect();
      if (r.width > 0) {
        this.pos.set({
          left: Math.round(r.left),
          width: Math.round(r.width),
          maxHeight: Math.max(120, Math.round(window.innerHeight - r.bottom - EDGE_GAP)),
          top: Math.round(r.bottom + 4),
          bottom: null,
        });
      }
    }

    this.open.set(true);
    // After layout, not just after render: queueMicrotask ran before the browser had sized
    // the list, so it measured an unstyled box and the width came out wrong.
    requestAnimationFrame(() => this.position());
    // Re-measure while open: the trigger moves if the pane scrolls or the window resizes, and
    // a list pinned to a stale rect is worse than no list at all.
    const reposition = () => this.position();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    this.teardown = () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }

  /** Closes the list and puts focus back where it came from. */
  protected close(restoreFocus = true): void {
    if (!this.open()) return;
    this.open.set(false);
    this.activeIndex.set(-1);
    this.teardown?.();
    this.teardown = null;
    if (restoreFocus) this.trigger()?.nativeElement.focus();
  }

  /**
   * Places the list against the trigger in viewport coordinates.
   *
   * `position: fixed` is measured from the viewport, so the list cannot be clipped by the dialog's
   * overflow — unless an ancestor has a `transform`, which makes that ancestor the containing
   * block instead. Nothing between here and the body currently does, and the e2e check measures
   * the list against the viewport rather than trusting that.
   */
  /** Removes the while-open reposition listeners; null when the list is closed. */
  private teardown: (() => void) | null = null;

  private position(): void {
    const btn = this.trigger()?.nativeElement;
    const list = this.host.nativeElement.querySelector('.dd-list') as HTMLElement | null;
    if (!btn || !list) return;

    const r = btn.getBoundingClientRect();
    // A zero-width trigger means layout has not settled — measuring now would pin the list to
    // `width: 0`, which it would then keep, because nothing measures again. Retry next frame.
    if (r.width === 0) { requestAnimationFrame(() => this.position()); return; }

    const below = window.innerHeight - r.bottom - EDGE_GAP;
    const above = r.top - EDGE_GAP;
    const needed = list.offsetHeight;

    // Flip up only when below genuinely cannot hold it and above holds more.
    const flip = needed > below && above > below;
    const maxHeight = Math.max(120, flip ? above : below);

    this.pos.set({
      left: Math.round(r.left),
      width: Math.round(r.width),
      maxHeight: Math.round(maxHeight),
      top: flip ? null : Math.round(r.bottom + 4),
      bottom: flip ? Math.round(window.innerHeight - r.top + 4) : null,
    });
  }

  /** Picks an option. @param opt The option chosen. */
  protected select(opt: DropdownOption): void {
    this.valueChange.emit(opt.value);
    this.close();
  }

  /** Keyboard handling on the trigger. @param e The key event. */
  protected onKeydown(e: KeyboardEvent): void {
    const opts = this.options();
    const last = opts.length - 1;

    if (!this.open()) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.openList();
      }
      return;
    }

    switch (e.key) {
      case 'Escape':    e.preventDefault(); this.close(); break;
      case 'ArrowDown': e.preventDefault(); this.activeIndex.update(i => Math.min(last, i + 1)); break;
      case 'ArrowUp':   e.preventDefault(); this.activeIndex.update(i => Math.max(0, i - 1)); break;
      case 'Home':      e.preventDefault(); this.activeIndex.set(0); break;
      case 'End':       e.preventDefault(); this.activeIndex.set(last); break;
      case 'Tab':       this.close(false); break;
      case 'Enter':
      case ' ': {
        e.preventDefault();
        const opt = opts[this.activeIndex()];
        if (opt) this.select(opt);
        break;
      }
    }
  }

  /** A click anywhere else dismisses the list. @param e The click. */
  @HostListener('document:pointerdown', ['$event'])
  protected onDocumentPointerDown(e: PointerEvent): void {
    if (!this.open()) return;
    if (!this.host.nativeElement.contains(e.target as Node)) this.close(false);
  }

  constructor() {
    // No close-on-scroll here. openList() already re-measures on scroll and resize, and the two
    // behaviours contradicted each other: whichever listener ran first decided, and the closing
    // one usually won. Inserting a fixed element can itself provoke a scroll event — in Edge it
    // reliably did — so the list vanished in the same frame it appeared and read as a dropdown
    // that refused to open.
    this.destroyRef.onDestroy(() => {
      // A dropdown destroyed while open (its dialog closed, say) never runs close().
      this.teardown?.();
    });
  }
}
