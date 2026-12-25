// src/modules/access-control/role.controller.ts

import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
  ParseUUIDPipe,
  ParseBoolPipe,
  Query,
  DefaultValuePipe,
  ParseIntPipe,
} from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';

import { RolesService } from './role.service';
import { CreateRoleDto } from './dto/create-role.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { CopyRoleDto } from './dto/copy-role.dto';

// Guards & Decorators
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from './guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';

@ApiTags('Role-Based Access Control')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('roles')
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  @Post()
  @RequirePermissions('roles', 'create')
  @ApiOperation({ summary: 'Create a new role (Global or Custom)' })
  async create(
    @Body() createRoleDto: CreateRoleDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.rolesService.create(createRoleDto, user);
  }

  @Get()
  @RequirePermissions('roles', 'read')
  @ApiOperation({ summary: 'List all available roles for the tenant' })
  async findAll(
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('search') search?: string,
    @Query('bankId') bankId?: string,
    @Query('isActive', new ParseBoolPipe({ optional: true }))
    isActive?: boolean,
    @Query('type') type?: string,
  ) {
    return await this.rolesService.findAll(user, {
      limit,
      offset,
      search,
      bankId,
      isActive,
      type: type === 'STANDARD' || type === 'CUSTOM' ? type : undefined,
    });
  }

  @Get('grantable')
  @RequirePermissions('roles', 'read')
  @ApiOperation({ summary: 'What the caller may switch on in a role: their own permissions, plus every standard bank permission for head office' })
  async grantable(@CurrentUser() user: UserEntity) {
    return { success: true, data: await this.rolesService.grantableFor(user) };
  }

  // 🚀 NEW: The missing endpoint for your detail page!
  @Get(':id')
  @RequirePermissions('roles', 'read')
  @ApiOperation({ summary: 'Get details of a specific role' })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.rolesService.findOne(id, user);
  }

  @Patch(':id')
  @RequirePermissions('roles', 'update')
  @ApiOperation({ summary: 'Update or Customize a role' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateRoleDto: UpdateRoleDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.rolesService.update(id, updateRoleDto, user);
  }

  @Delete(':id')
  @RequirePermissions('roles', 'delete')
  @ApiOperation({ summary: 'Delete a custom role' })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.rolesService.remove(id, user);
  }

  @Patch(':id/status')
  @RequirePermissions('roles', 'update')
  @ApiOperation({ summary: 'Update the status of a role' })
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('isActive', ParseBoolPipe) isActive: boolean,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.rolesService.updateStatus(id, { isActive }, user);
  }

  @Get(':id/change-log')
  @RequirePermissions('roles', 'read')
  @ApiOperation({ summary: "This role's own field-level edit/status-change history" })
  async getChangeLog(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const { data, total } = await this.rolesService.getChangeLog(id, { limit, offset, dateFrom, dateTo });
    return { success: true, data, total };
  }

  @Post(':id/copy')
  @RequirePermissions('roles', 'create')
  @ApiOperation({ summary: 'Copy a role (standard or custom) into a new custom role of your own bank' })
  async copy(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CopyRoleDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.rolesService.copy(id, dto, user);
  }

  @Get(':id/users')
  @RequirePermissions('roles', 'read')
  @ApiOperation({ summary: 'List users currently holding a specific role' })
  async findUsersForRole(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('search') search?: string,
    @Query('isActive', new ParseBoolPipe({ optional: true }))
    isActive?: boolean,
  ) {
    return await this.rolesService.findUsersForRole(id, user, {
      limit,
      offset,
      search,
      isActive,
    });
  }
}
