import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { SkipPermissionCheck } from '../../common/decorators/skip-permission-check.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { HelpArticlesService } from './help-articles.service';
import { SaveHelpArticleDto } from './dto/help-article.dto';

/**
 * Help portal. Every signed-in user reads and searches (no permission needed,
 * like Profile and Notifications); writing needs help-articles create /
 * update / delete — the platform for standard articles, a bank for its own.
 */
@ApiTags('Help')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('help/articles')
export class HelpArticlesController {
  constructor(private readonly service: HelpArticlesService) {}

  @Get()
  @SkipPermissionCheck()
  @ApiOperation({ summary: 'Help articles for this user: standard plus their bank’s own; ?q= search, ?category=' })
  async list(@CurrentUser() user: UserEntity, @Query('q') q?: string, @Query('category') category?: string, @Query('drafts') drafts?: string) {
    const canWrite = user.role?.permissions?.['help-articles']?.['update'] === true;
    return await this.service.list(user, { q, category, includeDrafts: canWrite && drafts === '1' });
  }

  @Get(':slug')
  @SkipPermissionCheck()
  @ApiOperation({ summary: 'One help article by its web name' })
  async get(@CurrentUser() user: UserEntity, @Param('slug') slug: string) {
    const canWrite = user.role?.permissions?.['help-articles']?.['update'] === true;
    return await this.service.get(user, String(slug).slice(0, 80), canWrite);
  }

  @Post()
  @RequirePermissions('help-articles', 'create')
  @ApiOperation({ summary: 'Write a help article (platform: standard; bank: its own)' })
  async create(@CurrentUser() user: UserEntity, @Body() dto: SaveHelpArticleDto) {
    return await this.service.create(user, dto);
  }

  @Patch(':id')
  @RequirePermissions('help-articles', 'update')
  @ApiOperation({ summary: 'Edit a help article' })
  async update(@CurrentUser() user: UserEntity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveHelpArticleDto) {
    return await this.service.update(user, id, dto);
  }

  @Delete(':id')
  @RequirePermissions('help-articles', 'delete')
  @ApiOperation({ summary: 'Delete a help article' })
  async remove(@CurrentUser() user: UserEntity, @Param('id', ParseUUIDPipe) id: string) {
    return await this.service.remove(user, id);
  }
}
