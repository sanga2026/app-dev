import { IsArray, IsIn, IsOptional, IsString, IsUUID, MinLength, MaxLength, ArrayNotEmpty } from 'class-validator';
import { SUPPORT_ACCESS_DURATIONS } from '../support-view.util';
import { PLATFORM_RESTRICTED_RESOURCES } from '../../../common/constants/platform-restricted-resources.const';

export class CreateSupportAccessGrantDto {
  @IsUUID()
  bankId: string;

  // Optional — omit for a bank-wide request (Bank Admin decides). Set to
  // route the request to that ONE branch's own manager-tier staff instead
  // (see SupportAccessService.assertDecider()).
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsString()
  @MaxLength(1000)
  @MinLength(10, {
    message: 'Reason must be at least 10 characters — this is an audited exception, not a formality.',
  })
  reason: string;

  // A real ticket, not free text — resolved and ownership-checked
  // server-side in SupportAccessService.create(); ticketReference is then
  // derived from it, never taken directly from the client.
  @IsUUID()
  ticketId: string;

  @IsArray()
  @ArrayNotEmpty()
  @IsIn(Array.from(PLATFORM_RESTRICTED_RESOURCES), { each: true })
  resources: string[];

  @IsOptional()
  @IsIn(['READ_ONLY', 'READ_WRITE'])
  scope?: 'READ_ONLY' | 'READ_WRITE';

  // Minutes, capped server-side at 60 regardless of what's sent.
  @IsOptional()
  @IsIn(SUPPORT_ACCESS_DURATIONS)
  durationMinutes?: number;
}
