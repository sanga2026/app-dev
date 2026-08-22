import { Injectable, Logger, HttpException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { FeatureExclusionEntity } from './entities/feature-exclusion.entity';
import {
  CONTROLLABLE_FEATURES,
  CONTROLLABLE_FEATURE_KEYS,
} from './constants/controllable-features.constant';
import { BankEntity } from '../banks/entities/bank.entity';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { codedMessage } from '../../common/utils/coded-message.util';
import {
  CodedBadRequestException,
  CodedConflictException,
  CodedInternalServerErrorException,
} from '../../common/utils/coded-exception.util';

/**
 * PLATFORM FEATURE ACCESS SERVICE
 *
 * Platform-Owner-only CRUD over which banks are excluded from which
 * (curated, non-core) features — see CONTROLLABLE_FEATURES for the fixed
 * catalog. Enforcement happens in two places that both read
 * getExcludedFeaturesForBank():
 *  - JwtStrategy.validate() stashes the excluded list onto `req.user` on
 *    every request (same "real-time enforcement" pattern already used
 *    there for bank-suspension checks) for PermissionsGuard to check.
 *  - AuthService.buildProfileResponse() includes it in the login/`/me`
 *    payload so the frontend can hide nav items/routes proactively
 *    instead of only discovering the block via a 403.
 *
 * @Global() module (see feature-access.module.ts) — injectable anywhere
 * without every consuming module needing an explicit import, since the
 * two enforcement points above live in otherwise-unrelated modules
 * (auth, access-control) that shouldn't need to know this module exists
 * as a dependency just to read one array.
 */
@Injectable()
export class FeatureAccessService {
  private readonly logger = new Logger(FeatureAccessService.name);

  constructor(
    @InjectRepository(FeatureExclusionEntity)
    private readonly exclusionRepo: Repository<FeatureExclusionEntity>,
    @InjectRepository(BankEntity)
    private readonly bankRepo: Repository<BankEntity>,
  ) {}

  private assertControllable(featureKey: string) {
    if (!CONTROLLABLE_FEATURE_KEYS.has(featureKey)) {
      throw new CodedBadRequestException(
        'FEATURE_ACCESS.NOT_CONTROLLABLE',
        `'${featureKey}' is not a platform-controllable feature.`,
        { featureKey },
      );
    }
  }

  /** The full catalog with each feature's currently-excluded banks
   * (id + name) — what the Feature Access admin page renders. */
  async listAll() {
    const exclusions = await this.exclusionRepo.find();
    const bankIds = [...new Set(exclusions.map((e) => e.bankId))];
    const banks = bankIds.length
      ? await this.bankRepo.find({
          where: bankIds.map((id) => ({ id })),
          select: ['id', 'name'],
        })
      : [];
    const bankById = new Map(banks.map((b) => [b.id, b.name]));

    const data = CONTROLLABLE_FEATURES.map((feature) => ({
      ...feature,
      excludedBanks: exclusions
        .filter((e) => e.featureKey === feature.key)
        .map((e) => ({
          bankId: e.bankId,
          bankName: bankById.get(e.bankId) ?? 'Unknown bank',
        })),
    }));
    return { success: true, data };
  }

  async exclude(featureKey: string, bankId: string, requesterId: string) {
    try {
      this.assertControllable(featureKey);
      const existing = await this.exclusionRepo.findOne({
        where: { featureKey, bankId },
      });
      if (existing)
        throw new CodedConflictException(
          'FEATURE_ACCESS.ALREADY_EXCLUDED',
          'This bank is already excluded from this feature.',
        );

      const bank = await this.bankRepo.findOne({
        where: { id: bankId },
        select: ['id', 'name'],
      });
      if (!bank) throw new CodedBadRequestException('FEATURE_ACCESS.BANK_NOT_FOUND', 'Bank not found.');

      const row = this.exclusionRepo.create({
        featureKey,
        bankId,
        createdBy: requesterId,
      });
      await this.exclusionRepo.save(row);

      this.logger.log(
        `[FEATURE_EXCLUDED]: bank ${bankId} excluded from '${featureKey}' by ${requesterId}`,
      );
      return {
        success: true,
        ...codedMessage('FEATURE_ACCESS.EXCLUDED', `${bank.name} excluded from this feature.`, { name: bank.name }),
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[FEATURE_EXCLUDE_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException(
        'FEATURE_ACCESS.EXCLUDE_FAILED',
        'Failed to exclude bank from feature.',
      );
    }
  }

  async include(featureKey: string, bankId: string) {
    this.assertControllable(featureKey);
    await this.exclusionRepo.delete({ featureKey, bankId });
    return {
      success: true,
      ...codedMessage('FEATURE_ACCESS.INCLUDED', 'Bank re-included — this feature is available for them again.'),
    };
  }

  /** Used by JwtStrategy/AuthService — every feature key this bank is
   * currently excluded from. Empty array for a platform user (no bankId)
   * or a bank with no exclusions, never null/undefined. */
  async getExcludedFeaturesForBank(bankId: string | null): Promise<string[]> {
    if (!bankId) return [];
    const rows = await this.exclusionRepo.find({
      where: { bankId },
      select: ['featureKey'],
    });
    return rows.map((r) => r.featureKey);
  }
}
