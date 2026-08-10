import { PartialType } from '@nestjs/swagger';
import { CreateBankProductDto } from './create-bank-product.dto';

/**
 * PartialType clones every field on CreateBankProductDto and makes it
 * optional — deliberately NOT OmitType(['bankId', 'productCode']). Under
 * this app's global ValidationPipe({forbidNonWhitelisted: true}), omitting
 * a field from the DTO doesn't just make it "not checkable" — it makes the
 * whole request get REJECTED the instant that field is present at all,
 * before it ever reaches BankProductService.updateProduct()'s own
 * lockedFields comparison. That would turn an attempted bankId/productCode
 * change into a generic "property X should not exist" 400 instead of the
 * service's friendly "cannot be altered" message. Matches
 * UpdateCustomerDto/UpdateBranchDto's identical fix.
 */
export class UpdateBankProductDto extends PartialType(CreateBankProductDto) {}
