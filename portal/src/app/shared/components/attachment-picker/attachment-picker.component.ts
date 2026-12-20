import { Component, Input, Output, EventEmitter, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subject, takeUntil } from 'rxjs';
import { UploadsService, UploadContext } from '../../services/uploads.service';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { UploadedAttachment } from '../../models/attachment.model';

/** One in-flight file, so the UI can show which is uploading and how far along. */
interface InFlightUpload {
  name: string;
  percent: number;      // -1 until the first real progress tick
  size: number;
}

/**
 * Drag-drop / click-to-browse image+PDF picker shared by every "attach a
 * document" flow in the app — support tickets, customer KYC proof, loan
 * supporting documents, chat file shares. Uploads immediately on drop (one
 * request per file) and reports back the resolved attachment list via
 * (attachmentsChange), matching the two-way-binding-style pattern used
 * elsewhere in the app for multi-value pickers.
 *
 * Size and type policy comes from the PLATFORM, never from literals here:
 * the cap is GlobalSettingsService.getMaxUploadBytes() (the same
 * MAX_UPLOAD_SIZE_MB the API enforces), and the accepted types come from
 * ACCEPTED_UPLOAD_MIME_TYPES below, which mirrors the API's own
 * ALLOWED_UPLOAD_MIME_TYPES set. This component used to hardcode `10 * 1024 *
 * 1024` and an "up to 10MB" hint, so changing the platform setting silently
 * did nothing on the client — either waving through a file the server then
 * rejected after a full upload, or blocking one it would have accepted.
 */
import { SecureDocOpenDirective, SecureDocSrcDirective } from '../../directives/secure-doc.directive';

import { SecureDocumentService } from '../../services/secure-document.service';
@Component({
  selector: 'app-attachment-picker',
  standalone: true,
  imports: [SecureDocOpenDirective, SecureDocSrcDirective, CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './attachment-picker.component.html',
})
export class AttachmentPickerComponent implements OnDestroy {
  @Input() attachments: UploadedAttachment[] = [];
  @Output() attachmentsChange = new EventEmitter<UploadedAttachment[]>();
  /** Which server-side folder/permission-context this upload belongs to. */
  @Input() context: UploadContext = 'tickets';
  /** The dropzone's heading. A phrase that stands alone — it used to be
   *  a fragment ending in ", or" because the old layout finished it with
   *  an inline "browse" link. Callers should say what to attach. */
  @Input() placeholder = 'Upload a file';
  /** One slim row instead of the large drop area. */
  @Input() compact = false;

  private uploadsService = inject(UploadsService);
  private globalSettings = inject(GlobalSettingsService);
  private translate = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);
  private secureDocs = inject(SecureDocumentService);
  private destroy$ = new Subject<void>();

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  isDragOver = false;
  uploadError: string | null = null;

  /** Mirrors the API's ALLOWED_UPLOAD_MIME_TYPES (uploads.util.ts). */
  readonly acceptAttr = 'image/png,image/jpeg,image/webp,image/gif,application/pdf';
  readonly typeHint = 'PNG, JPEG, WEBP, GIF or PDF';

  inFlight: InFlightUpload[] = [];
  get uploadingCount(): number { return this.inFlight.length; }

  /** Live from Platform Settings, so the hint never contradicts the real cap. */
  get maxSizeLabel(): string { return this.globalSettings.getMaxUploadLabel(); }

  /** Average across everything currently uploading; -1 while indeterminate. */
  get overallPercent(): number {
    const known = this.inFlight.filter((f) => f.percent >= 0);
    if (!known.length) return -1;
    return Math.round(known.reduce((s, f) => s + f.percent, 0) / known.length);
  }

  onDrop(event: DragEvent) {
    event.preventDefault();
    this.isDragOver = false;
    if (event.dataTransfer?.files?.length) this.uploadFiles(Array.from(event.dataTransfer.files));
  }

  onFilesSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.files?.length) this.uploadFiles(Array.from(input.files));
    input.value = '';
  }

  private uploadFiles(files: File[]) {
    this.uploadError = null;
    const maxBytes = this.globalSettings.getMaxUploadBytes();
    const maxLabel = this.globalSettings.getMaxUploadLabel();

    for (const file of files) {
      // Caught before the request so an oversized file never occupies the
      // connection just to be refused — the server enforces the same cap.
      if (file.size > maxBytes) {
        this.uploadError = this.translate.instant('ATTACHMENTS.TOO_LARGE', { name: file.name, max: maxLabel });
        this.cdr.markForCheck();
        continue;
      }

      const entry: InFlightUpload = { name: file.name, percent: -1, size: file.size };
      this.inFlight = [...this.inFlight, entry];
      this.cdr.markForCheck();

      const finish = () => {
        this.inFlight = this.inFlight.filter((f) => f !== entry);
        this.cdr.markForCheck();
      };

      this.uploadsService.uploadWithProgress(this.context, file)
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (ev) => {
            if (ev.kind === 'progress') {
              entry.percent = ev.percent;
              this.cdr.markForCheck();
              return;
            }
            // Not attached to a saved record yet, so the server won't serve
            // it back — preview it from the file still in the browser.
            this.secureDocs.remember(ev.attachment, file);
            this.attachments = [...this.attachments, ev.attachment];
            this.attachmentsChange.emit(this.attachments);
            finish();
          },
          error: (err) => {
            this.uploadError = err?.error?.message
              || this.translate.instant('ATTACHMENTS.UPLOAD_FAILED', { name: file.name });
            finish();
          },
        });
    }
  }

  remove(attachment: UploadedAttachment) {
    this.attachments = this.attachments.filter(a => a !== attachment);
    this.attachmentsChange.emit(this.attachments);
  }
}
