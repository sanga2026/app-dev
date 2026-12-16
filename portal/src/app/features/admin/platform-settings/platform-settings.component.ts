import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { PlatformLanguageService, PlatformLanguage } from '../../../core/services/platform-language.service';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { MessagingStatusComponent } from './messaging-status/messaging-status.component';

interface SlaHours {
  URGENT: number;
  HIGH: number;
  MEDIUM: number;
  LOW: number;
}

// Every table with its own paginated list/scroll in the app. Keys match
// what each component passes to GlobalSettingsService.getPageSize().
type TablePageSizes = Record<string, number>;
const PAGE_SIZE_TABLE_KEYS = [
  'transactions', 'tickets', 'customers', 'accounts',
  'banks', 'branches', 'users', 'loans', 'roles',
  'accessLogs', 'sessions',
] as const;

const DEFAULT_SLA_HOURS: SlaHours = { URGENT: 4, HIGH: 24, MEDIUM: 72, LOW: 168 };
const DEFAULT_MAX_UPLOAD_MB = 10;
const DEFAULT_PAGE_SIZE_FALLBACK = 20;
const DEFAULT_MAX_LOGIN_ATTEMPTS_FALLBACK = 3;
// Shown in the "hours" input while "Never" is on, so toggling it back off
// doesn't leave a blank/zero field — matches the value the input had before
// (or a sane starting point on first-ever load).
const DEFAULT_SESSION_EXPIRY_HOURS_FALLBACK = 168;
const DEFAULT_SEARCH_SUGGESTIONS_LIMIT_FALLBACK = 10;
const DEFAULT_BILLING_REMINDER_LEAD_DAYS_FALLBACK = 7;
const DEFAULT_BILLING_GRACE_PERIOD_DAYS_FALLBACK = 5;
const DEFAULT_RECORD_LOCK_TIMEOUT_MINUTES_FALLBACK = 10;
// Offline counter: days after the last sign-in that entries may be taken
// offline (OfflineSyncService on the API clamps to 1–14, default 3).
const DEFAULT_OFFLINE_MAX_DAYS = 3;

/**
 * Platform-Owner-only platform switches. Route/nav are gated by the
 * 'global-settings' permission, which only the PLATFORM_OWNER system role is
 * granted (see 05_system_roles.seed.ts), so reaching this page at all
 * already implies platform authority.
 */
@Component({
  selector: 'app-platform-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ConfirmModalComponent, ButtonComponent, ModalShellComponent, MessagingStatusComponent],
  templateUrl: './platform-settings.component.html',
})
export class PlatformSettingsComponent implements OnInit {
  private readonly globalSettings = inject(GlobalSettingsService);
  private readonly languageSvc = inject(PlatformLanguageService);
  private readonly translate = inject(TranslateService);
  private readonly msg = inject(MessageService);

  languages: PlatformLanguage[] = [];
  loadingLanguages = false;
  showLanguageDialog = false;
  editingLanguage: PlatformLanguage | null = null;
  languageForm = { code: '', name: '', nativeName: '', displayOrder: 0 };
  savingLanguage = false;
  showDeleteLanguageModal = false;
  deletingLanguage: PlatformLanguage | null = null;
  deletingLanguageBusy = false;

  chatEnabled = false;
  saving = false;

  // Break-glass support-access grants — off by default (self-service,
  // matching this app's original Phase-1 shape: a platform account opens
  // its own grant and the bank is notified). Turning this on makes new
  // requests land PENDING until a bank-level user of the target bank
  // approves or denies them — see SupportAccessService.
  requireBankApprovalForSupportAccess = false;
  savingSupportAccessApproval = false;

  retentionDays: number | null = null;
  savingRetention = false;

  // Notifications default ENABLED unless explicitly turned off — unlike chat
  // (an opt-in extra), this closes a real "you wouldn't know until you
  // checked back" gap (ticket replies, loan/KYC decisions), so it should work
  // out of the box.
  notificationsEnabled = true;
  savingNotifications = false;

  notificationRetentionDays: number | null = null;
  savingNotificationRetention = false;

  // Platform-wide master switches for the three outbound message channels
  // (email/SMS/WhatsApp) — checked first in
  // UsersService.deliverNewAccountCredentials(), before the per-bank
  // exclusions on the Feature Access page. Default ENABLED unless explicitly
  // turned off, same convention as notificationsEnabled above.
  emailNotificationsEnabled = true;
  savingEmailNotifications = false;
  smsNotificationsEnabled = true;
  savingSmsNotifications = false;
  whatsappNotificationsEnabled = true;
  savingWhatsappNotifications = false;

  maxUploadSizeMb = DEFAULT_MAX_UPLOAD_MB;
  savingUploadSize = false;

  slaHours: SlaHours = { ...DEFAULT_SLA_HOURS };
  savingSla = false;

  defaultPageSize = DEFAULT_PAGE_SIZE_FALLBACK;
  savingPageSize = false;

  tablePageSizes: TablePageSizes = {};
  savingTablePageSizes = false;
  readonly pageSizeTableKeys = PAGE_SIZE_TABLE_KEYS;

  searchSuggestionsLimit = DEFAULT_SEARCH_SUGGESTIONS_LIMIT_FALLBACK;
  savingSearchSuggestionsLimit = false;

  maxLoginAttempts = DEFAULT_MAX_LOGIN_ATTEMPTS_FALLBACK;
  savingMaxLoginAttempts = false;

  sessionExpiryHours = DEFAULT_SESSION_EXPIRY_HOURS_FALLBACK;
  sessionExpiryNever = true;
  savingSessionExpiry = false;

  // How many days before a bank's nextBillingDate BillingReminderService's
  // hourly sweep sends the first payment-due nudge to that bank's Bank
  // Admins/Branch Managers. T-1/due-today/overdue stay fixed regardless —
  // this only moves the earliest heads-up. Min 2: 1 and 0 are already
  // covered by the fixed T-1/due-today stages.
  billingReminderLeadDays = DEFAULT_BILLING_REMINDER_LEAD_DAYS_FALLBACK;
  savingBillingReminderLeadDays = false;

  // How many days past nextBillingDate an unpaid bank/branch subscription
  // is allowed to sit OVERDUE before BillingReminderService automatically
  // suspends it (isActive:false) — reminders keep firing daily from day 1
  // overdue regardless; this only delays the automatic consequence. See
  // BankEntity.suspendedForNonPaymentAt's own doc comment on the backend.
  billingGracePeriodDays = DEFAULT_BILLING_GRACE_PERIOD_DAYS_FALLBACK;
  savingBillingGracePeriodDays = false;

  // How long a record edit-lock (RecordLockEntity) can sit with no
  // heartbeat before it's considered stale — both auto-reclaimable by a
  // fresh acquire() and force-unlockable by a Bank Admin/Branch Manager
  // from the Record Locks page. Was a hardcoded 10-minute constant on the
  // backend; see RecordLockService.getTtlMinutes()'s doc comment.
  recordLockTimeoutMinutes = DEFAULT_RECORD_LOCK_TIMEOUT_MINUTES_FALLBACK;
  savingRecordLockTimeout = false;

  offlineMaxDays = DEFAULT_OFFLINE_MAX_DAYS;
  savingOfflineMaxDays = false;

  ngOnInit() {
    this.chatEnabled = this.globalSettings.getSetting('CHAT_ENABLED') === true;
    this.requireBankApprovalForSupportAccess =
      this.globalSettings.getSetting('REQUIRE_BANK_APPROVAL_FOR_SUPPORT_ACCESS') === true;

    const retentionValue = Number(this.globalSettings.getSetting('CHAT_HISTORY_RETENTION_DAYS'));
    this.retentionDays = Number.isFinite(retentionValue) && retentionValue > 0 ? retentionValue : null;

    this.notificationsEnabled = this.globalSettings.getSetting('NOTIFICATIONS_ENABLED') !== false;
    this.emailNotificationsEnabled = this.globalSettings.getSetting('EMAIL_NOTIFICATIONS_ENABLED') !== false;
    this.smsNotificationsEnabled = this.globalSettings.getSetting('SMS_NOTIFICATIONS_ENABLED') !== false;
    this.whatsappNotificationsEnabled = this.globalSettings.getSetting('WHATSAPP_NOTIFICATIONS_ENABLED') !== false;

    const notifRetentionValue = Number(this.globalSettings.getSetting('NOTIFICATION_RETENTION_DAYS'));
    this.notificationRetentionDays = Number.isFinite(notifRetentionValue) && notifRetentionValue > 0 ? notifRetentionValue : null;

    const uploadMb = Number(this.globalSettings.getSetting('MAX_UPLOAD_SIZE_MB'));
    this.maxUploadSizeMb = Number.isFinite(uploadMb) && uploadMb > 0 ? uploadMb : DEFAULT_MAX_UPLOAD_MB;

    this.defaultPageSize = this.globalSettings.getDefaultPageSize();
    this.searchSuggestionsLimit = this.globalSettings.getSearchSuggestionsLimit();

    const configuredTableSizes = this.globalSettings.getSetting('TABLE_PAGE_SIZES');
    this.tablePageSizes = {};
    for (const key of PAGE_SIZE_TABLE_KEYS) {
      const v = configuredTableSizes && typeof configuredTableSizes === 'object' ? Number(configuredTableSizes[key]) : NaN;
      this.tablePageSizes[key] = Number.isFinite(v) && v > 0 ? v : this.defaultPageSize;
    }

    const maxAttempts = Number(this.globalSettings.getSetting('MAX_LOGIN_ATTEMPTS'));
    this.maxLoginAttempts = Number.isFinite(maxAttempts) && maxAttempts > 0 ? maxAttempts : DEFAULT_MAX_LOGIN_ATTEMPTS_FALLBACK;

    const sessionExpiry = Number(this.globalSettings.getSetting('SESSION_EXPIRY_HOURS'));
    this.sessionExpiryNever = !(Number.isFinite(sessionExpiry) && sessionExpiry > 0);
    if (!this.sessionExpiryNever) this.sessionExpiryHours = sessionExpiry;

    const leadDays = Number(this.globalSettings.getSetting('BILLING_REMINDER_LEAD_DAYS'));
    this.billingReminderLeadDays = Number.isFinite(leadDays) && leadDays >= 2 ? leadDays : DEFAULT_BILLING_REMINDER_LEAD_DAYS_FALLBACK;

    const gracePeriod = Number(this.globalSettings.getSetting('BILLING_GRACE_PERIOD_DAYS'));
    this.billingGracePeriodDays = Number.isFinite(gracePeriod) && gracePeriod >= 0 ? gracePeriod : DEFAULT_BILLING_GRACE_PERIOD_DAYS_FALLBACK;

    const lockTimeout = Number(this.globalSettings.getSetting('RECORD_LOCK_TIMEOUT_MINUTES'));
    this.recordLockTimeoutMinutes = Number.isFinite(lockTimeout) && lockTimeout > 0 ? lockTimeout : DEFAULT_RECORD_LOCK_TIMEOUT_MINUTES_FALLBACK;
    const offDays = Number(this.globalSettings.getSetting('OFFLINE_MAX_DAYS'));
    this.offlineMaxDays = Number.isFinite(offDays) && offDays >= 1 ? Math.min(14, offDays) : DEFAULT_OFFLINE_MAX_DAYS;

    const configuredSla = this.globalSettings.getSetting('TICKET_SLA_HOURS');
    if (configuredSla && typeof configuredSla === 'object') {
      this.slaHours = {
        URGENT: Number(configuredSla.URGENT) > 0 ? Number(configuredSla.URGENT) : DEFAULT_SLA_HOURS.URGENT,
        HIGH: Number(configuredSla.HIGH) > 0 ? Number(configuredSla.HIGH) : DEFAULT_SLA_HOURS.HIGH,
        MEDIUM: Number(configuredSla.MEDIUM) > 0 ? Number(configuredSla.MEDIUM) : DEFAULT_SLA_HOURS.MEDIUM,
        LOW: Number(configuredSla.LOW) > 0 ? Number(configuredSla.LOW) : DEFAULT_SLA_HOURS.LOW,
      };
    }

    this.loadLanguages();
  }

  loadLanguages() {
    this.loadingLanguages = true;
    this.languageSvc.getAll(true).subscribe({
      next: (langs) => { this.languages = langs; this.loadingLanguages = false; },
      error: () => { this.loadingLanguages = false; },
    });
  }

  openLanguageDialog(lang?: PlatformLanguage) {
    this.editingLanguage = lang ?? null;
    this.languageForm = {
      code: lang?.code ?? '',
      name: lang?.name ?? '',
      nativeName: lang?.nativeName ?? '',
      displayOrder: lang?.displayOrder ?? this.languages.length + 1,
    };
    this.showLanguageDialog = true;
  }

  saveLanguage() {
    if (this.savingLanguage) return;
    const code = this.languageForm.code.trim().toLowerCase();
    const name = this.languageForm.name.trim();
    const nativeName = this.languageForm.nativeName.trim();
    if (!name || !nativeName || (!this.editingLanguage && !code)) return;
    this.savingLanguage = true;

    const req = this.editingLanguage
      ? this.languageSvc.update(this.editingLanguage.code, { name, nativeName, displayOrder: this.languageForm.displayOrder })
      : this.languageSvc.create({ code, name, nativeName, displayOrder: this.languageForm.displayOrder });

    req.subscribe({
      next: () => {
        this.savingLanguage = false;
        this.showLanguageDialog = false;
        this.loadLanguages();
        this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SAVED'), detail: this.translate.instant('PLATFORM_SETTINGS.LANGUAGES.SAVED_DETAIL') });
      },
      error: (err) => {
        this.savingLanguage = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.ERRORS.SYSTEM_ERROR_DETAIL') });
      },
    });
  }

  toggleLanguageStatus(lang: PlatformLanguage) {
    this.languageSvc.toggleStatus(lang.code, !lang.isActive).subscribe({
      next: () => this.loadLanguages(),
      error: (err) => {
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.ERRORS.SYSTEM_ERROR_DETAIL') });
      },
    });
  }

  setDefaultLanguage(lang: PlatformLanguage) {
    if (lang.isDefault) return;
    this.languageSvc.setDefault(lang.code).subscribe({
      next: () => {
        this.loadLanguages();
        this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SAVED'), detail: this.translate.instant('PLATFORM_SETTINGS.LANGUAGES.DEFAULT_SET_DETAIL', { name: lang.name }) });
      },
      error: (err) => {
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.ERRORS.SYSTEM_ERROR_DETAIL') });
      },
    });
  }

  confirmDeleteLanguage(lang: PlatformLanguage) {
    this.deletingLanguage = lang;
    this.showDeleteLanguageModal = true;
  }

  executeDeleteLanguage() {
    if (!this.deletingLanguage) return;
    this.deletingLanguageBusy = true;
    this.languageSvc.remove(this.deletingLanguage.code).subscribe({
      next: () => {
        this.deletingLanguageBusy = false;
        this.showDeleteLanguageModal = false;
        this.loadLanguages();
        this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.DELETED'), detail: this.translate.instant('PLATFORM_SETTINGS.LANGUAGES.DELETED_DETAIL') });
      },
      error: (err) => {
        this.deletingLanguageBusy = false;
        this.showDeleteLanguageModal = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.ERRORS.SYSTEM_ERROR_DETAIL') });
      },
    });
  }

  toggleChat() {
    if (this.saving) return;
    const nextValue = !this.chatEnabled;
    this.saving = true;

    this.globalSettings.upsertSetting(
      'CHAT_ENABLED',
      String(nextValue),
      'boolean',
      'Platform-wide toggle for the internal staff-to-staff chat feature.',
    ).subscribe({
      next: () => {
        this.chatEnabled = nextValue;
        this.saving = false;
        this.globalSettings.refreshSettings();
        this.msg.add({
          severity: 'success',
          summary: this.translate.instant('COMMON.SAVED'),
          detail: this.translate.instant(nextValue ? 'PLATFORM_SETTINGS.TOASTS.CHAT_ENABLED_DETAIL' : 'PLATFORM_SETTINGS.TOASTS.CHAT_DISABLED_DETAIL'),
        });
      },
      error: (err) => {
        this.saving = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }

  toggleRequireBankApprovalForSupportAccess() {
    if (this.savingSupportAccessApproval) return;
    const nextValue = !this.requireBankApprovalForSupportAccess;
    this.savingSupportAccessApproval = true;

    this.globalSettings.upsertSetting(
      'REQUIRE_BANK_APPROVAL_FOR_SUPPORT_ACCESS',
      String(nextValue),
      'boolean',
      'Whether a bank-level user must approve a support-access grant before it activates, instead of the platform account activating it directly (notify-only).',
    ).subscribe({
      next: () => {
        this.requireBankApprovalForSupportAccess = nextValue;
        this.savingSupportAccessApproval = false;
        this.globalSettings.refreshSettings();
        this.msg.add({
          severity: 'success',
          summary: this.translate.instant('COMMON.SAVED'),
          detail: this.translate.instant(nextValue ? 'PLATFORM_SETTINGS.TOASTS.SUPPORT_ACCESS_APPROVAL_ON_DETAIL' : 'PLATFORM_SETTINGS.TOASTS.SUPPORT_ACCESS_APPROVAL_OFF_DETAIL'),
        });
      },
      error: (err) => {
        this.savingSupportAccessApproval = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }

  saveRetention() {
    if (this.savingRetention) return;
    // 0/blank = "keep forever" (disabled) — matches purgeOldMessages() treating <=0 as disabled.
    const value = this.retentionDays && this.retentionDays > 0 ? Math.floor(this.retentionDays) : 0;
    this.savingRetention = true;

    this.globalSettings.upsertSetting(
      'CHAT_HISTORY_RETENTION_DAYS',
      String(value),
      'number',
      'Chat messages older than this many days are automatically and permanently deleted. 0 = keep forever.',
    ).subscribe({
      next: () => {
        this.retentionDays = value > 0 ? value : null;
        this.savingRetention = false;
        this.globalSettings.refreshSettings();
        this.msg.add({
          severity: 'success',
          summary: this.translate.instant('COMMON.SAVED'),
          detail: value > 0
            ? this.translate.instant('PLATFORM_SETTINGS.TOASTS.RETENTION_SET_DETAIL', { days: value })
            : this.translate.instant('PLATFORM_SETTINGS.TOASTS.RETENTION_DISABLED_DETAIL'),
        });
      },
      error: (err) => {
        this.savingRetention = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }

  saveBillingReminderLeadDays() {
    if (this.savingBillingReminderLeadDays) return;
    // Floor at 2: 1 and 0 days out are already covered by the fixed T-1/
    // due-today stages BillingReminderService always fires regardless of
    // this setting — see determineStage()'s own guard on the backend.
    const value = this.billingReminderLeadDays && this.billingReminderLeadDays >= 2
      ? Math.floor(this.billingReminderLeadDays)
      : DEFAULT_BILLING_REMINDER_LEAD_DAYS_FALLBACK;
    this.savingBillingReminderLeadDays = true;

    this.globalSettings.upsertSetting(
      'BILLING_REMINDER_LEAD_DAYS',
      String(value),
      'number',
      "How many days before a bank's subscription payment is due the platform sends the first reminder to that bank's admins. 1-day-before, due-today, and overdue reminders always fire regardless of this setting.",
    ).subscribe({
      next: () => {
        this.billingReminderLeadDays = value;
        this.savingBillingReminderLeadDays = false;
        this.globalSettings.refreshSettings();
        this.msg.add({
          severity: 'success',
          summary: this.translate.instant('COMMON.SAVED'),
          detail: this.translate.instant('PLATFORM_SETTINGS.TOASTS.BILLING_REMINDER_SET_DETAIL', { days: value }),
        });
      },
      error: (err) => {
        this.savingBillingReminderLeadDays = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }

  saveBillingGracePeriodDays() {
    if (this.savingBillingGracePeriodDays) return;
    const value = this.billingGracePeriodDays !== null && this.billingGracePeriodDays >= 0
      ? Math.floor(this.billingGracePeriodDays)
      : DEFAULT_BILLING_GRACE_PERIOD_DAYS_FALLBACK;
    this.savingBillingGracePeriodDays = true;

    this.globalSettings.upsertSetting(
      'BILLING_GRACE_PERIOD_DAYS',
      String(value),
      'number',
      'How many days past the due date an unpaid bank/branch subscription is allowed to sit overdue before it is automatically suspended. Reminders keep firing daily from day 1 overdue regardless of this setting.',
    ).subscribe({
      next: () => {
        this.billingGracePeriodDays = value;
        this.savingBillingGracePeriodDays = false;
        this.globalSettings.refreshSettings();
        this.msg.add({
          severity: 'success',
          summary: this.translate.instant('COMMON.SAVED'),
          detail: this.translate.instant('PLATFORM_SETTINGS.TOASTS.BILLING_GRACE_PERIOD_SET_DETAIL', { days: value }),
        });
      },
      error: (err) => {
        this.savingBillingGracePeriodDays = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }

  saveRecordLockTimeout() {
    if (this.savingRecordLockTimeout) return;
    const value = this.recordLockTimeoutMinutes && this.recordLockTimeoutMinutes > 0
      ? Math.floor(this.recordLockTimeoutMinutes)
      : DEFAULT_RECORD_LOCK_TIMEOUT_MINUTES_FALLBACK;
    this.savingRecordLockTimeout = true;

    this.globalSettings.upsertSetting(
      'RECORD_LOCK_TIMEOUT_MINUTES',
      String(value),
      'number',
      'How many minutes a record edit-lock can go without a heartbeat before it is considered stale — auto-reclaimable by a fresh edit session, and force-unlockable by a Bank Admin/Branch Manager from the Record Locks page.',
    ).subscribe({
      next: () => {
        this.recordLockTimeoutMinutes = value;
        this.savingRecordLockTimeout = false;
        this.globalSettings.refreshSettings();
        this.msg.add({
          severity: 'success',
          summary: this.translate.instant('COMMON.SAVED'),
          detail: this.translate.instant('PLATFORM_SETTINGS.TOASTS.RECORD_LOCK_TIMEOUT_DETAIL', { minutes: value }),
        });
      },
      error: (err) => {
        this.savingRecordLockTimeout = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }

  saveOfflineMaxDays() {
    if (this.savingOfflineMaxDays) return;
    const raw = Math.floor(Number(this.offlineMaxDays));
    const value = Number.isFinite(raw) ? Math.min(14, Math.max(1, raw)) : DEFAULT_OFFLINE_MAX_DAYS;
    this.savingOfflineMaxDays = true;
    this.globalSettings.upsertSetting(
      'OFFLINE_MAX_DAYS',
      String(value),
      'number',
      'Offline counter: how many days after their last sign-in branch staff may keep taking deposits, pigmy collections and loan repayments with no internet (1–14). Older entries go to manager review.',
    ).subscribe({
      next: () => {
        this.offlineMaxDays = value;
        this.savingOfflineMaxDays = false;
        this.globalSettings.refreshSettings();
        this.msg.add({
          severity: 'success',
          summary: this.translate.instant('COMMON.SAVED'),
          detail: this.translate.instant('PLATFORM_SETTINGS.TOASTS.OFFLINE_MAX_DAYS_DETAIL', { days: value }),
        });
      },
      error: (err) => {
        this.savingOfflineMaxDays = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }

  toggleNotifications() {
    if (this.savingNotifications) return;
    const nextValue = !this.notificationsEnabled;
    this.savingNotifications = true;

    this.globalSettings.upsertSetting(
      'NOTIFICATIONS_ENABLED',
      String(nextValue),
      'boolean',
      'Platform-wide toggle for the in-app notification system (ticket replies, loan/KYC decisions, ...).',
    ).subscribe({
      next: () => {
        this.notificationsEnabled = nextValue;
        this.savingNotifications = false;
        this.globalSettings.refreshSettings();
        this.msg.add({
          severity: 'success',
          summary: this.translate.instant('COMMON.SAVED'),
          detail: this.translate.instant(nextValue ? 'PLATFORM_SETTINGS.TOASTS.NOTIFICATIONS_ENABLED_DETAIL' : 'PLATFORM_SETTINGS.TOASTS.NOTIFICATIONS_DISABLED_DETAIL'),
        });
      },
      error: (err) => {
        this.savingNotifications = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }

  toggleEmailNotifications() {
    if (this.savingEmailNotifications) return;
    const nextValue = !this.emailNotificationsEnabled;
    this.savingEmailNotifications = true;

    this.globalSettings.upsertSetting(
      'EMAIL_NOTIFICATIONS_ENABLED',
      String(nextValue),
      'boolean',
      'Platform-wide toggle for outbound email delivery (e.g. new-account welcome messages). Independent of the per-bank exclusion on the Feature Access page.',
    ).subscribe({
      next: () => {
        this.emailNotificationsEnabled = nextValue;
        this.savingEmailNotifications = false;
        this.globalSettings.refreshSettings();
        this.msg.add({
          severity: 'success',
          summary: this.translate.instant('COMMON.SAVED'),
          detail: this.translate.instant(nextValue ? 'PLATFORM_SETTINGS.TOASTS.EMAIL_NOTIFICATIONS_ENABLED_DETAIL' : 'PLATFORM_SETTINGS.TOASTS.EMAIL_NOTIFICATIONS_DISABLED_DETAIL'),
        });
      },
      error: (err) => {
        this.savingEmailNotifications = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }

  toggleSmsNotifications() {
    if (this.savingSmsNotifications) return;
    const nextValue = !this.smsNotificationsEnabled;
    this.savingSmsNotifications = true;

    this.globalSettings.upsertSetting(
      'SMS_NOTIFICATIONS_ENABLED',
      String(nextValue),
      'boolean',
      'Platform-wide toggle for outbound SMS delivery (e.g. new-account welcome messages). Independent of the per-bank exclusion on the Feature Access page.',
    ).subscribe({
      next: () => {
        this.smsNotificationsEnabled = nextValue;
        this.savingSmsNotifications = false;
        this.globalSettings.refreshSettings();
        this.msg.add({
          severity: 'success',
          summary: this.translate.instant('COMMON.SAVED'),
          detail: this.translate.instant(nextValue ? 'PLATFORM_SETTINGS.TOASTS.SMS_NOTIFICATIONS_ENABLED_DETAIL' : 'PLATFORM_SETTINGS.TOASTS.SMS_NOTIFICATIONS_DISABLED_DETAIL'),
        });
      },
      error: (err) => {
        this.savingSmsNotifications = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }

  toggleWhatsappNotifications() {
    if (this.savingWhatsappNotifications) return;
    const nextValue = !this.whatsappNotificationsEnabled;
    this.savingWhatsappNotifications = true;

    this.globalSettings.upsertSetting(
      'WHATSAPP_NOTIFICATIONS_ENABLED',
      String(nextValue),
      'boolean',
      'Platform-wide toggle for outbound WhatsApp delivery (e.g. new-account welcome messages). Independent of the per-bank exclusion on the Feature Access page.',
    ).subscribe({
      next: () => {
        this.whatsappNotificationsEnabled = nextValue;
        this.savingWhatsappNotifications = false;
        this.globalSettings.refreshSettings();
        this.msg.add({
          severity: 'success',
          summary: this.translate.instant('COMMON.SAVED'),
          detail: this.translate.instant(nextValue ? 'PLATFORM_SETTINGS.TOASTS.WHATSAPP_NOTIFICATIONS_ENABLED_DETAIL' : 'PLATFORM_SETTINGS.TOASTS.WHATSAPP_NOTIFICATIONS_DISABLED_DETAIL'),
        });
      },
      error: (err) => {
        this.savingWhatsappNotifications = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }

  saveNotificationRetention() {
    if (this.savingNotificationRetention) return;
    // 0/blank = "keep forever" — matches purgeOldNotifications() treating <=0 as disabled.
    const value = this.notificationRetentionDays && this.notificationRetentionDays > 0 ? Math.floor(this.notificationRetentionDays) : 0;
    this.savingNotificationRetention = true;

    this.globalSettings.upsertSetting(
      'NOTIFICATION_RETENTION_DAYS',
      String(value),
      'number',
      'Notifications older than this many days are automatically and permanently deleted. 0 = keep forever.',
    ).subscribe({
      next: () => {
        this.notificationRetentionDays = value > 0 ? value : null;
        this.savingNotificationRetention = false;
        this.globalSettings.refreshSettings();
        this.msg.add({
          severity: 'success',
          summary: this.translate.instant('COMMON.SAVED'),
          detail: value > 0
            ? this.translate.instant('PLATFORM_SETTINGS.TOASTS.NOTIFICATION_RETENTION_SET_DETAIL', { days: value })
            : this.translate.instant('PLATFORM_SETTINGS.TOASTS.NOTIFICATION_RETENTION_DISABLED_DETAIL'),
        });
      },
      error: (err) => {
        this.savingNotificationRetention = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }

  saveUploadSize() {
    if (this.savingUploadSize) return;
    const value = this.maxUploadSizeMb && this.maxUploadSizeMb > 0 ? Math.floor(this.maxUploadSizeMb) : DEFAULT_MAX_UPLOAD_MB;
    this.savingUploadSize = true;

    this.globalSettings.upsertSetting(
      'MAX_UPLOAD_SIZE_MB',
      String(value),
      'number',
      'Maximum size (MB) for any document/image uploaded anywhere in the app — tickets, customer KYC, loan applications, chat. Hard platform ceiling is 25MB regardless of this value.',
    ).subscribe({
      next: () => {
        this.maxUploadSizeMb = value;
        this.savingUploadSize = false;
        this.globalSettings.refreshSettings();
        this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SAVED'), detail: this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPLOAD_SIZE_DETAIL', { value }) });
      },
      error: (err) => {
        this.savingUploadSize = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }

  savePageSize() {
    if (this.savingPageSize) return;
    const value = this.defaultPageSize && this.defaultPageSize > 0 ? Math.floor(this.defaultPageSize) : DEFAULT_PAGE_SIZE_FALLBACK;
    this.savingPageSize = true;

    this.globalSettings.upsertSetting(
      'DEFAULT_PAGE_SIZE',
      String(value),
      'number',
      'Default number of rows fetched/shown per page across every paginated list and table in the app.',
    ).subscribe({
      next: () => {
        this.defaultPageSize = value;
        this.savingPageSize = false;
        this.globalSettings.refreshSettings();
        this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SAVED'), detail: this.translate.instant('PLATFORM_SETTINGS.TOASTS.PAGE_SIZE_DETAIL', { value }) });
      },
      error: (err) => {
        this.savingPageSize = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }

  saveSearchSuggestionsLimit() {
    if (this.savingSearchSuggestionsLimit) return;
    const value = this.searchSuggestionsLimit && this.searchSuggestionsLimit > 0
      ? Math.floor(this.searchSuggestionsLimit)
      : DEFAULT_SEARCH_SUGGESTIONS_LIMIT_FALLBACK;
    this.savingSearchSuggestionsLimit = true;

    this.globalSettings.upsertSetting(
      'SEARCH_SUGGESTIONS_LIMIT',
      String(value),
      'number',
      'How many results a live "type to search" picker (customer/bank/branch/user lookup) shows at once.',
    ).subscribe({
      next: () => {
        this.searchSuggestionsLimit = value;
        this.savingSearchSuggestionsLimit = false;
        this.globalSettings.refreshSettings();
        this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SAVED'), detail: this.translate.instant('PLATFORM_SETTINGS.TOASTS.SEARCH_LIMIT_DETAIL', { value }) });
      },
      error: (err) => {
        this.savingSearchSuggestionsLimit = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }

  saveMaxLoginAttempts() {
    if (this.savingMaxLoginAttempts) return;
    const value = this.maxLoginAttempts && this.maxLoginAttempts > 0 ? Math.floor(this.maxLoginAttempts) : DEFAULT_MAX_LOGIN_ATTEMPTS_FALLBACK;
    this.savingMaxLoginAttempts = true;

    this.globalSettings.upsertSetting(
      'MAX_LOGIN_ATTEMPTS',
      String(value),
      'number',
      'After this many consecutive failed login attempts, an account is locked until an admin resets its password.',
    ).subscribe({
      next: () => {
        this.maxLoginAttempts = value;
        this.savingMaxLoginAttempts = false;
        this.globalSettings.refreshSettings();
        this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SAVED'), detail: this.translate.instant('PLATFORM_SETTINGS.TOASTS.MAX_LOGIN_ATTEMPTS_DETAIL', { value }) });
      },
      error: (err) => {
        this.savingMaxLoginAttempts = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }

  saveSessionExpiry() {
    if (this.savingSessionExpiry) return;
    // '0' is this setting's on-the-wire spelling of "Never" — read back the
    // same way by AuthService.resolveSessionExpiryHours() on the API side.
    const value = this.sessionExpiryNever
      ? 0
      : (this.sessionExpiryHours && this.sessionExpiryHours > 0 ? Math.floor(this.sessionExpiryHours) : DEFAULT_SESSION_EXPIRY_HOURS_FALLBACK);
    this.savingSessionExpiry = true;

    this.globalSettings.upsertSetting(
      'SESSION_EXPIRY_HOURS',
      String(value),
      'number',
      'How many hours after login a session stays valid before the user is required to sign in again. 0 means sessions never expire on their own.',
    ).subscribe({
      next: () => {
        if (!this.sessionExpiryNever) this.sessionExpiryHours = value;
        this.savingSessionExpiry = false;
        this.globalSettings.refreshSettings();
        const detail = this.sessionExpiryNever
          ? this.translate.instant('PLATFORM_SETTINGS.TOASTS.SESSION_EXPIRY_NEVER_DETAIL')
          : this.translate.instant('PLATFORM_SETTINGS.TOASTS.SESSION_EXPIRY_HOURS_DETAIL', { value });
        this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SAVED'), detail });
      },
      error: (err) => {
        this.savingSessionExpiry = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }

  saveTablePageSizes() {
    if (this.savingTablePageSizes) return;
    this.savingTablePageSizes = true;
    const value: TablePageSizes = {};
    for (const key of PAGE_SIZE_TABLE_KEYS) {
      const v = this.tablePageSizes[key];
      value[key] = v && v > 0 ? Math.floor(v) : this.defaultPageSize;
    }

    this.globalSettings.upsertSetting(
      'TABLE_PAGE_SIZES',
      JSON.stringify(value),
      'json',
      'Per-table override of the default page size — e.g. Transactions vs Roles can load a different number of rows per page.',
    ).subscribe({
      next: () => {
        this.tablePageSizes = value;
        this.savingTablePageSizes = false;
        this.globalSettings.refreshSettings();
        this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SAVED'), detail: this.translate.instant('PLATFORM_SETTINGS.TOASTS.TABLE_PAGE_SIZES_DETAIL') });
      },
      error: (err) => {
        this.savingTablePageSizes = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }

  saveSla() {
    if (this.savingSla) return;
    this.savingSla = true;
    const value: SlaHours = {
      URGENT: Math.max(1, Math.floor(this.slaHours.URGENT || DEFAULT_SLA_HOURS.URGENT)),
      HIGH: Math.max(1, Math.floor(this.slaHours.HIGH || DEFAULT_SLA_HOURS.HIGH)),
      MEDIUM: Math.max(1, Math.floor(this.slaHours.MEDIUM || DEFAULT_SLA_HOURS.MEDIUM)),
      LOW: Math.max(1, Math.floor(this.slaHours.LOW || DEFAULT_SLA_HOURS.LOW)),
    };

    this.globalSettings.upsertSetting(
      'TICKET_SLA_HOURS',
      JSON.stringify(value),
      'json',
      'Support ticket response-time commitments (hours), per priority — Urgent/High/Medium/Low.',
    ).subscribe({
      next: () => {
        this.slaHours = value;
        this.savingSla = false;
        this.globalSettings.refreshSettings();
        this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SAVED'), detail: this.translate.instant('PLATFORM_SETTINGS.TOASTS.SLA_DETAIL') });
      },
      error: (err) => {
        this.savingSla = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('PLATFORM_SETTINGS.TOASTS.UPDATE_FAILED') });
      },
    });
  }
}
