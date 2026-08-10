import { PartialType } from '@nestjs/swagger';
import { CreateSubscriptionPlanDto } from './create-subscription-plan.dto';

/**
 * Every field editable except `code` — see CreateSubscriptionPlanDto's
 * comment on why the code is treated as immutable once a plan exists.
 * `isActive` is deliberately NOT here either — it's only ever toggled
 * through the dedicated PATCH .../status route (SubscriptionPlansService
 * .setActive()), mirroring the same pattern BanksService uses for
 * deploymentStatus (a lifecycle flag shouldn't be smuggled through a
 * generic profile-edit payload).
 *
 * Plain PartialType (not OmitType) so a client resending the full loaded
 * plan unchanged isn't rejected outright by the global forbidNonWhitelisted
 * ValidationPipe — SubscriptionPlansService.update() enforces the `code`
 * immutability itself with a friendly message instead (see
 * feedback_omittype_forbidnonwhitelisted_bug in project memory).
 */
export class UpdateSubscriptionPlanDto extends PartialType(
  CreateSubscriptionPlanDto,
) {}
