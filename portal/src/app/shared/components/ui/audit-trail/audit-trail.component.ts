import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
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
 */
@Component({
  selector: 'app-audit-trail',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './audit-trail.component.html',
})
export class AuditTrailComponent {
  @Input() label = '';
  @Input() actor: AuditActor | null | undefined;
  @Input() date: string | Date | null | undefined;
}
