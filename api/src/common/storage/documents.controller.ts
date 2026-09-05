import {
  Controller,
  Get,
  Param,
  Res,
  UseGuards,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '../decorators/current-user.decorator';
import { UserEntity } from '../../modules/users/entities/user.entity';
import { CodedNotFoundException } from '../utils/coded-exception.util';
import { StorageService } from './storage.service';

const KNOWN_CONTEXTS = ['customers', 'loans', 'chat', 'tickets'] as const;

/**
 * Authenticated document download.
 *
 * Uploaded documents are currently ALSO served as static files straight off
 * disk (main.ts's useStaticAssets on /uploads) with no auth at all — anyone
 * holding a URL can fetch a customer's KYC scan. This route is the replacement
 * for that, and it exists now for two reasons:
 *
 * 1. Object storage needs it regardless. Once files live in a private bucket
 *    there is nothing on the API's filesystem to serve statically; a request
 *    has to be authorised and then either streamed through here or redirected
 *    to a short-lived pre-signed URL. Building it now means the storage cutover
 *    is not also a re-plumbing of how documents are fetched.
 * 2. It closes the unauthenticated-read hole whenever you choose to flip it.
 *
 * DELIBERATELY ADDITIVE FOR NOW: static serving is left in place so existing
 * URLs and in-flight testing keep working unchanged. To make documents private,
 * delete the `useStaticAssets` line in main.ts and point
 * resolveAttachmentUrl() at this route — both are one-liners, and every
 * attachment record already carries the storageKey this route takes.
 *
 * NOT YET ENFORCED: per-record authorisation. Right now this proves the caller
 * is a signed-in user of the platform, which is already far stronger than the
 * static route's "anyone at all". Tying a document to the customer/loan/ticket
 * it belongs to needs an owner lookup per context and is the natural next step
 * — see assertMayRead() below.
 */
@ApiTags('Documents')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('documents')
export class DocumentsController {
  private readonly logger = new Logger(DocumentsController.name);

  constructor(private readonly storage: StorageService) {}

  @Get(':context/:filename')
  @ApiOperation({ summary: 'Download an uploaded document (authenticated)' })
  async download(
    @Param('context') context: string,
    @Param('filename') filename: string,
    @CurrentUser() user: UserEntity,
    @Res() res: Response,
  ): Promise<void> {
    if (!KNOWN_CONTEXTS.includes(context as any)) {
      throw new CodedNotFoundException('UPLOADS.OBJECT_NOT_FOUND', 'Document not found.');
    }
    // Two path segments only, both matched against a whitelist / a generated
    // filename — a key can never be assembled to escape its context folder.
    // The local driver re-checks this independently (see resolvePath).
    const key = `${context}/${filename}`;

    await this.assertMayRead(user, context, key);

    const { stream, mimeType, size } = await this.storage.read(key);
    if (mimeType) res.setHeader('Content-Type', mimeType);
    if (size) res.setHeader('Content-Length', String(size));
    // inline: these are scans and statements meant to be viewed, not forced
    // downloads. nosniff stops a mislabelled file being interpreted as script.
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=0, no-store');

    stream.on('error', () => {
      this.logger.warn(`[DOCUMENTS] Failed streaming '${key}'`);
      if (!res.headersSent) res.status(404).end();
      else res.end();
    });
    stream.pipe(res);
  }

  /**
   * Placeholder for per-record authorisation, kept as its own method so the
   * check has one obvious home when it is implemented.
   *
   * What it should do: resolve the owning record from the key (the customer /
   * loan / ticket whose `documents` array contains it), then apply the same
   * tenant and permission rules that guard that record — a Branch Staff member
   * at branch A must not read a KYC scan belonging to branch B, exactly as
   * they cannot open that customer.
   *
   * Doing it properly needs an index from storageKey back to its owner;
   * scanning every jsonb documents array per download would not scale. The
   * clean version is a small `document_index` table (storageKey, ownerType,
   * ownerId, bankId, branchId) written at upload time.
   */
  private async assertMayRead(_user: UserEntity, _context: string, _key: string): Promise<void> {
    // Authenticated-only for now — see the class doc comment.
  }
}
