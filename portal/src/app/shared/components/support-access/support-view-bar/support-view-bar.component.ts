import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { SupportViewService, SupportViewState } from '../../../../core/support-view/support-view.service';

/** The strip at the top of every page while a platform user works inside a
 * bank under an approved request: which bank, view-only or not, time left,
 * that every page is recorded, and the way out. */
@Component({
  selector: 'app-support-view-bar',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './support-view-bar.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SupportViewBarComponent implements OnInit, OnDestroy {
  private view = inject(SupportViewService);
  private cdr = inject(ChangeDetectorRef);
  state: SupportViewState | null = null;
  minutesLeft = 0;
  leaving = false;
  private tick: any;

  ngOnInit(): void {
    this.state = this.view.state;
    this.update();
    this.tick = setInterval(() => this.update(), 30_000);
    this.view.startTimer();
  }

  ngOnDestroy(): void {
    clearInterval(this.tick);
  }

  private update(): void {
    if (!this.state) return;
    this.minutesLeft = Math.max(0, Math.ceil((new Date(this.state.expiresAt).getTime() - Date.now()) / 60_000));
    this.cdr.markForCheck();
  }

  get timeLeft(): { h: number; m: number } {
    return { h: Math.floor(this.minutesLeft / 60), m: this.minutesLeft % 60 };
  }

  async leave(): Promise<void> {
    if (this.leaving) return;
    this.leaving = true;
    this.cdr.markForCheck();
    await this.view.exit();
  }
}
