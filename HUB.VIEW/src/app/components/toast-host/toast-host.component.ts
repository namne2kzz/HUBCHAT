import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ToastService } from '../../core/services/toast.service';

/**
 * Renders the app's toasts at the bottom centre. Mounted once in the shell; everything else talks
 * to {@link ToastService} instead of rendering its own.
 */
@Component({
  selector: 'app-toast-host',
  standalone: true,
  imports: [],
  templateUrl: './toast-host.component.html',
  styleUrl: './toast-host.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToastHostComponent {
  private readonly toastSvc = inject(ToastService);

  /** Toasts currently on screen. */
  protected readonly toasts = this.toastSvc.toasts;

  /** Runs a toast's inline action (e.g. Undo). @param id Toast id. */
  protected act(id: number): void { this.toastSvc.runAction(id); }
}
