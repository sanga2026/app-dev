import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  ReferenceListEntryEntity,
  ReferenceListKey,
} from './entities/reference-list-entry.entity';
import { CodedBadRequestException } from '../../common/utils/coded-exception.util';

/** One value to check, and what it is called on the form. */
export interface ReferenceValueCheck {
  listKey: ReferenceListKey;
  value: string | null | undefined;
  /** What this record already holds, if it is being updated. See assertValid. */
  currentValue?: string | null;
  /** Field name for the error message — defaults to the list key. */
  field?: string;
}

/**
 * "Only values the platform offers may be stored."
 *
 * Gender, Marital Status, Customer Category, Branch Type, Bank Category,
 * Occupation and Ticket Category are deliberately NOT enums: a Platform Owner
 * curates them live under Reference Data, so a society can be given a new
 * customer category without a release. That flexibility is the reason they
 * cannot carry an `@IsIn` on the DTO — the valid set is not known at compile
 * time.
 *
 * The consequence, until now, was that nothing checked them at all. The form
 * offered exactly the right options, but the API accepted any string, so a
 * direct call — a mistyped integration, a replayed request, a stale client —
 * could store a customerCategory no report will ever group and no screen will
 * ever render a label for. This closes that: the list itself is the whitelist.
 *
 * Validation lives here rather than in a class-validator decorator on purpose.
 * A decorator that reads the database needs class-validator's DI container
 * wired into the application bootstrap, which changes how EVERY constraint in
 * the system is resolved — not a change worth making to a running banking
 * platform for this. A service call at the point of write is explicit, is
 * trivially testable, and can see something a decorator cannot: what the
 * record already holds.
 */
@Injectable()
export class ReferenceValueService {
  constructor(
    @InjectRepository(ReferenceListEntryEntity)
    private readonly entries: Repository<ReferenceListEntryEntity>,
  ) {}

  /**
   * Throw unless this value is one the platform currently offers.
   *
   * Three deliberate allowances:
   *
   *  - An empty value passes. Whether a field is required is the DTO's
   *    business; this only ever answers "is this value a real one".
   *
   *  - `currentValue` passes even if it has since been deactivated. A member
   *    categorised years ago under a category the platform has since retired
   *    must not become uneditable — a clerk correcting that member's phone
   *    number would otherwise be blocked by a field they never touched.
   *
   *  - Matching is case-sensitive against the stored value, because these are
   *    codes (PUBLIC, SENIOR_CITIZEN), not prose.
   */
  async assertValid(
    listKey: ReferenceListKey,
    value: string | null | undefined,
    opts: { currentValue?: string | null; field?: string } = {},
  ): Promise<void> {
    const candidate = (value ?? '').trim();
    if (!candidate) return;
    if (opts.currentValue && candidate === opts.currentValue) return;

    const entry = await this.entries.findOne({
      where: { listKey, value: candidate },
      select: { id: true, isActive: true },
    });

    if (!entry) {
      throw new CodedBadRequestException(
        'REFERENCE_DATA.VALUE_NOT_OFFERED',
        `'${candidate}' is not one of the values offered for ${opts.field ?? listKey}. Choose one from the list.`,
        { value: candidate, field: opts.field ?? listKey },
      );
    }
    if (!entry.isActive) {
      throw new CodedBadRequestException(
        'REFERENCE_DATA.VALUE_INACTIVE',
        `'${candidate}' is no longer offered for ${opts.field ?? listKey}. Choose a current value.`,
        { value: candidate, field: opts.field ?? listKey },
      );
    }
  }

  /**
   * Check several at once, reporting the FIRST failure.
   *
   * One call per form rather than one per field, so a create path reads as a
   * single "are these values real" step instead of scattering checks through
   * the method.
   */
  async assertAllValid(checks: ReferenceValueCheck[]): Promise<void> {
    for (const check of checks) {
      await this.assertValid(check.listKey, check.value, {
        currentValue: check.currentValue,
        field: check.field,
      });
    }
  }
}
