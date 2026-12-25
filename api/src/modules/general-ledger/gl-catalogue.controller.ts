import {
  Controller, Get, Post, Patch, Delete, Body, Param, Query,
  UseGuards, ParseUUIDPipe, ParseBoolPipe, HttpCode, HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CODE_BANDS } from './chart-of-accounts.const';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { GlCatalogueService } from './gl-catalogue.service';
import { CodedForbiddenException } from '../../common/utils/coded-exception.util';
import {
  CreateGlCatalogueGroupDto, UpdateGlCatalogueGroupDto,
  CreateGlCatalogueHeadDto, UpdateGlCatalogueHeadDto,
  ToggleActiveDto, SetReservedMaxDto,
} from './dto/gl-catalogue.dto';

/**
 * The platform's curated chart of accounts.
 *
 * Deliberately its own resource rather than an action on 'general-ledger':
 * `general-ledger` is in PLATFORM_RESTRICTED_RESOURCES — a bank's own books
 * are the most sensitive tenant data in the schema and the platform tier can
 * never hold a standing grant over them. The catalogue is the opposite kind
 * of thing: platform-native template data owned by nobody's books, exactly
 * like reusable account-product templates. Folding it into 'general-ledger'
 * would have meant either punching a hole in that restriction or making the
 * catalogue unmanageable by the only tier that should manage it.
 *
 * Reads are open to any authenticated user with 'read', because a BANK
 * ADMIN has to browse the catalogue to adopt from it. Writes are the
 * platform's alone.
 */
@ApiTags('GL Catalogue')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('gl-catalogue')
export class GlCatalogueController {
  constructor(private readonly service: GlCatalogueService) {}

  /** The shared chart reaches every bank, so only platform users change it — whatever a role says. */
  private assertPlatform(user: UserEntity): void {
    if (user?.bankId) {
      throw new CodedForbiddenException('GL_CATALOGUE.PLATFORM_ONLY', 'Only the platform can change the shared chart of accounts.');
    }
  }

  // ── Reading — bank admins browse this to adopt from it ────────────────

  @Get('groups')
  @RequirePermissions('gl-catalogue', 'read')
  @ApiOperation({ summary: 'Platform-curated balance-sheet / P&L headings' })
  async listGroups(
    @Query('includeInactive', new ParseBoolPipe({ optional: true })) includeInactive?: boolean,
  ) {
    return { success: true, data: await this.service.listGroups(includeInactive === true) };
  }

  @Get('heads')
  @RequirePermissions('gl-catalogue', 'read')
  @ApiOperation({ summary: 'Platform-curated ledger heads, with adoption counts' })
  async listHeads(
    @Query('includeInactive', new ParseBoolPipe({ optional: true })) includeInactive?: boolean,
  ) {
    return { success: true, data: await this.service.listHeads(includeInactive === true) };
  }

  @Get('reserved-max')
  @RequirePermissions('gl-catalogue', 'read')
  @ApiOperation({ summary: 'Where the platform band stops and a bank numbers its own' })
  async reservedMax() {
    // The BANDS go out with the boundary, because on their own the numbers
    // look broken: the catalogue jumps 30 -> 40 -> 45 -> 50 and a reader with
    // no key assumes heads are missing. They are not — each band keeps room
    // to grow, and a deposit numbered 45 would sit in the asset range and
    // read as an asset to anyone who knows the society's scheme. Served from
    // CODE_BANDS so the screen can never drift from what the seed enforces.
    return {
      success: true,
      data: {
        reservedMax: await this.service.reservedMax(),
        bands: CODE_BANDS,
      },
    };
  }

  // ── Writing — platform only ───────────────────────────────────────────

  @Patch('reserved-max')
  @RequirePermissions('gl-catalogue', 'update')
  @ApiOperation({ summary: 'Move the boundary between platform and bank head numbers' })
  async setReservedMax(@Body() dto: SetReservedMaxDto, @CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    return {
      success: true,
      data: { reservedMax: await this.service.setReservedMax(dto.reservedMax, user) },
    };
  }

  @Post('groups')
  @RequirePermissions('gl-catalogue', 'create')
  @ApiOperation({ summary: 'Add a heading every bank can adopt' })
  async createGroup(@Body() dto: CreateGlCatalogueGroupDto, @CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    return { success: true, data: await this.service.createGroup(dto, user) };
  }

  @Patch('groups/:id')
  @RequirePermissions('gl-catalogue', 'update')
  async updateGroup(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGlCatalogueGroupDto,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    return { success: true, data: await this.service.updateGroup(id, dto, user) };
  }

  @Patch('groups/:id/status')
  @RequirePermissions('gl-catalogue', 'update')
  async toggleGroup(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ToggleActiveDto,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    return { success: true, data: await this.service.toggleGroup(id, dto.isActive, user) };
  }

  @Delete('groups/:id')
  @RequirePermissions('gl-catalogue', 'delete')
  @HttpCode(HttpStatus.OK)
  async removeGroup(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    return this.service.removeGroup(id);
  }

  @Post('heads')
  @RequirePermissions('gl-catalogue', 'create')
  @ApiOperation({ summary: 'Add a ledger head every bank can adopt' })
  async createHead(@Body() dto: CreateGlCatalogueHeadDto, @CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    return { success: true, data: await this.service.createHead(dto, user) };
  }

  @Patch('heads/:id')
  @RequirePermissions('gl-catalogue', 'update')
  async updateHead(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGlCatalogueHeadDto,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    return { success: true, data: await this.service.updateHead(id, dto, user) };
  }

  @Patch('heads/:id/status')
  @RequirePermissions('gl-catalogue', 'update')
  async toggleHead(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ToggleActiveDto,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    return { success: true, data: await this.service.toggleHead(id, dto.isActive, user) };
  }

  @Delete('heads/:id')
  @RequirePermissions('gl-catalogue', 'delete')
  @HttpCode(HttpStatus.OK)
  async removeHead(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    return this.service.removeHead(id);
  }

}
