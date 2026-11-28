import {
  ChangeDetectionStrategy, Component, HostListener, computed, effect, inject, signal,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { of, switchMap } from 'rxjs';
import { ImageViewerService } from '../../core/services/image-viewer.service';
import { AttachmentUrlService } from '../../services/attachment-url.service';

/** Zoom bounds. Below 1 the image would float in the backdrop; 4x is past useful on a phone. */
const MIN_SCALE = 1;
const MAX_SCALE = 4;
/** Scale applied by a double-tap, and the point above which a double-tap resets instead. */
const DOUBLE_TAP_SCALE = 2.5;
/** Horizontal travel that counts as a swipe to the next image, when not zoomed in. */
const SWIPE_PX = 60;

/**
 * Full-screen image viewer (screen spec page 18).
 *
 * Replaces opening the image in a new browser tab, which on a phone meant leaving the app and
 * coming back through the browser's own history. Pinch or double-tap to zoom, drag to pan when
 * zoomed, swipe between the images of the same message when not.
 */
@Component({
  selector: 'app-image-viewer',
  standalone: true,
  imports: [],
  templateUrl: './image-viewer.component.html',
  styleUrl: './image-viewer.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ImageViewerComponent {
  private readonly viewer = inject(ImageViewerService);
  private readonly urls   = inject(AttachmentUrlService);

  /** Viewer state, or null when closed. */
  protected readonly state = this.viewer.state;

  /** The image currently shown. */
  protected readonly current = computed(() => {
    const s = this.state();
    return s ? s.images[s.index] : null;
  });

  /** Position in the set, for the "2 / 5" counter. Hidden when a message has one image. */
  protected readonly hasSiblings = computed(() => (this.state()?.images.length ?? 0) > 1);

  /** Presigned URL of the current image; '' while it resolves. Cached by the shared service. */
  protected readonly url = toSignal(
    toObservable(computed(() => this.current()?.url ?? '')).pipe(
      switchMap(id => (id ? this.urls.get(id) : of('')))),
    { initialValue: '' },
  );

  /** Current zoom factor; 1 means fit-to-screen. */
  protected readonly scale = signal(1);
  /** Pan offset in CSS pixels, only meaningful while zoomed. */
  protected readonly offset = signal({ x: 0, y: 0 });

  protected readonly transform = computed(() => {
    const { x, y } = this.offset();
    return `translate(${x}px, ${y}px) scale(${this.scale()})`;
  });

  /** Live pointers, keyed by pointerId — two of them means a pinch. */
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pinchStartDistance = 0;
  private pinchStartScale = 1;
  private dragStart: { x: number; y: number; ox: number; oy: number } | null = null;
  private lastTapMs = 0;

  constructor() {
    // Every new image starts unzoomed; carrying the previous zoom over is disorienting.
    effect(() => { this.current(); this.resetZoom(); });
  }

  /** Esc closes, arrows page between images. */
  @HostListener('document:keydown', ['$event'])
  protected onKeydown(e: KeyboardEvent): void {
    if (!this.state()) return;
    if (e.key === 'Escape')     { e.preventDefault(); this.close(); }
    if (e.key === 'ArrowRight') { e.preventDefault(); this.viewer.step(1); }
    if (e.key === 'ArrowLeft')  { e.preventDefault(); this.viewer.step(-1); }
  }

  /** Closes the viewer. */
  protected close(): void { this.viewer.close(); }

  /**
   * Closes when the backdrop itself is clicked, not the image on top of it.
   * @param e The click.
   */
  protected onBackdrop(e: MouseEvent): void {
    if ((e.target as HTMLElement).dataset['backdrop'] !== undefined) this.close();
  }

  /** Steps to the previous image. */
  protected prev(): void { this.viewer.step(-1); }
  /** Steps to the next image. */
  protected next(): void { this.viewer.step(1); }

  /** Opens the original in a new tab, which is also how it gets downloaded. */
  protected openOriginal(): void {
    const url = this.url();
    if (url) window.open(url, '_blank', 'noopener');
  }

  /**
   * Desktop zoom. Touch devices pinch instead, and never emit wheel events here.
   * @param e The wheel event.
   */
  protected onWheel(e: WheelEvent): void {
    e.preventDefault();
    this.zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15);
  }

  /**
   * Starts a drag, a pinch, or a double-tap.
   * @param e The pointer that went down.
   */
  protected onPointerDown(e: PointerEvent): void {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.pointers.size === 2) {
      this.pinchStartDistance = this.pointerDistance();
      this.pinchStartScale = this.scale();
      this.dragStart = null;
      return;
    }

    const now = Date.now();
    if (now - this.lastTapMs < 300) { this.toggleZoom(); this.lastTapMs = 0; return; }
    this.lastTapMs = now;

    const { x, y } = this.offset();
    this.dragStart = { x: e.clientX, y: e.clientY, ox: x, oy: y };
  }

  /**
   * Pinches, pans, or tracks a swipe.
   * @param e The moving pointer.
   */
  protected onPointerMove(e: PointerEvent): void {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.pointers.size === 2 && this.pinchStartDistance > 0) {
      const ratio = this.pointerDistance() / this.pinchStartDistance;
      this.setScale(this.pinchStartScale * ratio);
      return;
    }

    // Panning only applies when there is something to pan; otherwise the drag is a swipe,
    // measured on release.
    if (this.dragStart && this.scale() > 1) {
      this.offset.set({
        x: this.dragStart.ox + (e.clientX - this.dragStart.x),
        y: this.dragStart.oy + (e.clientY - this.dragStart.y),
      });
    }
  }

  /**
   * Ends a gesture, turning an unzoomed horizontal drag into a page turn.
   * @param e The pointer that lifted.
   */
  protected onPointerUp(e: PointerEvent): void {
    const start = this.dragStart;
    const travel = start ? e.clientX - start.x : 0;

    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinchStartDistance = 0;
    this.dragStart = null;

    if (start && this.scale() === 1 && Math.abs(travel) > SWIPE_PX) {
      this.viewer.step(travel < 0 ? 1 : -1);
    }
  }

  /** Switches between fit-to-screen and a fixed zoom, the way a double-tap is expected to. */
  private toggleZoom(): void {
    if (this.scale() > 1) { this.resetZoom(); return; }
    this.scale.set(DOUBLE_TAP_SCALE);
  }

  private zoomBy(factor: number): void { this.setScale(this.scale() * factor); }

  private setScale(next: number): void {
    const clamped = Math.min(MAX_SCALE, Math.max(MIN_SCALE, next));
    this.scale.set(clamped);
    // Back at fit-to-screen there is nothing to pan, so a leftover offset would strand the image.
    if (clamped === 1) this.offset.set({ x: 0, y: 0 });
  }

  private resetZoom(): void {
    this.scale.set(1);
    this.offset.set({ x: 0, y: 0 });
  }

  private pointerDistance(): number {
    const [a, b] = [...this.pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
}
