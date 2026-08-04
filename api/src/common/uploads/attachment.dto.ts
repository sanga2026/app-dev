import { IsString, IsNotEmpty, IsNumber } from 'class-validator';
import { UploadedAttachment } from './uploads.util';

/** Shared shape for every "attachments" array in the app — tickets, customer
 * KYC documents, loan supporting documents, chat file shares — all validate
 * against this one class instead of each DTO redefining its own copy. */
export class AttachmentDto implements UploadedAttachment {
  @IsString() @IsNotEmpty() url: string;
  @IsString() @IsNotEmpty() filename: string;
  @IsString() @IsNotEmpty() mimeType: string;
  @IsNumber() size: number;
  @IsString() @IsNotEmpty() uploadedAt: string;
  @IsString() @IsNotEmpty() uploadedBy: string;
}
