import {
  Controller,
  Get,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  UseGuards,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { NotificationsService } from './notifications.service';
import { codedMessage } from '../../common/utils/coded-message.util';
import { ListNotificationsDto } from './dto/list-notifications.dto';
import { RemoveManyNotificationsDto } from './dto/remove-many-notifications.dto';

@ApiTags('Notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly service: NotificationsService) {}

  @Get()
  @RequirePermissions('notifications', 'read')
  async list(
    @CurrentUser() user: UserEntity,
    @Query() query: ListNotificationsDto,
  ) {
    const result = await this.service.list(user.id, {
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
      unreadOnly: query.unreadOnly === 'true',
    });
    return { success: true, ...result };
  }

  @Get('unread-count')
  @RequirePermissions('notifications', 'read')
  async unreadCount(@CurrentUser() user: UserEntity) {
    const count = await this.service.unreadCount(user.id);
    return { success: true, data: { count } };
  }

  @Patch(':id/read')
  @RequirePermissions('notifications', 'read')
  async markRead(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    const data = await this.service.markRead(id, user.id);
    return { success: true, data };
  }

  @Patch('read-all')
  @RequirePermissions('notifications', 'read')
  async markAllRead(@CurrentUser() user: UserEntity) {
    const markedCount = await this.service.markAllRead(user.id);
    return { success: true, data: { markedCount } };
  }

  @Delete('all')
  @RequirePermissions('notifications', 'read')
  @HttpCode(HttpStatus.OK)
  async removeAll(@CurrentUser() user: UserEntity) {
    const deletedCount = await this.service.removeAll(user.id);
    return { success: true, data: { deletedCount } };
  }

  @Delete()
  @RequirePermissions('notifications', 'read')
  @HttpCode(HttpStatus.OK)
  async removeMany(
    @Body() dto: RemoveManyNotificationsDto,
    @CurrentUser() user: UserEntity,
  ) {
    const deletedCount = await this.service.removeMany(dto.ids, user.id);
    return { success: true, data: { deletedCount } };
  }

  @Delete(':id')
  @RequirePermissions('notifications', 'read')
  @HttpCode(HttpStatus.OK)
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    await this.service.remove(id, user.id);
    return { success: true, ...codedMessage('NOTIFICATIONS.DELETED', 'Notification deleted.') };
  }
}
