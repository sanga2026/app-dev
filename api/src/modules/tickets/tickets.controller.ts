import { isUUID } from 'class-validator';
import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  DefaultValuePipe,
  ParseIntPipe,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { CodedBadRequestException } from '../../common/utils/coded-exception.util';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiConsumes,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { TicketsService } from './tickets.service';
import { TicketPriority, TicketStatus } from './entities/ticket.entity';
import { CreateTicketDto } from './dto/create-ticket.dto';
import { UpdateTicketDto } from './dto/update-ticket.dto';
import { UpdateTicketStatusDto } from './dto/update-ticket-status.dto';
import { CreateTicketCommentDto } from './dto/create-ticket-comment.dto';
import { AssignTicketDto } from './dto/assign-ticket.dto';
import { ReopenTicketDto, SetTicketPriorityDto } from './dto/ticket-workflow.dto';
import {
  buildUploadInterceptorOptions,
  toUploadedAttachment,
  resolveMaxUploadBytes,
  assertWithinUploadLimit,
} from '../../common/uploads/uploads.util';
import { GlobalSettingsService } from '../global-settings/global-settings.service';
import { StorageService } from '../../common/storage/storage.service';

@ApiTags('Support Tickets')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('tickets')
export class TicketsController {
  constructor(
    private readonly service: TicketsService,
    private readonly globalSettings: GlobalSettingsService,
    private readonly storage: StorageService,
  ) {}

  @Post('attachments')
  @RequirePermissions('tickets', 'create')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary:
      'Upload a single attachment (image or PDF) for a ticket or comment — size cap set by the platform MAX_UPLOAD_SIZE_MB setting',
  })
  @UseInterceptors(
    FileInterceptor('file', buildUploadInterceptorOptions('tickets')),
  )
  async uploadAttachment(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: UserEntity,
  ) {
    if (!file) throw new CodedBadRequestException('TICKETS.NO_FILE_UPLOADED', 'No file was uploaded.');
    assertWithinUploadLimit(
      file,
      await resolveMaxUploadBytes(this.globalSettings),
    );
    // Same StorageService path the generic /uploads/:context route uses, so
    // ticket attachments move to object storage with everything else rather
    // than being left behind on local disk.
    const stored = await this.storage.save('tickets', file);
    return {
      success: true,
      data: toUploadedAttachment('tickets', file, user.id, {
        key: stored.key,
        driver: stored.driver,
        url: await this.storage.resolveUrl(stored.key, stored.driver),
      }),
    };
  }

  @Post()
  @RequirePermissions('tickets', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Raise a support ticket to the platform team' })
  async create(@Body() dto: CreateTicketDto, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.create(dto, user) };
  }

  @Get()
  @RequirePermissions('tickets', 'read')
  @ApiOperation({ summary: 'List support tickets visible to the caller' })
  async findAll(
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('status') status?: TicketStatus,
    @Query('priority') priority?: TicketPriority,
    @Query('bankId') bankId?: string,
    @Query('branchId') branchId?: string,
    @Query('bankLevelOnly') bankLevelOnly?: string,
    @Query('assignedToUserId') assignedToUserId?: string,
    @Query('unassigned') unassigned?: string,
    @Query('search') search?: string,
    @Query('view') view?: string,
  ) {
    // status: one status, or ACTIVE / DONE for a group.
    let statusGroup: 'ACTIVE' | 'DONE' | undefined;
    if ((status as string) === 'ACTIVE' || (status as string) === 'DONE') {
      statusGroup = status as any;
      status = undefined;
    } else if (status && !Object.values(TicketStatus).includes(status)) {
      throw new CodedBadRequestException('TICKETS.INVALID_STATUS', 'Unknown ticket status.');
    }
    if (priority && !Object.values(TicketPriority).includes(priority)) {
      throw new CodedBadRequestException('TICKETS.INVALID_PRIORITY', 'Unknown ticket priority.');
    }
    if (view && !['mine', 'unassigned', 'all'].includes(view)) {
      throw new CodedBadRequestException('TICKETS.INVALID_VIEW', 'Unknown ticket view.');
    }
    const { data, total } = await this.service.findAll(user, {
      status,
      statusGroup,
      view: (view as any) || undefined,
      priority,
      bankId,
      branchId,
      bankLevelOnly: bankLevelOnly === 'true',
      assignedToUserId,
      unassigned: unassigned === 'true',
      search,
      limit,
      offset,
    });
    return { success: true, data, total };
  }

  @Get('summary')
  @RequirePermissions('tickets', 'read')
  @ApiOperation({ summary: 'Ticket counts for the tabs, in the caller\'s scope' })
  async summary(@CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.summary(user) };
  }

  @Get('workload')
  @RequirePermissions('tickets', 'update')
  @ApiOperation({
    summary:
      'Active Support agents and their current open-ticket count — powers the assignment picker',
  })
  async getWorkload(@CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.getWorkload(user) };
  }

  @Get(':id')
  @RequirePermissions('tickets', 'read')
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.service.findOne(id, user) };
  }

  @Patch(':id')
  @RequirePermissions('tickets', 'update')
  @ApiOperation({
    summary:
      "Edit a ticket's own title/description/category/priority — reporter only, while still OPEN",
  })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTicketDto,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.service.update(id, dto, user) };
  }

  @Patch(':id/status')
  @RequirePermissions('tickets', 'update')
  @ApiOperation({
    summary: 'Change status / assignment — platform support team only',
  })
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTicketStatusDto,
    @CurrentUser() user: UserEntity,
  ) {
    return {
      success: true,
      data: await this.service.updateStatus(id, dto, user),
    };
  }

  @Patch(':id/assign')
  @RequirePermissions('tickets', 'update')
  @ApiOperation({
    summary:
      'Assign or reassign a ticket to a Support agent (null to unassign) — workload-aware, leaves an in-thread note',
  })
  async assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignTicketDto,
    @CurrentUser() user: UserEntity,
  ) {
    return {
      success: true,
      data: await this.service.assign(id, dto.assignedToUserId ?? null, user),
    };
  }

  @Patch(':id/priority')
  @RequirePermissions('tickets', 'update')
  @ApiOperation({ summary: 'Change priority — platform support team only' })
  async setPriority(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetTicketPriorityDto,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.service.setPriority(id, dto.priority, user) };
  }

  @Post(':id/close')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('tickets', 'create')
  @ApiOperation({ summary: 'Bank side confirms a resolved ticket is done' })
  async closeByCustomer(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.service.closeByCustomer(id, user) };
  }

  @Post(':id/reopen')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('tickets', 'create')
  @ApiOperation({ summary: 'Bank side reopens a resolved or closed ticket, with a reason' })
  async reopenByCustomer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReopenTicketDto,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.service.reopenByCustomer(id, dto.message, user) };
  }

  @Delete(':id')
  @RequirePermissions('tickets', 'delete')
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.remove(id, user);
  }

  @Get(':id/change-log')
  @RequirePermissions('tickets', 'read')
  @ApiOperation({ summary: "This ticket's own status/assignment change history" })
  async getChangeLog(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const { data, total } = await this.service.getChangeLog(id, { limit, offset, dateFrom, dateTo });
    return { success: true, data, total };
  }

  @Get(':id/comments')
  @RequirePermissions('tickets', 'read')
  async listComments(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
    @Query('limit') limit?: string,
    @Query('before') before?: string,
  ) {
    // No limit: the whole thread (older callers). With a limit (1-100): one
    // page of the newest items, or the ones before `before` when scrolling up.
    let size: number | undefined;
    if (limit !== undefined) {
      size = Number(limit);
      if (!Number.isInteger(size) || size < 1 || size > 100) {
        throw new CodedBadRequestException('TICKETS.BAD_PAGE_SIZE', 'Ask for between 1 and 100 messages at a time.');
      }
    }
    if (before !== undefined && !isUUID(before)) {
      throw new CodedBadRequestException('TICKETS.BAD_CURSOR', 'That message is not in this ticket.');
    }
    const page = await this.service.listComments(id, user, { limit: size, before });
    return { success: true, data: page.data, total: page.total, hasMore: page.hasMore };
  }

  // Gated on 'create' (a comment is itself a created record) rather than a new
  // custom action — the platform team is granted `create:true` on this
  // resource for exactly this endpoint, even though TicketsService.create()
  // separately refuses to let them raise an *original* ticket against
  // themselves. Auditor (read-only everywhere) has `create:false`, so they
  // can view but never comment — consistent with having no write authority.
  @Post(':id/comments')
  @RequirePermissions('tickets', 'create')
  @ApiOperation({
    summary:
      'Reply on a ticket — anyone who can view it (except read-only Auditor) can comment',
  })
  async addComment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateTicketCommentDto,
    @CurrentUser() user: UserEntity,
  ) {
    return {
      success: true,
      data: await this.service.addComment(id, dto, user),
    };
  }
}
