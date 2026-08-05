import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  ParseUUIDPipe,
  ParseBoolPipe,
  ParseEnumPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { CustomFieldsService } from './custom-fields.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { CustomFieldEntityType } from './entities/custom-field-definition.entity';
import { CreateCustomFieldDefinitionDto } from './dto/create-custom-field-definition.dto';
import { UpdateCustomFieldDefinitionDto } from './dto/update-custom-field-definition.dto';

@ApiTags('Custom Fields (Extensibility)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('custom-fields/definitions')
export class CustomFieldsController {
  constructor(private readonly service: CustomFieldsService) {}

  @Post()
  @RequirePermissions('custom-fields', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Define a new custom field for an entity type' })
  async create(
    @Body() dto: CreateCustomFieldDefinitionDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.create(dto, user);
  }

  @Get()
  @RequirePermissions('custom-fields', 'read')
  @ApiOperation({ summary: 'List custom field definitions for an entity type' })
  async findAll(
    @Query('entityType', new ParseEnumPipe(CustomFieldEntityType))
    entityType: CustomFieldEntityType,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.findAll(entityType, user);
  }

  @Get(':id')
  @RequirePermissions('custom-fields', 'read')
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.findOne(id, user);
  }

  @Patch(':id')
  @RequirePermissions('custom-fields', 'update')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomFieldDefinitionDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.update(id, dto, user);
  }

  @Patch(':id/status')
  @RequirePermissions('custom-fields', 'update')
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('isActive', ParseBoolPipe) isActive: boolean,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.updateStatus(id, isActive, user);
  }

  @Delete(':id')
  @RequirePermissions('custom-fields', 'delete')
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.remove(id, user);
  }
}
