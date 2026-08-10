import { PartialType } from '@nestjs/swagger';
import { CreatePromotionDto } from './create-promotion.dto';

/**
 * Every field editable except `code` — see CreatePromotionDto's comment on
 * why the code is immutable once created. `isActive` is deliberately NOT
 * here either — only ever toggled through the dedicated PATCH .../status
 * route (PromotionsService.setActive()), same convention
 * UpdateSubscriptionPlanDto already established.
 *
 * Plain PartialType (not OmitType) — see UpdateSubscriptionPlanDto's own
 * doc comment for why; PromotionsService.update() enforces the `code`
 * immutability itself.
 */
export class UpdatePromotionDto extends PartialType(CreatePromotionDto) {}
