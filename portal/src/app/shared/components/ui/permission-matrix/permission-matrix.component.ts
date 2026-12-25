import { Component, Input, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormGroup, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TooltipModule } from 'primeng/tooltip';
import {
  PERMISSION_RESOURCES, NAVIGATION_RESOURCES, PLATFORM_RESTRICTED_RESOURCE_KEYS,
  PermissionResourceDef, PermissionActionDef, NavResourceDef, actionsInScope,
} from '../../../models/role.model';

/**
 * Single rendering of the permissions matrix — Sidebar Visibility toggles +
 * grouped Data Access cards — shared by the Create Role modal
 * (role-onboard-modal) and the Role Detail page's inline editor
 * (role-general). Previously each rendered the same `permissions` FormGroup
 * with completely different markup (cramped chip-rows capped at a modal's
 * max-w-4xl vs. a spacious card grid on the full-width detail page), so the
 * two editors didn't just look different — a fix/improvement made to one
 * silently never reached the other. This owns layout only; the caller still
 * builds the FormGroup itself (each screen's own initForm() already handles
 * per-caller-permission disabling, which stays screen-specific).
 */
@Component({
  selector: 'app-permission-matrix',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, TranslateModule, TooltipModule],
  templateUrl: './permission-matrix.component.html',
})
export class PermissionMatrixComponent {
  private translate = inject(TranslateService);

  /** A translated label, or the model's own English text when there is no translation yet. */
  private tl(key: string, fallback: string): string {
    const v = this.translate.instant(key);
    return v && v !== key ? v : fallback;
  }
  private slug(s: string): string { return s.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, ''); }
  groupLabel(group: string): string { return this.tl('PERM.GROUP.' + this.slug(group), group); }
  resLabel(r: PermissionResourceDef): string { return this.tl('PERM.RES.' + r.key, r.label); }
  navLabel(n: NavResourceDef): string { return this.tl('PERM.NAV.' + n.key, n.label); }
  actLabel(a: { key: string; label: string }): string { return this.tl('PERM.ACT.' + a.key + '_' + this.slug(a.label.replace(/'/g, '')), a.label); }
  actDesc(r: PermissionResourceDef, a: { key: string; description: string }): string { return this.tl('PERM.DESC.' + r.key + '.' + a.key, a.description); }

  /** The `permissions` sub-FormGroup — must already contain a `navigation`
   * child group plus one child group per resource key, matching
   * PERMISSION_RESOURCES/NAVIGATION_RESOURCES exactly (both callers build
   * this from the same two constants, so shape is guaranteed to match). */
  @Input({ required: true }) permissionsGroup!: FormGroup;
  /** 'edit' renders live checkboxes; 'view' renders read-only status icons
   * (values still come from the form's own current value either way — the
   * form is always populated with the role's real values regardless of
   * mode, so there's no separate view-mode data path to keep in sync). */
  @Input() mode: 'edit' | 'view' = 'edit';
  @Input() resources: PermissionResourceDef[] = PERMISSION_RESOURCES;
  @Input() navResources: NavResourceDef[] = NAVIGATION_RESOURCES;
  /** 'bank' hides the Platform section (a bank's role can never use it). */
  @Input() scope: 'platform' | 'bank' = 'platform';

  public searchQuery = '';
  /** Show only what is switched on (handy when reading a role). */
  public onlyOn = false;
  /** One section at a time, or '' for all. */
  public activeSection = '';

  private static readonly SECTION_ICONS: Record<string, string> = {
    'Home & Dashboard': 'pi-home', 'Customers': 'pi-id-card', 'Accounts & Cash': 'pi-wallet',
    'Loans': 'pi-file', 'Ledger': 'pi-book', 'Bank & Branches': 'pi-building-columns',
    'People & Access': 'pi-users', 'Support & Communication': 'pi-comments', 'Setup': 'pi-cog',
    'Reports & Audit': 'pi-chart-bar', 'Platform': 'pi-globe',
  };
  sectionIcon(group: string): string { return PermissionMatrixComponent.SECTION_ICONS[group] ?? 'pi-circle'; }

  /** Every section this role can use, in the catalogue's order. */
  get allGroups(): string[] {
    return [...new Set(this.resources.map(r => r.group))]
      .filter(g => this.scope === 'platform' || g !== 'Platform');
  }

  get resourceGroups(): string[] {
    return this.allGroups.filter(g => !this.activeSection || g === this.activeSection);
  }

  /** Menu items are their own section, shown last. */
  get showMenuSection(): boolean {
    return (!this.activeSection || this.activeSection === '__menu') && this.filteredNavResources.length > 0;
  }

  /** Switched on across every section (Platform excluded for a bank role). */
  get totalCount(): { granted: number; total: number } {
    // Same rule as permissionTally(): level settings are not counted.
    return this.allGroups.reduce((acc, g) => {
      for (const r of this.resourcesInGroup(g, true)) {
        if (r.key === 'hierarchy') continue;
        const c = this.resourceCount(r);
        acc = { granted: acc.granted + c.granted, total: acc.total + c.total };
      }
      return acc;
    }, { granted: 0, total: 0 });
  }

  get navOnCount(): number {
    return this.navResources.filter(n => !!this.navControl(n.key)?.value).length;
  }

  /** Why a switch can't be changed (shown on hover). */
  lockReason(resKey: string, actKey: string): string {
    if (resKey === 'hierarchy' && actKey === 'platformIdentity') return this.translate.instant('PERMISSIONS.LOCK_PLATFORM_ONLY');
    return this.translate.instant('PERMISSIONS.LOCK_NOT_YOURS');
  }

  /** Resources in a group that also match the current search query — a
   * group with zero matches is hidden entirely by the template. */
  resourcesInGroup(group: string, ignoreFilters = false): PermissionResourceDef[] {
    const q = ignoreFilters ? '' : this.searchQuery.trim().toLowerCase();
    return this.resources.filter(r => r.group === group
      && (!q || r.label.toLowerCase().includes(q) || this.resLabel(r).toLowerCase().includes(q)
          || actionsInScope(r, this.scope).some(a => this.actLabel(a).toLowerCase().includes(q)))
      && (ignoreFilters || !this.onlyOn || this.resourceCount(r).granted > 0));
  }

  /** The actions of a resource to show (all, or only those switched on). */
  visibleActions(res: PermissionResourceDef): PermissionActionDef[] {
    const acts = actionsInScope(res, this.scope);
    return this.onlyOn ? acts.filter(a => this.isChecked(res.key, a.key)) : acts;
  }

  groupMatchesSearch(group: string): boolean {
    return this.resourcesInGroup(group).length > 0;
  }

  navMatchesSearch(nav: NavResourceDef): boolean {
    const q = this.searchQuery.trim().toLowerCase();
    if (this.onlyOn && !this.navControl(nav.key)?.value) return false;
    return !q || nav.label.toLowerCase().includes(q) || this.navLabel(nav).toLowerCase().includes(q);
  }

  get filteredNavResources(): NavResourceDef[] {
    return this.navResources.filter(n => this.navMatchesSearch(n));
  }

  /** True once search filters out every group AND every nav item — drives
   * the "no permissions match" empty state. */
  get hasNoMatches(): boolean {
    if (this.activeSection === '__menu') return this.filteredNavResources.length === 0;
    return this.resourceGroups.length > 0
      && !this.resourceGroups.some(g => this.groupMatchesSearch(g))
      && this.filteredNavResources.length === 0;
  }

  /** True when the role this form represents IS a platform identity
   * (Platform Owner/Support — the 'hierarchy'/'platformIdentity' flag, see
   * role.model.ts). Drives the explanatory banner below: for this role only,
   * a checked box on a PLATFORM_RESTRICTED_RESOURCE_KEYS resource does NOT
   * mean standing access to a specific bank's data — see that constant's own
   * doc comment for why (self-escalation via roles:grantAny). An ordinary
   * bank-custom role never sees this; its checked boxes mean exactly what
   * they say. */
  get isPlatformIdentityRole(): boolean {
    return !!this.permissionsGroup.get(['hierarchy', 'platformIdentity'])?.value;
  }

  /** Whether checking this resource, on the role currently open, is subject
   * to the platform-restricted-resource gate above. */
  isGrantGated(resourceKey: string): boolean {
    return this.isPlatformIdentityRole && PLATFORM_RESTRICTED_RESOURCE_KEYS.has(resourceKey);
  }

  control(resourceKey: string, actionKey: string) {
    return this.permissionsGroup.get([resourceKey, actionKey]);
  }

  isChecked(resourceKey: string, actionKey: string): boolean {
    return !!this.control(resourceKey, actionKey)?.value;
  }

  isDisabled(resourceKey: string, actionKey: string): boolean {
    return !!this.control(resourceKey, actionKey)?.disabled;
  }

  navControl(navKey: string) {
    return this.permissionsGroup.get(['navigation', navKey]);
  }

  /** The sequence-number control for one nav item — sibling `navigationOrder`
   * FormGroup to `navigation`, built by the same caller (see role-general.
   * component.ts / role-onboard-modal.component.ts's initForm()). Absent
   * entirely on a very old role never re-saved since this feature shipped;
   * falls back to the resource's own NAVIGATION_RESOURCES default so the
   * input still shows a sane number rather than blank. */
  navOrderControl(navKey: string, fallback: number) {
    const ctrl = this.permissionsGroup.get(['navigationOrder', navKey]);
    if (ctrl && ctrl.value == null) ctrl.setValue(fallback, { emitEvent: false });
    return ctrl;
  }

  /** True when this item's sequence number collides with another item's —
   * see uniqueNavSequenceValidator(), which stamps this per-control error
   * on every offending control in the `navigationOrder` group. */
  isDuplicateSequence(navKey: string): boolean {
    return !!this.permissionsGroup.get(['navigationOrder', navKey])?.errors?.['duplicateSequence'];
  }

  /** The colliding sequence numbers themselves (e.g. [10, 50]) — drives the
   * banner naming exactly which numbers need to change, not just "something
   * collides". Empty when there's no duplicate. */
  get duplicateNavSequenceValues(): number[] {
    return this.permissionsGroup.get('navigationOrder')?.errors?.['duplicateNavSequence'] ?? [];
  }

  /** {granted, total} across a resource's own actions — lets a card header
   * show "3/5" instead of forcing an admin to scan every checkbox to know
   * a role's shape. */
  resourceCount(res: PermissionResourceDef): { granted: number; total: number } {
    const group = this.permissionsGroup.get(res.key) as FormGroup | null;
    const acts = actionsInScope(res, this.scope);
    const total = acts.length;
    if (!group) return { granted: 0, total };
    const granted = acts.filter(a => !!group.get(a.key)?.value).length;
    return { granted, total };
  }

  /** Same as resourceCount() but summed across every resource in a group —
   * drives the group header's own "12/34" badge. */
  groupCount(group: string, ignoreFilters = true): { granted: number; total: number } {
    return this.resourcesInGroup(group, ignoreFilters).reduce(
      (acc, res) => {
        const c = this.resourceCount(res);
        return { granted: acc.granted + c.granted, total: acc.total + c.total };
      },
      { granted: 0, total: 0 },
    );
  }

  toggleAllActions(resourceKey: string, grant: boolean) {
    const group = this.permissionsGroup.get(resourceKey) as FormGroup | null;
    if (!group) return;
    const res = this.resources.find(r => r.key === resourceKey);
    const allowed = new Set(res ? actionsInScope(res, this.scope).map(a => a.key) : Object.keys(group.controls));
    Object.keys(group.controls).filter(a => allowed.has(a)).forEach(action => {
      const ctrl = group.get(action);
      if (ctrl && !ctrl.disabled) ctrl.setValue(grant);
    });
  }

  toggleAllInGroup(group: string, grant: boolean) {
    // Level settings ("manager level" etc.) are deliberate choices, never part of "all".
    this.resourcesInGroup(group, true).filter(r => r.key !== 'hierarchy').forEach(res => this.toggleAllActions(res.key, grant));
  }

  toggleAllNav(grant: boolean) {
    this.filteredNavResources.forEach(nav => {
      const ctrl = this.navControl(nav.key);
      if (ctrl && !ctrl.disabled) ctrl.setValue(grant);
    });
  }
}
