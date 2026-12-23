import { IsUUID, IsOptional, IsString, MaxLength, IsArray, ValidateNested, ArrayMaxSize } from 'class-validator';
import { Type } from 'class-transformer';
import { AttachmentDto } from '../../../common/uploads/attachment.dto';

/** Send to a chat (conversationId) or to a person (recipientId — the
 * one-to-one chat is found or started). */
export class SendChatMessageDto {
  @IsOptional()
  @IsUUID('4')
  conversationId?: string;

  @IsOptional()
  @IsUUID('4')
  recipientId?: string;

  @IsOptional()
  @IsUUID('4')
  replyToId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  message?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => AttachmentDto)
  attachments?: AttachmentDto[];
}
