import { PartialType, OmitType } from '@nestjs/swagger';
import { CreateBankProductDto } from './create-bank-product.dto';

// Core identifiers stay immutable via generic update — bankId/productCode/id are
// locked (also stripped defensively in the controller before this DTO validates).
export class UpdateBankProductDto extends PartialType(
  OmitType(CreateBankProductDto, ['bankId', 'productCode'] as const),
) {}
