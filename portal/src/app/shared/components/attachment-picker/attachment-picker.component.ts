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
  template: `
    <div>
      <div class="relative rounded-xl border-2 border-dashed transition-colors px-4 py-5 text-center cursor-pointer"
           [class.border-primary-400]="isDragOver"
           [class.bg-primary-50]="isDragOver"
           [class.dark:bg-primary-900\/10]="isDragOver"
           [class.border-slate-200]="!isDragOver"
           [class.dark:border-slate-700]="!isDragOver"
           (dragover)="$event.preventDefault(); isDragOver = true"
           (dragleave)="isDragOver = false"
           (drop)="onDrop($event)"
           (click)="fileInput.click()">
        <input #fileInput type="file" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf" multiple
               class="hidden" (change)="onFilesSelected($event)" />
        <i class="pi pi-cloud-upload text-xl text-slate-400"></i>
        <p class="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
          {{ placeholder }} <span class="text-primary-600 font-semibold">browse</span>
        </p>
        <p class="text-[10px] text-slate-400 mt-0.5">PNG, JPEG, WEBP, GIF or PDF — up to 10MB each</p>
      </div>

      <p *ngIf="uploadError" class="text-xs text-red-500 mt-1.5 flex items-center gap-1">
        <i class="pi pi-exclamation-circle text-[10px]"></i>{{ uploadError }}
      </p>

      <!-- Prominent uploading banner — spinner + indeterminate bar, shown until every file resolves. -->
      <div *ngIf="uploadingCount > 0"
           class="mt-3 rounded-xl border border-primary-200 dark:border-primary-800/60 bg-primary-50 dark:bg-primary-900/20 px-3.5 py-3 flex items-center gap-3">
        <div class="relative w-6 h-6 shrink-0">
          <div class="absolute inset-0 rounded-full border-[2.5px] border-primary-200 dark:border-primary-800"></div>
          <div class="absolute inset-0 rounded-full border-[2.5px] border-primary-600 border-t-transparent animate-spin"></div>
        </div>
        <div class="flex-1 min-w-0">
          <p class="text-xs font-semibold text-primary-700 dark:text-primary-300">
            {{ (uploadingCount === 1 ? 'ATTACHMENTS.UPLOADING_ONE' : 'ATTACHMENTS.UPLOADING_MANY') | translate: { count: uploadingCount } }}
          </p>
          <div class="upload-progress-track mt-1.5">
            <div class="upload-progress-bar"></div>
          </div>
        </div>
      </div>

      <div *ngIf="attachments.length > 0" class="flex flex-wrap gap-2 mt-3">
        <div *ngFor="let a of attachments" class="relative group">
          <a [href]="resolveUrl(a.url)" target="_blank" rel="noopener"
             class="flex items-center gap-2 pl-2 pr-7 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs max-w-[180px]">
            <img *ngIf="a.mimeType.startsWith('image/')" [src]="resolveUrl(a.url)" class="w-6 h-6 rounded object-cover shrink-0" />
            <i *ngIf="!a.mimeType.startsWith('image/')" class="pi pi-file-pdf text-red-400 shrink-0"></i>
            <span class="truncate text-slate-700 dark:text-slate-300">{{ a.filename }}</span>
          </a>
          <button type="button" (click)="remove(a)"
                  class="absolute top-1 right-1 w-4 h-4 rounded-full bg-slate-300 dark:bg-slate-600 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
            <i class="pi pi-times text-[8px]"></i>
          </button>
        </div>
      </div>
    </div>
  `,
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
