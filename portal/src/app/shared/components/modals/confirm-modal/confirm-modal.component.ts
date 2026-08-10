import { Component, Input, Output, EventEmitter, OnInit, OnDestroy, ElementRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-confirm-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './confirm-modal.component.html',
})
export class ConfirmModalComponent implements OnInit, OnDestroy {
  // 🎛️ State Controls
  @Input() visible: boolean = false;
  @Input() isProcessing: boolean = false;

  // 📝 Text Configuration — empty means "use the component's own translated default" (see template)
  @Input() title: string = '';
  @Input() confirmText: string = '';
  @Input() processingText: string = '';
  @Input() cancelText: string = '';

  // 📡 Event Emitters
  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() confirm = new EventEmitter<void>();

  // 🚀 Inject ElementRef to manipulate the DOM
  private el = inject(ElementRef);

  ngOnInit() {
    // 🚀 TELEPORTATION: Move this component to the <body> tag to escape CSS inheritance traps
    document.body.appendChild(this.el.nativeElement);
  }

  ngOnDestroy() {
    // 🧹 CLEANUP: Remove the element from the DOM when navigating away to prevent memory leaks
    if (this.el.nativeElement && this.el.nativeElement.parentNode) {
      this.el.nativeElement.parentNode.removeChild(this.el.nativeElement);
    }
  }

  public close() {
    if (this.isProcessing) return; // Lock the modal while API is running
    this.visible = false;
    this.visibleChange.emit(this.visible); // Supports two-way binding: [(visible)]
  }

  public onConfirm() {
    this.confirm.emit();
  }
}