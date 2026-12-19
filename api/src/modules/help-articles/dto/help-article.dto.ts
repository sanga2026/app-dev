import { IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { HELP_AUDIENCES, HELP_CATEGORIES } from '../entities/help-article.entity';

export class SaveHelpArticleDto {
  @IsString() @MaxLength(80)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'The web name uses small letters, numbers and dashes only.' })
  slug: string;

  @IsIn(HELP_CATEGORIES as unknown as string[]) category: string;

  @IsOptional() @IsIn(HELP_AUDIENCES as unknown as string[]) audience?: string;

  /** { en, kn, hi } — English is required. */
  @IsObject() title: Record<string, string>;
  @IsOptional() @IsObject() summary?: Record<string, string>;
  @IsOptional() @IsObject() body?: Record<string, string>;

  @IsOptional() @IsString() @MaxLength(300) tags?: string;
  @IsOptional() @IsInt() @Min(0) @Max(10000) sortOrder?: number;
  @IsOptional() @IsBoolean() isPublished?: boolean;
}
