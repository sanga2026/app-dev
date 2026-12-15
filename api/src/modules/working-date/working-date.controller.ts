import { Body, Controller, Get, Headers, Ip, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { SkipPermissionCheck } from '../../common/decorators/skip-permission-check.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { WorkingDateService } from './working-date.service';
import { SetWorkingDateDto } from './dto/set-working-date.dto';

@ApiTags('Working Date')
@ApiBearerAuth()
@Controller('working-date')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class WorkingDateController {
  constructor(private readonly service: WorkingDateService) {}

  /**
   * This sign-in's working date and the range it may move within. Everyone
   * may ask (it drives the banner every screen shows); `canSwitch` says
   * whether they may change it.
   */
  @Get()
  @SkipPermissionCheck()
  async get(@CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.state(user) };
  }

  @Put()
  @RequirePermissions('working-date', 'update')
  async set(
    @Body() dto: SetWorkingDateDto,
    @CurrentUser() user: UserEntity,
    @Ip() ip: string,
    @Headers('user-agent') ua: string,
  ) {
    return this.service.set(user, dto.date ?? null, ip ?? '', ua ?? '');
  }
}
