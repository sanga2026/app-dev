import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';
import { ALL_CHANNELS as MESSAGE_CHANNELS, MESSAGE_EVENTS, MESSAGE_LANGUAGES } from '../message-catalog';

const EVENTS = MESSAGE_EVENTS.map((e) => e.key);

export class CreateMessageTemplateDto {
  @IsString() @MinLength(2) @MaxLength(150)
  name: string;

  @IsIn(EVENTS)
  eventKey: string;

  @IsIn(MESSAGE_CHANNELS as unknown as string[])
  channel: string;

  @IsIn(MESSAGE_LANGUAGES as unknown as string[])
  language: string;

  /** Email only. */
  @IsOptional() @IsString() @MaxLength(200)
  subject?: string;

  @IsString() @MinLength(1) @MaxLength(5000)
  body: string;

  @IsOptional() @IsString() @MaxLength(120)
  providerTemplateId?: string;
}

export class UpdateMessageTemplateDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(150)
  name?: string;

  @IsOptional() @IsIn(MESSAGE_LANGUAGES as unknown as string[])
  language?: string;

  @IsOptional() @IsString() @MaxLength(200)
  subject?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(5000)
  body?: string;

  @IsOptional() @IsString() @MaxLength(120)
  providerTemplateId?: string;

  @IsOptional() @IsBoolean()
  isActive?: boolean;

  /** Platform only: send this one by default for its message, channel and language. */
  @IsOptional() @IsBoolean()
  isDefault?: boolean;
}

export class CopyMessageTemplateDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(150)
  name?: string;

  @IsOptional() @IsIn(MESSAGE_LANGUAGES as unknown as string[])
  language?: string;
}

export class PreviewMessageDto {
  @IsIn(EVENTS)
  eventKey: string;

  @IsIn(MESSAGE_CHANNELS as unknown as string[])
  channel: string;

  @IsOptional() @IsString() @MaxLength(200)
  subject?: string;

  @IsString() @MaxLength(5000)
  body: string;
}

export class SetMessageDefaultDto {
  @IsIn(EVENTS)
  eventKey: string;

  @IsIn(MESSAGE_CHANNELS as unknown as string[])
  channel: string;

  @IsIn(MESSAGE_LANGUAGES as unknown as string[])
  language: string;

  /** null → follow the platform's choice again. */
  @IsOptional() @IsUUID()
  templateId?: string | null;
}

export class SetMessageEnabledDto {
  @IsIn(EVENTS)
  eventKey: string;

  @IsIn(MESSAGE_CHANNELS as unknown as string[])
  channel: string;

  @IsBoolean()
  enabled: boolean;
}

export class SetMessagesEnabledDto {
  /** Switch every message of one audience section on or off at once. */
  @IsOptional() @IsString() @MaxLength(30)
  section?: string;

  @IsOptional() @IsIn(MESSAGE_CHANNELS as unknown as string[])
  channel?: string;

  @IsBoolean()
  enabled: boolean;
}

export class UpdateMessagePreferencesDto {
  @IsOptional() @IsIn(['BRANCH', ...MESSAGE_LANGUAGES])
  language?: string;

  @IsOptional() @IsString() @MaxLength(120)
  senderName?: string;

  @IsOptional() @IsString() @Matches(/^(#[0-9a-fA-F]{6})?$/)
  accentColor?: string;

  @IsOptional() @IsString() @MaxLength(300)
  emailFooter?: string;
}

export class MessageLogQueryDto {
  @IsOptional() @IsIn(MESSAGE_CHANNELS as unknown as string[])
  channel?: string;

  @IsOptional() @IsIn(['SENT', 'QUEUED', 'FAILED', 'SKIPPED'])
  status?: string;

  @IsOptional() @IsIn(EVENTS)
  eventKey?: string;

  /** Platform only: one bank's messages. */
  @IsOptional() @IsUUID()
  bankId?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100000)
  offset?: number;
}
