import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-empty-state',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './empty-state.component.html',
})
export class EmptyStateComponent {
  @Input() icon    = 'pi-inbox';
  @Input() title   = 'COMMON.NO_DATA';
  @Input() message?: string;
}
