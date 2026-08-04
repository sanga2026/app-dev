import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';

interface SlaHours {
  URGENT: number;
  HIGH: number;
  MEDIUM: number;
  LOW: number;
}

const DEFAULT_SLA_HOURS: SlaHours = { URGENT: 4, HIGH: 24, MEDIUM: 72, LOW: 168 };
const DEFAULT_MAX_UPLOAD_MB = 10;
const DEFAULT_PAGE_SIZE_FALLBACK = 20;
const DEFAULT_MAX_LOGIN_ATTEMPTS_FALLBACK = 3;

/**
 * Super-Admin-only platform switches. Route/nav are gated by the
 * 'global-settings' permission, which only the SUPER_ADMIN system role is
 * granted (see 05_system_roles.seed.ts), so reaching this page at all
 * already implies platform authority.
 */
@Component({
  selector: 'app-platform-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './platform-settings.component.html',
})
export class PlatformSettingsComponent implements OnInit {
  private readonly globalSettings = inject(GlobalSettingsService);
  private readonly msg = inject(MessageService);

  chatEnabled = false;
  saving = false;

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

  maxUploadSizeMb = DEFAULT_MAX_UPLOAD_MB;
  savingUploadSize = false;

  slaHours: SlaHours = { ...DEFAULT_SLA_HOURS };
  savingSla = false;

  defaultPageSize = DEFAULT_PAGE_SIZE_FALLBACK;
  savingPageSize = false;

  maxLoginAttempts = DEFAULT_MAX_LOGIN_ATTEMPTS_FALLBACK;
  savingMaxLoginAttempts = false;

  ngOnInit() {
    this.chatEnabled = this.globalSettings.getSetting('CHAT_ENABLED') === true;

    const retentionValue = Number(this.globalSettings.getSetting('CHAT_HISTORY_RETENTION_DAYS'));
    this.retentionDays = Number.isFinite(retentionValue) && retentionValue > 0 ? retentionValue : null;

    this.notificationsEnabled = this.globalSettings.getSetting('NOTIFICATIONS_ENABLED') !== false;

    const notifRetentionValue = Number(this.globalSettings.getSetting('NOTIFICATION_RETENTION_DAYS'));
    this.notificationRetentionDays = Number.isFinite(notifRetentionValue) && notifRetentionValue > 0 ? notifRetentionValue : null;

    const uploadMb = Number(this.globalSettings.getSetting('MAX_UPLOAD_SIZE_MB'));
    this.maxUploadSizeMb = Number.isFinite(uploadMb) && uploadMb > 0 ? uploadMb : DEFAULT_MAX_UPLOAD_MB;

    this.defaultPageSize = this.globalSettings.getDefaultPageSize();

    const maxAttempts = Number(this.globalSettings.getSetting('MAX_LOGIN_ATTEMPTS'));
    this.maxLoginAttempts = Number.isFinite(maxAttempts) && maxAttempts > 0 ? maxAttempts : DEFAULT_MAX_LOGIN_ATTEMPTS_FALLBACK;

    const configuredSla = this.globalSettings.getSetting('TICKET_SLA_HOURS');
    if (configuredSla && typeof configuredSla === 'object') {
      this.slaHours = {
        URGENT: Number(configuredSla.URGENT) > 0 ? Number(configuredSla.URGENT) : DEFAULT_SLA_HOURS.URGENT,
        HIGH: Number(configuredSla.HIGH) > 0 ? Number(configuredSla.HIGH) : DEFAULT_SLA_HOURS.HIGH,
        MEDIUM: Number(configuredSla.MEDIUM) > 0 ? Number(configuredSla.MEDIUM) : DEFAULT_SLA_HOURS.MEDIUM,
        LOW: Number(configuredSla.LOW) > 0 ? Number(configuredSla.LOW) : DEFAULT_SLA_HOURS.LOW,
      };
    }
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
          summary: 'Saved',
          detail: nextValue ? 'Chat is now enabled for every bank.' : 'Chat has been disabled platform-wide.',
        });
      },
      error: (err) => {
        this.saving = false;
        this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Failed to update the setting.' });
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
          summary: 'Saved',
          detail: value > 0 ? `Chat history older than ${value} day(s) will be purged automatically.` : 'Chat history retention disabled — messages are kept forever.',
        });
      },
      error: (err) => {
        this.savingRetention = false;
        this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Failed to update the setting.' });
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
          summary: 'Saved',
          detail: nextValue ? 'Notifications are now enabled for every bank.' : 'Notifications have been disabled platform-wide.',
        });
      },
      error: (err) => {
        this.savingNotifications = false;
        this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Failed to update the setting.' });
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
          summary: 'Saved',
          detail: value > 0 ? `Notifications older than ${value} day(s) will be purged automatically.` : 'Notification retention disabled — notifications are kept forever.',
        });
      },
      error: (err) => {
        this.savingNotificationRetention = false;
        this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Failed to update the setting.' });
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
        this.msg.add({ severity: 'success', summary: 'Saved', detail: `Uploads are now capped at ${value}MB.` });
      },
      error: (err) => {
        this.savingUploadSize = false;
        this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Failed to update the setting.' });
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
        this.msg.add({ severity: 'success', summary: 'Saved', detail: `Lists now default to ${value} rows per page.` });
      },
      error: (err) => {
        this.savingPageSize = false;
        this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Failed to update the setting.' });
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
        this.msg.add({ severity: 'success', summary: 'Saved', detail: `Accounts now lock after ${value} failed login attempt(s).` });
      },
      error: (err) => {
        this.savingMaxLoginAttempts = false;
        this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Failed to update the setting.' });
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
        this.msg.add({ severity: 'success', summary: 'Saved', detail: 'Ticket SLA hours updated.' });
      },
      error: (err) => {
        this.savingSla = false;
        this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Failed to update the setting.' });
      },
    });
  }
}
