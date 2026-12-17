import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { MessageTemplatesService } from './message-templates.service';
import {
  CopyMessageTemplateDto, CreateMessageTemplateDto, MessageLogQueryDto, PreviewMessageDto, SetMessageDefaultDto,
  SetMessageEnabledDto, SetMessagesEnabledDto, UpdateMessagePreferencesDto, UpdateMessageTemplateDto,
} from './dto/message-template.dto';

/** Messages: email / SMS / WhatsApp wording, on/off switches, what went out. */
@ApiTags('Message Templates')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('message-templates')
export class MessageTemplatesController {
  constructor(private readonly svc: MessageTemplatesService) {}

  @Get('catalog')
  @RequirePermissions('message-templates', 'read')
  catalog(@CurrentUser() user: UserEntity) {
    return this.svc.catalog(user);
  }

  @Get('overview')
  @RequirePermissions('message-templates', 'read')
  overview(@CurrentUser() user: UserEntity) {
    return this.svc.overview(user);
  }

  @Put('defaults')
  @RequirePermissions('message-templates', 'update')
  setDefault(@Body() dto: SetMessageDefaultDto, @CurrentUser() user: UserEntity) {
    return this.svc.setDefault(dto, user);
  }

  @Put('settings')
  @RequirePermissions('message-templates', 'update')
  setEnabled(@Body() dto: SetMessageEnabledDto, @CurrentUser() user: UserEntity) {
    return this.svc.setEnabled(dto, user);
  }

  @Put('settings/many')
  @RequirePermissions('message-templates', 'update')
  setManyEnabled(@Body() dto: SetMessagesEnabledDto, @CurrentUser() user: UserEntity) {
    return this.svc.setManyEnabled(dto, user);
  }

  @Get('preferences')
  @RequirePermissions('message-templates', 'read')
  getPreferences(@CurrentUser() user: UserEntity) {
    return this.svc.getPreferences(user);
  }

  @Put('preferences')
  @RequirePermissions('message-templates', 'update')
  setPreferences(@Body() dto: UpdateMessagePreferencesDto, @CurrentUser() user: UserEntity) {
    return this.svc.setPreferences(dto, user);
  }

  @Post('preview')
  @RequirePermissions('message-templates', 'read')
  preview(@Body() dto: PreviewMessageDto, @CurrentUser() user: UserEntity) {
    return this.svc.preview(dto, user);
  }

  @Get('log')
  @RequirePermissions('message-templates', 'read')
  log(@Query() q: MessageLogQueryDto, @CurrentUser() user: UserEntity) {
    return this.svc.log(user, q);
  }

  @Get('usage')
  @RequirePermissions('message-templates', 'read')
  usage(@CurrentUser() user: UserEntity) {
    return this.svc.usage(user);
  }

  @Get()
  @RequirePermissions('message-templates', 'read')
  list(@CurrentUser() user: UserEntity, @Query('eventKey') eventKey?: string, @Query('channel') channel?: string, @Query('language') language?: string) {
    return this.svc.list(user, { eventKey, channel, language });
  }

  @Post()
  @RequirePermissions('message-templates', 'create')
  create(@Body() dto: CreateMessageTemplateDto, @CurrentUser() user: UserEntity) {
    return this.svc.create(dto, user);
  }

  @Get(':id')
  @RequirePermissions('message-templates', 'read')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.svc.get(id, user);
  }

  @Patch(':id')
  @RequirePermissions('message-templates', 'update')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateMessageTemplateDto, @CurrentUser() user: UserEntity) {
    return this.svc.update(id, dto, user);
  }

  @Post(':id/copy')
  @RequirePermissions('message-templates', 'create')
  copy(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CopyMessageTemplateDto, @CurrentUser() user: UserEntity) {
    return this.svc.copy(id, dto, user);
  }

  @Post(':id/test')
  @RequirePermissions('message-templates', 'update')
  test(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.svc.testSend(id, user);
  }

  @Delete(':id')
  @RequirePermissions('message-templates', 'delete')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.svc.remove(id, user);
  }
}
