import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { finalize } from 'rxjs/operators';
import { AuthService } from '../../../../../auth/auth.service';
import { ButtonComponent } from '../../../../../../shared/components/ui/button/button.component';
import { LoadingSkeletonComponent } from '../../../../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent } from '../../../../../../shared/components/modals/confirm-modal/confirm-modal.component';

interface IssuedLicence {
  id: string;
  licenceId: string;
  licensee: string;
  maxBranches: number;
  validFrom: string;
  validUntil: string;
  notes: string | null;
  issuedAt: string;
  lastSeenAt: string | null;
  lastSeenVersion: string | null;
}

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Licences for a bank on its own office server: issue a signed licence
 * file (the bank admin uploads it under System → Licence on their server),
 * download earlier ones, and see when the server last checked in.
 */
@Component({
  selector: 'app-bank-licences',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ButtonComponent, LoadingSkeletonComponent, ConfirmModalComponent],
  templateUrl: './bank-licences.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BankLicencesComponent implements OnChanges {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private toast = inject(MessageService);
  private translate = inject(TranslateService);
  private auth = inject(AuthService);

  @Input({ required: true }) bank!: { id: string; name: string };

  readonly canIssue = this.auth.hasPermission('platform-customers', 'update');

  licences: IssuedLicence[] = [];
  loading = false;
  showIssue = false;
  issuing = false;
  issued: { licenceId: string; text: string } | null = null;
  form = this.blankForm();

  ngOnChanges() {
    this.load();
  }

  private blankForm() {
    const today = new Date();
    const nextYear = new Date(today);
    nextYear.setFullYear(today.getFullYear() + 1);
    return { licensee: this.bank?.name ?? '', maxBranches: 1, validFrom: isoDate(today), validUntil: isoDate(nextYear), notes: '' };
  }

  get today(): string {
    return isoDate(new Date());
  }

  load() {
    if (!this.bank?.id) return;
    this.loading = true;
    this.http.get<any>(`/platform/banks/${this.bank.id}/licences`)
      .pipe(finalize(() => { this.loading = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (res) => { this.licences = res?.data ?? []; }, error: () => { this.licences = []; } });
  }

  state(l: IssuedLicence): 'VALID' | 'EXPIRING' | 'EXPIRED' | 'FUTURE' {
    const today = this.today;
    if (l.validUntil < today) return 'EXPIRED';
    if (l.validFrom > today) return 'FUTURE';
    const days = Math.round((Date.parse(l.validUntil) - Date.parse(today)) / 86_400_000);
    return days <= 60 ? 'EXPIRING' : 'VALID';
  }

  openIssue() {
    const latest = this.licences[0];
    this.form = this.blankForm();
    if (latest) {
      // A renewal: same branch limit, starting the day after the current one ends (or today).
      this.form.maxBranches = latest.maxBranches;
      this.form.licensee = latest.licensee;
      if (latest.validUntil >= this.today) {
        const start = new Date(Date.parse(latest.validUntil) + 86_400_000);
        const end = new Date(start);
        end.setFullYear(start.getFullYear() + 1);
        end.setDate(end.getDate() - 1);
        this.form.validFrom = isoDate(start);
        this.form.validUntil = isoDate(end);
      }
    }
    this.issued = null;
    this.showIssue = true;
  }

  issue() {
    const f = this.form;
    if (!f.licensee.trim() || !f.validUntil || !(f.maxBranches >= 1 && f.maxBranches <= 500)) {
      this.toast.add({ severity: 'warn', summary: this.translate.instant('PLATFORM_LICENCES.FORM_INCOMPLETE') });
      return;
    }
    this.issuing = true;
    this.http.post<any>(`/platform/banks/${this.bank.id}/licences`, {
      licensee: f.licensee.trim(),
      maxBranches: Number(f.maxBranches),
      validFrom: f.validFrom || undefined,
      validUntil: f.validUntil,
      notes: f.notes.trim() || undefined,
    })
      .pipe(finalize(() => { this.issuing = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.showIssue = false;
          this.issued = { licenceId: res?.data?.licenceId, text: res?.data?.text };
          this.toast.add({ severity: 'success', summary: this.translate.instant('PLATFORM_LICENCES.ISSUED', { id: res?.data?.licenceId }) });
          this.load();
        },
        error: (err) => this.toast.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message }),
      });
  }

  download(l: { id?: string; licenceId: string; text?: string }) {
    if (l.text) {
      this.save(l.licenceId, l.text);
      return;
    }
    this.http.get(`/platform/licences/${l.id}/file`, { responseType: 'text' }).subscribe({
      next: (text) => this.save(l.licenceId, text),
      error: (err) => this.toast.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message }),
    });
  }

  private save(licenceId: string, text: string) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${licenceId}.lic`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
