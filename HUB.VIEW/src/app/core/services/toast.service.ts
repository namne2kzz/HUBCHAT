import { Injectable, signal } from '@angular/core';

/** One toast on screen. `action` is optional; when present it shows as a trailing text button. */
export interface Toast {
  id: number;
  text: string;
  /** Label of the inline action, e.g. "Undo". Absent for a plain message. */
  actionLabel?: string;
  /** Run when the action is clicked. The toast closes either way. */
  action?: () => void;
}

/**
 * Bottom-centre toasts (screen spec page 19): 4s, `role="status"`, one inline action.
 *
 * Used for actions that can be taken back — "Message deleted · Undo" — so the confirm dialog can be
 * skipped on the common path. The caller does the work only if the toast expires without an undo.
 */
@Injectable({ providedIn: 'root' })
export class ToastService {
  /** Toasts currently on screen, oldest first. */
  readonly toasts = signal<Toast[]>([]);

  private nextId = 1;
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();

  /** How long a toast stays up. The spec's undo window is the same 4s. */
  static readonly DurationMs = 4000;

  /**
   * Shows a toast.
   * @param text The message.
   * @param actionLabel Optional inline action label (e.g. "Undo").
   * @param action Optional callback for that action.
   * @returns The toast id, so the caller can dismiss it early.
   */
  show(text: string, actionLabel?: string, action?: () => void): number {
    const id = this.nextId++;
    this.toasts.update(list => [...list, { id, text, actionLabel, action }]);
    this.timers.set(id, setTimeout(() => this.dismiss(id), ToastService.DurationMs));
    return id;
  }

  /**
   * Runs a toast's action and closes it.
   * @param id Toast id.
   */
  runAction(id: number): void {
    this.toasts().find(t => t.id === id)?.action?.();
    this.dismiss(id);
  }

  /**
   * Closes a toast without running its action.
   * @param id Toast id.
   */
  dismiss(id: number): void {
    const timer = this.timers.get(id);
    if (timer !== undefined) { clearTimeout(timer); this.timers.delete(id); }
    this.toasts.update(list => list.filter(t => t.id !== id));
  }
}
