import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { ModalShellComponent } from '../modal-shell/modal-shell.component';

/** The list of keyboard shortcuts (opened with "?" anywhere). */
@Component({
  selector: 'app-keyboard-help',
  standalone: true,
  imports: [CommonModule, TranslateModule, ModalShellComponent],
  templateUrl: './keyboard-help.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class KeyboardHelpComponent {
  @Input() visible = false;
  @Output() visibleChange = new EventEmitter<boolean>();

  readonly groups = [
    { title: 'KEYBOARD.GROUP.MOVE', rows: [
      { keys: ['Alt', 'S'], text: 'KEYBOARD.SIDEBAR' },
      { keys: ['Alt', 'M'], text: 'KEYBOARD.PAGE' },
      { keys: ['Alt', 'B'], text: 'KEYBOARD.COLLAPSE' },
      { keys: ['/'], text: 'KEYBOARD.SEARCH' },
      { keys: ['Ctrl', 'K'], text: 'KEYBOARD.QUICK_SEARCH' },
      { keys: ['Tab'], text: 'KEYBOARD.TAB' },
    ] },
    { title: 'KEYBOARD.GROUP.LISTS', rows: [
      { keys: ['↑', '↓'], text: 'KEYBOARD.ROWS' },
      { keys: ['Enter'], text: 'KEYBOARD.OPEN' },
      { keys: ['Home', 'End'], text: 'KEYBOARD.FIRST_LAST' },
      { keys: ['←'], text: 'KEYBOARD.BACK_TO_MENU' },
      { keys: ['→'], text: 'KEYBOARD.MENU_TO_PAGE' },
    ] },
    { title: 'KEYBOARD.GROUP.TABS', rows: [
      { keys: ['←', '→'], text: 'KEYBOARD.TABS' },
      { keys: ['Esc'], text: 'KEYBOARD.CLOSE' },
      { keys: ['Alt', '←'], text: 'KEYBOARD.BROWSER_BACK' },
      { keys: ['?'], text: 'KEYBOARD.HELP' },
    ] },
  ];

  close(): void { this.visibleChange.emit(false); }
}
