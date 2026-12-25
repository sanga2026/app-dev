import { AfterViewInit, Component, ElementRef, EventEmitter, HostListener, Input, OnChanges, OnDestroy, OnInit, Output, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { AuthService } from '../../../../features/auth/auth.service';
import { roleChoice, levelForRole, RoleBlock } from '../../../utils/can-manage-user.util';
import { permissionTally } from '../../../models/role.model';

export interface PickableRole {
  id: string; role: string; name: string;
  isSystemRole: boolean; isActive?: boolean; bankId: string | null;
  description?: string | null; permissions?: any;
}

interface RoleRow {
  role: PickableRole;
  ok: boolean;
  reason?: RoleBlock;
  level: string | null;
  permissions: number;
}

/**
 * Pick the role for a user: a search box that opens a short list (the first
 * 10, then whatever matches what is typed). Roles the signed-in person may not
 * give (above their level, wider than their own, platform-only, needs a
 * branch) stay in the list but locked, with the reason. The list floats over
 * the window (fixed position) so a long role list never stretches the form.
 */
@Component({
  selector: 'app-role-picker',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './role-picker.component.html',
})
export class RolePickerComponent implements OnInit, OnChanges, AfterViewInit, OnDestroy {
  private auth = inject(AuthService);

  @Input() roles: PickableRole[] = [];
  @Input() value: string | null = null;
  /** Where the user sits — decides the level each role lands on. */
  @Input() bankId: string | null = null;
  @Input() branchId: string | null = null;
  @Input() loading = false;
  @Input() invalid = false;
  @Output() valueChange = new EventEmitter<PickableRole | null>();

  @ViewChild('box') box?: ElementRef<HTMLElement>;
  @ViewChild('panelEl') panelEl?: ElementRef<HTMLElement>;
  private host = inject(ElementRef<HTMLElement>);

  query = '';
  open = false;
  active = 0;
  panel = { top: 0, left: 0, width: 0, up: false };
  static readonly SHOWN = 10;
  get innerHeight(): number { return window.innerHeight; }

  private allRows(): RoleRow[] {
    const me = this.auth.getUserProfile();
    const target = { bankId: this.bankId, branchId: this.branchId };
    return this.roles
      .filter(r => r.isActive !== false)
      .map(r => {
        const c = roleChoice(me, r, target);
        return {
          role: r, ok: c.ok, reason: c.reason,
          level: levelForRole(r, target),
          permissions: permissionTally(r.permissions, r.permissions?.hierarchy?.platformIdentity ? 'platform' : 'bank').granted,
        };
      })
      // Roles you can give first; then Standard before Custom; then by name.
      .sort((a, b) => Number(b.ok) - Number(a.ok)
        || Number(b.role.isSystemRole) - Number(a.role.isSystemRole)
        || a.role.name.localeCompare(b.role.name));
  }

  /** What the open list shows: first 10, or every match for the typed text. */
  get rows(): RoleRow[] {
    const q = this.searchText;
    const all = this.allRows();
    if (!q) return all.slice(0, RolePickerComponent.SHOWN);
    return all.filter(r => r.role.name.toLowerCase().includes(q) || (r.role.description ?? '').toLowerCase().includes(q));
  }

  get moreCount(): number {
    return this.searchText ? 0 : Math.max(0, this.allRows().length - RolePickerComponent.SHOWN);
  }

  /** Typed text; the chosen role's own name in the box counts as nothing typed. */
  private get searchText(): string {
    const q = this.query.trim().toLowerCase();
    const name = this.selected?.role.name.toLowerCase();
    return q && q !== name ? q : '';
  }

  get selected(): RoleRow | null {
    return this.allRows().find(r => r.role.id === this.value) ?? null;
  }

  openList() {
    if (this.loading) return;
    this.place();
    this.open = true;
    const i = this.rows.findIndex(r => r.role.id === this.value);
    this.active = i >= 0 ? i : Math.max(0, this.rows.findIndex(r => r.ok));
  }

  close() { this.open = false; this.query = this.selected?.role.name ?? ''; }

  ngOnChanges() { if (!this.open) this.query = this.selected?.role.name ?? ''; }

  onType() { if (!this.open) this.openList(); this.active = Math.max(0, this.rows.findIndex(r => r.ok)); }

  onKey(e: KeyboardEvent) {
    const rows = this.rows;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!this.open) { this.openList(); return; }
      const step = e.key === 'ArrowDown' ? 1 : -1;
      for (let n = 0, i = this.active; n < rows.length; n++) {
        i = (i + step + rows.length) % rows.length;
        if (rows[i].ok) { this.active = i; break; }
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (this.open && rows[this.active]) this.pick(rows[this.active]);
      else this.openList();
    } else if (e.key === 'Escape' && this.open) {
      e.preventDefault(); e.stopPropagation(); this.close();
    }
  }

  pick(row: RoleRow) {
    if (!row.ok || this.loading) return;
    this.value = row.role.id;
    this.valueChange.emit(row.role);
    this.close();
  }

  clear(e: Event) {
    e.stopPropagation();
    this.value = null;
    this.query = '';
    this.valueChange.emit(null);
  }

  /** Float the list under the box, or above it when there is no room below. */
  private place() {
    const el = this.box?.nativeElement; if (!el) return;
    const r = el.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    const up = below < 320 && r.top > below;
    this.panel = { top: up ? r.top - 6 : r.bottom + 6, left: r.left, width: r.width, up };
  }

  @HostListener('document:mousedown', ['$event'])
  onDocDown(e: MouseEvent) {
    const t = e.target as Node;
    if (this.open && !this.host.nativeElement.contains(t) && !this.panelEl?.nativeElement.contains(t)) this.close();
  }

  @HostListener('window:resize') onResize() { if (this.open) this.place(); }

  // The window body scrolls, not the page: listen in capture mode so the list
  // follows the box wherever the scroll happens.
  private onAnyScroll = (e: Event) => {
    if (!this.open) return;
    const t = e.target as Node;
    if (t instanceof Node && this.panelEl?.nativeElement.contains(t)) return;
    this.place();
  };
  ngOnInit() { document.addEventListener('scroll', this.onAnyScroll, true); }
  ngAfterViewInit() { if (this.panelEl) document.body.appendChild(this.panelEl.nativeElement); }
  ngOnDestroy() {
    document.removeEventListener('scroll', this.onAnyScroll, true);
    const node = this.panelEl?.nativeElement;
    if (node?.parentNode) node.parentNode.removeChild(node);
  }

  trackById = (_: number, r: RoleRow) => r.role.id;
}
