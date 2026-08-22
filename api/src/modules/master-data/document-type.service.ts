// src/modules/master-data/document-type.service.ts

import { Injectable, HttpException, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { DocumentTypeEntity } from './entities/document-type.entity';
import { UserEntity } from '../users/entities/user.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { codedMessage } from '../../common/utils/coded-message.util';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import {
  CodedConflictException,
  CodedNotFoundException,
  CodedInternalServerErrorException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';

// 🚀 IMPORT DTOs
import {
  CreateDocumentTypeDto,
  UpdateDocumentTypeDto,
} from './dto/document-type.dto';

@Injectable()
export class DocumentTypeService implements OnModuleInit {
  private readonly logger = new Logger(DocumentTypeService.name);

  /**
   * GLOBAL REGISTRY CACHE
   * Stores active documents in RAM for O(1) lookup speed during KYC.
   */
  private documentRegistry = new Map<string, DocumentTypeEntity>();

  constructor(
    @InjectRepository(DocumentTypeEntity)
    private readonly docRepo: Repository<DocumentTypeEntity>,
    private readonly systemLogging: SystemLoggingService,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * BOOTSTRAP: Synchronize cache on server startup.
   */
  async onModuleInit() {
    this.logger.log('[INIT] Initializing Global Document Registry...');
    await this.refreshCache();
  }

  /**
   * REFRESH CACHE: Loads active definitions into the Map.
   */
  async refreshCache() {
    try {
      const activeDocs = await this.docRepo.find({ where: { isActive: true } });

      // Atomic-like update: Clear and repopulate
      this.documentRegistry.clear();
      activeDocs.forEach((doc) => {
        if (doc.id) {
          this.documentRegistry.set(doc.id.toUpperCase(), doc);
        }
      });

      this.logger.log(
        `[CACHE_SYNC] Registry refreshed. ${this.documentRegistry.size} active definitions loaded.`,
      );
    } catch (error) {
      this.logger.error(
        `[CACHE_SYNC_ERROR] Critical failure: ${getErrorMessage(error)}`,
      );
      // Silent before — a failed refresh leaves KYC document validation
      // running on a stale (or, on first boot, completely empty) in-memory
      // registry with nothing durable recorded. Non-fatal by design here
      // too (a mutation that triggered this may have already succeeded),
      // but a leader needs to be able to see it happened.
      this.systemLogging
        .logError({
          severity: 'CRITICAL',
          category: 'SYSTEM',
          message:
            'Failed to refresh the in-memory document-type registry — KYC validation may be using stale rules.',
          error,
          operation: 'DocumentTypeService.refreshCache()',
        })
        .catch(() => {});
    }
  }

  /**
   * CREATE: Registers a new global document type.
   */
  async create(dto: CreateDocumentTypeDto, user: UserEntity) {
    // 🛡️ Manual validation removed. NestJS ValidationPipe handles it before it gets here!

    const docId = dto.id.toUpperCase().trim();

    // 🛡️ 1. REGEX COMPILE CHECK (Safety net to prevent bad regex strings from crashing the app later)
    if (dto.validationRegex) {
      try {
        new RegExp(dto.validationRegex);
      } catch (e) {
        throw new CodedBadRequestException(
          'MASTER_DATA.REGEX_INVALID',
          `Pattern Error: The provided regex '${dto.validationRegex}' is not a valid regular expression (${getErrorMessage(e)}).`,
          { regex: dto.validationRegex, error: getErrorMessage(e) },
        );
      }
    }

    try {
      // 🛡️ 2. DEDUPLICATION
      const existing = await this.docRepo.findOne({ where: { id: docId } });
      if (existing) {
        throw new CodedConflictException(
          'MASTER_DATA.DOCUMENT_TYPE_DUPLICATE',
          `Duplicate Error: Document code '${docId}' is already registered in the master data.`,
          { docId },
        );
      }

      // 🛡️ 3. ENTITY CONSTRUCTION
      const newDoc = this.docRepo.create({
        ...dto,
        id: docId, // Force uppercase
        name: dto.name.trim(),
        isActive: dto.isActive ?? true,
        createdBy: user?.id,
        updatedBy: user?.id,
      });

      const saved = await this.docRepo.save(newDoc);

      const creatorInfo = {
        firstName: user.firstName,
        lastName: user.lastName,
        role: {
          name: user.role?.name || 'Authorized User',
        },
      };

      // 🛡️ 4. REFRESH REGISTRY
      await this.refreshCache();

      return {
        success: true,
        statusCode: 201,
        ...codedMessage('MASTER_DATA.DOCUMENT_TYPE_CREATED', `Global Document '${docId}' established successfully by ${user?.email || 'System'}.`, { docId, email: user?.email || 'System' }),
        data: saved,
        creator: creatorInfo,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        `[DOC_CREATE_FAIL] ID: ${docId} | Error: ${getErrorMessage(error)}`,
      );
      throw new CodedInternalServerErrorException(
        'MASTER_DATA.DOCUMENT_TYPE_CREATE_FAILED',
        'Technical failure during Master Data registration.',
      );
    }
  }

  /**
   * UPDATE: Modify Metadata with Immutability Guards.
   */
  async update(id: string, dto: UpdateDocumentTypeDto, user: UserEntity) {
    if (!id)
      throw new CodedBadRequestException(
        'MASTER_DATA.DOCUMENT_ID_REQUIRED_FOR_UPDATE',
        'Identifier Error: Document ID is required for update.',
      );

    const docId = id.toUpperCase().trim();

    try {
      const doc = await this.docRepo.findOne({ where: { id: docId } });
      if (!doc) {
        throw new CodedNotFoundException(
          'MASTER_DATA.DOCUMENT_TYPE_NOT_FOUND',
          `Lookup Error: Document type '${docId}' does not exist.`,
          { docId },
        );
      }

      // 🛡️ 0. IMMUTABLE ID GUARD — UpdateDocumentTypeDto now accepts `id`
      // (see its own doc comment for why); this is the actual enforcement
      // point, not the DTO layer, so an unchanged resubmission (e.g. an
      // edit form that resends the full loaded object) stays a valid no-op
      // instead of a rejection, while a genuine attempted change is still caught.
      if ((dto as any).id !== undefined && (dto as any).id.toUpperCase().trim() !== docId) {
        throw new CodedBadRequestException(
          'MASTER_DATA.DOCUMENT_ID_IMMUTABLE',
          'Security Policy: The document type ID cannot be changed after creation.',
        );
      }

      // 🛡️ 1. REGEX VALIDITY CHECK
      if (dto.validationRegex) {
        try {
          new RegExp(dto.validationRegex);
        } catch (e) {
          throw new CodedBadRequestException(
            'MASTER_DATA.REGEX_INVALID_UPDATE',
            `Pattern Error: The updated regex '${dto.validationRegex}' is invalid (${getErrorMessage(e)}).`,
            { regex: dto.validationRegex, error: getErrorMessage(e) },
          );
        }
      }

      // 🛡️ 2. MERGE & AUDIT
      const updated = this.docRepo.merge(doc, {
        ...dto,
        updatedBy: user?.id,
        updatedAt: new Date(),
      });

      await this.docRepo.save(updated);
      await this.refreshCache();

      const updaterInfo = {
        firstName: user.firstName,
        lastName: user.lastName,
        role: {
          name: user.role?.name || 'Authorized User',
        },
      };

      return {
        success: true,
        statusCode: 200,
        ...codedMessage('MASTER_DATA.DOCUMENT_TYPE_UPDATED', `Master Data updated for '${docId}'.`, { docId }),
        updater: updaterInfo,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        `[DOC_UPDATE_FAIL] ID: ${docId} | Error: ${getErrorMessage(error)}`,
      );
      throw new CodedInternalServerErrorException(
        'MASTER_DATA.DOCUMENT_TYPE_UPDATE_FAILED',
        'Failed to update Master Data metadata.',
      );
    }
  }

  /**
   * STATUS TOGGLE: Activate/Deactivate platform-wide document support.
   */
  async toggleStatus(id: string, status: boolean, user: UserEntity) {
    if (!id) throw new CodedBadRequestException('MASTER_DATA.ID_REQUIRED', 'Identifier Error: ID is required.');

    const docId = id.toUpperCase().trim();

    try {
      const doc = await this.docRepo.findOne({ where: { id: docId } });
      if (!doc)
        throw new CodedNotFoundException(
          'MASTER_DATA.DOCUMENT_TYPE_LOOKUP_NOT_FOUND',
          `Lookup Error: Document '${docId}' not found.`,
          { docId },
        );

      // 🛡️ NO-OP CHECK
      if (doc.isActive === status) {
        return {
          success: true,
          ...codedMessage(
            status ? 'MASTER_DATA.DOCUMENT_TYPE_ALREADY_ENABLED' : 'MASTER_DATA.DOCUMENT_TYPE_ALREADY_DISABLED',
            `Document '${docId}' is already ${status ? 'ENABLED' : 'DISABLED'}.`,
            { docId },
          ),
          data: doc,
        };
      }

      doc.isActive = status;
      doc.updatedBy = user?.id;
      doc.updatedAt = new Date();

      const saved = await this.docRepo.save(doc);
      await this.refreshCache();

      this.logger.warn(
        `[STATUS_TRANSITION] Document ${docId} changed to ${status} by ${user?.email}`,
      );

      return {
        success: true,
        statusCode: 200,
        ...codedMessage(
          status ? 'MASTER_DATA.DOCUMENT_TYPE_ENABLED' : 'MASTER_DATA.DOCUMENT_TYPE_DISABLED',
          `Support for '${docId}' has been ${status ? 'ENABLED' : 'DISABLED'}.`,
          { docId },
        ),
        data: { id: docId, isActive: saved.isActive },
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new CodedInternalServerErrorException(
        'MASTER_DATA.STATUS_TRANSITION_FAILED',
        'Critical error during status transition.',
      );
    }
  }

  /**
   * VALIDATE VALUE: Regulatory helper to check value against stored Regex.
   */
  validate(
    docTypeId: string,
    value: string,
  ): { isValid: boolean; message?: string } {
    if (!docTypeId || !value) {
      return {
        isValid: false,
        message: 'Missing document type or value to validate.',
      };
    }

    const doc = this.documentRegistry.get(docTypeId.toUpperCase());

    if (!doc) {
      return {
        isValid: false,
        message: `Document type '${docTypeId}' is not supported or active.`,
      };
    }

    if (!doc.validationRegex) {
      return { isValid: true };
    }

    try {
      const regex = new RegExp(doc.validationRegex);
      const isValid = regex.test(value);
      return {
        isValid,
        message: isValid
          ? undefined
          : `The value does not match the required format for ${doc.name}.`,
      };
    } catch (e) {
      this.logger.error(
        `[REGEX_EXEC_ERROR] Type: ${docTypeId} | Pattern: ${doc.validationRegex} | ${getErrorMessage(e)}`,
      );
      return {
        isValid: false,
        message: 'Internal validation logic error.',
      };
    }
  }

  /**
   * REGISTRY LOOKUP: Returns full entity from RAM.
   */
  getDocumentDetails(id: string): DocumentTypeEntity | undefined {
    if (!id) return undefined;
    return this.documentRegistry.get(id.toUpperCase());
  }

  /**
   * FIND ALL
   */
  async findAll(onlyActive: boolean = true) {
    try {
      const docs = await this.docRepo.find({
        where: onlyActive ? { isActive: true } : {},
        select: {
          id: true,
          name: true,
          category: true, // 🚀 ADDED Category
          isActive: true,
          isMandatory: true,
          validationRegex: true,
          placeholder: true,
          country: true,
          creator: {
            id: true,
            firstName: true,
            lastName: true,
            roleType: true,
            role: { name: true },
          },
          updater: {
            id: true,
            firstName: true,
            lastName: true,
            roleType: true,
            role: { name: true },
          },
        },
        relations: ['creator', 'creator.role', 'updater', 'updater.role'],
        order: { name: 'ASC' },
        // Defensive cap — KYC document type catalog, realistically dozens;
        // this guards against pathological growth, not a paginated UI.
        take: 200,
      });

      if (docs.length === 0 && onlyActive) {
        this.logger.warn(
          '[DOCUMENT_TYPE_EMPTY]: No active document types found.',
        );
      }

      return {
        success: true,
        statusCode: 200,
        ...codedMessage('MASTER_DATA.DOCUMENT_TYPES_RETRIEVED', `Successfully retrieved ${docs.length} document types.`, { count: docs.length }),
        total: docs.length,
        data: docs,
      };
    } catch (error) {
      this.logger.error(
        `[DOCUMENT_TYPE_FETCH_ERROR]: ${getErrorMessage(error)}`,
      );
      throw new CodedInternalServerErrorException(
        'MASTER_DATA.DOCUMENT_TYPES_LOAD_FAILED',
        'Unable to load document requirements.',
      );
    }
  }

  /**
   * FIND ONE
   */
  async findOne(id: string) {
    try {
      if (!id)
        throw new CodedBadRequestException(
          'MASTER_DATA.DOCUMENT_ID_REQUIRED',
          'Identifier Error: Document ID is required.',
        );

      const docId = id.toUpperCase().trim();

      const doc = await this.docRepo.findOne({
        where: { id: docId },
        select: {
          id: true,
          name: true,
          category: true, // 🚀 ADDED Category
          isActive: true,
          isMandatory: true,
          validationRegex: true,
          placeholder: true,
          country: true,
          createdAt: true,
          updatedAt: true,
          creator: {
            id: true,
            firstName: true,
            lastName: true,
            roleType: true,
            role: { name: true },
          },
          updater: {
            id: true,
            firstName: true,
            lastName: true,
            roleType: true,
            role: { name: true },
          },
        },
        relations: ['creator', 'creator.role', 'updater', 'updater.role'],
      });

      if (!doc) {
        throw new CodedNotFoundException(
          'MASTER_DATA.DOCUMENT_TYPE_LOOKUP_NOT_FOUND',
          `Lookup Error: Document Type '${docId}' not found.`,
          { docId },
        );
      }

      return {
        success: true,
        statusCode: 200,
        data: doc,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        `[DOCUMENT_TYPE_FETCH_ERROR]: ${getErrorMessage(error)}`,
      );
      throw new CodedInternalServerErrorException(
        'MASTER_DATA.DOCUMENT_TYPE_FETCH_FAILED',
        `Could not retrieve details for '${id}'.`,
        { id },
      );
    }
  }

  async remove(id: string, _user: UserEntity) {
    const docId = id.toUpperCase().trim();
    const doc = await this.docRepo.findOne({ where: { id: docId } });
    if (!doc)
      throw new CodedNotFoundException('MASTER_DATA.DOCUMENT_TYPE_NOT_FOUND', `Document Type '${docId}' not found.`, { docId });
    // No DB-level FK — CustomerEntity.governmentIdType is a bare string
    // holding this code, never a real relation (avoids a circular import
    // between master-data and customers). Without this check, deleting an
    // in-use document type silently orphans every customer already KYC'd
    // against it — their ID type would resolve to nothing in any UI that
    // looks the code up against this registry.
    const inUseCount = await this.dataSource
      .getRepository(CustomerEntity)
      .count({ where: { governmentIdType: docId } });
    if (inUseCount > 0) {
      throw new CodedConflictException(
        'MASTER_DATA.DOCUMENT_TYPE_IN_USE',
        `Cannot delete document type '${docId}' — ${inUseCount} customer(s) are KYC'd against it. Deactivate it instead if it shouldn't be accepted for new customers.`,
        { docId, count: inUseCount },
      );
    }
    await this.docRepo.remove(doc);
    return { success: true, ...codedMessage('MASTER_DATA.DOCUMENT_TYPE_DELETED', `Document Type '${docId}' deleted.`, { docId }) };
  }
}
