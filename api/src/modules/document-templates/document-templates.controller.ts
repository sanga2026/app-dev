import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { CodedBadRequestException } from '../../common/utils/coded-exception.util';
import { DocumentTemplatesService } from './document-templates.service';
import {
  CopyDocumentTemplateDto,
  CreateDocumentTemplateDto,
  PreviewDocumentTemplateDto,
  SetDocumentDefaultDto,
  UpdateDocumentTemplateDto,
} from './dto/document-template.dto';
import { DOCUMENT_TYPES, DocumentType } from './document-catalog';

function sendPdf(res: Response, pdf: Buffer, fileName: string, inline: boolean) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${fileName.replace(/[^\w.-]/g, '_')}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdf);
}

/** Forms & Reports: standard forms, each bank's own forms, the designer's preview. */
@ApiTags('Document Templates')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('document-templates')
export class DocumentTemplatesController {
  constructor(private readonly svc: DocumentTemplatesService) {}

  @Get('catalog')
  @RequirePermissions('document-templates', 'read')
  @ApiOperation({ summary: 'Document types and the values each form can use' })
  catalog(@CurrentUser() user: UserEntity) {
    return this.svc.catalog(user);
  }

  @Get('defaults')
  @RequirePermissions('document-templates', 'read')
  @ApiOperation({ summary: 'Which form prints for each document type' })
  getDefaults(@CurrentUser() user: UserEntity) {
    return this.svc.getDefaults(user);
  }

  @Put('defaults')
  @RequirePermissions('document-templates', 'update')
  @ApiOperation({ summary: 'Choose the form that prints for a document type' })
  setDefault(@Body() dto: SetDocumentDefaultDto, @CurrentUser() user: UserEntity) {
    return this.svc.setDefault(dto.documentType, dto.templateId, user);
  }

  @Post('preview')
  @RequirePermissions('document-templates', 'read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'PDF of an unsaved design, filled with sample values' })
  async preview(@Body() dto: PreviewDocumentTemplateDto, @CurrentUser() user: UserEntity, @Res() res: Response) {
    const pdf = await this.svc.previewLayout(dto.documentType as DocumentType, dto.layout, user);
    sendPdf(res, pdf, 'preview.pdf', true);
  }

  @Get()
  @RequirePermissions('document-templates', 'read')
  @ApiOperation({ summary: 'Standard forms plus this bank’s own forms' })
  list(@CurrentUser() user: UserEntity, @Query('documentType') documentType?: string) {
    return this.svc.list(user, documentType && (DOCUMENT_TYPES as readonly string[]).includes(documentType) ? documentType : undefined);
  }

  @Post()
  @RequirePermissions('document-templates', 'create')
  @ApiOperation({ summary: 'Make a new form (platform: a standard form; bank: the bank’s own)' })
  create(@Body() dto: CreateDocumentTemplateDto, @CurrentUser() user: UserEntity) {
    return this.svc.create(dto, user);
  }

  @Get(':id')
  @RequirePermissions('document-templates', 'read')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.svc.get(id, user);
  }

  @Get(':id/preview')
  @RequirePermissions('document-templates', 'read')
  @ApiOperation({ summary: 'PDF of a saved form, filled with sample values' })
  async previewSaved(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity, @Res() res: Response) {
    const pdf = await this.svc.previewTemplate(id, user);
    sendPdf(res, pdf, 'preview.pdf', true);
  }

  @Patch(':id')
  @RequirePermissions('document-templates', 'update')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDocumentTemplateDto, @CurrentUser() user: UserEntity) {
    return this.svc.update(id, dto, user);
  }

  @Post(':id/copy')
  @RequirePermissions('document-templates', 'create')
  @ApiOperation({ summary: 'Copy a form (standard or own) into a new editable form' })
  copy(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CopyDocumentTemplateDto, @CurrentUser() user: UserEntity) {
    return this.svc.copy(id, dto.name, user);
  }

  @Delete(':id')
  @RequirePermissions('document-templates', 'delete')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.svc.remove(id, user);
  }
}

/** Printing a real document for an account or customer with the bank's chosen form. */
@ApiTags('Documents')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/documents')
export class DocumentsController {
  constructor(private readonly svc: DocumentTemplatesService) {}

  @Get(':documentType')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({ summary: 'Print a passbook, statement, certificate or letter as PDF' })
  async print(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('documentType') documentType: string,
    @CurrentUser() user: UserEntity,
    @Res() res: Response,
    @Query('accountId', new ParseUUIDPipe({ optional: true })) accountId?: string,
    @Query('customerId', new ParseUUIDPipe({ optional: true })) customerId?: string,
    @Query('templateId', new ParseUUIDPipe({ optional: true })) templateId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('financialYear') financialYear?: string,
    @Query('asOf') asOf?: string,
    @Query('inline') inline?: string,
  ) {
    if (!(DOCUMENT_TYPES as readonly string[]).includes(documentType) || documentType.startsWith('LEDGER_') || documentType === 'SUBSCRIPTION_INVOICE') {
      throw new CodedBadRequestException('DOCUMENTS.UNKNOWN_TYPE', 'Unknown document.');
    }
    const { pdf, fileName } = await this.svc.print(bankId, documentType as DocumentType, { accountId, customerId, templateId, dateFrom, dateTo, financialYear, asOf }, user);
    sendPdf(res, pdf, fileName, inline === 'true');
  }
}

/** The platform's invoice for one of a bank's bills (head office and platform only). */
@ApiTags('Documents')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/invoices')
export class InvoiceDocumentsController {
  constructor(private readonly svc: DocumentTemplatesService) {}

  @Get(':billId')
  @RequirePermissions('banks', 'read')
  @ApiOperation({ summary: 'Invoice for one bill as PDF' })
  async invoice(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('billId', ParseUUIDPipe) billId: string,
    @CurrentUser() user: UserEntity,
    @Res() res: Response,
    @Query('inline') inline?: string,
  ) {
    const { pdf, fileName } = await this.svc.print(bankId, 'SUBSCRIPTION_INVOICE', { billId }, user);
    sendPdf(res, pdf, fileName, inline === 'true');
  }
}

/** The Ledger tabs as PDF, through the bank's chosen ledger forms. */
@ApiTags('Documents')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/documents/ledger')
export class LedgerDocumentsController {
  constructor(private readonly svc: DocumentTemplatesService) {}

  @Get(':documentType')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: 'Print a ledger report (balance sheet, P&L, trial balance, day book …) as PDF' })
  async print(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('documentType') documentType: string,
    @CurrentUser() user: UserEntity,
    @Res() res: Response,
    @Query('templateId', new ParseUUIDPipe({ optional: true })) templateId?: string,
    @Query('branchId', new ParseUUIDPipe({ optional: true })) branchId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('financialYear') financialYear?: string,
    @Query('asOf') asOf?: string,
    @Query('inline') inline?: string,
    @Query('glAccountId', new ParseUUIDPipe({ optional: true })) glAccountId?: string,
    @Query('status') status?: string,
  ) {
    if (!(DOCUMENT_TYPES as readonly string[]).includes(documentType) || !documentType.startsWith('LEDGER_')) {
      throw new CodedBadRequestException('DOCUMENTS.UNKNOWN_TYPE', 'Unknown document.');
    }
    const { pdf, fileName } = await this.svc.print(bankId, documentType as DocumentType, {
      templateId, branchId, dateFrom, dateTo, financialYear, asOf, glAccountId,
      // Only the statuses the approvals list itself offers.
      status: ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'ALL', 'DIRECT'].includes(String(status ?? '').toUpperCase()) ? String(status).toUpperCase() : undefined,
    }, user);
    sendPdf(res, pdf, fileName, inline === 'true');
  }
}
