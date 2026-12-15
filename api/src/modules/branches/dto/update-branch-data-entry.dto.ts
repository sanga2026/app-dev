import { IsIn } from 'class-validator';
import {
  BRANCH_DATA_ENTRY_LANGUAGES,
  BRANCH_TRANSLITERATION_ENGINES,
} from '../entities/branch.entity';
import type {
  BranchDataEntryLanguage,
  BranchTransliterationEngine,
} from '../entities/branch.entity';

/** The branch manager's data entry choice — both fields, always together. */
export class UpdateBranchDataEntryDto {
  @IsIn(BRANCH_DATA_ENTRY_LANGUAGES as unknown as string[])
  language: BranchDataEntryLanguage;

  @IsIn(BRANCH_TRANSLITERATION_ENGINES as unknown as string[])
  engine: BranchTransliterationEngine;
}
