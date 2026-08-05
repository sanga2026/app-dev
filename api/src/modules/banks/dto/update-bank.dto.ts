// src/modules/banks/dto/update-bank.dto.ts

import { PartialType } from '@nestjs/swagger';
import { CreateBankDto } from './create-bank.dto';

/**
 * PartialType clones every field on CreateBankDto and makes it optional —
 * nothing else to add here. A subset of the inherited fields (slug,
 * taxIdentifier, ifscPrefix, etc.) are further rejected at runtime by
 * BanksService.update()'s `immutableFields` check even though the DTO
 * itself accepts them; see that method for why they can't just be
 * `@IsOptional()`-removed here (the same DTO also has to fully validate a
 * value that IS allowed to change on other fields).
 *
 * Deploy status and subscription plan are NOT part of this DTO at all —
 * they're not "fields you're allowed to submit but only unchanged", they
 * must never be reachable through the generic bank profile update
 * endpoint. Use POST /banks/:id/deploy, /undeploy, and the subscription
 * endpoints instead.
 */
export class UpdateBankDto extends PartialType(CreateBankDto) {}
