import { Component, OnInit, OnDestroy, ChangeDetectorRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { NetworkService } from '../../../../core/services/network.service';
import { Subscription } from 'rxjs';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';

@Component({
  selector: 'app-offline-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule, ModalShellComponent],
  templateUrl: './offline-modal.component.html',
})
export class OfflineModalComponent implements OnInit, OnDestroy {
  private networkService = inject(NetworkService);
  private cdr = inject(ChangeDetectorRef); // 🚀 Inject the Change Detector
  private sub!: Subscription;

  public isOffline = false;

  ngOnInit() {
    this.sub = this.networkService.isOnline$.subscribe(isOnline => {
      this.isOffline = !isOnline;
      // 🚀 THE SLEDGEHAMMER: Force Angular to redraw the screen immediately
      this.cdr.detectChanges(); 
    });
  }

  ngOnDestroy() {
    if (this.sub) {
      this.sub.unsubscribe();
    }
  }
}