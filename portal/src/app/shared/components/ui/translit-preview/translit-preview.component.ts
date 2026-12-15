import { Component, Input, ChangeDetectionStrategy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { TransliterationService } from '../../../../core/services/transliteration.service';

/**
 * What this field will actually be saved as, shown while it is being typed.
 *
 * Sits directly under an input so the clerk reads the Kannada as they go and
 * fixes their spelling before moving on, rather than discovering at the end
 * that a name came out wrong. The arrow carries the whole meaning — spelling
 * out "will be saved" after every field said the same thing six times over. Renders nothing at all when there is nothing to
 * say — the branch keeps names in English only, the field is empty, or it is
 * already in script —
 * so it never adds noise to a form that does not need it.
 */
@Component({
  selector: 'app-translit-preview',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p *ngIf="converted as out"
       class="mt-1 flex items-center gap-1.5 text-[11px] animate-fade-in-up">
      <i class="pi pi-arrow-right text-[8px] text-primary-400"></i>
      <span class="font-semibold text-primary-700 dark:text-primary-300">{{ out }}</span>
    </p>
  `,
})
export class TranslitPreviewComponent {
  private translit = inject(TransliterationService);

  /** The raw text as typed. */
  @Input() text: string | null | undefined;

  get converted(): string | null {
    return this.translit.preview(this.text);
  }
}
