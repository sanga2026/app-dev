import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { RoleGeneralComponent } from './tabs/role-general/role-general.component';
import { RoleUsersComponent } from './tabs/role-users/role-users.component';
import { ToastModule } from 'primeng/toast';
import { BackButtonComponent } from '../../../../shared/components/ui/back-button/back-button.component';
import { readListFilters, writeListFilters } from '../../../../core/utils/list-filter-sync.util';
import { ButtonComponent } from '../../../../shared/components/ui/button/button.component';
import { ChangeHistoryModalComponent } from '../../../../shared/components/modals/change-history-modal/change-history-modal.component';

@Component({
  selector: 'app-role-detail',
  standalone: true,
  imports: [
    CommonModule,
    TranslateModule,
    ToastModule,
    BackButtonComponent,
    RoleGeneralComponent,
    RoleUsersComponent,
    ButtonComponent,
    ChangeHistoryModalComponent,
  ],
  templateUrl: './role-detail.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class RoleDetailComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private messageService = inject(MessageService);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();

  public bankId!: string;
  public roleId!: string;
  public role: any = null;
  public isLoading = true;
  public showChangeHistory = false;

  /** Already-translated field-key → label map for the shared change-history
   * modal — see that component's own doc comment on why it stays
   * caller-supplied rather than hardcoded there. The permissions matrix
   * itself isn't tracked field-by-field (see RolesService.update()'s own
   * comment on why), so only name/description/status show up here. */
  public get changeHistoryFieldLabels(): Record<string, string> {
    const keys = ['name', 'description', 'isActive'];
    const map: Record<string, string> = {};
    for (const k of keys) {
      const key = 'ROLE_DETAIL.CHANGE_LOG.FIELDS.' + k;
      const translated = this.translate.instant(key);
      if (translated !== key) map[k] = translated;
    }
    return map;
  }
  // True only when the URL itself carried a bankId (arrived via Bank Detail's
  // Roles tab). `bankId` alone isn't safe for navigation decisions — it also
  // gets back-filled from the fetched role when arriving via the global
  // /roles list, which would otherwise send "back" navigation to the wrong place.
  public arrivedViaBankRoute = false;

  public activeTab: string = 'general';
  public readonly roleTabs = [
    { id: 'general', label: 'ROLE_DETAIL.TABS.GENERAL', icon: 'pi-shield' },
    { id: 'users',   label: 'ROLE_DETAIL.TABS.USERS',   icon: 'pi-users' }
  ];

  public setTab(tab: string) {
    this.activeTab = tab;
    writeListFilters(this.router, this.route, { tab });
    this.cdr.markForCheck();
  }

  ngOnInit() {
    const savedTab = readListFilters(this.route)['tab'];
    if (savedTab === 'general' || savedTab === 'users') this.activeTab = savedTab;

    let currentRoute: any = this.route.root;
    let params: any = {};
    while (currentRoute) {
      if (currentRoute.snapshot.params) {
        params = { ...params, ...currentRoute.snapshot.params };
      }
      currentRoute = currentRoute.firstChild;
    }

    this.bankId = params['bankId'] || '';
    this.arrivedViaBankRoute = !!this.bankId;
    this.roleId = params['roleId'] || '';

    if (this.roleId) {
      this.fetchRoleDetails();
    } else {
      // Navigate back appropriately
      if (this.bankId) {
        this.router.navigate(['/banks', this.bankId], { queryParams: { tab: 'roles' } });
      } else {
        this.router.navigate(['/roles']);
      }
    }
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  public fetchRoleDetails() {
    this.isLoading = true;
    this.http.get<any>(`/roles/${this.roleId}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          this.role = res.data || res;
          // Fill bankId from the role itself if not in the URL
          if (!this.bankId && this.role?.bankId) this.bankId = this.role.bankId;
          this.cdr.detectChanges();
        },
        error: (err) => {
          this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('ROLE_DETAIL.TOASTS.NOT_FOUND') });
          this.bankId ? this.router.navigate(['/banks', this.bankId]) : this.router.navigate(['/roles']);
        }
      });
  }

}