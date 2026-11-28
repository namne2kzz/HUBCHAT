import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map, switchMap } from 'rxjs';
import { ConfigService } from '../core/services/config.service';
import { CreateUploadTicketRequest, DownloadUrlDto, UploadTicketDto } from '../models/file.model';
import { skipErrorToast } from '../core/http/http-context';

/**
 * Talks to the Media service's 2-phase upload (CF-5): reserve a presigned PUT URL, upload the bytes
 * straight to MinIO, then confirm. Download URLs are presigned and short-lived, so they are fetched
 * on demand (see {@link AttachmentUrlService}), never stored.
 */
@Injectable({ providedIn: 'root' })
export class FileService {
  private readonly http   = inject(HttpClient);
  private readonly config = inject(ConfigService);
  private get apiUrl() { return `${this.config.apiBaseUrl}/files`; }

  /**
   * Uploads a file: ticket → PUT to MinIO → complete. Resolves with the Media file id.
   * @param file The file to upload.
   * @param workspaceId Owning workspace (repo) id.
   * @param channelId Channel the file is shared in.
   * @param onProgress Called with 0–100 as the bytes go up, so the card can show a percentage.
   * @returns Observable of the uploaded file id. Unsubscribing aborts an upload in flight.
   */
  upload(
    file: File,
    workspaceId: string,
    channelId: string,
    onProgress?: (percent: number) => void,
  ): Observable<string> {
    const body: CreateUploadTicketRequest = {
      workspaceId,
      channelId,
      fileName:    file.name,
      contentType: file.type || 'application/octet-stream',
      sizeBytes:   file.size,
    };
    return this.http.post<UploadTicketDto>(this.apiUrl, body).pipe(
      switchMap(ticket =>
        this.putWithProgress(ticket.uploadUrl, file, onProgress).pipe(
          switchMap(() => this.http.post<void>(`${this.apiUrl}/${ticket.fileId}/complete`, {})),
          map(() => ticket.fileId),
        )),
    );
  }

  /**
   * PUTs the bytes straight to object storage, reporting progress.
   *
   * XMLHttpRequest rather than fetch or HttpClient: fetch exposes no upload progress at all, and the
   * presigned URL must not carry the app's auth interceptors. Unsubscribing aborts the request, which
   * is what the cancel button on an upload card does.
   */
  private putWithProgress(
    url: string,
    file: File,
    onProgress?: (percent: number) => void,
  ): Observable<void> {
    return new Observable<void>(subscriber => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url, true);
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');

      xhr.upload.onprogress = e => {
        if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) { onProgress?.(100); subscriber.next(); subscriber.complete(); }
        else subscriber.error(new Error(`Upload failed (${xhr.status})`));
      };
      xhr.onerror = () => subscriber.error(new Error('Upload failed'));
      xhr.onabort = () => subscriber.error(new Error('Upload cancelled'));
      xhr.send(file);

      return () => { if (xhr.readyState !== XMLHttpRequest.DONE) xhr.abort(); };
    });
  }

  /**
   * Gets a presigned download URL for a file. Skips the global error toast — callers degrade gracefully
   * (a missing/scanning file just doesn't render).
   * @param fileId Media file id.
   * @returns Observable of the download URL DTO.
   */
  getDownloadUrl(fileId: string): Observable<DownloadUrlDto> {
    return this.http.get<DownloadUrlDto>(`${this.apiUrl}/${fileId}`, { context: skipErrorToast() });
  }
}
