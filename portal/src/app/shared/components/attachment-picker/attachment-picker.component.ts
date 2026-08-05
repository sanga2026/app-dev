import { Component, Input, Output, EventEmitter, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { finalize, Subject, takeUntil } from 'rxjs';
import { UploadsService, UploadContext } from '../../services/uploads.service';
import { UploadedAttachment, resolveAttachmentUrl } from '../../models/attachment.model';

/**
 * Drag-drop / click-to-browse image+PDF picker shared by every "attach a
 * document" flow in the app — support tickets, customer KYC proof, loan
 * supporting documents, chat file shares. Uploads immediately on drop (one
 * request per file) and reports back the resolved attachment list via
 * (attachmentsChange), matching the two-way-binding-style pattern used
 * elsewhere in the app for multi-value pickers.
 */
@Component({
  selector: 'app-attachment-picker',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './attachment-picker.component.html',
})
export class AttachmentPickerComponent implements OnDestroy {
  @Input() attachments: UploadedAttachment[] = [];
  @Output() attachmentsChange = new EventEmitter<UploadedAttachment[]>();
  /** Which server-side folder/permission-context this upload belongs to. */
  @Input() context: UploadContext = 'tickets';
  @Input() placeholder = 'Drop a file here, or';

  private uploadsService = inject(UploadsService);
  private cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  isDragOver = false;
  uploadingCount = 0;
  uploadError: string | null = null;
  readonly resolveUrl = resolveAttachmentUrl;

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
    for (const file of files) {
      if (file.size > 10 * 1024 * 1024) {
        this.uploadError = `${file.name} is larger than 10MB.`;
        continue;
      }
      this.uploadingCount++;
      this.cdr.markForCheck();
      this.uploadsService.upload(this.context, file)
        .pipe(takeUntil(this.destroy$), finalize(() => { this.uploadingCount--; this.cdr.markForCheck(); }))
        .subscribe({
          next: (attachment) => {
            this.attachments = [...this.attachments, attachment];
            this.attachmentsChange.emit(this.attachments);
          },
          error: (err) => { this.uploadError = err?.error?.message || `Failed to upload ${file.name}.`; },
        });
    }
  }

  remove(attachment: UploadedAttachment) {
    this.attachments = this.attachments.filter(a => a !== attachment);
    this.attachmentsChange.emit(this.attachments);
  }
}
