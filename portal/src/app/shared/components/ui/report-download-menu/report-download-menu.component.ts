import { Component, ElementRef, HostListener, Input, OnDestroy, ViewChild, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { downloadFile } from '../../../utils/file-download.util';
import { extractErrorMessage } from '../../../utils/error.util';
import { toExclusiveDateTo } from '../../../utils/format.util';
import { DATE_RANGE_PRESETS, resolveDateRangePreset } from '../../../utils/date-range-presets.util';
import { ButtonComponent } from '../button/button.component';
import { environment } from '../../../../../environments/environment';
import { DocumentType } from '../../../services/document-templates.service';

/** "2026-27", "2025-26", ... — newest first, the current year included. */
function financialYearOptions(count: number): string[] {
  const now = new Date();
  const start = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return Array.from({ length: count }, (_, i) => {
    const y = start - i;
    return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  });
}

type PendingTarget = 'LIST' | 'STATEMENT' | null;

/** What the printed documents are for. accountType decides which ones apply. */
export interface DocumentTarget {
  bankId: string;
  accountId?: string;
  customerId?: string;
  accountType?: string;
}

/**
 * "Download" dropdown used at every tenant level (account/customer/branch/
 * global) that lists transactions — always offers the transaction list as
 * PDF; the account and customer pages also pass `documents` to offer Statement/
 * Passbook PDFs, since those only make sense for a single account.
 *
 * The list and Statement both go through a period-selection step first (FY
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
  imports: [CommonModule, FormsModule, TranslateModule, ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './report-download-menu.component.html',
})
export class ReportDownloadMenuComponent implements OnDestroy {
  private http = inject(HttpClient);
  private elementRef = inject(ElementRef);
  private messageService = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);

  // The dropdown panel renders `position: fixed` (see the .html) and, while
  // open, is physically reparented to `document.body` — needed for two
  // separate reasons, not just one:
  //  1) escapes any ancestor `.card.overflow-hidden` clipping (extremely
  //     common app-wide for table cards), which alone `position: fixed`
  //     would already fix.
  //  2) escapes any ancestor with a lingering CSS `transform` — this app's
  //     `.animate-fade-in-up` entrance animation ends each play on
  //     `transform: translateY(0)` (kept forever via `animation-fill-mode:
  //     both`), and a *non-`none`* transform on an ancestor — even an
  //     identity one — silently makes THAT ancestor the containing block for
  //     `position: fixed` descendants instead of the viewport, which
  //     `position: fixed` alone does nothing to prevent.
  // The panel is never gated behind `*ngIf` (only `[style.display]`) so it's
  // always the same live DOM node — moving it doesn't fight Angular's own
  // structural-view bookkeeping, and it's always moved back to its original
  // slot before close/destroy so `removeChild` never targets a stale parent.
  @ViewChild('triggerBtn') triggerBtn?: ElementRef<HTMLElement>;
  @ViewChild('menuPanel', { static: true }) menuPanel!: ElementRef<HTMLElement>;
  menuTop = 0;
  menuRight = 0;

  /** List of transactions as a PDF table (the old CSV export). */
  @Input({ required: true }) listUrl!: string;
  @Input({ required: true }) filenamePrefix!: string;
  @Input() getParams: () => HttpParams = () => new HttpParams();
  /**
   * Printed documents for one account or one customer, using the form the
   * bank chose in Forms & Reports (or the standard form).
   */
  @Input() documents?: DocumentTarget | null;
  // A passbook only exists for a running deposit/current-type account in
  // real banking (never a Fixed Deposit or a loan).
  @Input() passbookEligible = true;
  /** 'button' = same look and size as the page's other header buttons. */
  @Input() appearance: 'chip' | 'button' = 'chip';

  readonly presets = DATE_RANGE_PRESETS;

  isOpen = false;
  isDownloading = false;
  view: 'MENU' | 'PERIOD' | 'FY' = 'MENU';
  /** Document waiting for a financial year (interest certificates). */
  fyDocument: DocumentType | null = null;
  readonly financialYears = financialYearOptions(3);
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
    const target = event.target as Node;
    const insideHost = this.elementRef.nativeElement.contains(target);
    // The panel lives under document.body while open, so it's no longer a
    // DOM descendant of the host element — must be checked separately.
    const insidePanel = this.menuPanel?.nativeElement.contains(target) ?? false;
    if (this.isOpen && !insideHost && !insidePanel) {
      this.close();
    }
  }

  toggle() {
    if (this.isOpen) {
      this.close();
      return;
    }
    this.isOpen = true;
    this.view = 'MENU';
    if (this.triggerBtn) {
      const rect = this.triggerBtn.nativeElement.getBoundingClientRect();
      this.menuTop = rect.bottom + 6;
      this.menuRight = window.innerWidth - rect.right;
    }
    document.body.appendChild(this.menuPanel.nativeElement);
  }

  private close() {
    this.isOpen = false;
    if (this.menuPanel.nativeElement.parentElement === document.body) {
      this.elementRef.nativeElement.appendChild(this.menuPanel.nativeElement);
    }
    this.cdr.markForCheck();
  }

  ngOnDestroy() {
    // Best-effort: if this component is destroyed while the panel is still
    // parked under document.body (e.g. navigating away mid-open), restore it
    // first so Angular's own view teardown doesn't try to remove it from a
    // parent it no longer actually lives under.
    if (this.menuPanel?.nativeElement.parentElement === document.body) {
      this.elementRef.nativeElement.appendChild(this.menuPanel.nativeElement);
    }
  }

  get isLoan(): boolean { return /LOAN/i.test(this.documents?.accountType ?? ''); }
  get isTermDeposit(): boolean { return /FIXED_DEPOSIT|RECURRING_DEPOSIT/i.test(this.documents?.accountType ?? ''); }
  get forAccount(): boolean { return !!this.documents?.accountId; }
  get forCustomer(): boolean { return !!this.documents?.customerId && !this.documents?.accountId; }

  chooseList() {
    this.pendingTarget = 'LIST';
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

    if (this.pendingTarget === 'LIST') {
      let params = this.getParams().delete('dateFrom').delete('dateTo');
      if (range.dateFrom) params = params.set('dateFrom', range.dateFrom + 'T00:00:00');
      if (range.dateTo) params = params.set('dateTo', toExclusiveDateTo(range.dateTo));
      await this.run(() => downloadFile(this.http, this.listUrl, params, `${this.filenamePrefix}.pdf`));
    } else {
      // Statement: printed with the bank's chosen form; dates are inclusive.
      await this.printDocument(this.isLoan ? 'LOAN_STATEMENT' : 'ACCOUNT_STATEMENT', {
        dateFrom: range.dateFrom ?? undefined,
        dateTo: range.dateTo ?? undefined,
      });
    }
  }

  chooseFinancialYear(doc: DocumentType) {
    this.fyDocument = doc;
    this.view = 'FY';
  }

  async printForYear(fy: string) {
    if (!this.fyDocument) return;
    await this.printDocument(this.fyDocument, { financialYear: fy });
  }

  /** Passbook, FD receipt, balance confirmation, account summary, letter... */
  async printDocument(type: DocumentType, extra: Record<string, string | undefined> = {}) {
    const d = this.documents;
    if (!d) return;
    let params = new HttpParams();
    if (d.accountId) params = params.set('accountId', d.accountId);
    else if (d.customerId) params = params.set('customerId', d.customerId);
    for (const [k, v] of Object.entries(extra)) if (v) params = params.set(k, v);
    const url = `${environment.apiUrl}/banks/${d.bankId}/documents/${type}`;
    await this.run(() => downloadFile(this.http, url, params, `${type.toLowerCase()}-${this.filenamePrefix}.pdf`));
  }

  private async run(action: () => Promise<void>) {
    this.close();
    this.isDownloading = true;
    this.cdr.markForCheck();
    try {
      await action();
    } catch (err) {
      this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.TOAST.DOWNLOAD_FAILED'), detail: extractErrorMessage(err) });
    } finally {
      this.isDownloading = false;
      this.cdr.markForCheck();
    }
  }
}
