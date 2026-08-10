// src/modules/customers/dto/update-customer.dto.ts

import { PartialType } from '@nestjs/swagger';
import { CreateCustomerDto } from './create-customer.dto';

/**
 * PartialType clones every field on CreateCustomerDto and makes it optional
 * — nothing else to add here. bankId/branchId/governmentId/governmentIdType/
 * customerNumber are further rejected at runtime by CustomersService
 * .update()'s `lockedFields` check even though the DTO itself accepts them
 * (matches UpdateBankDto/UpdateBranchDto's exact same reasoning).
 *
 * This used to OmitType(['bankId','branchId','governmentId',
 * 'governmentIdType']) instead — which is the wrong pattern under this
 * app's global ValidationPipe({forbidNonWhitelisted: true}): omitting a
 * field from the DTO doesn't just make it "not checkable", it makes the
 * whole request get REJECTED at the validation layer the instant any of
 * those fields is present at all, before the request ever reaches the
 * service. That meant CustomersService.update()'s own lockedFields
 * comparison could never actually run for those 4 fields — an attempted
 * change never got the friendly "Permanent operational keys cannot be
 * altered" message, it just 400'd on "property X should not exist" instead.
 */
export class UpdateCustomerDto extends PartialType(CreateCustomerDto) {}
