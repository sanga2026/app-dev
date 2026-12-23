import {
  Controller,
  Get,
  Param,
  Res,
  UseGuards,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { DataSource } from 'typeorm';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '../decorators/current-user.decorator';
import { UserEntity } from '../../modules/users/entities/user.entity';
import { CodedNotFoundException } from '../utils/coded-exception.util';
import { TenantScope } from '../utils/tenant-scope.util';
import { SystemLoggingService } from '../../modules/system-logs/system-logging.service';
import { StorageService } from './storage.service';

const KNOWN_CONTEXTS = ['customers', 'loans', 'chat', 'tickets'] as const;
type DocumentContext = (typeof KNOWN_CONTEXTS)[number];

/** Generated upload names only: <uuid>.<ext>. Anything else is not ours. */
const FILENAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{1,8}$/i;

interface GrantLike {
  bankId: string;
  branchId?: string | null;
  resources?: string[];
}

/**
 * THE way an uploaded document (KYC scan, loan paper, ticket or chat
 * attachment) is read. There is no public /uploads route any more: every
 * download is signed in AND checked against the record the document belongs
 * to, with the same rules that guard that record:
 *
 *  - customers / loans: the caller's role can read customers / loans, and the
 *    record is in their bank and (for branch staff) their branch. Platform
 *    staff only under an approved support-access grant covering that bank's
 *    customers / loans (and branch, if the grant is branch-limited).
 *  - tickets: the ticket is one the caller may open (same bank; branch staff
 *    only their branch's or their own tickets; platform ticket staff all).
 *    Attachments on internal notes: platform ticket staff only.
 *  - chat: only the two people in that conversation.
 *
 * The owning record is found by the attachment inside its jsonb documents /
 * attachments array (GIN-indexed). A document no record owns yet — just
 * uploaded, form not saved — is not readable by anyone: the portal previews
 * those from the file still in the browser.
 *
 * Not permitted and not found both answer 404, so the route never confirms
 * that a document exists to someone who may not see it.
 */
@ApiTags('Documents')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('documents')
export class DocumentsController {
  private readonly logger = new Logger(DocumentsController.name);

  constructor(
    private readonly storage: StorageService,
    private readonly dataSource: DataSource,
    private readonly systemLogging: SystemLoggingService,
  ) {}

  @Get(':context/:filename')
  @ApiOperation({ summary: 'Download an uploaded document (signed in, and only if you may see its record)' })
  async download(
    @Param('context') context: string,
    @Param('filename') filename: string,
    @CurrentUser() user: UserEntity,
    @Res() res: Response,
  ): Promise<void> {
    if (!KNOWN_CONTEXTS.includes(context as DocumentContext) || !FILENAME.test(filename)) {
      throw this.notFound();
    }
    const key = `${context}/${filename}`;

    if (!(await this.mayRead(user, context as DocumentContext, key))) {
      this.logger.warn(`[DOCUMENTS] ${user.email} refused '${key}'`);
      this.systemLogging
        .logError({
          message: `${user.email} tried to open a document they may not see (${context}).`,
          severity: 'WARNING',
          category: 'SYSTEM',
          operation: 'DocumentsController.download',
          userId: user.id,
          bankId: user.bankId ?? null,
        })
        .catch(() => undefined);
      throw this.notFound();
    }

    const { stream, mimeType, size } = await this.storage.readAny(key);
    res.setHeader('Content-Type', mimeType || this.mimeFor(filename));
    if (size) res.setHeader('Content-Length', String(size));
    // inline: these are scans and statements meant to be viewed, not forced
    // downloads. nosniff stops a mislabelled file being interpreted as script;
    // the sandbox CSP stops an uploaded HTML/SVG running in our origin.
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
    res.setHeader('Cache-Control', 'private, max-age=0, no-store');

    stream.on('error', () => {
      this.logger.warn(`[DOCUMENTS] Failed streaming '${key}'`);
      if (!res.headersSent) res.status(404).end();
      else res.end();
    });
    stream.pipe(res);
  }

  private notFound() {
    return new CodedNotFoundException('UPLOADS.OBJECT_NOT_FOUND', 'Document not found.');
  }

  private mimeFor(filename: string): string {
    const ext = filename.split('.').pop()?.toLowerCase();
    return ({ pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' } as Record<string, string>)[ext ?? ''] ?? 'application/octet-stream';
  }

  /** Both shapes a stored attachment can carry its location in: records
   * from before storageKey existed only have the /uploads/… url. */
  private matchers(key: string): [string, string] {
    return [JSON.stringify([{ storageKey: key }]), JSON.stringify([{ url: `/uploads/${key}` }])];
  }

  private canRead(user: UserEntity, resource: string): boolean {
    return (user.role?.permissions as any)?.[resource]?.read === true;
  }

  private grants(user: UserEntity): GrantLike[] {
    return ((user as any).activeSupportGrants as GrantLike[] | undefined) ?? [];
  }

  private async mayRead(user: UserEntity, context: DocumentContext, key: string): Promise<boolean> {
    const [byKey, byUrl] = this.matchers(key);
    const platform = TenantScope.isPlatformUser(user);

    if (context === 'customers' || context === 'loans') {
      const table = context === 'customers' ? 'customers' : 'loan_applications';
      const column = 'documents';
      const find = async () =>
        (await this.dataSource.query(
          `SELECT "bankId", "branchId" FROM "${table}" WHERE "${column}" @> $1::jsonb OR "${column}" @> $2::jsonb LIMIT 1`,
          [byKey, byUrl],
        ))[0] as { bankId: string; branchId: string | null } | undefined;

      if (platform) {
        // Tier A data: visible only inside one bank's scope, and only for a
        // bank an approved grant covers.
        for (const g of this.grants(user).filter((g) => g.resources?.includes(context))) {
          const owner = await this.inBankScope(g.bankId, find);
          if (owner && (!g.branchId || g.branchId === owner.branchId)) return true;
        }
        return false;
      }
      if (!this.canRead(user, context)) return false;
      // The request already runs scoped to the caller's bank (RLS), so a
      // record of another bank is simply not found.
      const owner = await find();
      if (!owner) return false;
      return this.allowed(() => TenantScope.assertBranchAccess(user, owner.bankId, owner.branchId));
    }

    if (context === 'tickets') {
      const findTicket = async () =>
        (await this.dataSource.query(
          `SELECT "bankId", "branchId", "created_by" AS "createdBy", false AS "internal", NULL::varchar AS "side"
             FROM support_tickets WHERE attachments @> $1::jsonb OR attachments @> $2::jsonb
           UNION ALL
           SELECT t."bankId", t."branchId", t."created_by", c."isInternalNote", c."noteSide"
             FROM support_ticket_comments c JOIN support_tickets t ON t.id = c."ticketId"
            WHERE c.attachments @> $1::jsonb OR c.attachments @> $2::jsonb
           LIMIT 1`,
          [byKey, byUrl],
        ))[0] as { bankId: string; branchId: string | null; createdBy: string | null; internal: boolean; side: string | null } | undefined;
      // An internal note's file stays with the side that wrote it (older
      // internal notes, with no side, were the platform's).
      const sideOf = (o: { internal: boolean; side: string | null }) => (o.internal ? (o.side ?? 'PLATFORM') : null);

      if (TenantScope.canManageTickets(user)) {
        const platformMay = (o: any) => !!o && sideOf(o) !== 'BANK';
        if (!platform) return platformMay(await findTicket());
        // Tickets are visible platform-wide; their comments are kept per
        // bank, so look in each bank that has tickets.
        const direct = await findTicket();
        if (direct) return platformMay(direct);
        const banks: { bankId: string }[] = await this.dataSource.query(`SELECT DISTINCT "bankId" FROM support_tickets`);
        for (const b of banks) {
          let found: any;
          if (await this.inBankScope(b.bankId, async () => (found = await findTicket()))) return platformMay(found);
        }
        return false;
      }
      if (!this.canRead(user, 'tickets')) return false;
      const owner = await findTicket();
      if (!owner || (owner.internal && sideOf(owner) !== 'BANK')) return false;
      if (!this.allowed(() => TenantScope.assertBankAccess(user, owner.bankId))) return false;
      return !user.branchId || owner.branchId === user.branchId || owner.createdBy === user.id;
    }

    // chat: the members of the conversation that holds the file, nobody else.
    const findChat = async () =>
      (await this.dataSource.query(
        `SELECT 1 FROM chat_messages m
           JOIN chat_conversation_members mb ON mb."conversationId" = m."conversationId" AND mb."userId" = $3
          WHERE m.attachments @> $1::jsonb OR m.attachments @> $2::jsonb
          LIMIT 1`,
        [byKey, byUrl, user.id],
      )).length > 0;
    if (!platform) return findChat();
    // Platform support: its own platform chats, then each bank chat it is in.
    if (await findChat()) return true;
    const banks: { bankId: string }[] = await this.dataSource.query(
      `SELECT DISTINCT "bankId" FROM chat_conversation_members WHERE "userId" = $1 AND "bankId" IS NOT NULL`,
      [user.id],
    );
    for (const b of banks) {
      if (await this.inBankScope(b.bankId, findChat)) return true;
    }
    return false;
  }

  private allowed(check: () => void): boolean {
    try {
      check();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Runs one lookup scoped to a single bank inside this request's
   * transaction, then puts the request's own scope back — set_config(…, true)
   * lasts for the whole transaction, so leaving it changed would widen or
   * narrow everything after it.
   */
  private async inBankScope<T>(bankId: string, fn: () => Promise<T>): Promise<T> {
    const [prev] = await this.dataSource.query(
      `SELECT current_setting('app.current_bank_id', true) AS b, current_setting('app.platform_scope', true) AS p`,
    );
    await this.dataSource.query(
      `SELECT set_config('app.current_bank_id', $1, true), set_config('app.platform_scope', 'off', true)`,
      [bankId],
    );
    try {
      return await fn();
    } finally {
      await this.dataSource.query(
        `SELECT set_config('app.current_bank_id', $1, true), set_config('app.platform_scope', $2, true)`,
        [prev?.b ?? '', prev?.p ?? ''],
      );
    }
  }
}
