import { IsOptional, IsUUID } from 'class-validator';

/** Open Account window: checks the picked customer (and product) early. */
export class AccountOpenCheckDto {
  @IsUUID()
  customerId: string;

  @IsOptional()
  @IsUUID()
  productId?: string;
}
