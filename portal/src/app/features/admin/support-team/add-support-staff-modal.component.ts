import { Component, OnInit, OnChanges, SimpleChanges, Input, Output, EventEmitter, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { DropdownModule } from 'primeng/dropdown';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { AppValidators } from '../../../core/utils/app-validators.util';
import { SecurityUtils } from '../../../core/utils/security.util';
import { DROPDOWN_OPTIONS } from '../../../shared/constants/dropdown-options.constant';
import { scrollToFirstInvalidField } from '../../../core/utils/form-scroll.util';
import { getFieldErrorMessage } from '../../../shared/utils/validation.util';
import { PlatformLanguageService, PlatformLanguage } from '../../../core/services/platform-language.service';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';

/**
 * Deliberately its own small modal rather than a variant of the general
 * UserOnboardModalComponent: Support has no bank/branch/reports-to concept
 * at all (bankId null, branchId null — RoleHierarchy.computeLevel() derives
 * L1 from that automatically), so reusing the general modal would mean
 * threading a lot of "unless it's
 * Support" branches through bank/branch autocomplete logic that doesn't
 * apply here. This one only ever creates one thing: a platform-wide Support
 * agent, via the same generic POST /users/onboard the general modal uses.
 */
@Component({
  selector: 'app-add-support-staff-modal',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, TranslateModule, DropdownModule, ButtonComponent, ModalShellComponent, SearchSelectComponent],
  templateUrl: './add-support-staff-modal.component.html',
})
export class AddSupportStaffModalComponent implements OnInit, OnChanges {
  @Input() visible = false;
  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() onCreated = new EventEmitter<any>();

  private fb = inject(FormBuilder);
  private http = inject(HttpClient);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);
  private languageSvc = inject(PlatformLanguageService);
  private destroy$ = new Subject<void>();

  form!: FormGroup;
  isSubmitting = false;
  showPassword = false;
  countryCodes = DROPDOWN_OPTIONS.COUNTRY_CODES;
  public languages: PlatformLanguage[] = [];
  public get languageOptions(): SearchSelectOption[] {
    return this.languages.map((l) => ({ value: l.code, label: `${l.name} (${l.nativeName})` }));
  }

  // Resolved once per modal session — the "Platform Support" system role's id.
  private supportRoleId: string | null = null;
  isResolvingRole = false;

  ngOnInit() {
    this.form = this.fb.group({
      firstName: ['', [Validators.required, Validators.pattern(AppValidators.FIRST_NAME_REGEX), Validators.maxLength(100)]],
      middleName: ['', [Validators.pattern(AppValidators.MIDDLE_NAME_REGEX), Validators.maxLength(100)]],
      lastName: ['', [Validators.required, Validators.pattern(AppValidators.LAST_NAME_REGEX), Validators.maxLength(100)]],
      email: ['', [Validators.pattern(AppValidators.EMAIL_REGEX)]],
      phoneCode: ['+91', Validators.required],
      phone: ['', [Validators.required, Validators.pattern(AppValidators.MOBILE_REGEX)]],
      password: ['', [Validators.required, Validators.pattern(AppValidators.PASSWORD_REGEX)]],
      // Mandatory at onboarding — mirrors UserOnboardModalComponent (same
      // preferences.language slot); this modal never collected it, which
      // meant every submission was silently 400ing against
      // UsersService.createUser()'s "A default language is required" check.
      language: ['', Validators.required],
    });
    this.languageSvc.getAll().pipe(takeUntil(this.destroy$)).subscribe({
      next: (langs) => {
        this.languages = langs;
        const current = this.form.get('language')?.value;
        if (!current) {
          const def = langs.find(l => l.isDefault) ?? langs[0];
          if (def) this.form.patchValue({ language: def.code });
        }
        this.cdr.detectChanges();
      },
    });
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible']?.currentValue === true) {
      const defaultLangCode = this.languages.find(l => l.isDefault)?.code ?? this.languages[0]?.code ?? '';
      this.form?.reset({ phoneCode: '+91', language: defaultLangCode });
      this.showPassword = false;
      if (!this.supportRoleId) this.resolveSupportRoleId();
    }
  }

  private resolveSupportRoleId() {
    this.isResolvingRole = true;
    this.http.get<any>('/roles?search=Platform Support&limit=5')
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isResolvingRole = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          const rows = res.data ?? res ?? [];
          const match = rows.find((r: any) => r.role === 'SUPPORT' && r.bankId === null);
          this.supportRoleId = match?.id ?? null;
          if (!this.supportRoleId) {
            this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: this.translate.instant('SUPPORT_TEAM.TOASTS.ROLE_NOT_FOUND') });
          }
        },
        error: () => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: this.translate.instant('SUPPORT_TEAM.TOASTS.ROLE_NOT_FOUND') }),
      });
  }

  generatePassword() {
    this.form.patchValue({ password: SecurityUtils.generateSecurePassword(12) });
    this.showPassword = true;
    this.cdr.detectChanges();
  }

  copyPassword() {
    const pwd = this.form.get('password')?.value;
    if (pwd) navigator.clipboard.writeText(pwd).then(() =>
      this.msg.add({ severity: 'success', summary: this.translate.instant('USER_ONBOARD_MODAL.TOASTS.COPIED_TITLE'), detail: this.translate.instant('USER_ONBOARD_MODAL.TOASTS.COPIED') })
    );
  }

  isInvalid(field: string): boolean {
    const ctrl = this.form.get(field);
    return !!(ctrl?.invalid && (ctrl.dirty || ctrl.touched));
  }

  errorMsg(field: string, label: string): string {
    return getFieldErrorMessage(this.form.get(field), label, this.translate);
  }

  submit() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.cdr.detectChanges();
      scrollToFirstInvalidField(document.body);
      return;
    }
    if (!this.supportRoleId) {
      this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: this.translate.instant('SUPPORT_TEAM.TOASTS.ROLE_NOT_FOUND') });
      return;
    }

    const val = this.form.getRawValue();
    const payload = {
      firstName: val.firstName.trim(),
      middleName: val.middleName?.trim() || null,
      lastName: val.lastName.trim(),
      email: val.email?.trim() || null,
      phoneNumber: `${val.phoneCode}${val.phone.trim()}`,
      password: val.password,
      roleType: 'SUPPORT',
      bankId: null,
      branchId: null,
      reportsToUserId: null,
      preferences: { language: val.language },
    };

    this.isSubmitting = true;
    this.http.post('/users/onboard', payload)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSubmitting = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('SUPPORT_TEAM.TOASTS.CREATED_TITLE'), detail: this.translate.instant('SUPPORT_TEAM.TOASTS.CREATED') });
          this.onCreated.emit(res.data ?? res);
          this.close();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.msg.add({ severity: 'error', summary: this.translate.instant('SUPPORT_TEAM.TOASTS.CREATE_FAILED_TITLE'), detail: m || this.translate.instant('SUPPORT_TEAM.TOASTS.CREATE_FAILED') });
        },
      });
  }

  close() {
    this.visible = false;
    this.visibleChange.emit(false);
  }
}
