import { Injectable, signal } from '@angular/core';
import { AttachmentDto } from '../../models/message.model';

/** What the viewer is showing: the images of one message, and which of them is on screen. */
export interface ImageViewerState {
  images: AttachmentDto[];
  index: number;
  /** The thumbnail that opened it, so focus can go back where it came from. */
  opener: HTMLElement | null;
}

/**
 * Holds the full-screen image viewer's state (screen spec page 18, "xem ảnh toàn màn").
 *
 * A service rather than a component input because the thumbnail that opens the viewer sits deep
 * inside the message list, while the viewer itself has to cover the whole app — the same split
 * the toast host already uses.
 */
@Injectable({ providedIn: 'root' })
export class ImageViewerService {
  /** Null when closed. */
  readonly state = signal<ImageViewerState | null>(null);

  /**
   * Opens the viewer on one image.
   * @param images Every image in the same message, so the viewer can page between them.
   * @param index Which one was tapped.
   * @param opener The thumbnail element, to restore focus on close.
   */
  open(images: AttachmentDto[], index: number, opener: HTMLElement | null = null): void {
    if (!images.length) return;
    this.state.set({ images, index: Math.max(0, Math.min(index, images.length - 1)), opener });
  }

  /** Closes the viewer and returns focus to whatever opened it. */
  close(): void {
    const opener = this.state()?.opener;
    this.state.set(null);
    opener?.focus();
  }

  /**
   * Moves to another image, stopping at either end rather than wrapping.
   * @param delta -1 for previous, 1 for next.
   */
  step(delta: number): void {
    this.state.update(s => {
      if (!s) return s;
      const next = s.index + delta;
      return next < 0 || next >= s.images.length ? s : { ...s, index: next };
    });
  }
}
