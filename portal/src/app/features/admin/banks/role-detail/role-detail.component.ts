import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { ButtonComponent } from '../../../../shared/components/modals/button/button.component';
import { ConfirmModalComponent } from '../../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { RoleOnboardModalComponent } from '../../../../shared/components/modals/role-onboard-modal/role-onboard-modal.component';
import { HasPermissionDirective } from '../../../../shared/directives/has-permission.directive';
import { RoleGeneralComponent } from './tabs/role-general/role-general.component';
import { RoleUsersComponent } from './tabs/role-users/role-users.component';
import { ToastModule } from 'primeng/toast';
import { BackButtonComponent } from '../../../../shared/components/ui/back-button/back-button.component';
import { readListFilters, writeListFilters } from '../../../../core/utils/list-filter-sync.util';

@Component({
  selector: 'app-role-detail',
  standalone: true,
  imports: [
    CommonModule,
    TranslateModule,
    RouterLink,
    ButtonComponent,
    ToastModule,
    ConfirmModalComponent,
    BackButtonComponent,
    RoleOnboardModalComponent,
    HasPermissionDirective,
    RoleGeneralComponent,
    RoleUsersComponent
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
  // True only when the URL itself carried a bankId (arrived via Bank Detail's
  // Roles tab). `bankId` alone isn't safe for navigation decisions — it also
  // gets back-filled from the fetched role when arriving via the global
  // /roles list, which would otherwise send "back" navigation to the wrong place.
  public arrivedViaBankRoute = false;
  
  public showEditModal = false;
  public showDeleteModal = false;
  public isDeleting = false;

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

  public handleRoleUpdated(updatedRole: any) {
    this.role = updatedRole; 
    this.cdr.markForCheck();
  }

  public executeDelete() {
    this.isDeleting = true;
    this.http.delete(`/roles/${this.roleId}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isDeleting = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('ROLE_DETAIL.TOASTS.DELETED_TITLE'), detail: this.translate.instant('ROLE_DETAIL.TOASTS.DELETED') });
          if (this.arrivedViaBankRoute) {
            this.router.navigate(['/banks', this.bankId], { queryParams: { tab: 'roles' } });
          } else {
            this.router.navigate(['/roles']);
          }
        },
        error: (err) => {
          this.messageService.add({ severity: 'error', summary: this.translate.instant('ROLE_DETAIL.TOASTS.DELETE_FAILED_TITLE'), detail: err?.error?.message || this.translate.instant('ROLE_DETAIL.TOASTS.DELETE_FAILED') });
          this.showDeleteModal = false;
        }
      });
  }
}