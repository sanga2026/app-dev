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
  ParseEnumPipe,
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
import { ReferenceListService } from './reference-list.service';
import { ReferenceListKey } from './entities/reference-list-entry.entity';
import {
  CreateReferenceListEntryDto,
  UpdateReferenceListEntryDto,
  UpdateReferenceListEntryStatusDto,
} from './dto/reference-list-entry.dto';

/**
 * Platform-managed dropdown values — pure classification lists with no
 * business logic keyed to a specific value (confirmed per-list in the
 * 2026-08 dropdown audit): Ticket Category, Bank Category, Customer
 * Category, Gender, Marital Status, Branch Type. Reads are open to any
 * authenticated user (every role needs these to render its own forms);
 * writes reuse the existing 'master-data' permission, i.e. Super
 * Admin/Support only — the same platform-tier gate Document Types already
 * uses, per the project's "platform role manages reference data" pattern.
 */
@ApiTags('Reference Data')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('reference-data')
export class ReferenceListController {
  constructor(private readonly service: ReferenceListService) {}

  @Get(':listKey')
  @RequirePermissions('master-data', 'read')
  @ApiOperation({ summary: 'List entries for one dropdown (e.g. TICKET_CATEGORY)' })
  async findAll(
    @Param('listKey', new ParseEnumPipe(ReferenceListKey)) listKey: ReferenceListKey,
    @Query('includeInactive', new ParseBoolPipe({ optional: true })) includeInactive?: boolean,
  ) {
    return {
      success: true,
      data: await this.service.findAll(listKey, includeInactive === true),
    };
  }

  @Post()
  @RequirePermissions('master-data', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Add a new dropdown value (Platform Owner/Support only)' })
  async create(
    @Body() dto: CreateReferenceListEntryDto,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.service.create(dto, user) };
  }

  @Patch(':id')
  @RequirePermissions('master-data', 'update')
  @ApiOperation({ summary: 'Rename a dropdown value\'s label(s) or reorder it' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateReferenceListEntryDto,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.service.update(id, dto, user) };
  }

  @Patch(':id/status')
  @RequirePermissions('master-data', 'update')
  @ApiOperation({ summary: 'Activate/deactivate a dropdown value without deleting it' })
  async toggleStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateReferenceListEntryStatusDto,
    @CurrentUser() user: UserEntity,
  ) {
    return {
      success: true,
      data: await this.service.toggleStatus(id, dto.isActive, user),
    };
  }

  @Delete(':id/labels/:code')
  @RequirePermissions('master-data', 'update')
  @ApiOperation({ summary: "Remove one language's label from a dropdown value, leaving the others untouched" })
  async removeLabel(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('code') code: string,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.service.removeLabel(id, code, user) };
  }

  @Delete(':id')
  @RequirePermissions('master-data', 'delete')
  @ApiOperation({ summary: 'Permanently remove an unused dropdown value' })
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    return await this.service.remove(id);
  }
}
