import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  Logger,
  InternalServerErrorException,
  HttpException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { BankProductEntity } from './entities/bank-product.entity'; // Adjust this path if needed
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { UserEntity } from '../users/entities/user.entity'; // Adjust this path if needed
import { BanksService } from '../banks/banks.service';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { TenantScope } from '../../common/utils/tenant-scope.util';

@Injectable()
export class BankProductService {
  private readonly logger = new Logger(BankProductService.name);

  constructor(
    @InjectRepository(BankProductEntity)
    private readonly productRepo: Repository<BankProductEntity>,
    @InjectRepository(LoanApplicationEntity)
    private readonly loanRepo: Repository<LoanApplicationEntity>,
    private readonly banksService: BanksService,
  ) {}

  // ====================================================================
  // 🛡️ INTERNAL UTILITIES
  // ====================================================================

  /**
   * Hybrid Lookup & Tenant Guard
   * Resolves products by either UUID or Slug, and mathematically guarantees
   * that users can only fetch products belonging to their specific tenant.
   */
  private async getProductWithIsolation(
    identifier: string,
    user: UserEntity,
  ): Promise<BankProductEntity> {
    // Determine if the identifier is a UUID or a Slug
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        identifier,
      );
    const whereClause: any = isUuid ? { id: identifier } : { slug: identifier };

    // 🔒 Enforce DB-Level Tenant Isolation
    if (!TenantScope.isPlatformUser(user)) {
      whereClause.bankId = user.bankId;
    }

    const product = await this.productRepo.findOne({ where: whereClause });

    if (!product) {
      throw new NotFoundException(
        `Product '${identifier}' not found or access denied.`,
      );
    }

    return product;
  }

  /**
   * Slug Generator
   * Creates URL-friendly slugs from product names.
   */
  private generateSlug(name: string): string {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-') // Replace non-alphanumeric with hyphens
      .replace(/(^-|-$)+/g, ''); // Remove leading/trailing hyphens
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
      throw new ConflictException(
        'Maximum loan amount cannot be less than the minimum loan amount.',
      );
    }
    if (Number(product.minTenureMonths) > Number(product.maxTenureMonths)) {
      throw new ConflictException(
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
  async createProduct(bankId: string, dto: any, _user: UserEntity) {
    try {
      // 1. Bank must exist and be operational — a disabled bank shouldn't
      // gain new loan products.
      const bankResult = await this.banksService.findOne(bankId);
      if (!bankResult.data.isActive) {
        throw new ForbiddenException(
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
        throw new ConflictException(
          `A product with code '${dto.productCode}' already exists for this bank.`,
        );
      }

      // 3. Create & Save
      const product = this.productRepo.create({
        ...dto,
        minTenureMonths: dto.minTenureMonths ?? 6,
        bankId,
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
        message: 'Product successfully provisioned.',
        data: savedProduct,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[PRODUCT_CREATE_ERROR]: ${getErrorMessage(error)}`);
      throw new InternalServerErrorException(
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

      // 2. Merge incoming updates
      Object.assign(product, dto);
      this.assertRangesCoherent(product);

      // 3. Save to database
      const updatedProduct = await this.productRepo.save(product);

      return {
        success: true,
        message: 'Product configurations updated.',
        data: updatedProduct,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[PRODUCT_UPDATE_ERROR]: ${getErrorMessage(error)}`);
      throw new InternalServerErrorException(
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

      product.isActive = isActive;
      await this.productRepo.save(product);

      return {
        success: true,
        message: `Product is now ${isActive ? 'Operational' : 'Disabled'}.`,
        data: { id: product.id, isActive: product.isActive },
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[PRODUCT_STATUS_ERROR]: ${getErrorMessage(error)}`);
      throw new InternalServerErrorException(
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
      throw new InternalServerErrorException(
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
      throw new InternalServerErrorException(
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
        throw new ConflictException(
          `Cannot delete this product — ${loanCount} loan(s) were created against it. Deactivate it instead if it shouldn't be offered anymore.`,
        );
      }

      // 2. Delete the record
      await this.productRepo.remove(product);

      return {
        success: true,
        message: 'Financial product permanently deleted.',
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[PRODUCT_DELETE_ERROR]: ${getErrorMessage(error)}`);
      throw new InternalServerErrorException('Failed to delete the product.');
    }
  }
}
