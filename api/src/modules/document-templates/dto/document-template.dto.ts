import { IsBoolean, IsIn, IsObject, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { DOCUMENT_TYPES } from '../document-catalog';

export class CreateDocumentTemplateDto {
  @IsString() @MinLength(2) @MaxLength(150)
  name: string;

  @IsOptional() @IsString() @MaxLength(500)
  description?: string;

  @IsIn(DOCUMENT_TYPES as unknown as string[])
  documentType: string;

  /** Page setup + blocks; cleaned by sanitizeLayout() before saving. */
  @IsObject()
  layout: Record<string, unknown>;

  /** Platform only: also make this the standard form for its type. */
  @IsOptional() @IsBoolean()
  isDefault?: boolean;
}

export class UpdateDocumentTemplateDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(150)
  name?: string;

  @IsOptional() @IsString() @MaxLength(500)
  description?: string;

  @IsOptional() @IsObject()
  layout?: Record<string, unknown>;

  @IsOptional() @IsBoolean()
  isActive?: boolean;

  @IsOptional() @IsBoolean()
  isDefault?: boolean;
}

export class CopyDocumentTemplateDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(150)
  name?: string;
}

export class PreviewDocumentTemplateDto {
  @IsIn(DOCUMENT_TYPES as unknown as string[])
  documentType: string;

  @IsObject()
  layout: Record<string, unknown>;
}

export class SetDocumentDefaultDto {
  @IsIn(DOCUMENT_TYPES as unknown as string[])
  documentType: string;

  /** null → go back to the platform's standard form. */
  @IsOptional() @IsUUID()
  templateId?: string | null;
}
