import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PipeTransform } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { SystemLogsService } from './system-logs.service';
import { CodedBadRequestException } from '../../common/utils/coded-exception.util';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';

/** A bank/branch filter: a UUID, or one keyword ('platform' = platform-wide
 * entries, 'bank' = the bank's own entries without a branch). */
class ScopeFilterPipe implements PipeTransform<string | undefined, string | undefined> {
  constructor(private readonly keyword: string) {}
  transform(value: string | undefined): string | undefined {
    if (value === undefined || value === '') return undefined;
    if (value === this.keyword) return value;
    if (!isUUID(value)) {
      throw new CodedBadRequestException('SYSTEM_LOGS.INVALID_FILTER', 'Unknown bank or branch filter.');
    }
    return value;
  }
}

@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('system-logs')
export class SystemLogsController {
  constructor(private readonly svc: SystemLogsService) {}

  @Get()
  @RequirePermissions('system-logs', 'read')
  list(
    @Query('severity') severity: string,
    @Query('status') status: string,
    @Query('assignee') assignee: string,
    @Query('category') category: string,
    @Query('resolved') resolved: string,
    @Query('bankId', new ScopeFilterPipe('platform')) bankId: string,
    @Query('branchId', new ScopeFilterPipe('bank')) branchId: string,
    @Query('dateFrom') dateFrom: string,
    @Query('dateTo') dateTo: string,
    @Query('search') search: string,
    @Query('limit') limit: string,
    @Query('offset') offset: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.list(user, {
      severity: severity || undefined,
      status: status || undefined,
      assignee: assignee || undefined,
      category: category || undefined,
      resolved:
        resolved === 'true' ? true : resolved === 'false' ? false : undefined,
      bankId: bankId || undefined,
      branchId: branchId || undefined,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      search: search || undefined,
      limit: Math.min(parseInt(limit, 10) || 20, 100),
      offset: parseInt(offset, 10) || 0,
    });
  }

  @Get('summary')
  @RequirePermissions('system-logs', 'read')
  summary(
    @Query('category') category: string,
    @Query('bankId', new ScopeFilterPipe('platform')) bankId: string,
    @Query('branchId', new ScopeFilterPipe('bank')) branchId: string,
    @Query('dateFrom') dateFrom: string,
    @Query('dateTo') dateTo: string,
    @Query('search') search: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.summary(user, {
      category: category || undefined,
      bankId: bankId || undefined,
      branchId: branchId || undefined,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      search: search || undefined,
    } as any);
  }

  @Get('assignees')
  @RequirePermissions('system-logs', 'update')
  assignees(@CurrentUser() user: UserEntity) {
    return this.svc.assignees(user);
  }

  /** What System Logs records (platform team only). */
  @Get('capture')
  @RequirePermissions('system-logs', 'update')
  getCapture(@CurrentUser() user: UserEntity) {
    return this.svc.getCapture(user);
  }

  @Put('capture')
  @RequirePermissions('system-logs', 'update')
  setCapture(@Body() body: unknown, @CurrentUser() user: UserEntity) {
    return this.svc.setCapture(user, body);
  }

  @Get(':id')
  @RequirePermissions('system-logs', 'read')
  getOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.getOne(id, user);
  }

  @Patch(':id/status')
  @RequirePermissions('system-logs', 'update')
  setStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('status') status: string,
    @Body('note') note: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.setStatus(id, user, String(status ?? ''), note ?? null);
  }

  @Patch(':id/assign')
  @RequirePermissions('system-logs', 'update')
  assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('assigneeId', new ParseUUIDPipe({ optional: true })) assigneeId: string | undefined,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.assign(id, user, assigneeId ?? null);
  }

  @Post(':id/notes')
  @RequirePermissions('system-logs', 'update')
  addNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('note') note: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.addNote(id, user, String(note ?? ''));
  }

  @Post(':id/close-similar')
  @RequirePermissions('system-logs', 'update')
  closeSimilar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('status') status: string,
    @Body('note') note: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.closeSimilar(id, user, String(status ?? ''), String(note ?? ''));
  }

  @Patch(':id/resolve')
  @RequirePermissions('system-logs', 'update')
  resolve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('resolutionNotes') resolutionNotes: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.resolve(id, user, resolutionNotes);
  }
}
