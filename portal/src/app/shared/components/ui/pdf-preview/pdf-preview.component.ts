import { ChangeDetectionStrategy, Component, ElementRef, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { ModalShellComponent } from '../modal-shell/modal-shell.component';
import { ButtonComponent } from '../button/button.component';
import { PdfPreviewService } from '../../../services/pdf-preview.service';

/** The app-wide PDF preview window (mounted once in the main layout). */
@Component({
  selector: 'app-pdf-preview',
  standalone: true,
  imports: [CommonModule, TranslateModule, ModalShellComponent, ButtonComponent],
  templateUrl: './pdf-preview.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PdfPreviewComponent {
  readonly preview = inject(PdfPreviewService);
  @ViewChild('frame') frame?: ElementRef<HTMLIFrameElement>;

  onVisible(v: boolean) { if (!v) this.preview.close(); }

  print() {
    const w = this.frame?.nativeElement.contentWindow;
    try { w?.focus(); w?.print(); } catch { this.preview.save(); }
  }
}
