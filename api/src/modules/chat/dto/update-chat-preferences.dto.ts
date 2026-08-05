import {
  IsOptional,
  IsBoolean,
  IsString,
  MaxLength,
  IsArray,
  IsUUID,
} from 'class-validator';

export class UpdateChatPreferencesDto {
  @IsOptional()
  @IsBoolean()
  sound_enabled?: boolean;

  // A preset key (e.g. 'chime' | 'pop' | 'ding') — the frontend owns the
  // actual tone generation, this just stores which one was picked.
  @IsOptional()
  @IsString()
  @MaxLength(50)
  sound_preset?: string;

  // A preset key (e.g. 'default' | 'ocean' | 'sunset' | 'midnight') or a CSS
  // gradient/color string — the frontend owns the palette, this just stores
  // whatever it sent so new presets never need a backend change.
  @IsOptional()
  @IsString()
  @MaxLength(200)
  background?: string;

  // Contact ids pinned to the top "Favorites" group, Teams-style. Not
  // cross-checked against the caller's actual same-bank colleague list here —
  // it's purely a display preference, and ChatService.assertSameBank() is
  // still what gates whether a conversation with any id can actually be opened.
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  favorite_contact_ids?: string[];

  // Slack/Teams-style composer behavior: Enter sends the message vs. inserts
  // a newline (Ctrl+Enter/the Send button always sends either way).
  @IsOptional()
  @IsBoolean()
  send_on_enter?: boolean;
}
