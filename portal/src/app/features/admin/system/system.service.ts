import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpEvent } from '@angular/common/http';
import { Observable } from 'rxjs';
import { LicenceState } from '../../../core/services/deployment.service';

export interface LicenceStatus {
  state: LicenceState;
  canSave: boolean;
  licence: {
    licenceId: string; licensee: string; bankId: string | null; maxBranches: number;
    validFrom: string; validUntil: string; issuedAt: string; notes: string | null;
  } | null;
  saveUntil: string | null;
  daysLeft: number | null;
  trialEndsOn: string | null;
  activeBranches: number;
  installedAt: string | null;
}

export interface UpdatePackage { file: string; version: string; sha256: string; size: number; newer: boolean; verifiedAt: string }
export interface UpdaterJob {
  state: 'IDLE' | 'RUNNING' | 'DONE' | 'FAILED';
  type?: 'update' | 'backup' | string; version?: string; step?: string; message?: string;
  startedAt?: string; finishedAt?: string; log?: string;
}
export interface UpdatesOverview {
  mode: 'cloud' | 'on-premise';
  currentVersion: string;
  feedConfigured: boolean;
  lastCheck: { at: string; ok: boolean; latest?: string | null; newer?: boolean; notes?: string | null; publishedAt?: string | null; error?: string } | null;
  ready: UpdatePackage[];
  updaterJob: UpdaterJob;
  updaterSeenAt: string | null;
  pendingRequest: boolean;
}

export interface BackupFile { name: string; kind: 'db' | 'uploads'; takenAt: string; size: number }
export interface BackupsOverview {
  folderFound: boolean;
  lastSuccess: string | null;
  latest: BackupFile | null;
  files: BackupFile[];
  disk: { at: string; result: 'OK' | 'NO_DISK' | 'FAILED' | string; detail: string | null } | null;
  cloud: { configured: boolean; last: { at: string; ok: boolean; file?: string; error?: string } | null };
  messages: Record<string, number>;
}

/** System page calls (api modules/deployment). Bank admin on office servers. */
@Injectable({ providedIn: 'root' })
export class SystemService {
  private http = inject(HttpClient);

  licence(): Observable<LicenceStatus> { return this.http.get<LicenceStatus>('/deployment/licence'); }
  installLicence(text: string): Observable<LicenceStatus> { return this.http.post<LicenceStatus>('/deployment/licence', { text }); }

  updates(): Observable<UpdatesOverview> { return this.http.get<UpdatesOverview>('/deployment/updates'); }
  check(): Observable<any> { return this.http.post('/deployment/updates/check', {}); }
  download(): Observable<UpdatePackage> { return this.http.post<UpdatePackage>('/deployment/updates/download', {}); }
  upload(pkg: File, sig: File): Observable<HttpEvent<UpdatePackage>> {
    const fd = new FormData();
    fd.append('package', pkg, pkg.name);
    fd.append('signature', sig, sig.name);
    return this.http.post<UpdatePackage>('/deployment/updates/upload', fd, { reportProgress: true, observe: 'events' });
  }
  install(file: string): Observable<any> { return this.http.post('/deployment/updates/install', { file }); }

  backups(): Observable<BackupsOverview> { return this.http.get<BackupsOverview>('/deployment/backups'); }
  runBackup(): Observable<any> { return this.http.post('/deployment/backups/run', {}); }
  retryMessages(): Observable<{ sent: number; failed: number; gaveUp: number }> {
    return this.http.post<{ sent: number; failed: number; gaveUp: number }>('/deployment/messages/retry', {});
  }

  supportFile(): Observable<Blob> { return this.http.get('/deployment/support-file', { responseType: 'blob' }); }
}
