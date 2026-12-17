import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, Res, UseGuards, DefaultValuePipe } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { IsBoolean } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { CodedForbiddenException } from '../../common/utils/coded-exception.util';
import { UserEntity } from '../users/entities/user.entity';
import { PlatformCustomersService } from './platform-customers.service';
import { BankAdminsQueryDto, IssueLicenceDto, PublishReleaseDto } from './dto/platform-customers.dto';

class WithdrawReleaseDto {
  @IsBoolean()
  withdrawn: boolean;
}

const platformOnly = (user: UserEntity) => {
  if (!TenantScope.isPlatformUser(user)) {
    throw new CodedForbiddenException('PLATFORM.ONLY', 'Only the platform team can see this.');
  }
};

/**
 * The platform team's view of its customers: analytics, bank admins,
 * office servers and their licences, office-server releases. Permission
 * `platform-customers` (read / update), platform tier only.
 */
@ApiTags('Platform Customers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('platform')
export class PlatformCustomersController {
  constructor(private readonly service: PlatformCustomersService) {}

  @Get('customers/summary')
  @RequirePermissions('platform-customers', 'read')
  @ApiOperation({ summary: 'Banks by cloud / office server and state, licences, recent life events' })
  async summary(@CurrentUser() user: UserEntity) {
    platformOnly(user);
    return { success: true, data: await this.service.summary() };
  }

  @Get('customers/lifecycle')
  @RequirePermissions('platform-customers', 'read')
  async lifecycle(@CurrentUser() user: UserEntity, @Query('limit', new DefaultValuePipe(30), ParseIntPipe) limit: number) {
    platformOnly(user);
    return { success: true, data: await this.service.recentEvents(limit) };
  }

  @Get('bank-admins')
  @RequirePermissions('platform-customers', 'read')
  @ApiOperation({ summary: "Every bank's primary admin (the one we onboarded)" })
  async bankAdmins(@CurrentUser() user: UserEntity, @Query() q: BankAdminsQueryDto) {
    platformOnly(user);
    return this.service.bankAdmins(q);
  }

  @Get('office-servers')
  @RequirePermissions('platform-customers', 'read')
  @ApiOperation({ summary: 'Office-server banks with their current licence and last check-in' })
  async officeServers(@CurrentUser() user: UserEntity) {
    platformOnly(user);
    return this.service.officeServers();
  }

  @Get('banks/:bankId/licences')
  @RequirePermissions('platform-customers', 'read')
  async bankLicences(@CurrentUser() user: UserEntity, @Param('bankId', ParseUUIDPipe) bankId: string) {
    platformOnly(user);
    return this.service.licencesForBank(bankId);
  }

  @Post('banks/:bankId/licences')
  @RequirePermissions('platform-customers', 'update')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Issue a signed licence file for an office-server bank' })
  async issueLicence(@CurrentUser() user: UserEntity, @Param('bankId', ParseUUIDPipe) bankId: string, @Body() dto: IssueLicenceDto) {
    platformOnly(user);
    return this.service.issueLicence(bankId, dto, user);
  }

  @Get('licences/:id/file')
  @RequirePermissions('platform-customers', 'read')
  async licenceFile(@CurrentUser() user: UserEntity, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    platformOnly(user);
    const l = await this.service.licenceFile(id);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${l.licenceId}.lic"`);
    res.send(l.text);
  }

  @Get('releases')
  @RequirePermissions('platform-customers', 'read')
  async releases(@CurrentUser() user: UserEntity) {
    platformOnly(user);
    return this.service.listReleases();
  }

  @Post('releases')
  @RequirePermissions('platform-customers', 'update')
  @ApiOperation({ summary: 'Publish a signed office-server release (the feed entry package-offline.sh prints)' })
  async publish(@CurrentUser() user: UserEntity, @Body() dto: PublishReleaseDto) {
    platformOnly(user);
    return this.service.publishRelease(dto, user);
  }

  @Patch('releases/:id')
  @RequirePermissions('platform-customers', 'update')
  async withdraw(@CurrentUser() user: UserEntity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: WithdrawReleaseDto) {
    platformOnly(user);
    return this.service.setWithdrawn(id, dto.withdrawn);
  }
}

/**
 * Public update feed for office servers (their UPDATE_FEED_URL). No sign-in:
 * it only names the newest release and its download link; the office server
 * checks our signature before anything can be installed.
 */
@ApiTags('Releases')
@Controller('releases')
export class ReleaseFeedController {
  constructor(private readonly service: PlatformCustomersService) {}

  @Get('feed')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async feed(@Query('licence') licence?: string, @Query('version') version?: string) {
    return this.service.feed(licence, version);
  }
}
