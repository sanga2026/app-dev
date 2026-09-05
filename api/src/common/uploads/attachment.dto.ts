import { IsString, IsNotEmpty, IsNumber, IsOptional } from 'class-validator';
import { UploadedAttachment } from './uploads.util';

/** Shared shape for every "attachments" array in the app — tickets, customer
 * KYC documents, loan supporting documents, chat file shares — all validate
 * against this one class instead of each DTO redefining its own copy. */
export class AttachmentDto implements UploadedAttachment {
  @IsString() @IsNotEmpty() url: string;
  // Optional so payloads written before the storage abstraction (and any
  // client that still round-trips an older attachment object) keep validating.
  // The global forbidNonWhitelisted pipe means they must be DECLARED here even
  // though they are optional, or a client echoing them back gets a 400.
  @IsOptional() @IsString() storageKey?: string;
  @IsOptional() @IsString() storageDriver?: string;
  @IsString() @IsNotEmpty() filename: string;
  @IsString() @IsNotEmpty() mimeType: string;
  @IsNumber() size: number;
  @IsString() @IsNotEmpty() uploadedAt: string;
  @IsString() @IsNotEmpty() uploadedBy: string;
}
