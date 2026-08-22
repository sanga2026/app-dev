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
import { PlatformLanguageService } from './platform-language.service';
import {
  CreatePlatformLanguageDto,
  UpdatePlatformLanguageDto,
  UpdatePlatformLanguageStatusDto,
} from './dto/platform-language.dto';

/**
 * The platform's supported UI languages. GET is deliberately PUBLIC (no
 * guard) — same rationale as GlobalSettingsController's GET — the Angular
 * app needs this at bootstrap, before a user has logged in, to register
 * ngx-translate's available languages. Writes are Platform Owner only, reusing
 * the 'global-settings' permission (this is platform-wide config, not
 * per-tenant master data).
 */
@ApiTags('Platform Languages')
@Controller('platform-languages')
export class PlatformLanguageController {
  constructor(private readonly service: PlatformLanguageService) {}

  @Get()
  @ApiOperation({ summary: 'List supported platform languages (public)' })
  async findAll(
    @Query('includeInactive', new ParseBoolPipe({ optional: true })) includeInactive?: boolean,
  ) {
    return { success: true, data: await this.service.findAll(includeInactive === true) };
  }

  @Post()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('global-settings', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Add a new supported language (Platform Owner only)' })
  async create(@Body() dto: CreatePlatformLanguageDto, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.create(dto, user) };
  }

  @Patch(':code')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('global-settings', 'update')
  @ApiOperation({ summary: "Rename a language's display/native name or reorder it" })
  async update(
    @Param('code') code: string,
    @Body() dto: UpdatePlatformLanguageDto,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.service.update(code, dto, user) };
  }

  @Patch(':code/status')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('global-settings', 'update')
  @ApiOperation({ summary: 'Activate/deactivate a language without deleting it' })
  async toggleStatus(
    @Param('code') code: string,
    @Body() dto: UpdatePlatformLanguageStatusDto,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.service.toggleStatus(code, dto.isActive, user) };
  }

  @Patch(':code/set-default')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('global-settings', 'update')
  @ApiOperation({ summary: "Make this the platform's default/fallback language" })
  async setDefault(@Param('code') code: string, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.setDefault(code, user) };
  }

  @Delete(':code')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('global-settings', 'delete')
  @ApiOperation({ summary: 'Remove a supported language' })
  async remove(@Param('code') code: string) {
    return await this.service.remove(code);
  }
}
