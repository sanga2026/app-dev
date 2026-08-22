import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
  ParseBoolPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { SystemMessageService } from './system-message.service';
import {
  CreateSystemMessageDto,
  UpdateSystemMessageDto,
  UpdateSystemMessageStatusDto,
} from './dto/system-message.dto';

/**
 * Platform-managed, multi-language catalog of every string the API GENERATES
 * itself (validation errors, business-rule exceptions) — see
 * SystemMessageEntity's doc comment. Platform-tier only (Platform Owner/
 * Support), same tier as Reference Data/Master Data — no bank ever reads or
 * writes this directly; the API resolves a message's text server-side when
 * it throws, based on the caller's own language.
 */
@ApiTags('System Messages')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('system-messages')
export class SystemMessageController {
  constructor(private readonly service: SystemMessageService) {}

  @Get()
  @RequirePermissions('messages', 'read')
  @ApiOperation({ summary: 'List messages, optionally filtered by category/search' })
  async findAll(
    @Query('category') category?: string,
    @Query('search') search?: string,
    @Query('includeInactive', new ParseBoolPipe({ optional: true })) includeInactive?: boolean,
  ) {
    return {
      success: true,
      data: await this.service.findAll({ category, search, includeInactive: includeInactive === true }),
    };
  }

  @Get('categories')
  @RequirePermissions('messages', 'read')
  @ApiOperation({ summary: 'Distinct categories currently in use, for the filter dropdown' })
  async categories() {
    return { success: true, data: await this.service.categories() };
  }

  @Post()
  @RequirePermissions('messages', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Add a new message (Platform Owner/Support only)' })
  async create(@Body() dto: CreateSystemMessageDto, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.create(dto, user) };
  }

  @Patch(':id')
  @RequirePermissions('messages', 'update')
  @ApiOperation({ summary: "Edit a message's category/text(s)/description" })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSystemMessageDto,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.service.update(id, dto, user) };
  }

  @Patch(':id/status')
  @RequirePermissions('messages', 'update')
  @ApiOperation({ summary: 'Activate/deactivate a message without deleting it' })
  async toggleStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSystemMessageStatusDto,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.service.toggleStatus(id, dto.isActive, user) };
  }

  @Delete(':id/texts/:code')
  @RequirePermissions('messages', 'update')
  @ApiOperation({ summary: "Remove one language's text from a message, leaving the others untouched" })
  async removeText(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('code') code: string,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.service.removeText(id, code, user) };
  }

  @Delete(':id')
  @RequirePermissions('messages', 'delete')
  @ApiOperation({ summary: 'Permanently remove a non-system message' })
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    return await this.service.remove(id);
  }
}
