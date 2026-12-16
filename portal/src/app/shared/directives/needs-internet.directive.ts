import { Directive, ElementRef, OnDestroy, OnInit, Renderer2, effect, inject } from '@angular/core';
import { MessageService } from 'primeng/api';
import { TranslateService } from '@ngx-translate/core';
import { OfflineService } from '../../core/offline/offline.service';

/**
 * Marks an action that cannot work without the internet (withdrawals,
 * transfers, closures, edits). While the PC is offline the element is shown
 * dimmed with a "needs internet" tooltip, and a click is stopped before it
 * reaches the button, with a short message instead.
 *
 *   <app-button appNeedsInternet ... (onClick)="close()"></app-button>
 */
@Directive({ selector: '[appNeedsInternet]', standalone: true })
export class NeedsInternetDirective implements OnInit, OnDestroy {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly renderer = inject(Renderer2);
  private readonly offline = inject(OfflineService);
  private readonly msg = inject(MessageService, { optional: true });
  private readonly translate = inject(TranslateService);
  private readonly stop = (ev: Event) => {
    if (this.offline.online()) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    this.msg?.add({
      severity: 'warn',
      summary: this.translate.instant('OFFLINE.SCREEN.NEEDS_INTERNET_TITLE'),
      detail: this.translate.instant('OFFLINE.NEEDS_INTERNET'),
      life: 5000,
    });
  };

  constructor() {
    effect(() => {
      const off = !this.offline.online();
      const host = this.el.nativeElement;
      if (off) {
        this.renderer.addClass(host, 'opacity-50');
        this.renderer.addClass(host, 'cursor-not-allowed');
        this.renderer.setAttribute(host, 'title', this.translate.instant('OFFLINE.NEEDS_INTERNET'));
        this.renderer.setAttribute(host, 'data-needs-internet', 'true');
      } else {
        this.renderer.removeClass(host, 'opacity-50');
        this.renderer.removeClass(host, 'cursor-not-allowed');
        this.renderer.removeAttribute(host, 'title');
        this.renderer.removeAttribute(host, 'data-needs-internet');
      }
    });
  }

  ngOnInit(): void {
    // Capture phase, so the click never reaches the button's own handler.
    this.el.nativeElement.addEventListener('click', this.stop, true);
  }

  ngOnDestroy(): void {
    this.el.nativeElement.removeEventListener('click', this.stop, true);
  }
}
