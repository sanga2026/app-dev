import { PartialType } from '@nestjs/swagger';
import { CreateBranchDto } from './create-branch.dto';

/**
 * PartialType clones every field on CreateBranchDto and makes it optional —
 * nothing else to add here. bankId/ifsc are further rejected at runtime by
 * BranchesService.update()'s `immutableFields` check even though the DTO
 * itself accepts them (matches UpdateBankDto's exact same reasoning).
 *
 * This used to OmitType(['bankId', 'ifsc']) instead — which is the WRONG
 * pattern under this app's global ValidationPipe({forbidNonWhitelisted:
 * true}): omitting a field from the DTO doesn't just make it "not
 * checkable", it makes the whole request get REJECTED at the validation
 * layer the instant either field is present at all, before the request
 * ever reaches the service. That meant BranchesService.update()'s own
 * immutableFields comparison could never actually run — an attempted
 * bankId/ifsc change never got the friendly "these are locked" message,
 * it just 400'd on "property bankId should not exist" instead, and the
 * business-logic violation never reached System Logs either.
 */
export class UpdateBranchDto extends PartialType(CreateBranchDto) {}
