import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, HostListener, inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { WorkingDateService } from '../../../core/services/working-date.service';

/**
 * The header chip that shows which date this sign-in is working on, and —
 * for branch staff whose role allows it — lets them switch to a past date
 * or back to today. Click to open (never hover: see the hover-popover dead
 * zone gotcha). The date picker's min/max come from the API, which enforces
 * the same limits again on save.
 */
@Component({
  selector: 'app-working-date-switch',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './working-date-switch.component.html',
})
export class WorkingDateSwitchComponent {
  readonly wd = inject(WorkingDateService);
  private router = inject(Router);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);
  private host = inject(ElementRef<HTMLElement>);

  isOpen = false;
  isSaving = false;
  picked = '';
  error = '';

  @HostListener('document:click', ['$event'])
  onDocumentClick(e: MouseEvent) {
    if (this.isOpen && !this.host.nativeElement.contains(e.target as Node)) {
      this.isOpen = false;
      this.cdr.markForCheck();
    }
  }

  toggle() {
    this.isOpen = !this.isOpen;
    if (this.isOpen) {
      const s = this.wd.state();
      this.picked = s?.workingDate ?? s?.today ?? '';
      this.error = '';
    }
    this.cdr.markForCheck();
  }

  get floorHintKey(): string {
    switch (this.wd.state()?.minReason) {
      case 'BOOKS_CLOSED': return 'WORKING_DATE.FLOOR_BOOKS_CLOSED';
      case 'BOOKS_OPENED': return 'WORKING_DATE.FLOOR_BOOKS_OPENED';
      default: return 'WORKING_DATE.FLOOR_PREVIOUS_YEAR';
    }
  }

  /** Client-side mirror of the API rules, so an obviously wrong pick never round-trips. */
  get pickedProblem(): string {
    const s = this.wd.state();
    if (!s || !this.picked) return '';
    if (this.picked > s.maxDate) return 'WORKING_DATE.NO_FUTURE';
    if (this.picked < s.minDate) return this.floorHintKey;
    return '';
  }

  apply() {
    const s = this.wd.state();
    if (!s || !this.picked || this.pickedProblem) return;
    this.save(this.picked === s.today ? null : this.picked);
  }

  backToToday() {
    this.save(null);
  }

  private save(date: string | null) {
    if (this.isSaving) return;
    if ((date ?? null) === (this.wd.workingDate() ?? null)) {
      this.isOpen = false;
      this.cdr.markForCheck();
      return;
    }
    this.isSaving = true;
    this.error = '';
    this.cdr.markForCheck();
    this.wd.set(date).subscribe({
      next: () => {
        this.isSaving = false;
        this.isOpen = false;
        this.msg.add({
          severity: date ? 'warn' : 'success',
          summary: this.translate.instant(date ? 'WORKING_DATE.SWITCHED_TITLE' : 'WORKING_DATE.RESET_TITLE'),
          detail: date
            ? this.translate.instant('WORKING_DATE.SWITCHED_DETAIL', { date: this.display(date) })
            : this.translate.instant('WORKING_DATE.RESET_DETAIL'),
          life: 6000,
        });
        this.reloadCurrentPage();
        this.cdr.markForCheck();
      },
      error: (err) => {
        this.isSaving = false;
        this.error = err?.error?.message ?? this.translate.instant('COMMON.ERRORS.GENERIC');
        this.cdr.markForCheck();
      },
    });
  }

  /** Every figure on screen was computed for the old date — rebuild the page. */
  private reloadCurrentPage() {
    const url = this.router.url;
    this.router.navigateByUrl('/', { skipLocationChange: true }).then(() => this.router.navigateByUrl(url));
  }

  displayShort(d: string | null | undefined): string {
    if (!d) return '';
    const [y, m, day] = d.split('-').map(Number);
    return new Date(y, m - 1, day).toLocaleDateString(this.locale(), { day: 'numeric', month: 'short' });
  }

  private locale(): string {
    const l = this.translate.currentLang;
    return l === 'kn' ? 'kn-IN' : l === 'hi' ? 'hi-IN' : 'en-IN';
  }

  display(d: string | null | undefined): string {
    if (!d) return '';
    const [y, m, day] = d.split('-').map(Number);
    return new Date(y, m - 1, day).toLocaleDateString(this.translate.currentLang === 'kn' ? 'kn-IN' : this.translate.currentLang === 'hi' ? 'hi-IN' : 'en-IN', {
      day: 'numeric', month: 'short', year: 'numeric',
    });
  }
}
