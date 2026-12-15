import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';

interface ChannelStatus {
  configured: boolean;
  enabled: boolean;
  templates?: string[];
  fallback?: boolean;
  host?: string | null;
  from?: string | null;
  verified?: boolean | null;
  checkedAt?: string | null;
  lastError?: string | null;
}

interface MessagingStatus {
  email: ChannelStatus;
  sms: ChannelStatus;
  whatsapp: ChannelStatus;
}

type Channel = 'EMAIL' | 'SMS' | 'WHATSAPP';
type Health = 'OK' | 'FAILING' | 'UNCHECKED' | 'NOT_SET' | 'OFF';

/**
 * "Is email/SMS actually reaching people?" — the provider connection behind
 * the on/off switches above it. Shows only whether each piece is set and
 * the last result (never passwords or keys), and sends a test message to
 * the signed-in owner's own email/phone by default.
 */
@Component({
  selector: 'app-messaging-status',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './messaging-status.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MessagingStatusComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly msg = inject(MessageService);
  private readonly translate = inject(TranslateService);

  readonly status = signal<MessagingStatus | null>(null);
  readonly loading = signal(false);
  readonly busy = signal<Channel | 'VERIFY' | null>(null);
  readonly lastResult = signal<{ channel: Channel; delivered: boolean; to: string | null; reason: string | null } | null>(null);

  testEmail = '';
  testPhone = '';

  readonly channels: { key: Channel; field: keyof MessagingStatus; icon: string }[] = [
    { key: 'EMAIL', field: 'email', icon: 'pi-envelope' },
    { key: 'SMS', field: 'sms', icon: 'pi-mobile' },
    { key: 'WHATSAPP', field: 'whatsapp', icon: 'pi-whatsapp' },
  ];

  ngOnInit() {
    this.load();
  }

  load() {
    this.loading.set(true);
    this.http.get<{ data: MessagingStatus }>('/platform/messaging/status').subscribe({
      next: (r) => {
        this.status.set(r.data);
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }

  health(c: ChannelStatus | undefined, key: Channel): Health {
    if (!c) return 'NOT_SET';
    if (!c.enabled) return 'OFF';
    if (!c.configured) return 'NOT_SET';
    if (key !== 'EMAIL') return 'UNCHECKED';
    return c.verified === true ? 'OK' : c.verified === false ? 'FAILING' : 'UNCHECKED';
  }

  healthClass(h: Health): string {
    return {
      OK: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
      FAILING: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300',
      UNCHECKED: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300',
      NOT_SET: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
      OFF: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
    }[h];
  }

  verifyEmail() {
    this.busy.set('VERIFY');
    this.http.post<{ success: boolean; data: ChannelStatus }>('/platform/messaging/verify-email', {}).subscribe({
      next: (r) => {
        const s = this.status();
        if (s) this.status.set({ ...s, email: { ...s.email, ...r.data } });
        this.busy.set(null);
      },
      error: () => this.busy.set(null),
    });
  }

  sendTest(channel: Channel) {
    this.busy.set(channel);
    const body: Record<string, string> = { channel };
    if (channel === 'EMAIL' && this.testEmail.trim()) body['email'] = this.testEmail.trim();
    if (channel !== 'EMAIL' && this.testPhone.trim()) body['phone'] = this.testPhone.replace(/\s/g, '');
    this.http
      .post<{ data: { channel: Channel; delivered: boolean; to: string | null; reason: string | null } }>('/platform/messaging/test', body)
      .subscribe({
        next: (r) => {
          this.lastResult.set(r.data);
          this.busy.set(null);
          this.msg.add({
            severity: r.data.delivered ? 'success' : 'warn',
            summary: this.translate.instant(r.data.delivered ? 'MESSAGING_STATUS.TEST_SENT' : 'MESSAGING_STATUS.TEST_FAILED'),
            detail: r.data.delivered ? (r.data.to ?? '') : (r.data.reason ?? ''),
          });
          if (channel === 'EMAIL') this.load();
        },
        error: () => this.busy.set(null),
      });
  }
}
