import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { AuditActor } from '../../../models/audit-actor.model';

/**
 * Renders one "Created By" / "Updated By" style field (label + actor name +
 * timestamp). The API has already resolved and masking-checked `actor` (see
 * audit-identity.util.ts) — this component only renders whatever it's given,
 * showing the translated "System" label when actor.isSystem is true, or a
 * plain dash when there's no actor at all (e.g. a field that was never set).
 * Two of these side by side is the standard "Created By" / "Updated By"
 * pair used across every detail page.
 *
 * The actor's name links to their own user-detail page whenever the API
 * included enough to build one (actor.id, plus bankId/branchId if they have
 * a tenant) — never for a masked "System" actor, and gracefully falls back
 * to plain text if an older/narrower endpoint didn't select bankId/branchId
 * on the relation (see AuditActor's own doc comment).
 */
@Component({
  selector: 'app-audit-trail',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslateModule],
  templateUrl: './audit-trail.component.html',
})
export class AuditTrailComponent {
  @Input() label = '';
  @Input() actor: AuditActor | null | undefined;
  @Input() date: string | Date | null | undefined;

  /** null when there's nothing to link to (no actor, masked, or the API
   * didn't select enough identity to resolve a route). */
  get actorLink(): any[] | null {
    const a = this.actor;
    if (!a || a.isSystem || !a.id) return null;
    if (a.branchId && a.bankId) return ['/banks', a.bankId, 'branches', a.branchId, 'staff', a.id];
    if (a.bankId) return ['/banks', a.bankId, 'users', a.id];
    return ['/users', a.id];
  }
}
