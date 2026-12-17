import { ChangeDetectionStrategy, Component, Input, OnChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { TranslateModule } from '@ngx-translate/core';
import { MessageChannel, MessagePreview } from '../../../shared/services/message-templates.service';

type Device = 'phone' | 'desktop';
interface Piece { text: string; bold: boolean }

/**
 * How a message looks where it is read: an SMS in the phone's messages
 * app, a WhatsApp chat, or an email in a phone mail app / a browser.
 * The text comes from the server's preview (sample values filled in).
 */
@Component({
  selector: 'app-message-preview',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './message-preview.component.html',
  styleUrl: './message-preview.component.scss',
})
export class MessagePreviewComponent implements OnChanges {
  private sanitizer = inject(DomSanitizer);

  @Input() channel: MessageChannel = 'EMAIL';
  @Input() preview: MessagePreview | null = null;
  /** Shown as the sender: bank name (email/WhatsApp) or SMS sender id. */
  @Input() sender = '';
  /** Let the user switch an email between phone and desktop. */
  @Input() allowDesktop = true;

  device: Device = 'phone';
  html: SafeHtml | null = null;
  lines: Piece[][] = [];
  readonly now = new Date();

  ngOnChanges() {
    // The server escapes every value and keeps only safe links.
    this.html = this.preview?.html ? this.sanitizer.bypassSecurityTrustHtml(this.preview.html) : null;
    this.lines = this.toLines(this.preview?.text ?? '');
    if (this.channel !== 'EMAIL') this.device = 'phone';
  }

  /** WhatsApp *bold*; plain text otherwise, line by line. */
  private toLines(text: string): Piece[][] {
    return text.split('\n').map((line) => {
      if (this.channel !== 'WHATSAPP') return [{ text: line, bold: false }];
      const out: Piece[] = [];
      line.split(/(\*[^*\n]+\*)/g).forEach((part) => {
        if (!part) return;
        const b = /^\*[^*]+\*$/.test(part);
        out.push({ text: b ? part.slice(1, -1) : part, bold: b });
      });
      return out.length ? out : [{ text: '', bold: false }];
    });
  }

  get initials(): string {
    return (this.sender || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  }

  /** Indian SMS show a 6-letter sender id like "AD-KSBANK". */
  get smsSender(): string {
    const id = (this.sender || 'BANK').replace(/[^A-Za-z]/g, '').slice(0, 6).toUpperCase().padEnd(6, 'X');
    return `AD-${id}`;
  }
}
