import { IsIn, IsString, IsNotEmpty, MaxLength, Matches, IsOptional, IsUUID } from 'class-validator';

/**
 * One word to read aloud in another script.
 *
 * A word, not a form. The caller sends only the field it is converting, and
 * only ever the part a person typed in Latin letters — the pattern refuses
 * anything else, so a stray identifier, an account number or a whole address
 * blob cannot be forwarded to a third party by accident.
 */
export class SuggestTransliterationDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  @Matches(/^[A-Za-z][A-Za-z\s'-]*$/, {
    message:
      'Only Latin letters, spaces, hyphens and apostrophes can be transliterated.',
  })
  text: string;

  @IsIn(['kn', 'hi'])
  script: 'kn' | 'hi';

  /** The branch whose record is being typed; defaults to the caller's own. */
  @IsOptional()
  @IsUUID()
  branchId?: string;
}
