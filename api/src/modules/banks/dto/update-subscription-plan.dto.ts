import { PartialType, OmitType } from '@nestjs/swagger';
import { CreateSubscriptionPlanDto } from './create-subscription-plan.dto';

/**
 * Every field editable except `code` — see CreateSubscriptionPlanDto's
 * comment on why the code is treated as immutable once a plan exists.
 * `isActive` is deliberately NOT here either — it's only ever toggled
 * through the dedicated PATCH .../status route (SubscriptionPlansService
 * .setActive()), mirroring the same pattern BanksService uses for
 * deploymentStatus (a lifecycle flag shouldn't be smuggled through a
 * generic profile-edit payload).
 */
export class UpdateSubscriptionPlanDto extends PartialType(
  OmitType(CreateSubscriptionPlanDto, ['code'] as const),
) {}
