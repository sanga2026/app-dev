import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpEventType } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map, filter } from 'rxjs/operators';
import { UploadedAttachment } from '../models/attachment.model';

export type UploadContext = 'tickets' | 'customers' | 'loans' | 'chat';

/** Either a progress tick or the finished attachment — one stream per file. */
export type UploadEvent =
  | { kind: 'progress'; percent: number }
  | { kind: 'done'; attachment: UploadedAttachment };

@Injectable({ providedIn: 'root' })
export class UploadsService {
  private http = inject(HttpClient);

  private endpoint(context: UploadContext): string {
    // Tickets predate the generic /uploads/:context endpoint and kept their
    // own dedicated, more strictly permission-gated route (RequirePermissions
    // 'tickets','create' vs the generic endpoint's plain auth-only check) —
    // the backend's /uploads/:context whitelist deliberately never accepted
    // 'tickets', so it has to be routed here instead of falling through.
    return context === 'tickets' ? '/tickets/attachments' : `/uploads/${context}`;
  }

  upload(context: UploadContext, file: File): Observable<UploadedAttachment> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http.post<any>(this.endpoint(context), formData).pipe(map((r) => r.data ?? r));
  }

  /**
   * Same upload, but reporting real byte-level progress rather than just
   * resolving at the end. A scanned KYC document or statement PDF on a branch
   * connection can take long enough that an indeterminate spinner leaves the
   * operator unsure whether anything is happening at all.
   *
   * `total` is absent on some responses (no Content-Length on the request
   * stream), so percent is only emitted when it can actually be computed —
   * the caller falls back to an indeterminate bar until the first real tick.
   */
  uploadWithProgress(context: UploadContext, file: File): Observable<UploadEvent> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http
      .post<any>(this.endpoint(context), formData, { reportProgress: true, observe: 'events' })
      .pipe(
        filter((e) => e.type === HttpEventType.UploadProgress || e.type === HttpEventType.Response),
        map((e): UploadEvent | null => {
          if (e.type === HttpEventType.UploadProgress) {
            if (!e.total) return null;
            return { kind: 'progress', percent: Math.round((e.loaded / e.total) * 100) };
          }
          const body: any = (e as any).body;
          return { kind: 'done', attachment: body?.data ?? body };
        }),
        filter((e): e is UploadEvent => e !== null),
      );
  }
}
