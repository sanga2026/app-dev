import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { finalize } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';
import { ButtonComponent } from '../../ui/button/button.component';
import { PERMISSION_RESOURCES } from '../../../models/role.model';

/**
 * Copy a role (Standard or Custom) into the user's own bank, then open the
 * copy. The API leaves out any permission the person copying does not hold
 * themselves; those are listed here after the copy so nothing is silently
 * dropped.
 */
@Component({
  selector: 'app-role-copy-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalShellComponent, ButtonComponent],
  templateUrl: './role-copy-modal.component.html',
})
export class RoleCopyModalComponent implements OnChanges {
  @Input() visible = false;
  @Input() role: { id: string; name: string } | null = null;
  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() copied = new EventEmitter<any>();

  private http = inject(HttpClient);
  private router = inject(Router);
  private translate = inject(TranslateService);
  private msg = inject(MessageService);

  name = '';
  saving = false;
  error: string | null = null;
  /** Filled after a copy that had to leave permissions out. */
  leftOut: string[] = [];
  newRole: any = null;

  ngOnChanges(c: SimpleChanges) {
    if (c['visible'] && this.visible) {
      this.name = this.role ? this.translate.instant('ROLES_MODULE.COPY.DEFAULT_NAME', { name: this.role.name }).slice(0, 100) : '';
      this.error = null;
      this.leftOut = [];
      this.newRole = null;
    }
  }

  close() { this.visibleChange.emit(false); }

  /** "Loans · Approve" style label for a left-out permission. */
  label(key: string): string {
    const [res, act] = key.split('.');
    const r = PERMISSION_RESOURCES.find(x => x.key === res);
    const a = r?.actions.find(x => x.key === act);
    const rl = this.translate.instant('PERM.RES.' + res);
    const al = this.translate.instant('PERM.ACT.' + act);
    return `${rl.startsWith('PERM.') ? (r?.label ?? res) : rl} · ${al.startsWith('PERM.') ? (a?.label ?? act) : al}`;
  }

  submit() {
    if (!this.role || !this.name.trim() || this.saving) return;
    this.saving = true;
    this.error = null;
    this.http.post<any>(`/roles/${this.role.id}/copy`, { name: this.name.trim() })
      .pipe(finalize(() => (this.saving = false)))
      .subscribe({
        next: (r) => {
          this.newRole = r?.data;
          this.leftOut = r?.leftOut ?? [];
          this.msg.add({ severity: 'success', summary: this.translate.instant('ROLES_MODULE.COPY.DONE_TITLE'), detail: r?.message });
          this.copied.emit(this.newRole);
          if (!this.leftOut.length) this.open();
        },
        error: (e) => (this.error = e?.error?.message || this.translate.instant('ROLES_MODULE.TOASTS.OPERATION_FAILED')),
      });
  }

  /** Opens the new role (always a bank role, or a platform role for platform users). */
  open() {
    const r = this.newRole;
    this.close();
    if (!r) return;
    if (r.bankId) this.router.navigate(['/banks', r.bankId, 'roles', r.id], { queryParams: { from: '/roles' } });
    else this.router.navigate(['/roles', r.id]);
  }
}
