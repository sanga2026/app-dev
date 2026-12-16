import { Body, Controller, Get, Post, Res, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import type { Response } from 'express';
import { diskStorage } from 'multer';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { SkipPermissionCheck } from '../../common/decorators/skip-permission-check.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { CodedBadRequestException, CodedForbiddenException } from '../../common/utils/coded-exception.util';
import { OutboundQueueService } from '../../common/messaging/outbound-queue.service';
import { UserEntity } from '../users/entities/user.entity';
import { appVersion, deploymentMode, isOnPremise, updatesDir } from './deployment.config';
import { LicenceService } from './licence.service';
import { UpdatesService } from './updates.service';
import { BackupsService } from './backups.service';
import { SupportService } from './support.service';

class InstallLicenceDto {
  @IsString()
  @MaxLength(8000)
  text: string;
}

class InstallUpdateDto {
  @IsString()
  @Matches(/^banking-os-\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?\.tar\.gz$/)
  file: string;
}

class UploadUpdateDto {
  /** The signature can be pasted instead of uploading the .sig file. */
  @IsOptional()
  @IsString()
  @MaxLength(400)
  signature?: string;
}

/** Update packages carry every container image: allow up to 4 GB. */
const PACKAGE_LIMIT = 4 * 1024 ** 3;
const incoming = () => {
  const d = join(updatesDir(), 'incoming');
  if (!existsSync(d)) mkdirSync(d, { recursive: true });
  return d;
};

/**
 * System page (licence, updates, backups, support file) — see
 * docs/on-premise.md. Platform Owner always; Bank Administrator only on an
 * on-premise installation, where the bank runs the server itself. In the
 * cloud a bank must never see or touch installation-wide state.
 */
@ApiTags('System (installation)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('deployment')
export class DeploymentController {
  constructor(
    private readonly licence: LicenceService,
    private readonly updates: UpdatesService,
    private readonly backups: BackupsService,
    private readonly support: SupportService,
    private readonly outbox: OutboundQueueService,
  ) {}

  private assertMayManage(user: UserEntity): void {
    const platformTier = !user.bankId && !user.branchId;
    if (!platformTier && !isOnPremise()) {
      throw new CodedForbiddenException('DEPLOYMENT.CLOUD_PLATFORM_ONLY', 'On a cloud installation this is managed by the platform team.');
    }
  }

  /** What every signed-in screen needs to know: mode, version, licence warnings. */
  @Get('info')
  @SkipPermissionCheck()
  @ApiOperation({ summary: 'Installation mode, version and licence summary' })
  async info() {
    const s = await this.licence.status();
    const upd = isOnPremise() ? await this.updates.overview().catch(() => null) : null;
    return {
      mode: deploymentMode(),
      version: appVersion(),
      licence: {
        state: s.state, canSave: s.canSave, saveUntil: s.saveUntil, daysLeft: s.daysLeft,
        licensee: s.licence?.licensee ?? null, validUntil: s.licence?.validUntil ?? null,
        maxBranches: s.licence?.maxBranches ?? null, activeBranches: s.activeBranches,
      },
      // A newer version found online or already on the server (bank admin's notice).
      update: (() => {
        const onServer = upd?.ready?.find((r: any) => r.newer)?.version ?? null;
        const online = upd?.lastCheck?.newer ? upd.lastCheck.latest : null;
        const latest = online ?? onServer;
        return latest ? { latest, ready: onServer === latest } : null;
      })(),
    };
  }

  @Get('licence')
  @RequirePermissions('system-maintenance', 'read')
  async getLicence(@CurrentUser() user: UserEntity) {
    this.assertMayManage(user);
    return this.licence.status();
  }

  @Post('licence')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @RequirePermissions('system-maintenance', 'update')
  async installLicence(@CurrentUser() user: UserEntity, @Body() dto: InstallLicenceDto) {
    this.assertMayManage(user);
    if (!isOnPremise()) {
      throw new CodedForbiddenException('LICENCE.CLOUD', 'Licence files are only used on an on-premise installation.');
    }
    return this.licence.install(dto.text, user.id);
  }

  @Get('updates')
  @RequirePermissions('system-maintenance', 'read')
  async getUpdates(@CurrentUser() user: UserEntity) {
    this.assertMayManage(user);
    return this.updates.overview();
  }

  @Post('updates/check')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @RequirePermissions('system-maintenance', 'update')
  async check(@CurrentUser() user: UserEntity) {
    this.assertMayManage(user);
    return this.updates.check();
  }

  @Post('updates/download')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @RequirePermissions('system-maintenance', 'update')
  async download(@CurrentUser() user: UserEntity) {
    this.assertMayManage(user);
    return this.updates.download();
  }

  @Post('updates/upload')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @RequirePermissions('system-maintenance', 'update')
  @UseInterceptors(
    FileFieldsInterceptor([{ name: 'package', maxCount: 1 }, { name: 'signature', maxCount: 1 }], {
      storage: diskStorage({ destination: (_r, _f, cb) => cb(null, incoming()), filename: (_r, _f, cb) => cb(null, randomUUID()) }),
      limits: { fileSize: PACKAGE_LIMIT, files: 2 },
    }),
  )
  async upload(
    @CurrentUser() user: UserEntity,
    @UploadedFiles() files: { package?: Express.Multer.File[]; signature?: Express.Multer.File[] },
    @Body() dto: UploadUpdateDto,
  ) {
    this.assertMayManage(user);
    const pkg = files?.package?.[0];
    if (!pkg) {
      throw new CodedBadRequestException('UPDATES.NO_PACKAGE', 'Choose the update file (banking-os-….tar.gz) to upload.');
    }
    return this.updates.upload(pkg, files?.signature?.[0] ?? null, dto.signature);
  }

  @Post('updates/install')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @RequirePermissions('system-maintenance', 'update')
  async install(@CurrentUser() user: UserEntity, @Body() dto: InstallUpdateDto) {
    this.assertMayManage(user);
    return this.updates.requestInstall(dto.file, user.id);
  }

  @Get('backups')
  @RequirePermissions('system-maintenance', 'read')
  async getBackups(@CurrentUser() user: UserEntity) {
    this.assertMayManage(user);
    return { ...(await this.backups.overview()), messages: await this.outbox.counts() };
  }

  @Post('backups/run')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @RequirePermissions('system-maintenance', 'update')
  async runBackup(@CurrentUser() user: UserEntity) {
    this.assertMayManage(user);
    return this.updates.requestBackup(user.id);
  }

  /** Send waiting email/SMS now (e.g. right after the internet came back). */
  @Post('messages/retry')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @RequirePermissions('system-maintenance', 'update')
  async retryMessages(@CurrentUser() user: UserEntity) {
    this.assertMayManage(user);
    return this.outbox.retryDue();
  }

  @Get('support-file')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @RequirePermissions('system-maintenance', 'read')
  async supportFile(@CurrentUser() user: UserEntity, @Res() res: Response) {
    this.assertMayManage(user);
    const body = await this.support.build({ id: user.id, username: user.username });
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="banking-os-support-${stamp}.json"`);
    res.send(JSON.stringify(body, null, 2));
  }
}
