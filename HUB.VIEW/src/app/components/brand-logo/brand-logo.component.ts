import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * The Epoch Team mark: the open Epoch ring with this product's "hand" — two dots, a
 * conversation in progress.
 *
 * Inline SVG rather than an image file, so the ring can follow light/dark from the theme
 * while the hand keeps the product's own teal on either surface.
 */
@Component({
  selector: 'app-brand-logo',
  standalone: true,
  templateUrl: './brand-logo.component.html',
  styleUrl: './brand-logo.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BrandLogoComponent {
  /** Rendered width and height in pixels. */
  readonly size = input(28);

  /**
   * Set on surfaces that are not the themed page background — a coloured rail, for
   * instance — where the ring cannot simply follow `--text-primary`.
   */
  readonly onDark = input(false);
}
