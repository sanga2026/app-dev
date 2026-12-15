import { Injectable, Logger, HttpException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { BankProductEntity } from './entities/bank-product.entity'; // Adjust this path if needed
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { UserEntity } from '../users/entities/user.entity'; // Adjust this path if needed
import { BanksService } from '../banks/banks.service';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import { EntityChangeLogService } from '../../common/services/entity-change-log.service';
import { codedMessage } from '../../common/utils/coded-message.util';
import { sanitizeLocalizedNames, ACCOUNT_PRODUCT_LOCALIZABLE_NAME_FIELDS } from '../../common/utils/localized-names.util';
import {
  CodedNotFoundException,
  CodedForbiddenException,
  CodedConflictException,
  CodedBadRequestException,
  CodedInternalServerErrorException,
} from '../../common/utils/coded-exception.util';

@Injectable()
export class BankProductService {
  private readonly logger = new Logger(BankProductService.name);

  constructor(
    @InjectRepository(BankProductEntity)
    private readonly productRepo: Repository<BankProductEntity>,
    @InjectRepository(LoanApplicationEntity)
    private readonly loanRepo: Repository<LoanApplicationEntity>,
    private readonly banksService: BanksService,
    private readonly systemLogging: SystemLoggingService,
    private readonly changeLogService: EntityChangeLogService,
  ) {}

  // ====================================================================
  // 🛡️ INTERNAL UTILITIES
  // ====================================================================

  /**
   * Best-effort System Logs capture for high-risk rejections (cross-tenant
   * access attempts, immutable-field violations) — never blocks the actual
   * throw, mirrors the identical helper already proven in
   * BranchesService/UsersService/CustomersService.
   */
  private logSecurityEvent(params: {
    message: string;
    operation: string;
    requester: UserEntity;
    statusCode: number;
    context?: Record<string, unknown>;
  }): void {
    this.systemLogging
      .logError({
        severity: 'WARNING',
        category: 'BUSINESS_LOGIC',
        message: params.message,
        operation: params.operation,
        bankId: params.requester.bankId ?? undefined,
        userId: params.requester.id,
        statusCode: params.statusCode,
        context: params.context,
      })
      .catch(() => {});
  }

  /**
   * Tenant Guard — mathematically guarantees non-platform users can only
   * fetch products belonging to their own bank. `identifier` is always a
   * validated UUID by the time it reaches here (every controller route
   * runs `:productId` through ParseUUIDPipe first).
   */
  private async getProductWithIsolation(
    identifier: string,
    user: UserEntity,
  ): Promise<BankProductEntity> {
    const whereClause: any = { id: identifier };

    // 🔒 Enforce DB-Level Tenant Isolation
    if (!TenantScope.isPlatformUser(user)) {
      whereClause.bankId = user.bankId;
    }

    const product = await this.productRepo.findOne({
      where: whereClause,
      relations: ['creator', 'updater'],
    });

    if (!product) {
      // Distinguish a genuine 404 from a cross-tenant probe so the latter
      // is visible in System Logs — the client-facing message stays
      // identical either way (no existence-leaking).
      if (!TenantScope.isPlatformUser(user)) {
        const existsElsewhere = await this.productRepo.exists({
          where: { id: identifier },
        });
        if (existsElsewhere) {
          this.logSecurityEvent({
            message:
              'Tenant bypass attempt: user tried to access a bank product outside their own bank.',
            operation: 'BankProductService.getProductWithIsolation',
            requester: user,
            statusCode: 404,
            context: { productId: identifier },
          });
        }
      }
      throw new CodedNotFoundException(
        'BANK_PRODUCTS.NOT_FOUND',
        `Product '${identifier}' not found or access denied.`,
        { identifier },
      );
    }

    return product;
  }

  /**
   * Cross-field sanity check for the amount/tenure ranges — decorators alone
   * can only validate each field in isolation, not that the range is coherent.
   * Runs on both create (full dto) and update (merged product) so a partial
   * PATCH can't leave the product in a self-contradictory state either.
   */
  private assertRangesCoherent(product: {
    minLoanAmount: number;
    maxLoanAmount: number | null;
    minTenureMonths: number;
    maxTenureMonths: number;
  }) {
    if (
      product.maxLoanAmount != null &&
      Number(product.maxLoanAmount) < Number(product.minLoanAmount)
    ) {
      throw new CodedConflictException(
        'BANK_PRODUCTS.MAX_LESS_THAN_MIN',
        'Maximum loan amount cannot be less than the minimum loan amount.',
      );
    }
    if (Number(product.minTenureMonths) > Number(product.maxTenureMonths)) {
      throw new CodedConflictException(
        'BANK_PRODUCTS.MIN_TENURE_GREATER_THAN_MAX',
        'Minimum tenure cannot be greater than the maximum tenure.',
      );
    }
  }

  // ====================================================================
  // 🚀 PUBLIC CONTROLLER METHODS
  // ====================================================================

  /**
   * 📝 CREATE PRODUCT
   */
  async createProduct(bankId: string, dto: any, user: UserEntity) {
    try {
      // 1. Bank must exist and be operational — a disabled bank shouldn't
      // gain new loan products.
      const bankResult = await this.banksService.findOne(bankId);
      if (!bankResult.data.isActive) {
        throw new CodedForbiddenException(
          'BANK_PRODUCTS.BANK_DISABLED',
          'Cannot create a product for a disabled bank.',
        );
      }

      // 2. Uniqueness Check (Per Bank) — mirrors the DB-level
      // @Unique(['bankId', 'productCode']) constraint on the entity. A bare
      // `{ bankId }` clause here previously matched ANY existing product for
      // the bank, so after a bank's first loan product was created, every
      // subsequent creation attempt (regardless of productCode) falsely
      // conflicted — a bank could never have more than one loan product.
      const existing = await this.productRepo.findOne({
        where: { bankId, productCode: dto.productCode },
      });
      this.logger.log(
        `[PRODUCT_CREATED] ${existing ? 'Duplicate found for productCode' : 'No duplicates, proceeding with creation'} for Bank UUID: ${bankId} ${dto.productCode}`,
      );
      if (existing) {
        throw new CodedConflictException(
          'BANK_PRODUCTS.CODE_ALREADY_EXISTS',
          `A product with code '${dto.productCode}' already exists for this bank.`,
          { productCode: dto.productCode },
        );
      }

      // 3. Create & Save
      const product = this.productRepo.create({
        ...dto,
        localizedNames: sanitizeLocalizedNames(dto.localizedNames, ACCOUNT_PRODUCT_LOCALIZABLE_NAME_FIELDS),
        minTenureMonths: dto.minTenureMonths ?? 6,
        bankId,
        createdBy: user.id,
        updatedBy: user.id,
      });
      this.assertRangesCoherent(product as unknown as BankProductEntity);

      const savedProduct = (await this.productRepo.save(
        product,
      )) as unknown as BankProductEntity;
      this.logger.log(
        `[PRODUCT_CREATED] ${savedProduct.productCode} mapped to Bank: ${bankId}`,
      );

      return {
        success: true,
        ...codedMessage('BANK_PRODUCTS.CREATED', 'Product successfully provisioned.'),
        data: savedProduct,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[PRODUCT_CREATE_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException(
        'BANK_PRODUCTS.CREATE_FAILED',
        'Failed to create the financial product.',
      );
    }
  }

  /**
   * ✏️ UPDATE PRODUCT
   */
  async updateProduct(identifier: string, dto: any, user: UserEntity) {
    try {
      // 1. Fetch with Isolation Guard
      const product = await this.getProductWithIsolation(identifier, user);

      // 1b. Locked-field guard — bankId/productCode are permanent
      // operational keys (the DB-level @Unique(['bankId','productCode'])
      // depends on both never moving after creation). UpdateBankProductDto
      // now accepts these fields (see its own doc comment for why), so this
      // is the sole enforcement point rather than a blanket DTO rejection.
      const lockedFields = (['bankId', 'productCode'] as const).filter(
        (field) =>
          dto[field] !== undefined && dto[field] !== product[field],
      );
      if (lockedFields.length > 0) {
        this.logSecurityEvent({
          message: `Attempt to change immutable bank-product field(s): ${lockedFields.join(', ')}.`,
          operation: 'BankProductService.updateProduct',
          requester: user,
          statusCode: 400,
          context: { productId: product.id, fields: lockedFields },
        });
        throw new CodedBadRequestException(
          'BANK_PRODUCTS.IMMUTABLE_FIELDS',
          `Security Policy: Permanent operational keys (${lockedFields.join(', ')}) cannot be altered.`,
          { fields: lockedFields.join(', ') },
        );
      }

      // 2. Merge incoming updates
      const trackedFields = Object.keys(dto).filter((f) => f !== 'bankId' && f !== 'productCode' && dto[f] !== undefined);
      const beforeSnapshot: Record<string, unknown> = {};
      for (const field of trackedFields) beforeSnapshot[field] = (product as any)[field];

      Object.assign(product, dto);
      if (dto.localizedNames !== undefined) {
        product.localizedNames = sanitizeLocalizedNames(dto.localizedNames, ACCOUNT_PRODUCT_LOCALIZABLE_NAME_FIELDS);
      }
      product.updatedBy = user.id;
      this.assertRangesCoherent(product);

      // getProductWithIsolation() above now loads the `updater` relation;
      // left attached, save() derives updated_by's FK from that STALE object
      // instead of the updatedBy scalar just set (same bug class fixed
      // across Banks/Branches/Roles/Customers/Accounts/AccountProducts).
      delete (product as any).updater;

      // 3. Save to database
      const updatedProduct = await this.productRepo.save(product);

      await this.changeLogService.record({
        resource: 'bank-product',
        entityId: product.id,
        before: beforeSnapshot,
        after: dto,
        trackedFields,
        bankId: product.bankId,
        userId: user.id,
      });

      return {
        success: true,
        ...codedMessage('BANK_PRODUCTS.UPDATED', 'Product configurations updated.'),
        data: updatedProduct,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[PRODUCT_UPDATE_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException(
        'BANK_PRODUCTS.UPDATE_FAILED',
        'Failed to update product details.',
      );
    }
  }

  /**
   * 🛑 TOGGLE PRODUCT STATUS
   */
  async toggleProductStatus(
    identifier: string,
    isActive: boolean,
    user: UserEntity,
  ) {
    try {
      const product = await this.getProductWithIsolation(identifier, user);
      const wasActive = product.isActive;

      product.isActive = isActive;
      product.updatedBy = user.id;
      delete (product as any).updater;
      await this.productRepo.save(product);

      await this.changeLogService.record({
        resource: 'bank-product',
        entityId: product.id,
        before: { isActive: wasActive },
        after: { isActive },
        trackedFields: ['isActive'],
        bankId: product.bankId,
        userId: user.id,
      });

      return {
        success: true,
        ...codedMessage(
          isActive ? 'BANK_PRODUCTS.STATUS_OPERATIONAL' : 'BANK_PRODUCTS.STATUS_DISABLED',
          `Product is now ${isActive ? 'Operational' : 'Disabled'}.`,
        ),
        data: { id: product.id, isActive: product.isActive },
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[PRODUCT_STATUS_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException(
        'BANK_PRODUCTS.STATUS_TOGGLE_FAILED',
        'Failed to toggle product status.',
      );
    }
  }

  /**
   * 📊 GET PRODUCTS BY BANK
   */
  async getProductsByBank(
    targetBankId: string | null,
    isActive: boolean | undefined,
    _user: UserEntity,
  ) {
    try {
      const whereClause: any = {};

      // Apply Bank Filter if explicitly required
      if (targetBankId) {
        whereClause.bankId = targetBankId;
      }

      // Apply Status Filter — tri-state: true/false filters, undefined shows all.
      if (isActive !== undefined) {
        whereClause.isActive = isActive;
      }

      const [products, total] = await this.productRepo.findAndCount({
        where: whereClause,
        order: { productName: 'ASC' },
      });

      return {
        success: true,
        total,
        data: products,
      };
    } catch (error) {
      this.logger.error(`[PRODUCT_FETCH_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException(
        'BANK_PRODUCTS.DIRECTORY_FETCH_FAILED',
        'Failed to retrieve product directory.',
      );
    }
  }

  /**
   * 🔍 GET SINGLE PRODUCT
   */
  async getProduct(identifier: string, user: UserEntity) {
    try {
      const product = await this.getProductWithIsolation(identifier, user);

      return {
        success: true,
        data: product,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[PRODUCT_GET_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException(
        'BANK_PRODUCTS.FETCH_FAILED',
        'Failed to fetch product details.',
      );
    }
  }

  /**
   * 🗑️ DELETE PRODUCT
   */
  async deleteProduct(identifier: string, user: UserEntity) {
    try {
      // 1. Fetch with Isolation Guard (Guarantees they own the product before deleting)
      const product = await this.getProductWithIsolation(identifier, user);

      // 1b. In-use guard — mirrors AccountProductsService.assertNotInUse().
      // LoanApplicationEntity.productId has no FK constraint (see entity
      // comment for why), so this would otherwise delete silently while
      // existing loans keep pointing at a productId that no longer resolves.
      const loanCount = await this.loanRepo.count({
        where: { productId: product.id },
      });
      if (loanCount > 0) {
        throw new CodedConflictException(
          'BANK_PRODUCTS.IN_USE',
          `Cannot delete this product — ${loanCount} loan(s) were created against it. Deactivate it instead if it shouldn't be offered anymore.`,
          { count: loanCount },
        );
      }

      // 2. Delete the record
      await this.productRepo.remove(product);

      return {
        success: true,
        ...codedMessage('BANK_PRODUCTS.DELETED', 'Financial product permanently deleted.'),
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[PRODUCT_DELETE_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException('BANK_PRODUCTS.DELETE_FAILED', 'Failed to delete the product.');
    }
  }

  /** This loan product's own field-level edit/status-change history, most
   * recent first — see EntityChangeLogEntity's own doc comment. */
  async getChangeLog(
    id: string,
    filters: { limit: number; offset: number; dateFrom?: string; dateTo?: string },
  ) {
    return this.changeLogService.list('bank-product', id, filters);
  }
}
