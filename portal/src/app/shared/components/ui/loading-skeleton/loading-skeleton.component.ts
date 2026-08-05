import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-loading-skeleton',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './loading-skeleton.component.html',
})
export class LoadingSkeletonComponent {
  @Input() lines = 4;
  @Input() gap   = 3;

  readonly widths = ['100%', '85%', '92%', '75%', '88%', '96%', '80%', '90%'];

  get widthSlice() {
    return this.widths.slice(0, this.lines);
  }
}
