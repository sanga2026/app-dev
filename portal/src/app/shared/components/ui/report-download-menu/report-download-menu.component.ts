import { Component, ElementRef, HostListener, Input, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { downloadFile } from '../../../utils/file-download.util';
import { extractErrorMessage } from '../../../utils/error.util';
import { toExclusiveDateTo } from '../../../utils/format.util';
import { DATE_RANGE_PRESETS, resolveDateRangePreset } from '../../../utils/date-range-presets.util';

type PendingTarget = 'CSV' | 'STATEMENT' | null;

/**
 * "Download" dropdown used at every tenant level (account/customer/branch/
 * global) that lists transactions — always offers the CSV export; the
 * account-level page additionally passes `pdfUrl` to offer Statement/
 * Passbook PDFs, since those only make sense for a single account.
 *
 * CSV and Statement both go through a period-selection step first (FY
 * presets + custom range — matches how SBI/HDFC's own "Download Statement"
 * screens work), which takes priority over whatever ad-hoc date filter the
 * host page's own list view might have applied. Passbook skips this step
 * entirely and downloads immediately — a passbook is a continuous ledger
 * from account opening, not a period-bound document (see the backend's
 * PASSBOOK_ELIGIBLE_ACCOUNT_TYPES/report.util.ts for the full rationale).
 *
 * `getParams` is called fresh at click time so the export still reflects
 * whatever NON-date filters (search/type/bankId/branchId) the host page
 * currently has applied, without this component needing to know their shape.
 */
@Component({
  selector: 'app-report-download-menu',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './report-download-menu.component.html',
})
export class ReportDownloadMenuComponent {
  private http = inject(HttpClient);
  private elementRef = inject(ElementRef);
  private messageService = inject(MessageService);
  private cdr = inject(ChangeDetectorRef);

  @Input({ required: true }) csvUrl!: string;
  @Input({ required: true }) filenamePrefix!: string;
  @Input() getParams: () => HttpParams = () => new HttpParams();
  @Input() pdfUrl?: string;
  // A passbook only exists for a running deposit/current-type account in
  // real banking (never a Fixed Deposit or a loan, which get a Statement
  // instead) — hides the option rather than letting the backend's own guard
  // be the only thing that stops a nonsensical request.
  @Input() passbookEligible = true;

  readonly presets = DATE_RANGE_PRESETS;

  isOpen = false;
  isDownloading = false;
  view: 'MENU' | 'PERIOD' = 'MENU';
  pendingTarget: PendingTarget = null;
  selectedPreset = 'CURRENT_FY';
  // Once a preset is picked, the full option list collapses down to just the
  // chosen one (+ a "Change" link back to the list) and the Download button —
  // showing every option AND the custom-range date inputs at once made the
  // panel tall enough to push Download off the bottom of the screen.
  periodChosen = false;
  customFrom: string | null = null;
  customTo: string | null = null;

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    if (this.isOpen && !this.elementRef.nativeElement.contains(event.target)) {
      this.isOpen = false;
      this.cdr.markForCheck();
    }
  }

  toggle() {
    this.isOpen = !this.isOpen;
    this.view = 'MENU';
  }

  chooseCsv() {
    this.pendingTarget = 'CSV';
    this.selectedPreset = 'CURRENT_FY';
    this.periodChosen = false;
    this.customFrom = null;
    this.customTo = null;
    this.view = 'PERIOD';
  }

  chooseStatement() {
    this.pendingTarget = 'STATEMENT';
    this.selectedPreset = 'CURRENT_FY';
    this.periodChosen = false;
    this.customFrom = null;
    this.customTo = null;
    this.view = 'PERIOD';
  }

  backToMenu() {
    this.view = 'MENU';
  }

  selectPreset(key: string) {
    this.selectedPreset = key;
    this.periodChosen = true;
  }

  changeSelection() {
    this.periodChosen = false;
  }

  get selectedPresetLabel(): string {
    return this.presets.find((p) => p.key === this.selectedPreset)?.label ?? '';
  }

  get canConfirm(): boolean {
    return this.selectedPreset !== 'CUSTOM' || !!(this.customFrom && this.customTo);
  }

  async confirmPeriodDownload() {
    if (!this.pendingTarget || !this.canConfirm) return;
    const range = this.selectedPreset === 'CUSTOM'
      ? { dateFrom: this.customFrom, dateTo: this.customTo }
      : resolveDateRangePreset(this.selectedPreset);

    let params = this.getParams().delete('dateFrom').delete('dateTo');
    if (range.dateFrom) params = params.set('dateFrom', range.dateFrom + 'T00:00:00');
    if (range.dateTo) params = params.set('dateTo', toExclusiveDateTo(range.dateTo));

    if (this.pendingTarget === 'CSV') {
      await this.run(() => downloadFile(this.http, this.csvUrl, params, `${this.filenamePrefix}.csv`));
    } else {
      params = params.set('type', 'STATEMENT');
      await this.run(() => downloadFile(this.http, this.pdfUrl!, params, `statement-${this.filenamePrefix}.pdf`));
    }
  }

  async downloadPassbook() {
    if (!this.pdfUrl) return;
    const params = this.getParams().set('type', 'PASSBOOK');
    await this.run(() => downloadFile(this.http, this.pdfUrl!, params, `passbook-${this.filenamePrefix}.pdf`));
  }

  private async run(action: () => Promise<void>) {
    this.isOpen = false;
    this.isDownloading = true;
    this.cdr.markForCheck();
    try {
      await action();
    } catch (err) {
      this.messageService.add({ severity: 'error', summary: 'Download failed', detail: extractErrorMessage(err) });
    } finally {
      this.isDownloading = false;
      this.cdr.markForCheck();
    }
  }
}
