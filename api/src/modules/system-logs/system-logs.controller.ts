import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { SystemLogsService } from './system-logs.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';

@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('system-logs')
export class SystemLogsController {
  constructor(private readonly svc: SystemLogsService) {}

  @Get()
  @RequirePermissions('system-logs', 'read')
  list(
    @Query('severity') severity: string,
    @Query('category') category: string,
    @Query('resolved') resolved: string,
    @Query('bankId', new ParseUUIDPipe({ optional: true })) bankId: string,
    @Query('branchId', new ParseUUIDPipe({ optional: true })) branchId: string,
    @Query('dateFrom') dateFrom: string,
    @Query('dateTo') dateTo: string,
    @Query('search') search: string,
    @Query('limit') limit: string,
    @Query('offset') offset: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.list(user, {
      severity: severity || undefined,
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

  @Get(':id')
  @RequirePermissions('system-logs', 'read')
  getOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.getOne(id, user);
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
