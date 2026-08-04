import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { UploadedAttachment } from '../models/attachment.model';

export type UploadContext = 'tickets' | 'customers' | 'loans' | 'chat';

@Injectable({ providedIn: 'root' })
export class UploadsService {
  private http = inject(HttpClient);

  upload(context: UploadContext, file: File): Observable<UploadedAttachment> {
    const formData = new FormData();
    formData.append('file', file);
    // Tickets predate the generic /uploads/:context endpoint and kept their
    // own dedicated, more strictly permission-gated route (RequirePermissions
    // 'tickets','create' vs the generic endpoint's plain auth-only check) —
    // the backend's /uploads/:context whitelist deliberately never accepted
    // 'tickets', so it has to be routed here instead of falling through.
    const url = context === 'tickets' ? '/tickets/attachments' : `/uploads/${context}`;
    return this.http.post<any>(url, formData).pipe(map(r => r.data ?? r));
  }
}
