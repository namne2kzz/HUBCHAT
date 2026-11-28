import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { AttachmentDto, AttachmentKind, ChannelAttachmentDto } from '../../models/message.model';
import { DirectoryUser } from '../../models/directory.model';
import { MessageService } from '../../services/message.service';
import { AttachmentViewComponent } from '../attachment-view/attachment-view.component';
import { SharedLink } from '../../utils/link-extract.util';

type FilesTab = 'media' | 'files' | 'links';

/**
 * A channel's shared attachments (CF-5) as Media / Files / Links. Click an item to jump to its
 * message in the timeline.
 *
 * Used inside the Details panel (`embedded`), where it drops its own header and border because the
 * panel already supplies them.
 */
@Component({
  selector: 'app-channel-files-panel',
  standalone: true,
  imports: [DatePipe, AttachmentViewComponent],
  templateUrl: './channel-files-panel.component.html',
  styleUrl: './channel-files-panel.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChannelFilesPanelComponent implements OnInit {
  private readonly messages = inject(MessageService);

  readonly channelId = input.required<string>();
  /** Author id → profile, for "shared by" names (provided by the page). */
  readonly authors = input<Record<string, DirectoryUser>>({});
  /** Links found in the channel's messages, supplied by the parent (they are not stored server-side). */
  readonly links = input<SharedLink[]>([]);
  /** True when rendered inside the Details panel: no header, no border, no close button. */
  readonly embedded = input(false);

  readonly closed       = output<void>();
  /** Emitted with a message id when the user clicks an item, so the page scrolls to it. */
  readonly jumpTo      = output<string>();

  readonly AttachmentKind = AttachmentKind;

  protected readonly tab     = signal<FilesTab>('media');
  protected readonly loading = signal(true);
  private   readonly all     = signal<ChannelAttachmentDto[]>([]);

  /** Media (image/video) attachments. */
  protected readonly media = computed(() =>
    this.all().filter(a => a.kind === AttachmentKind.Image || a.kind === AttachmentKind.Video));
  /** Non-media file attachments. */
  protected readonly docs = computed(() => this.all().filter(a => a.kind === AttachmentKind.File));

  /**
   * Human file size for a row.
   * @param bytes Size in bytes.
   * @returns e.g. "248 KB".
   */
  protected fileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    const kb = bytes / 1024;
    return kb < 1024 ? `${Math.round(kb)} KB` : `${(kb / 1024).toFixed(1)} MB`;
  }

  /**
   * File extension shown as the type on a row.
   * @param name File name.
   * @returns Uppercase extension, or "FILE" when there is none.
   */
  protected fileType(name: string): string {
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(dot + 1).toUpperCase() : 'FILE';
  }

  ngOnInit(): void {
    this.messages.listAttachments(this.channelId()).subscribe({
      next: items => { this.all.set(items); this.loading.set(false); },
      error: () => this.loading.set(false),
    });
  }

  /** Author display name for an id. @param id Author id. @returns The name or a short fallback. */
  protected authorName(id: string): string {
    return this.authors()[id]?.name ?? `User ${id.slice(0, 8)}`;
  }

  /** Adapts a panel row to the AttachmentDto shape the viewer renders. @param a Row. @returns AttachmentDto. */
  protected toAttachment(a: ChannelAttachmentDto): AttachmentDto {
    return { id: a.id, kind: a.kind, url: a.fileId, name: a.name, size: a.size, mime: a.mime, width: a.width, height: a.height };
  }
}
